import crypto from 'node:crypto';

interface AdminSession {
  email: string;
  expiresAt: number;
}

interface ClaimedAdminRecord {
  email: string;
  salt: string;
  hashHex: string;
}

interface SignedTokenPayload {
  email: string;
  iat: number;
  exp: number;
  jti: string;
}

const SESSION_TTL_MS = 1000 * 60 * 60 * 4; // 4 hours
const MAX_FAILED_ATTEMPTS = 8;
const LOCKOUT_WINDOW_MS = 1000 * 60 * 15;
// SECURITY: Cap credential lengths to prevent scrypt CPU DoS and memory abuse
const MAX_EMAIL_LENGTH = 160;
const MAX_PASSPHRASE_LENGTH = 128;
const MAX_ATTEMPT_KEYS = 5000;

// SECURITY: Length-blind constant-time comparison via SHA-256 digest prevents timing side-channels
function timingSafeStringEqual(left: string, right: string): boolean {
  const hashA = crypto.createHash('sha256').update(left, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(right, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

// SECURITY: Hash tokens before storing in the revocation set so raw bearer tokens are never retained in RAM
function hashTokenId(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

export class AdminAuthManager {
  private readonly fallbackSigningKey = crypto.randomBytes(32);
  private readonly revokedTokenHashes = new Set<string>();
  private claimedAdmin: ClaimedAdminRecord | null = null;
  private attempts = new Map<string, { count: number; resetAt: number }>();

  private getEnvConfig(): { email: string; passphrase: string } | null {
    const passphrase = process.env.ADMIN_PASSPHRASE?.trim() ?? '';
    if (!passphrase) return null;
    const email = (process.env.ADMIN_EMAIL?.trim() || 'admin@civicpulse.local').toLowerCase();
    return { email, passphrase };
  }

  private getSigningKey(): Buffer {
    const explicitSecret = process.env.ADMIN_SESSION_SECRET?.trim();
    if (explicitSecret) {
      // SECURITY: Derive dedicated 32-byte signing key using HKDF-SHA256
      return Buffer.from(
        crypto.hkdfSync(
          'sha256',
          Buffer.from(explicitSecret, 'utf8'),
          Buffer.from('civicpulse-session-salt-v2', 'utf8'),
          Buffer.from('admin-bearer-signing', 'utf8'),
          32
        )
      );
    }
    const envCfg = this.getEnvConfig();
    if (envCfg) {
      // SECURITY: Derive stateless signing key with HKDF so raw passphrase bytes are domain-separated
      return Buffer.from(
        crypto.hkdfSync(
          'sha256',
          Buffer.from(`${envCfg.email}:${envCfg.passphrase}`, 'utf8'),
          Buffer.from('civicpulse-admin-session-v1', 'utf8'),
          Buffer.from('admin-bearer-signing', 'utf8'),
          32
        )
      );
    }
    return this.fallbackSigningKey;
  }

  private pruneAttemptsIfNeeded(now: number): void {
    // SECURITY: Bound failed-attempt tracking map to prevent memory exhaustion under distributed brute force
    if (this.attempts.size < MAX_ATTEMPT_KEYS) return;
    for (const [k, rec] of this.attempts) {
      if (rec.resetAt <= now) this.attempts.delete(k);
      if (this.attempts.size < MAX_ATTEMPT_KEYS * 0.8) break;
    }
    if (this.attempts.size >= MAX_ATTEMPT_KEYS) {
      const oldest = this.attempts.keys().next().value;
      if (oldest) this.attempts.delete(oldest);
    }
  }

  getStatus(): { configured: boolean; mode: 'env' | 'claimed' | 'unclaimed' } {
    if (this.getEnvConfig()) return { configured: true, mode: 'env' };
    if (this.claimedAdmin) return { configured: true, mode: 'claimed' };
    return { configured: false, mode: 'unclaimed' };
  }

  claimFirstRunAdmin(
    emailInput: string,
    passphraseInput: string
  ): { ok: true; token: string; email: string } | { ok: false; error: string } {
    if (this.getEnvConfig() || this.claimedAdmin) {
      return { ok: false, error: 'Admin access is already configured. Please sign in.' };
    }
    const email = emailInput.trim().toLowerCase().slice(0, MAX_EMAIL_LENGTH);
    const passphrase = passphraseInput.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return { ok: false, error: 'Please enter a valid administrator email address.' };
    }
    if (passphrase.length < 8 || passphrase.length > MAX_PASSPHRASE_LENGTH) {
      return {
        ok: false,
        error: `Passphrase must be between 8 and ${MAX_PASSPHRASE_LENGTH} characters long.`,
      };
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const hashHex = crypto.scryptSync(passphrase, salt, 64).toString('hex');
    this.claimedAdmin = { email, salt, hashHex };
    const token = this.createSession(email);
    return { ok: true, token, email };
  }

  login(
    emailInput: string,
    passphraseInput: string,
    clientKey = 'default'
  ): { ok: true; token: string; email: string } | { ok: false; error: string; status: number } {
    const now = Date.now();
    const safeKey = clientKey.slice(0, 120) || 'default';
    const record = this.attempts.get(safeKey);
    if (record && record.resetAt > now && record.count >= MAX_FAILED_ATTEMPTS) {
      return {
        ok: false,
        error: 'Too many failed attempts. Please wait before retrying.',
        status: 429,
      };
    }

    const email = emailInput.trim().toLowerCase().slice(0, MAX_EMAIL_LENGTH);
    // SECURITY: Reject oversized passphrases before running scryptSync to prevent CPU DoS
    if (passphraseInput.length === 0 || passphraseInput.length > MAX_PASSPHRASE_LENGTH) {
      return { ok: false, error: 'Invalid credentials', status: 401 };
    }
    const passphrase = passphraseInput;
    const envCfg = this.getEnvConfig();

    let verified = false;
    if (envCfg) {
      const passMatch = timingSafeStringEqual(passphrase, envCfg.passphrase);
      const emailMatch = timingSafeStringEqual(email, envCfg.email);
      verified = passMatch && emailMatch;
    } else if (this.claimedAdmin) {
      const candidateHex = crypto.scryptSync(passphrase, this.claimedAdmin.salt, 64).toString('hex');
      const a = Buffer.from(candidateHex, 'hex');
      const b = Buffer.from(this.claimedAdmin.hashHex, 'hex');
      const passMatch = a.length === b.length && crypto.timingSafeEqual(a, b);
      const emailMatch = timingSafeStringEqual(email, this.claimedAdmin.email);
      verified = passMatch && emailMatch;
    } else {
      return {
        ok: false,
        error: 'No admin passphrase configured yet. Complete first-run setup first.',
        status: 400,
      };
    }

    if (!verified) {
      this.pruneAttemptsIfNeeded(now);
      const nextCount = record && record.resetAt > now ? record.count + 1 : 1;
      this.attempts.set(safeKey, { count: nextCount, resetAt: now + LOCKOUT_WINDOW_MS });
      return { ok: false, error: 'Invalid credentials', status: 401 };
    }

    this.attempts.delete(safeKey);
    const token = this.createSession(email);
    return { ok: true, token, email };
  }

  verifyBearerToken(authHeader: string | undefined): AdminSession | null {
    if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
    const token = authHeader.slice(7).trim();
    if (!token || token.length > 2048 || this.revokedTokenHashes.has(hashTokenId(token))) {
      return null;
    }

    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [payloadB64, sigB64] = parts;
    if (!payloadB64 || !sigB64) return null;

    const expectedSig = crypto
      .createHmac('sha256', this.getSigningKey())
      .update(payloadB64)
      .digest();

    let providedSig: Buffer;
    try {
      providedSig = Buffer.from(sigB64, 'base64url');
    } catch {
      return null;
    }

    if (
      providedSig.length !== expectedSig.length ||
      !crypto.timingSafeEqual(providedSig, expectedSig)
    ) {
      return null;
    }

    try {
      const parsed = JSON.parse(
        Buffer.from(payloadB64, 'base64url').toString('utf8')
      ) as Partial<SignedTokenPayload>;
      const now = Date.now();
      // SECURITY: Enforce email, jti, expiration, and maximum TTL sanity checks
      if (
        typeof parsed.email !== 'string' ||
        !parsed.email ||
        typeof parsed.jti !== 'string' ||
        parsed.jti.length < 16 ||
        typeof parsed.exp !== 'number' ||
        !Number.isFinite(parsed.exp) ||
        parsed.exp < now ||
        parsed.exp > now + SESSION_TTL_MS + 60_000
      ) {
        return null;
      }
      return { email: parsed.email, expiresAt: parsed.exp };
    } catch {
      return null;
    }
  }

  revokeToken(authHeader: string | undefined): void {
    if (!authHeader || !authHeader.startsWith('Bearer ')) return;
    const token = authHeader.slice(7).trim();
    if (!token || token.length > 2048) return;
    this.revokedTokenHashes.add(hashTokenId(token));
    if (this.revokedTokenHashes.size > 1000) {
      const first = this.revokedTokenHashes.values().next().value;
      if (first) this.revokedTokenHashes.delete(first);
    }
  }

  private createSession(email: string): string {
    const now = Date.now();
    const payload: SignedTokenPayload = {
      email,
      iat: now,
      exp: now + SESSION_TTL_MS,
      jti: crypto.randomBytes(16).toString('hex'),
    };
    const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sigB64 = crypto
      .createHmac('sha256', this.getSigningKey())
      .update(payloadB64)
      .digest('base64url');
    return `${payloadB64}.${sigB64}`;
  }
}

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
  exp: number;
  jti: string;
}

const SESSION_TTL_MS = 1000 * 60 * 60 * 4; // 4 hours
const MAX_FAILED_ATTEMPTS = 8;
const LOCKOUT_WINDOW_MS = 1000 * 60 * 15;

export class AdminAuthManager {
  private readonly fallbackSigningKey = crypto.randomBytes(32);
  private readonly revokedTokens = new Set<string>();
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
      return crypto.createHash('sha256').update(`civicpulse-session-secret:${explicitSecret}`).digest();
    }
    const envCfg = this.getEnvConfig();
    if (envCfg) {
      return crypto
        .createHash('sha256')
        .update(`civicpulse-admin-session-v1:${envCfg.email}:${envCfg.passphrase}`)
        .digest();
    }
    return this.fallbackSigningKey;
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
    const email = emailInput.trim().toLowerCase();
    const passphrase = passphraseInput.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return { ok: false, error: 'Please enter a valid administrator email address.' };
    }
    if (passphrase.length < 8) {
      return { ok: false, error: 'Passphrase must be at least 8 characters long.' };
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
    const record = this.attempts.get(clientKey);
    if (record && record.resetAt > now && record.count >= MAX_FAILED_ATTEMPTS) {
      return {
        ok: false,
        error: 'Too many failed attempts. Please wait before retrying.',
        status: 429,
      };
    }

    const email = emailInput.trim().toLowerCase();
    const passphrase = passphraseInput;
    const envCfg = this.getEnvConfig();

    let verified = false;
    if (envCfg) {
      const a = Buffer.from(passphrase, 'utf8');
      const b = Buffer.from(envCfg.passphrase, 'utf8');
      const passMatch = a.length === b.length && crypto.timingSafeEqual(a, b);
      verified = passMatch && email === envCfg.email;
    } else if (this.claimedAdmin) {
      const candidateHex = crypto.scryptSync(passphrase, this.claimedAdmin.salt, 64).toString('hex');
      const a = Buffer.from(candidateHex, 'hex');
      const b = Buffer.from(this.claimedAdmin.hashHex, 'hex');
      const passMatch = a.length === b.length && crypto.timingSafeEqual(a, b);
      verified = passMatch && email === this.claimedAdmin.email;
    } else {
      return {
        ok: false,
        error: 'No admin passphrase configured yet. Complete first-run setup first.',
        status: 400,
      };
    }

    if (!verified) {
      const nextCount = record && record.resetAt > now ? record.count + 1 : 1;
      this.attempts.set(clientKey, { count: nextCount, resetAt: now + LOCKOUT_WINDOW_MS });
      return { ok: false, error: 'Invalid credentials', status: 401 };
    }

    this.attempts.delete(clientKey);
    const token = this.createSession(email);
    return { ok: true, token, email };
  }

  verifyBearerToken(authHeader: string | undefined): AdminSession | null {
    if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
    const token = authHeader.slice(7).trim();
    if (!token || this.revokedTokens.has(token)) return null;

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
      if (
        typeof parsed.email !== 'string' ||
        !parsed.email ||
        typeof parsed.exp !== 'number' ||
        parsed.exp < Date.now()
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
    if (!token) return;
    this.revokedTokens.add(token);
    if (this.revokedTokens.size > 1000) {
      const first = this.revokedTokens.values().next().value;
      if (first) this.revokedTokens.delete(first);
    }
  }

  private createSession(email: string): string {
    const payload: SignedTokenPayload = {
      email,
      exp: Date.now() + SESSION_TTL_MS,
      jti: crypto.randomBytes(12).toString('hex'),
    };
    const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sigB64 = crypto
      .createHmac('sha256', this.getSigningKey())
      .update(payloadB64)
      .digest('base64url');
    return `${payloadB64}.${sigB64}`;
  }
}

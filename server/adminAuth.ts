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

const SESSION_TTL_MS = 1000 * 60 * 60 * 4; // 4 hours
const MAX_FAILED_ATTEMPTS = 8;
const LOCKOUT_WINDOW_MS = 1000 * 60 * 15;

export class AdminAuthManager {
  private sessions = new Map<string, AdminSession>();
  private claimedAdmin: ClaimedAdminRecord | null = null;
  private attempts = new Map<string, { count: number; resetAt: number }>();

  private getEnvConfig(): { email: string; passphrase: string } | null {
    const passphrase = process.env.ADMIN_PASSPHRASE?.trim() ?? '';
    if (!passphrase) return null;
    const email = (process.env.ADMIN_EMAIL?.trim() || 'admin@civicpulse.local').toLowerCase();
    return { email, passphrase };
  }

  getStatus(): { configured: boolean; mode: 'env' | 'claimed' | 'unclaimed' } {
    if (this.getEnvConfig()) return { configured: true, mode: 'env' };
    if (this.claimedAdmin) return { configured: true, mode: 'claimed' };
    return { configured: false, mode: 'unclaimed' };
  }

  claimFirstRunAdmin(emailInput: string, passphraseInput: string): { ok: true; token: string; email: string } | { ok: false; error: string } {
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
      return { ok: false, error: 'Too many failed attempts. Please wait before retrying.', status: 429 };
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
    const session = this.sessions.get(token);
    if (!session) return null;
    if (session.expiresAt < Date.now()) {
      this.sessions.delete(token);
      return null;
    }
    return session;
  }

  revokeToken(authHeader: string | undefined): void {
    if (!authHeader || !authHeader.startsWith('Bearer ')) return;
    this.sessions.delete(authHeader.slice(7).trim());
  }

  private createSession(email: string): string {
    const token = crypto.randomBytes(32).toString('hex');
    this.sessions.set(token, { email, expiresAt: Date.now() + SESSION_TTL_MS });
    return token;
  }
}

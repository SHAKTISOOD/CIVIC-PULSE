// SECURITY: Centralized Express security middleware (headers, CORS/origin guard, rate limiting, prototype-pollution & error guards)
import type { ErrorRequestHandler, NextFunction, Request, RequestHandler, Response } from 'express';

const DANGEROUS_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const SENSITIVE_LOG_KEY_RE = /pass(word|phrase)?|token|secret|auth(orization)?|api[_-]?key|cookie/i;

/**
 * SECURITY: Strips ASCII control characters (including CR/LF/NUL) to prevent log/header injection.
 */
export function stripControlChars(value: string, maxLength = 240): string {
  return value.replace(/[\x00-\x1F\x7F]+/g, ' ').trim().slice(0, maxLength);
}

/**
 * SECURITY: Detects prototype-pollution keys (__proto__, constructor, prototype) in parsed JSON payloads.
 */
export function hasDangerousKeys(value: unknown, depth = 0): boolean {
  if (depth > 10 || !value || typeof value !== 'object') return false;
  if (Array.isArray(value)) {
    return value.some((item) => hasDangerousKeys(item, depth + 1));
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (DANGEROUS_OBJECT_KEYS.has(key)) return true;
    if (hasDangerousKeys(record[key], depth + 1)) return true;
  }
  return false;
}

/**
 * SECURITY: Express middleware rejecting payloads with prototype-pollution keys or non-object JSON roots.
 */
export const rejectDangerousBodyKeys: RequestHandler = (req, res, next) => {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body !== 'object' || Array.isArray(req.body)) {
      res.status(400).json({ ok: false, error: 'Request body must be a JSON object.' });
      return;
    }
    if (hasDangerousKeys(req.body)) {
      res.status(400).json({ ok: false, error: 'Request contains disallowed property keys.' });
      return;
    }
  }
  next();
};

/**
 * SECURITY: Parses ALLOWED_ORIGINS (comma-separated) plus APP_URL into a normalized origin allowlist.
 */
export function parseAllowedOrigins(
  allowedOriginsEnv = process.env.ALLOWED_ORIGINS,
  appUrlEnv = process.env.APP_URL
): Set<string> {
  const origins = new Set<string>();
  const rawCandidates = [
    ...(allowedOriginsEnv ? allowedOriginsEnv.split(',') : []),
    ...(appUrlEnv ? [appUrlEnv] : []),
  ];
  for (const raw of rawCandidates) {
    const trimmed = raw.trim();
    if (!trimmed || trimmed === 'MY_APP_URL') continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        origins.add(parsed.origin.toLowerCase());
      }
    } catch {
      // Ignore malformed origin entries
    }
  }
  return origins;
}

/**
 * SECURITY: Verifies whether a browser Origin header matches the server's own host or explicit allowlist.
 */
export function isOriginAllowed(
  originHeader: string,
  hostHeader: string | undefined,
  allowedOrigins: Set<string>,
  isProduction = process.env.NODE_ENV === 'production'
): boolean {
  let parsedOrigin: URL;
  try {
    parsedOrigin = new URL(originHeader);
  } catch {
    return false;
  }
  if (parsedOrigin.protocol !== 'http:' && parsedOrigin.protocol !== 'https:') {
    return false;
  }

  const normalizedOrigin = parsedOrigin.origin.toLowerCase();
  if (allowedOrigins.has(normalizedOrigin)) {
    return true;
  }

  // Allow exact same-origin requests matching Host / X-Forwarded-Host
  if (hostHeader) {
    const normalizedHost = hostHeader.split(',')[0].trim().toLowerCase();
    if (normalizedHost && parsedOrigin.host.toLowerCase() === normalizedHost) {
      return true;
    }
  }

  // Allow localhost development origins only outside production
  if (
    !isProduction &&
    (parsedOrigin.hostname === 'localhost' || parsedOrigin.hostname === '127.0.0.1')
  ) {
    return true;
  }

  return false;
}

/**
 * SECURITY: Restricts CORS to trusted origins (never wildcard with auth) and blocks cross-site state changes.
 */
export function createCorsAndOriginGuard(options?: {
  allowedOrigins?: Set<string>;
  isProduction?: boolean;
}): RequestHandler {
  const allowedOrigins = options?.allowedOrigins ?? parseAllowedOrigins();
  const isProduction = options?.isProduction ?? process.env.NODE_ENV === 'production';
  const mutatingMethods = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

  return (req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    res.setHeader('Vary', 'Origin');

    if (typeof origin === 'string' && origin.trim()) {
      const forwardedHost =
        typeof req.headers['x-forwarded-host'] === 'string'
          ? req.headers['x-forwarded-host']
          : req.headers.host;

      if (!isOriginAllowed(origin, forwardedHost, allowedOrigins, isProduction)) {
        if (req.method === 'OPTIONS' || mutatingMethods.has(req.method)) {
          res.status(403).json({ ok: false, error: 'Cross-origin request blocked.' });
          return;
        }
        next();
        return;
      }

      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Accept');
      res.setHeader('Access-Control-Max-Age', '600');

      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    } else if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    next();
  };
}

/**
 * SECURITY: Builds a tested Content-Security-Policy compatible with Leaflet, jsPDF, QRCodeJS, Google Fonts, and map tiles.
 */
export function buildCspHeader(): string {
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' https://unpkg.com https://cdnjs.cloudflare.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://unpkg.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob: https://*.tile.openstreetmap.org https://server.arcgisonline.com https://images.unsplash.com https://unpkg.com",
    "connect-src 'self' https://nominatim.openstreetmap.org https://*.tile.openstreetmap.org https://server.arcgisonline.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
}

/**
 * SECURITY: Adds OWASP-recommended security headers without breaking AI Studio iframe preview or third-party map tiles.
 */
export function createSecurityHeadersMiddleware(options?: {
  isProduction?: boolean;
}): RequestHandler {
  const isProduction = options?.isProduction ?? process.env.NODE_ENV === 'production';
  const appCsp = buildCspHeader();

  return (req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader(
      'Permissions-Policy',
      'camera=(self), microphone=(self), geolocation=(self), payment=(), usb=(), interest-cohort=()'
    );

    const forwardedProto = String(req.headers['x-forwarded-proto'] ?? '').toLowerCase();
    if (isProduction || req.secure || forwardedProto === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }

    if (req.path.startsWith('/api/')) {
      res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
      if (req.path.startsWith('/api/admin/')) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
        res.setHeader('Pragma', 'no-cache');
      }
    } else {
      res.setHeader('Content-Security-Policy', appCsp);
    }

    next();
  };
}

interface RateBucket {
  count: number;
  resetAt: number;
}

export interface RateLimitOptions {
  windowMs: number;
  max: number;
  keyPrefix: string;
  maxKeys?: number;
  message?: string;
}

/**
 * SECURITY: Memory-bounded sliding-window rate limiter for API & authentication endpoints.
 */
export function createRateLimiter(options: RateLimitOptions): RequestHandler {
  const buckets = new Map<string, RateBucket>();
  const maxKeys = options.maxKeys ?? 5000;
  const errorMsg =
    options.message ?? 'Too many requests from this network. Please slow down and try again shortly.';

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const rawIp = req.ip || req.socket?.remoteAddress || 'unknown';
    const key = `${options.keyPrefix}:${rawIp}`;

    // Evict expired entries when approaching map capacity to prevent memory exhaustion
    if (buckets.size >= maxKeys) {
      for (const [k, b] of buckets) {
        if (b.resetAt <= now) buckets.delete(k);
        if (buckets.size < maxKeys * 0.8) break;
      }
      if (buckets.size >= maxKeys) {
        const oldestKey = buckets.keys().next().value;
        if (oldestKey) buckets.delete(oldestKey);
      }
    }

    const existing = buckets.get(key);
    let bucket: RateBucket;
    if (!existing || existing.resetAt <= now) {
      bucket = { count: 1, resetAt: now + options.windowMs };
      buckets.set(key, bucket);
    } else {
      existing.count += 1;
      bucket = existing;
    }

    const remaining = Math.max(0, options.max - bucket.count);
    res.setHeader('X-RateLimit-Limit', String(options.max));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(bucket.resetAt / 1000)));

    if (bucket.count > options.max) {
      const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({ ok: false, error: errorMsg });
      return;
    }

    next();
  };
}

/**
 * SECURITY: Redacts sensitive fields (tokens, passwords, secrets, API keys) before writing server logs.
 */
export function redactSensitiveData(
  data: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (SENSITIVE_LOG_KEY_RE.test(key)) {
      out[key] = '[REDACTED]';
    } else if (typeof value === 'string') {
      out[key] = stripControlChars(value, 200);
    } else {
      out[key] = value;
    }
  }
  return out;
}

/**
 * SECURITY: Safe structured server logger that never prints secrets or raw stack traces to clients.
 */
export function safeServerLog(
  level: 'info' | 'warn' | 'error',
  event: string,
  meta?: Record<string, unknown>
): void {
  const payload = {
    ts: new Date().toISOString(),
    level,
    event: stripControlChars(event, 120),
    ...(meta ? redactSensitiveData(meta) : {}),
  };
  const line = JSON.stringify(payload);
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

/**
 * SECURITY: Global Express JSON error handler hiding internal stack traces and malformed-JSON internals.
 */
export const jsonErrorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  const status =
    typeof err === 'object' && err !== null && 'status' in err
      ? Number((err as { status?: number }).status)
      : typeof err === 'object' && err !== null && 'statusCode' in err
        ? Number((err as { statusCode?: number }).statusCode)
        : 500;

  if (status === 413 || (err && (err as { type?: string }).type === 'entity.too.large')) {
    res.status(413).json({ ok: false, error: 'Request payload exceeds size limit.' });
    return;
  }

  if (status === 400 || err instanceof SyntaxError) {
    res.status(400).json({ ok: false, error: 'Malformed JSON request payload.' });
    return;
  }

  safeServerLog('error', 'unhandled_api_error', {
    status: Number.isFinite(status) ? status : 500,
    reason: err instanceof Error ? err.name : 'unknown',
  });
  res.status(500).json({ ok: false, error: 'An internal server error occurred.' });
};

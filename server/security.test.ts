import test from 'node:test';
import assert from 'node:assert/strict';
import type { NextFunction, Request, Response } from 'express';
import {
  createCorsAndOriginGuard,
  createRateLimiter,
  hasDangerousKeys,
  isOriginAllowed,
  parseAllowedOrigins,
  redactSensitiveData,
  stripControlChars,
} from './security.ts';

function createMockRes() {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let body: unknown = null;
  let ended = false;
  const res = {
    setHeader(name: string, val: string) {
      headers[name.toLowerCase()] = String(val);
    },
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(payload: unknown) {
      body = payload;
      ended = true;
      return res;
    },
    end() {
      ended = true;
      return res;
    },
  } as unknown as Response;

  return {
    res,
    getHeaders: () => headers,
    getStatus: () => statusCode,
    getBody: () => body,
    isEnded: () => ended,
  };
}

test('stripControlChars removes CRLF and NUL characters to prevent log injection', () => {
  const raw = 'EXPORTED_CSV\r\n[2026] fake@admin -> FORGED\x00';
  const cleaned = stripControlChars(raw, 120);
  assert.equal(cleaned.includes('\r'), false);
  assert.equal(cleaned.includes('\n'), false);
  assert.equal(cleaned.includes('\x00'), false);
  assert.match(cleaned, /^EXPORTED_CSV/);
});

test('hasDangerousKeys detects nested prototype pollution keys', () => {
  assert.equal(hasDangerousKeys({ ticket: { id: 'CP-1' } }), false);
  assert.equal(hasDangerousKeys(JSON.parse('{"__proto__":{"isAdmin":true}}')), true);
  assert.equal(hasDangerousKeys({ nested: { constructor: { prototype: {} } } }), true);
});

test('isOriginAllowed permits same-origin and allowlisted origins while rejecting untrusted origins', () => {
  const allowlist = parseAllowedOrigins('https://civicpulse.app, https://admin.civicpulse.app');
  assert.equal(isOriginAllowed('https://civicpulse.app', 'other.host', allowlist, true), true);
  assert.equal(isOriginAllowed('https://myapp.vercel.app', 'myapp.vercel.app', allowlist, true), true);
  assert.equal(isOriginAllowed('https://evil.example', 'myapp.vercel.app', allowlist, true), false);
  assert.equal(isOriginAllowed('javascript:alert(1)', 'myapp.vercel.app', allowlist, true), false);
  assert.equal(isOriginAllowed('http://localhost:3000', '127.0.0.1:3000', allowlist, false), true);
  assert.equal(isOriginAllowed('http://localhost:3000', 'myapp.vercel.app', allowlist, true), false);
});

test('createCorsAndOriginGuard blocks cross-origin POST requests from untrusted domains with 403', () => {
  const guard = createCorsAndOriginGuard({
    allowedOrigins: parseAllowedOrigins('https://civicpulse.app'),
    isProduction: true,
  });

  const mock = createMockRes();
  let nextCalled = false;
  const req = {
    method: 'POST',
    headers: {
      origin: 'https://evil-attacker.example',
      host: 'civicpulse.app',
    },
  } as unknown as Request;

  guard(req, mock.res, (() => {
    nextCalled = true;
  }) as NextFunction);

  assert.equal(nextCalled, false);
  assert.equal(mock.getStatus(), 403);
  assert.deepEqual(mock.getBody(), { ok: false, error: 'Cross-origin request blocked.' });
});

test('createRateLimiter throttles requests past max threshold with 429 and Retry-After', () => {
  const limiter = createRateLimiter({
    windowMs: 60_000,
    max: 2,
    keyPrefix: 'test-login',
  });

  const makeReq = () =>
    ({
      ip: '203.0.113.10',
      socket: { remoteAddress: '203.0.113.10' },
    }) as unknown as Request;

  for (let i = 0; i < 2; i++) {
    const m = createMockRes();
    let passed = false;
    limiter(makeReq(), m.res, (() => {
      passed = true;
    }) as NextFunction);
    assert.equal(passed, true);
  }

  const blocked = createMockRes();
  let blockedPassed = false;
  limiter(makeReq(), blocked.res, (() => {
    blockedPassed = true;
  }) as NextFunction);

  assert.equal(blockedPassed, false);
  assert.equal(blocked.getStatus(), 429);
  assert.ok(blocked.getHeaders()['retry-after']);
});

test('redactSensitiveData masks secrets, passwords, and tokens', () => {
  const redacted = redactSensitiveData({
    event: 'login',
    password: 'MySecretPassword',
    authorization: 'Bearer abc.def',
    apiKey: 'AIzaTestKey',
    email: 'admin@city.gov',
  });

  assert.equal(redacted.password, '[REDACTED]');
  assert.equal(redacted.authorization, '[REDACTED]');
  assert.equal(redacted.apiKey, '[REDACTED]');
  assert.equal(redacted.email, 'admin@city.gov');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSdkParts,
  isVertexExpressKey,
  normalizeTriageResult,
  resolveGeminiApiKey,
} from './gemini.ts';
import { TicketStore } from './store.ts';
import { AdminAuthManager } from './adminAuth.ts';

test('buildSdkParts converts snake_case inline_data to SDK inlineData and filters bad MIME types', () => {
  const parts = buildSdkParts({
    parts: [
      { text: 'Analyze pothole' },
      { inline_data: { mime_type: 'image/jpeg', data: 'abc123' } },
      { inline_data: { mime_type: 'image/svg+xml', data: 'should_ignore' } },
    ],
    city: 'Delhi',
    ward: 'Ward 4',
    lat: 28.61,
    lng: 77.21,
  });

  assert.equal(parts.length, 2);
  assert.deepEqual(parts[0], { text: 'Analyze pothole' });
  assert.deepEqual(parts[1], { inlineData: { mimeType: 'image/jpeg', data: 'abc123' } });
});

test('normalizeTriageResult clamps severity, confidence, and validates category/tier', () => {
  const res = normalizeTriageResult({
    is_valid_civic_issue: true,
    category: 'electrical',
    sub_category: 'Sparking Feeder',
    severity: 140,
    confidence: -5,
    estimated_cost_inr: 25000,
    affected_people_estimate: 500,
    safety_risks: ['Electrocution risk'],
    resources: ['Lineman crew'],
    linked_hazards: ['Tilted pole'],
  });

  assert.equal(res.category, 'Electrical');
  assert.equal(res.severity, 100);
  assert.equal(res.tier, 'CRITICAL');
  assert.equal(res.confidence, 1);
  assert.equal(res.estimated_cost_inr, 25000);
});

test('TicketStore validates IDs and coordinates and sorts newest first', () => {
  const store = new TicketStore();
  assert.equal(store.upsert({ id: '../bad', lat: 28, lng: 77 }), null);
  assert.equal(store.upsert({ id: 'CP-1', lat: 200, lng: 77 }), null);

  const t1 = store.upsert({
    id: 'CP-1',
    cat: 'Road',
    sub: 'Pothole',
    ward: 'Sector 1',
    city: 'City A',
    sev: 88,
    lat: 28.61,
    lng: 77.21,
    createdAt: 1000,
  });
  const t2 = store.upsert({
    id: 'CP-2',
    cat: 'Drainage',
    sub: 'Flooding',
    ward: 'Sector 2',
    city: 'City A',
    sev: 75,
    lat: 28.62,
    lng: 77.22,
    createdAt: 2000,
  });

  assert.ok(t1 && t2);
  const list = store.list();
  assert.equal(list.length, 2);
  assert.equal(list[0].id, 'CP-2');
});

test('AdminAuthManager supports first-run claim, scrypt login, Bearer verification, and logout', () => {
  const prevPass = process.env.ADMIN_PASSPHRASE;
  delete process.env.ADMIN_PASSPHRASE;
  try {
    const auth = new AdminAuthManager();
    assert.equal(auth.getStatus().mode, 'unclaimed');

    const badClaim = auth.claimFirstRunAdmin('admin@city.gov', 'short');
    assert.equal(badClaim.ok, false);

    const claim = auth.claimFirstRunAdmin('admin@city.gov', 'SecurePassphrase123!');
    assert.equal(claim.ok, true);
    if (!claim.ok) return;

    assert.equal(auth.getStatus().mode, 'claimed');
    assert.equal(auth.verifyBearerToken(`Bearer ${claim.token}`)?.email, 'admin@city.gov');

    const wrongLogin = auth.login('admin@city.gov', 'WrongPassphrase');
    assert.equal(wrongLogin.ok, false);

    const goodLogin = auth.login('admin@city.gov', 'SecurePassphrase123!');
    assert.equal(goodLogin.ok, true);

    auth.revokeToken(`Bearer ${claim.token}`);
    assert.equal(auth.verifyBearerToken(`Bearer ${claim.token}`), null);
  } finally {
    if (prevPass !== undefined) process.env.ADMIN_PASSPHRASE = prevPass;
  }
});

test('AdminAuthManager verifies env-signed stateless Bearer tokens across separate serverless instances', () => {
  const prevEmail = process.env.ADMIN_EMAIL;
  const prevPass = process.env.ADMIN_PASSPHRASE;
  process.env.ADMIN_EMAIL = 'commander@civicpulse.gov';
  process.env.ADMIN_PASSPHRASE = 'VercelStatelessPass2026!';
  try {
    const instanceA = new AdminAuthManager();
    const instanceB = new AdminAuthManager();

    assert.equal(instanceA.getStatus().mode, 'env');
    const login = instanceA.login('commander@civicpulse.gov', 'VercelStatelessPass2026!');
    assert.equal(login.ok, true);
    if (!login.ok) return;

    // Verify token issued by instanceA on a brand-new cold-start instanceB
    const verified = instanceB.verifyBearerToken(`Bearer ${login.token}`);
    assert.equal(verified?.email, 'commander@civicpulse.gov');

    // Tampered token must be rejected
    assert.equal(instanceB.verifyBearerToken(`Bearer ${login.token}x`), null);
  } finally {
    if (prevEmail === undefined) delete process.env.ADMIN_EMAIL;
    else process.env.ADMIN_EMAIL = prevEmail;
    if (prevPass === undefined) delete process.env.ADMIN_PASSPHRASE;
    else process.env.ADMIN_PASSPHRASE = prevPass;
  }
});

test('resolveGeminiApiKey handles aliases, strips quotes, and detects AQ. Vertex Express keys', () => {
  const keys = [
    'GEMINI_API_KEY',
    'GOOGLE_API_KEY',
    'GOOGLE_GEMINI_API_KEY',
    'GOOGLE_AI_API_KEY',
    'GEMINI_API',
    'API_KEY',
    'VITE_GEMINI_API_KEY',
  ] as const;
  const saved: Record<string, string | undefined> = {};
  for (const k of keys) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
  try {
    assert.equal(resolveGeminiApiKey(), '');

    process.env.GEMINI_API_KEY = 'MY_GEMINI_API_KEY';
    assert.equal(resolveGeminiApiKey(), '');

    process.env.GEMINI_API = ' "AQ.testExpressKey123" ';
    const resolved = resolveGeminiApiKey();
    assert.equal(resolved, 'AQ.testExpressKey123');
    assert.equal(isVertexExpressKey(resolved), true);
    assert.equal(isVertexExpressKey('AIzaSyFakeKey'), false);
  } finally {
    for (const k of keys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
});


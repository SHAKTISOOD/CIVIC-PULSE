import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_NEON_DATA_API_URL,
  NeonDataApiStore,
  PersistentTicketRepository,
  validateNeonDataApiUrl,
  ticketToDbRow,
  dbRowToTicket,
} from './neonStore';
import { TicketStore, type StoredTicket } from './store';

const SAMPLE_TICKET: StoredTicket = {
  id: 'CP-2026-9901',
  city: 'New Delhi, Delhi',
  cat: 'Electrical',
  sub: 'Exposed Live Overhead Wires',
  ward: 'Connaught Place',
  sev: 96,
  conf: 94,
  dept: 'NDMC Electrical Department',
  st: 'Dispatched',
  upvotes: 3,
  affected: 450,
  cost: 42000,
  slaHours: 12,
  createdAt: 1765200000000,
  lat: 28.6315,
  lng: 77.2167,
  officer: 'Er. A. Singh (SDO)',
  rating: 0,
  notes: 'Sparks visible near school gate after rain',
  grievanceLetter: 'To NDMC Electrical Dept: Urgent repair needed.',
  photoData: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA==',
};

test('validateNeonDataApiUrl accepts valid Neon HTTPS PostgREST URLs and rejects unsafe hosts', () => {
  assert.equal(
    validateNeonDataApiUrl(DEFAULT_NEON_DATA_API_URL),
    DEFAULT_NEON_DATA_API_URL
  );
  assert.equal(
    validateNeonDataApiUrl(
      'https://ep-test-123.apirest.us-east-2.aws.neon.build/mydb/rest/v1/'
    ),
    'https://ep-test-123.apirest.us-east-2.aws.neon.build/mydb/rest/v1'
  );

  // Reject non-HTTPS, non-Neon, loopback, private IPs, credentials, and bad paths
  assert.equal(
    validateNeonDataApiUrl(
      'http://ep-muddy-tooth-bjusjpi0.apirest.c-3.eu-west-2.aws.neon.tech/CIVIC%20PULSE/rest/v1'
    ),
    null
  );
  assert.equal(validateNeonDataApiUrl('https://127.0.0.1/rest/v1'), null);
  assert.equal(validateNeonDataApiUrl('https://169.254.169.254/latest/meta-data/rest/v1'), null);
  assert.equal(validateNeonDataApiUrl('https://evil.example.com/rest/v1'), null);
  assert.equal(
    validateNeonDataApiUrl('https://user:pass@ep-x.apirest.eu-west-2.aws.neon.tech/db/rest/v1'),
    null
  );
  assert.equal(
    validateNeonDataApiUrl('https://ep-x.apirest.eu-west-2.aws.neon.tech/db/not-rest'),
    null
  );
});

test('ticketToDbRow and dbRowToTicket round-trip accurately', () => {
  const validator = new TicketStore();
  const row = ticketToDbRow(SAMPLE_TICKET);
  assert.equal(row.sla_hours, 12);
  assert.equal(row.created_at, 1765200000000);

  const parsed = dbRowToTicket(row, validator);
  assert.ok(parsed);
  assert.deepEqual(parsed, SAMPLE_TICKET);
});

test('NeonDataApiStore sends PostgREST Bearer requests for list and upsert', async () => {
  const calls: Array<{ url: string; method: string; headers: Record<string, string>; body?: string }> = [];

  const mockFetch = async (input: string | URL, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({ url, method, headers, body: typeof init?.body === 'string' ? init.body : undefined });

    if (method === 'POST') {
      return new Response(JSON.stringify([ticketToDbRow(SAMPLE_TICKET)]), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify([ticketToDbRow(SAMPLE_TICKET)]), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const store = new NeonDataApiStore(DEFAULT_NEON_DATA_API_URL, 'test-jwt-token', mockFetch);

  const saved = await store.upsert(SAMPLE_TICKET);
  assert.equal(saved.id, SAMPLE_TICKET.id);
  assert.equal(calls[0].method, 'POST');
  assert.ok(calls[0].url.endsWith('/rest/v1/civic_tickets?on_conflict=id'));
  assert.equal(calls[0].headers.Authorization, 'Bearer test-jwt-token');
  assert.match(calls[0].headers.Prefer, /resolution=merge-duplicates/);

  const list = await store.list(25);
  assert.equal(list.length, 1);
  assert.equal(list[0].id, SAMPLE_TICKET.id);
  assert.equal(calls[1].method, 'GET');
  assert.ok(calls[1].url.endsWith('/rest/v1/civic_tickets?select=*&order=created_at.desc&limit=25'));
  assert.equal(calls[1].headers.Authorization, 'Bearer test-jwt-token');
});

test('PersistentTicketRepository uses Neon Data API when token is set and falls back to memory without credentials', async () => {
  // Without credentials -> memory fallback
  const memRepo = new PersistentTicketRepository({
    neonDatabaseUrl: '',
    neonDataApiUrl: DEFAULT_NEON_DATA_API_URL,
    neonDataApiToken: '',
  });
  assert.equal(memRepo.getMode(), 'memory');
  const savedMem = await memRepo.upsert(SAMPLE_TICKET);
  assert.ok(savedMem);
  assert.equal(savedMem.mode, 'memory');
  const listedMem = await memRepo.list(10);
  assert.equal(listedMem.tickets.length, 1);

  const health = await memRepo.getHealth();
  assert.equal(health.neonEndpointConfigured, true);
  assert.equal(health.neonCredentialsConfigured, false);

  // With Neon Data API token -> neon-data-api
  const neonRepo = new PersistentTicketRepository({
    neonDatabaseUrl: '',
    neonDataApiUrl: DEFAULT_NEON_DATA_API_URL,
    neonDataApiToken: 'mock-jwt',
    fetchImpl: async () =>
      new Response(JSON.stringify([ticketToDbRow(SAMPLE_TICKET)]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
  });
  assert.equal(neonRepo.getMode(), 'neon-data-api');
  const savedNeon = await neonRepo.upsert(SAMPLE_TICKET);
  assert.ok(savedNeon);
  assert.equal(savedNeon.mode, 'neon-data-api');
  const listedNeon = await neonRepo.list(10);
  assert.equal(listedNeon.mode, 'neon-data-api');
  assert.equal(listedNeon.tickets[0].id, SAMPLE_TICKET.id);
});

test('PersistentTicketRepository validates and stores officers, departments, and audit logs', async () => {
  const repo = new PersistentTicketRepository({
    neonDatabaseUrl: '',
    neonDataApiToken: '',
  });

  const officer = await repo.addOfficer('je.pwd@city.gov.in', 'Road');
  assert.ok(officer);
  assert.equal(officer.email, 'je.pwd@city.gov.in');
  assert.equal((await repo.listOfficers()).length, 1);

  assert.equal(await repo.addOfficer('bad-email', 'Road'), null);

  const dept = await repo.saveDepartment('Road', 'City PWD', '1800-111-222');
  assert.ok(dept);
  assert.equal(dept.name, 'City PWD');
  assert.equal((await repo.listDepartments()).length, 1);

  const auditEntry = await repo.addAuditLog('admin@civic.gov', 'ESCALATED_SLA CP-2026-9901');
  assert.match(auditEntry, /ESCALATED_SLA CP-2026-9901/);
  assert.equal((await repo.listAuditLogs(10)).length, 1);

  await repo.revokeOfficer('je.pwd@city.gov.in');
  assert.equal((await repo.listOfficers()).length, 0);

  // Verify unsafe photoData schemes (SVG, javascript:) are stripped on ticket upsert
  const sanitized = await repo.upsert({
    ...SAMPLE_TICKET,
    id: 'CP-2026-PHOTO1',
    photoData: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
  });
  assert.ok(sanitized);
  assert.equal(sanitized.ticket.photoData, '');
});

test('PersistentTicketRepository propagates database write errors instead of silently faking success', async () => {
  const failingNeonRepo = new PersistentTicketRepository({
    neonDatabaseUrl: '',
    neonDataApiUrl: DEFAULT_NEON_DATA_API_URL,
    neonDataApiToken: 'mock-jwt',
    fetchImpl: async () => new Response('Service Unavailable', { status: 503 }),
  });

  await assert.rejects(
    () => failingNeonRepo.upsert(SAMPLE_TICKET),
    /Neon Data API write failed/
  );
});

test('TicketStore rejects null or empty-string coordinates instead of saving Null Island (0,0)', () => {
  const store = new TicketStore();
  assert.equal(store.validateAndNormalize({ ...SAMPLE_TICKET, lat: null, lng: '' }), null);
  assert.equal(store.validateAndNormalize({ ...SAMPLE_TICKET, lat: undefined, lng: 77.2 }), null);
  assert.ok(store.validateAndNormalize({ ...SAMPLE_TICKET, lat: 0, lng: 0 }));
});


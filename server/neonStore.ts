import { Pool } from 'pg';
import { TicketStore, type StoredTicket } from './store.ts';
// SECURITY: Strip CRLF and control characters from audit log and directory fields
import { stripControlChars } from './security.ts';

export const DEFAULT_NEON_DATA_API_URL =
  'https://ep-muddy-tooth-bjusjpi0.apirest.c-3.eu-west-2.aws.neon.tech/CIVIC%20PULSE/rest/v1';

export type StorageBackendMode = 'neon-postgres' | 'neon-data-api' | 'memory';
export type HazardCategoryKey = 'Road' | 'Electrical' | 'Drainage' | 'Sanitation';

export interface StoredOfficer {
  email: string;
  role: string;
  dept: HazardCategoryKey;
}

export interface StoredDepartment {
  catKey: HazardCategoryKey;
  name: string;
  email: string;
  phone: string;
  helpline: string;
}

export interface NeonTicketRow {
  id: string;
  city: string;
  cat: string;
  sub: string;
  ward: string;
  sev: number;
  conf: number;
  dept: string;
  st: string;
  upvotes: number;
  affected: number;
  cost: number;
  sla_hours: number;
  created_at: number | string;
  lat: number;
  lng: number;
  officer: string;
  rating: number;
  notes: string;
  grievance_letter: string;
  photo_data: string;
}

export interface RepositoryHealth {
  mode: StorageBackendMode;
  storage: string;
  neonEndpointConfigured: boolean;
  neonCredentialsConfigured: boolean;
  count: number;
}

const VALID_CATEGORIES = new Set<HazardCategoryKey>([
  'Road',
  'Electrical',
  'Drainage',
  'Sanitation',
]);

const ALLOWED_NEON_HOST_SUFFIXES = ['.neon.tech', '.neon.build'];
const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^\[?::1\]?$/,
];

const SCHEMA_BOOTSTRAP_SQL = `
CREATE TABLE IF NOT EXISTS public.civic_tickets (
  id TEXT PRIMARY KEY,
  city TEXT NOT NULL,
  cat TEXT NOT NULL,
  sub TEXT NOT NULL,
  ward TEXT NOT NULL,
  sev INTEGER NOT NULL,
  conf INTEGER NOT NULL,
  dept TEXT NOT NULL,
  st TEXT NOT NULL,
  upvotes INTEGER NOT NULL DEFAULT 1,
  affected INTEGER NOT NULL DEFAULT 100,
  cost INTEGER NOT NULL DEFAULT 10000,
  sla_hours INTEGER NOT NULL DEFAULT 48,
  created_at BIGINT NOT NULL,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  officer TEXT NOT NULL,
  rating INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  grievance_letter TEXT NOT NULL DEFAULT '',
  photo_data TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.civic_tickets ADD COLUMN IF NOT EXISTS notes TEXT NOT NULL DEFAULT '';
ALTER TABLE public.civic_tickets ADD COLUMN IF NOT EXISTS grievance_letter TEXT NOT NULL DEFAULT '';
ALTER TABLE public.civic_tickets ADD COLUMN IF NOT EXISTS photo_data TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_civic_tickets_created_at
  ON public.civic_tickets (created_at DESC);

CREATE TABLE IF NOT EXISTS public.municipal_officers (
  email TEXT PRIMARY KEY,
  role TEXT NOT NULL DEFAULT 'officer',
  dept TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.municipal_departments (
  cat_key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  helpline TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id BIGSERIAL PRIMARY KEY,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
`;

export function validateNeonDataApiUrl(rawUrl: string | undefined): string | null {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;

  const host = parsed.hostname.toLowerCase();
  if (PRIVATE_HOST_PATTERNS.some((re) => re.test(host))) return null;
  if (!ALLOWED_NEON_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    return null;
  }

  const normalizedPath = parsed.pathname.replace(/\/+$/, '');
  if (!normalizedPath.endsWith('/rest/v1')) return null;

  return `${parsed.origin}${normalizedPath}`;
}

export function ticketToDbRow(ticket: StoredTicket): NeonTicketRow {
  return {
    id: ticket.id,
    city: ticket.city,
    cat: ticket.cat,
    sub: ticket.sub,
    ward: ticket.ward,
    sev: ticket.sev,
    conf: ticket.conf,
    dept: ticket.dept,
    st: ticket.st,
    upvotes: ticket.upvotes,
    affected: ticket.affected,
    cost: ticket.cost,
    sla_hours: ticket.slaHours,
    created_at: ticket.createdAt,
    lat: ticket.lat,
    lng: ticket.lng,
    officer: ticket.officer,
    rating: ticket.rating,
    notes: ticket.notes ?? '',
    grievance_letter: ticket.grievanceLetter ?? '',
    photo_data: ticket.photoData ?? '',
  };
}

export function dbRowToTicket(
  row: unknown,
  validator: TicketStore
): StoredTicket | null {
  if (!row || typeof row !== 'object') return null;
  const r = row as Record<string, unknown>;
  return validator.validateAndNormalize({
    id: r.id,
    city: r.city,
    cat: r.cat,
    sub: r.sub,
    ward: r.ward,
    sev: r.sev,
    conf: r.conf,
    dept: r.dept,
    st: r.st,
    upvotes: r.upvotes,
    affected: r.affected,
    cost: r.cost,
    slaHours: r.sla_hours ?? r.slaHours,
    createdAt: Number(r.created_at ?? r.createdAt),
    lat: r.lat,
    lng: r.lng,
    officer: r.officer,
    rating: r.rating,
    notes: r.notes ?? '',
    grievanceLetter: r.grievance_letter ?? r.grievanceLetter ?? '',
    photoData: r.photo_data ?? r.photoData ?? '',
  });
}

type FetchLike = (
  input: string | URL,
  init?: RequestInit
) => Promise<Response>;

export class NeonDataApiStore {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly fetchImpl: FetchLike;
  private readonly validator: TicketStore;

  constructor(
    baseUrl: string,
    token: string,
    fetchImpl: FetchLike = fetch,
    validator = new TicketStore()
  ) {
    const validated = validateNeonDataApiUrl(baseUrl);
    if (!validated) {
      throw new Error('Invalid Neon Data API URL configuration.');
    }
    this.baseUrl = validated;
    this.token = token.trim();
    this.fetchImpl = fetchImpl;
    this.validator = validator;
  }

  private buildHeaders(extra?: Record<string, string>): Record<string, string> {
    return {
      Authorization: `Bearer ${this.token}`,
      Accept: 'application/json',
      ...extra,
    };
  }

  async list(limit = 500): Promise<StoredTicket[]> {
    const safeLimit = Math.min(500, Math.max(1, Math.round(limit)));
    const url = `${this.baseUrl}/civic_tickets?select=*&order=created_at.desc&limit=${safeLimit}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await this.fetchImpl(url, {
        method: 'GET',
        headers: this.buildHeaders(),
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`Neon Data API read failed (HTTP ${res.status}).`);
      }
      const rows = (await res.json()) as unknown;
      if (!Array.isArray(rows)) return [];
      const tickets: StoredTicket[] = [];
      for (const row of rows) {
        const parsed = dbRowToTicket(row, this.validator);
        if (parsed) tickets.push(parsed);
      }
      return tickets;
    } finally {
      clearTimeout(timer);
    }
  }

  async upsert(ticket: StoredTicket): Promise<StoredTicket> {
    const url = `${this.baseUrl}/civic_tickets?on_conflict=id`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await this.fetchImpl(url, {
        method: 'POST',
        headers: this.buildHeaders({
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates,return=representation',
        }),
        body: JSON.stringify(ticketToDbRow(ticket)),
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`Neon Data API write failed (HTTP ${res.status}).`);
      }
      const body = (await res.json().catch(() => null)) as unknown;
      const firstRow = Array.isArray(body) ? body[0] : body;
      return dbRowToTicket(firstRow, this.validator) ?? ticket;
    } finally {
      clearTimeout(timer);
    }
  }
}

export class NeonPostgresStore {
  private readonly pool: Pool;
  private readonly validator: TicketStore;
  private schemaInitPromise: Promise<void> | null = null;

  constructor(connectionString: string, validator = new TicketStore()) {
    this.validator = validator;
    this.pool = new Pool({
      connectionString,
      max: 8,
      connectionTimeoutMillis: 10000,
      ssl: { rejectUnauthorized: true },
    });
    this.pool.on('error', (err) => {
      console.error('Neon PostgreSQL idle client error:', err.message);
    });
  }

  private async ensureSchema(): Promise<void> {
    if (!this.schemaInitPromise) {
      this.schemaInitPromise = this.pool
        .query(SCHEMA_BOOTSTRAP_SQL)
        .then(() => undefined)
        .catch((err) => {
          this.schemaInitPromise = null;
          throw err;
        });
    }
    return this.schemaInitPromise;
  }

  async list(limit = 500): Promise<StoredTicket[]> {
    await this.ensureSchema();
    const safeLimit = Math.min(500, Math.max(1, Math.round(limit)));
    const result = await this.pool.query(
      `SELECT id, city, cat, sub, ward, sev, conf, dept, st, upvotes, affected, cost,
              sla_hours, created_at, lat, lng, officer, rating, notes, grievance_letter, photo_data
       FROM public.civic_tickets
       ORDER BY created_at DESC
       LIMIT $1`,
      [safeLimit]
    );
    const tickets: StoredTicket[] = [];
    for (const row of result.rows) {
      const parsed = dbRowToTicket(row, this.validator);
      if (parsed) tickets.push(parsed);
    }
    return tickets;
  }

  async upsert(ticket: StoredTicket): Promise<StoredTicket> {
    await this.ensureSchema();
    const row = ticketToDbRow(ticket);
    const result = await this.pool.query(
      `INSERT INTO public.civic_tickets (
         id, city, cat, sub, ward, sev, conf, dept, st,
         upvotes, affected, cost, sla_hours, created_at,
         lat, lng, officer, rating, notes, grievance_letter, photo_data, updated_at
       ) VALUES (
         $1, $2, $3, $4, $5, $6, $7, $8, $9,
         $10, $11, $12, $13, $14,
         $15, $16, $17, $18, $19, $20, $21, NOW()
       )
       ON CONFLICT (id) DO UPDATE SET
         city = EXCLUDED.city,
         cat = EXCLUDED.cat,
         sub = EXCLUDED.sub,
         ward = EXCLUDED.ward,
         sev = EXCLUDED.sev,
         conf = EXCLUDED.conf,
         dept = EXCLUDED.dept,
         st = EXCLUDED.st,
         upvotes = EXCLUDED.upvotes,
         affected = EXCLUDED.affected,
         cost = EXCLUDED.cost,
         sla_hours = EXCLUDED.sla_hours,
         created_at = EXCLUDED.created_at,
         lat = EXCLUDED.lat,
         lng = EXCLUDED.lng,
         officer = EXCLUDED.officer,
         rating = EXCLUDED.rating,
         notes = CASE WHEN EXCLUDED.notes <> '' THEN EXCLUDED.notes ELSE public.civic_tickets.notes END,
         grievance_letter = CASE WHEN EXCLUDED.grievance_letter <> '' THEN EXCLUDED.grievance_letter ELSE public.civic_tickets.grievance_letter END,
         photo_data = CASE WHEN EXCLUDED.photo_data <> '' THEN EXCLUDED.photo_data ELSE public.civic_tickets.photo_data END,
         updated_at = NOW()
       RETURNING id, city, cat, sub, ward, sev, conf, dept, st, upvotes, affected, cost,
                 sla_hours, created_at, lat, lng, officer, rating, notes, grievance_letter, photo_data`,
      [
        row.id,
        row.city,
        row.cat,
        row.sub,
        row.ward,
        row.sev,
        row.conf,
        row.dept,
        row.st,
        row.upvotes,
        row.affected,
        row.cost,
        row.sla_hours,
        row.created_at,
        row.lat,
        row.lng,
        row.officer,
        row.rating,
        row.notes,
        row.grievance_letter,
        row.photo_data,
      ]
    );
    return dbRowToTicket(result.rows[0], this.validator) ?? ticket;
  }

  async listOfficers(): Promise<StoredOfficer[]> {
    await this.ensureSchema();
    const res = await this.pool.query(
      `SELECT email, role, dept FROM public.municipal_officers ORDER BY created_at ASC`
    );
    return res.rows.map((r: Record<string, unknown>) => ({
      email: String(r.email ?? ''),
      role: String(r.role ?? 'officer'),
      dept: (VALID_CATEGORIES.has(String(r.dept) as HazardCategoryKey)
        ? String(r.dept)
        : 'Road') as HazardCategoryKey,
    }));
  }

  async upsertOfficer(email: string, dept: HazardCategoryKey): Promise<StoredOfficer> {
    await this.ensureSchema();
    const res = await this.pool.query(
      `INSERT INTO public.municipal_officers (email, role, dept)
       VALUES ($1, 'officer', $2)
       ON CONFLICT (email) DO UPDATE SET dept = EXCLUDED.dept
       RETURNING email, role, dept`,
      [email, dept]
    );
    const r = res.rows[0] as Record<string, unknown>;
    return {
      email: String(r.email),
      role: String(r.role),
      dept: String(r.dept) as HazardCategoryKey,
    };
  }

  async deleteOfficer(email: string): Promise<void> {
    await this.ensureSchema();
    await this.pool.query(`DELETE FROM public.municipal_officers WHERE email = $1`, [email]);
  }

  async listDepartments(): Promise<StoredDepartment[]> {
    await this.ensureSchema();
    const res = await this.pool.query(
      `SELECT cat_key, name, email, phone, helpline FROM public.municipal_departments`
    );
    const out: StoredDepartment[] = [];
    for (const r of res.rows as Array<Record<string, unknown>>) {
      const catKey = String(r.cat_key) as HazardCategoryKey;
      if (!VALID_CATEGORIES.has(catKey)) continue;
      out.push({
        catKey,
        name: String(r.name ?? ''),
        email: String(r.email ?? ''),
        phone: String(r.phone ?? ''),
        helpline: String(r.helpline ?? ''),
      });
    }
    return out;
  }

  async upsertDepartment(dept: StoredDepartment): Promise<StoredDepartment> {
    await this.ensureSchema();
    const res = await this.pool.query(
      `INSERT INTO public.municipal_departments (cat_key, name, email, phone, helpline, updated_at)
       VALUES ($1, $2, $3, $4, $5, NOW())
       ON CONFLICT (cat_key) DO UPDATE SET
         name = EXCLUDED.name,
         helpline = EXCLUDED.helpline,
         email = CASE WHEN EXCLUDED.email <> '' THEN EXCLUDED.email ELSE public.municipal_departments.email END,
         phone = CASE WHEN EXCLUDED.phone <> '' THEN EXCLUDED.phone ELSE public.municipal_departments.phone END,
         updated_at = NOW()
       RETURNING cat_key, name, email, phone, helpline`,
      [dept.catKey, dept.name, dept.email, dept.phone, dept.helpline]
    );
    const r = res.rows[0] as Record<string, unknown>;
    return {
      catKey: String(r.cat_key) as HazardCategoryKey,
      name: String(r.name),
      email: String(r.email),
      phone: String(r.phone),
      helpline: String(r.helpline),
    };
  }

  async listAuditLogs(limit = 100): Promise<string[]> {
    await this.ensureSchema();
    const safeLimit = Math.min(200, Math.max(1, Math.round(limit)));
    const res = await this.pool.query(
      `SELECT actor, action, created_at
       FROM public.admin_audit_logs
       ORDER BY id DESC
       LIMIT $1`,
      [safeLimit]
    );
    return (res.rows as Array<Record<string, unknown>>).map((r) => {
      const ts = r.created_at ? new Date(String(r.created_at)).toLocaleString() : '';
      return `[${ts}] ${String(r.actor)} -> ${String(r.action)}`;
    });
  }

  async addAuditLog(actor: string, action: string): Promise<string> {
    await this.ensureSchema();
    const res = await this.pool.query(
      `INSERT INTO public.admin_audit_logs (actor, action)
       VALUES ($1, $2)
       RETURNING actor, action, created_at`,
      [actor, action]
    );
    const r = res.rows[0] as Record<string, unknown>;
    const ts = r.created_at ? new Date(String(r.created_at)).toLocaleString() : new Date().toLocaleString();
    return `[${ts}] ${String(r.actor)} -> ${String(r.action)}`;
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

export interface PersistentRepoOptions {
  neonDatabaseUrl?: string;
  neonDataApiUrl?: string;
  neonDataApiToken?: string;
  fetchImpl?: FetchLike;
}

export class PersistentTicketRepository {
  private readonly fallbackStore = new TicketStore();
  private readonly fallbackOfficers = new Map<string, StoredOfficer>();
  private readonly fallbackDepts = new Map<HazardCategoryKey, StoredDepartment>();
  private readonly fallbackAuditLogs: string[] = [];
  private readonly postgresStore: NeonPostgresStore | null;
  private readonly dataApiStore: NeonDataApiStore | null;
  private readonly validDataApiUrl: string | null;

  constructor(options: PersistentRepoOptions = {}) {
    const dbUrl = (options.neonDatabaseUrl ?? process.env.NEON_DATABASE_URL ?? '').trim();
    const rawApiUrl =
      options.neonDataApiUrl ?? process.env.NEON_DATA_API_URL ?? DEFAULT_NEON_DATA_API_URL;
    const apiToken = (
      options.neonDataApiToken ??
      process.env.NEON_DATA_API_TOKEN ??
      ''
    ).trim();

    this.validDataApiUrl = validateNeonDataApiUrl(rawApiUrl);
    this.postgresStore = dbUrl ? new NeonPostgresStore(dbUrl, this.fallbackStore) : null;
    this.dataApiStore =
      !this.postgresStore && this.validDataApiUrl && apiToken
        ? new NeonDataApiStore(
            this.validDataApiUrl,
            apiToken,
            options.fetchImpl ?? fetch,
            this.fallbackStore
          )
        : null;
  }

  getMode(): StorageBackendMode {
    if (this.postgresStore) return 'neon-postgres';
    if (this.dataApiStore) return 'neon-data-api';
    return 'memory';
  }

  async list(limit = 500): Promise<{ tickets: StoredTicket[]; mode: StorageBackendMode }> {
    if (this.postgresStore) {
      try {
        const rows = await this.postgresStore.list(limit);
        for (const t of rows) this.fallbackStore.upsert(t);
        return { tickets: rows, mode: 'neon-postgres' };
      } catch (err) {
        console.error(
          'Neon PostgreSQL list failed, serving cached registry:',
          err instanceof Error ? err.message : 'unknown error'
        );
      }
    } else if (this.dataApiStore) {
      try {
        const rows = await this.dataApiStore.list(limit);
        for (const t of rows) this.fallbackStore.upsert(t);
        return { tickets: rows, mode: 'neon-data-api' };
      } catch (err) {
        console.error(
          'Neon Data API list failed, serving cached registry:',
          err instanceof Error ? err.message : 'unknown error'
        );
      }
    }
    return { tickets: this.fallbackStore.list(limit), mode: 'memory' };
  }

  async upsert(
    input: unknown
  ): Promise<{ ticket: StoredTicket; mode: StorageBackendMode } | null> {
    const validated = this.fallbackStore.validateAndNormalize(input);
    if (!validated) return null;

    if (this.postgresStore) {
      // FIX: Write to Neon PostgreSQL BEFORE caching and propagate DB errors so callers never see fake success
      const saved = await this.postgresStore.upsert(validated);
      this.fallbackStore.upsert(saved);
      return { ticket: saved, mode: 'neon-postgres' };
    }

    if (this.dataApiStore) {
      // FIX: Write to Neon Data API BEFORE caching and propagate DB errors so callers never see fake success
      const saved = await this.dataApiStore.upsert(validated);
      this.fallbackStore.upsert(saved);
      return { ticket: saved, mode: 'neon-data-api' };
    }

    this.fallbackStore.upsert(validated);
    return { ticket: validated, mode: 'memory' };
  }

  async listOfficers(): Promise<StoredOfficer[]> {
    if (this.postgresStore) {
      try {
        const rows = await this.postgresStore.listOfficers();
        this.fallbackOfficers.clear();
        for (const r of rows) this.fallbackOfficers.set(r.email, r);
        return rows;
      } catch (err) {
        console.error('Neon listOfficers failed:', err instanceof Error ? err.message : 'unknown');
      }
    }
    return [...this.fallbackOfficers.values()];
  }

  async addOfficer(emailRaw: string, deptRaw: string): Promise<StoredOfficer | null> {
    const email = emailRaw.trim().toLowerCase().slice(0, 140);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
    if (!VALID_CATEGORIES.has(deptRaw as HazardCategoryKey)) return null;
    const dept = deptRaw as HazardCategoryKey;

    const record: StoredOfficer = { email, role: 'officer', dept };
    this.fallbackOfficers.set(email, record);
    if (this.postgresStore) {
      try {
        return await this.postgresStore.upsertOfficer(email, dept);
      } catch (err) {
        console.error('Neon upsertOfficer failed:', err instanceof Error ? err.message : 'unknown');
      }
    }
    return record;
  }

  async revokeOfficer(emailRaw: string): Promise<boolean> {
    const email = emailRaw.trim().toLowerCase().slice(0, 140);
    if (!email) return false;
    this.fallbackOfficers.delete(email);
    if (this.postgresStore) {
      try {
        await this.postgresStore.deleteOfficer(email);
      } catch (err) {
        console.error('Neon deleteOfficer failed:', err instanceof Error ? err.message : 'unknown');
      }
    }
    return true;
  }

  async listDepartments(): Promise<StoredDepartment[]> {
    if (this.postgresStore) {
      try {
        const rows = await this.postgresStore.listDepartments();
        for (const r of rows) this.fallbackDepts.set(r.catKey, r);
        return rows;
      } catch (err) {
        console.error('Neon listDepartments failed:', err instanceof Error ? err.message : 'unknown');
      }
    }
    return [...this.fallbackDepts.values()];
  }

  async saveDepartment(
    catKeyRaw: string,
    nameRaw: string,
    helplineRaw: string,
    emailRaw = '',
    phoneRaw = ''
  ): Promise<StoredDepartment | null> {
    if (!VALID_CATEGORIES.has(catKeyRaw as HazardCategoryKey)) return null;
    const catKey = catKeyRaw as HazardCategoryKey;
    // SECURITY: Sanitize department directory fields against control-character and phone-URL injection
    const name = stripControlChars(nameRaw, 140);
    const helpline = stripControlChars(helplineRaw, 60);
    if (!name || !helpline) return null;

    const cleanedEmail = stripControlChars(emailRaw, 120).toLowerCase();
    const validEmail =
      cleanedEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanedEmail) ? cleanedEmail : '';
    const cleanedPhone = phoneRaw.replace(/[^\d+\-\s()]/g, '').trim().slice(0, 30);

    const record: StoredDepartment = {
      catKey,
      name,
      email: validEmail,
      phone: cleanedPhone,
      helpline,
    };
    this.fallbackDepts.set(catKey, record);
    if (this.postgresStore) {
      try {
        return await this.postgresStore.upsertDepartment(record);
      } catch (err) {
        console.error('Neon upsertDepartment failed:', err instanceof Error ? err.message : 'unknown');
      }
    }
    return record;
  }

  async listAuditLogs(limit = 100): Promise<string[]> {
    if (this.postgresStore) {
      try {
        return await this.postgresStore.listAuditLogs(limit);
      } catch (err) {
        console.error('Neon listAuditLogs failed:', err instanceof Error ? err.message : 'unknown');
      }
    }
    return this.fallbackAuditLogs.slice(0, limit);
  }

  async addAuditLog(actorRaw: string, actionRaw: string): Promise<string> {
    // SECURITY: Prevent CRLF log forging in persistent and in-memory audit logs
    const actor = stripControlChars(actorRaw, 140) || 'admin';
    const action = stripControlChars(actionRaw, 240);
    if (!action) return '';
    const entry = `[${new Date().toLocaleString()}] ${actor} -> ${action}`;
    this.fallbackAuditLogs.unshift(entry);
    if (this.fallbackAuditLogs.length > 200) this.fallbackAuditLogs.length = 200;

    if (this.postgresStore) {
      try {
        return await this.postgresStore.addAuditLog(actor, action);
      } catch (err) {
        console.error('Neon addAuditLog failed:', err instanceof Error ? err.message : 'unknown');
      }
    }
    return entry;
  }

  async getHealth(): Promise<RepositoryHealth> {
    const mode = this.getMode();
    let count = this.fallbackStore.count();
    let activeMode = mode;

    if (mode !== 'memory') {
      const listed = await this.list(500);
      count = listed.tickets.length;
      activeMode = listed.mode;
    }

    // SECURITY: Do not expose internal secret variable names in public health endpoint responses
    const storageLabel =
      activeMode === 'neon-postgres'
        ? 'Neon PostgreSQL (CIVIC PULSE)'
        : activeMode === 'neon-data-api'
          ? 'Neon Data API (CIVIC PULSE)'
          : 'CivicPulse Backend Registry';

    return {
      mode: activeMode,
      storage: storageLabel,
      neonEndpointConfigured: Boolean(this.validDataApiUrl || this.postgresStore),
      neonCredentialsConfigured: Boolean(this.postgresStore || this.dataApiStore),
      count,
    };
  }
}

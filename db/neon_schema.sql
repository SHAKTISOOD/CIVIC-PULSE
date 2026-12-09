-- CivicPulse AI — Complete Neon PostgreSQL Schema
-- Automatically applied by the backend when NEON_DATABASE_URL is configured.
-- Also safe to run manually in the Neon SQL Editor for the "CIVIC PULSE" database.

CREATE TABLE IF NOT EXISTS public.civic_tickets (
  id TEXT PRIMARY KEY,
  city TEXT NOT NULL,
  cat TEXT NOT NULL,
  sub TEXT NOT NULL,
  ward TEXT NOT NULL,
  sev INTEGER NOT NULL CHECK (sev BETWEEN 1 AND 100),
  conf INTEGER NOT NULL CHECK (conf BETWEEN 1 AND 100),
  dept TEXT NOT NULL,
  st TEXT NOT NULL,
  upvotes INTEGER NOT NULL DEFAULT 1,
  affected INTEGER NOT NULL DEFAULT 100,
  cost INTEGER NOT NULL DEFAULT 10000,
  sla_hours INTEGER NOT NULL DEFAULT 48,
  created_at BIGINT NOT NULL,
  lat DOUBLE PRECISION NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng DOUBLE PRECISION NOT NULL CHECK (lng BETWEEN -180 AND 180),
  officer TEXT NOT NULL,
  rating INTEGER NOT NULL DEFAULT 0 CHECK (rating BETWEEN 0 AND 5),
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

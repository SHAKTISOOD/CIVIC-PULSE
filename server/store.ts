export interface StoredTicket {
  id: string;
  city: string;
  cat: 'Road' | 'Electrical' | 'Drainage' | 'Sanitation';
  sub: string;
  ward: string;
  sev: number;
  conf: number;
  dept: string;
  st: string;
  upvotes: number;
  affected: number;
  cost: number;
  slaHours: number;
  createdAt: number;
  lat: number;
  lng: number;
  officer: string;
  rating: number;
  notes: string;
  grievanceLetter: string;
  photoData: string;
}

const VALID_CATEGORIES = new Set(['Road', 'Electrical', 'Drainage', 'Sanitation']);
const VALID_STATUSES = new Set([
  'Reported',
  'Dispatched',
  'Verified',
  'Assigned',
  'In Progress',
  'Resolved',
  'Citizen-Confirmed',
]);

const MAX_TICKETS = 500;
const MAX_PHOTO_DATA_LENGTH = 700_000;
const VALID_PHOTO_DATA_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

export function sanitizePhotoDataUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_PHOTO_DATA_LENGTH) return '';
  return VALID_PHOTO_DATA_RE.test(trimmed) ? trimmed : '';
}

// SECURITY: Strip ASCII control chars from single-line fields and null bytes from multiline notes
function cleanSingleLine(raw: unknown, fallback: string, maxLen: number): string {
  const cleaned = String(raw ?? fallback)
    .replace(/[\x00-\x1F\x7F]+/g, ' ')
    .trim()
    .slice(0, maxLen);
  return cleaned || fallback;
}

function cleanMultiline(raw: unknown, maxLen: number): string {
  return String(raw ?? '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .trim()
    .slice(0, maxLen);
}

export class TicketStore {
  private tickets = new Map<string, StoredTicket>();

  validateAndNormalize(input: unknown): StoredTicket | null {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
    const raw = input as Record<string, unknown>;
    const id = String(raw.id ?? '').trim().slice(0, 48);
    if (!id || !/^[A-Za-z0-9_-]+$/.test(id)) return null;

    const rawCat = String(raw.cat ?? 'Road');
    const cat = (VALID_CATEGORIES.has(rawCat) ? rawCat : 'Road') as StoredTicket['cat'];
    const rawSt = String(raw.st ?? 'Reported');
    const st = VALID_STATUSES.has(rawSt) ? rawSt : 'Reported';

    // FIX: Reject missing/null/empty coordinates instead of coercing null/"" to 0 (Null Island)
    if (
      raw.lat === null ||
      raw.lat === undefined ||
      raw.lat === '' ||
      raw.lng === null ||
      raw.lng === undefined ||
      raw.lng === ''
    ) {
      return null;
    }
    const lat = Number(raw.lat);
    const lng = Number(raw.lng);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) return null;
    if (!Number.isFinite(lng) || lng < -180 || lng > 180) return null;

    // SECURITY: Clamp createdAt to a safe finite non-negative timestamp
    const rawCreated = Number(raw.createdAt);
    const createdAt =
      Number.isFinite(rawCreated) && rawCreated >= 0 && rawCreated <= Date.now() + 86_400_000
        ? Math.round(rawCreated)
        : Date.now();

    return {
      id,
      city: cleanSingleLine(raw.city, 'Detected Municipality', 120),
      cat,
      sub: cleanSingleLine(raw.sub, 'Civic Hazard', 140),
      ward: cleanSingleLine(raw.ward, 'Local Zone', 120),
      sev: Math.min(100, Math.max(1, Math.round(Number(raw.sev) || 75))),
      conf: Math.min(100, Math.max(1, Math.round(Number(raw.conf) || 90))),
      dept: cleanSingleLine(raw.dept, 'Public Works Department (PWD)', 140),
      st,
      upvotes: Math.min(100_000, Math.max(0, Math.round(Number(raw.upvotes) || 1))),
      affected: Math.min(10_000_000, Math.max(1, Math.round(Number(raw.affected) || 100))),
      cost: Math.min(100_000_000, Math.max(0, Math.round(Number(raw.cost) || 10000))),
      slaHours: Math.max(1, Math.min(720, Math.round(Number(raw.slaHours) || 48))),
      createdAt,
      lat: +lat.toFixed(5),
      lng: +lng.toFixed(5),
      officer: cleanSingleLine(raw.officer, 'Er. R.K. Sharma (JE)', 100),
      rating: Math.min(5, Math.max(0, Math.round(Number(raw.rating) || 0))),
      notes: cleanMultiline(raw.notes, 2000),
      grievanceLetter: cleanMultiline(raw.grievanceLetter, 4000),
      photoData: sanitizePhotoDataUrl(raw.photoData ?? raw.photo_data),
    };
  }

  upsert(input: unknown): StoredTicket | null {
    const ticket = this.validateAndNormalize(input);
    if (!ticket) return null;
    this.tickets.set(ticket.id, ticket);

    if (this.tickets.size > MAX_TICKETS) {
      const sorted = this.list(MAX_TICKETS + 10);
      const oldest = sorted[sorted.length - 1];
      if (oldest) this.tickets.delete(oldest.id);
    }
    return ticket;
  }

  list(limit = 500): StoredTicket[] {
    const safeLimit = Math.min(MAX_TICKETS, Math.max(1, Math.round(limit)));
    return [...this.tickets.values()]
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, safeLimit);
  }

  count(): number {
    return this.tickets.size;
  }
}

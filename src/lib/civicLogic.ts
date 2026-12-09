export type HazardCategory = 'Road' | 'Electrical' | 'Drainage' | 'Sanitation';
export type SeverityTier = 'CRITICAL' | 'HIGH' | 'MODERATE';
export type UrgencyLevel = 'moderate' | 'high' | 'critical';
export type UiLang = 'en' | 'hi' | 'pa';
export type UserRole = 'citizen' | 'officer';
export type InputMode = 'photo' | 'voice' | 'text';
export type NavView = 'dashboard' | 'ledger' | 'tracker' | 'analytics' | 'about';
export type SampleKey = 'pothole' | 'wires' | 'water';
export type TrendRange = '7D' | '30D' | '90D';

export interface DeptInfo {
  name: string;
  email: string;
  phone: string;
  helpline: string;
}

export interface OfficerRecord {
  email: string;
  role: string;
  dept: HazardCategory;
}

export interface TriageAnalysis {
  id: string;
  tt: string;
  is_valid_civic_issue: boolean;
  rejection_reason?: string;
  category: HazardCategory;
  sub_category: string;
  severity: number;
  tier: SeverityTier;
  confidence: number;
  department: string;
  SLA: string;
  root_cause: string;
  safety_risks: string[];
  recommended_fix: string;
  resources: string[];
  estimated_cost_inr: number;
  affected_people_estimate: number;
  score_factors: string;
  linked_hazards: string[];
}

export interface CivicTicket {
  id: string;
  city: string;
  cat: HazardCategory;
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
  notes?: string;
  grievanceLetter?: string;
  photoData?: string;
}

export const DEFAULT_COORDS = { lat: 28.6139, lng: 77.209 };

export const TICKET_STAGES = [
  'Reported',
  'Verified',
  'Assigned',
  'In Progress',
  'Resolved',
  'Citizen-Confirmed',
] as const;

export const DEFAULT_DEPTS: Record<HazardCategory, DeptInfo> = {
  Road: {
    name: 'Public Works Department (PWD)',
    email: 'xen.pwd@municipal.gov.in',
    phone: '9118001802026',
    helpline: '1800-180-2026',
  },
  Electrical: {
    name: 'State Power & Grid Corp',
    email: 'nodal.safety@power.gov.in',
    phone: '911912',
    helpline: '1912',
  },
  Drainage: {
    name: 'Municipal Drainage & Storm Wing',
    email: 'drainage.mc@municipal.gov.in',
    phone: '9118001800017',
    helpline: '1800-180-0017',
  },
  Sanitation: {
    name: 'Municipal Solid Waste Management',
    email: 'swachh.mc@municipal.gov.in',
    phone: '9118001800017',
    helpline: '1969',
  },
};

export const DEFAULT_OFFICERS: OfficerRecord[] = [
  { email: 'rk.sharma@pwd.gov.in', role: 'officer', dept: 'Road' },
  { email: 'manpreet.sdo@mc.gov.in', role: 'officer', dept: 'Drainage' },
  { email: 'harpreet.ae@pspcl.in', role: 'officer', dept: 'Electrical' },
];

export const I18N: Record<
  UiLang,
  {
    brandFirst: string;
    brandAccent: string;
    subtitle: string;
    tagline: string;
    reportTitle: string;
    kpiTotal: string;
    kpiCrit: string;
    kpiTime: string;
    kpiImpact: string;
  }
> = {
  en: {
    brandFirst: 'CivicPulse',
    brandAccent: 'AI',
    subtitle: 'Multimodal Civic Triage & Municipal Escalation Engine',
    tagline: 'Turn a photo or voice into action — for a safer, cleaner and smarter city.',
    reportTitle: 'Report a Civic Hazard',
    kpiTotal: 'Total Hazards Triaged',
    kpiCrit: 'Critical Alerts Flagged',
    kpiTime: 'Avg. Triage Time',
    kpiImpact: 'Civic Impact',
  },
  hi: {
    brandFirst: 'सिविकपल्स',
    brandAccent: 'AI',
    subtitle: 'मल्टीमोडल नागरिक समस्या विश्लेषण एवं त्वरित निवारण प्रणाली',
    tagline: 'फोटो या आवाज़ से तुरंत कार्रवाई — एक सुरक्षित और स्वच्छ शहर के लिए।',
    reportTitle: 'नागरिक समस्या दर्ज करें',
    kpiTotal: 'कुल दर्ज समस्याएं',
    kpiCrit: 'गंभीर अलर्ट',
    kpiTime: 'औसत विश्लेषण समय',
    kpiImpact: 'नागरिक प्रभाव',
  },
  pa: {
    brandFirst: 'ਸਿਵਿਕਪਲਸ',
    brandAccent: 'AI',
    subtitle: 'ਮਲਟੀਮੋਡਲ ਨਾਗਰਿਕ ਸਮੱਸਿਆ ਵਿਸ਼ਲੇਸ਼ਣ ਅਤੇ ਨਿਵਾਰਣ ਇੰਜਣ',
    tagline: 'ਫੋਟੋ ਜਾਂ ਆਵਾਜ਼ ਰਾਹੀਂ ਤੁਰੰਤ ਕਾਰਵਾਈ — ਸੁਰੱਖਿਅਤ ਅਤੇ ਸਾਫ਼ ਸ਼ਹਿਰ ਲਈ।',
    reportTitle: 'ਸਮੱਸਿਆ ਦਰਜ ਕਰੋ',
    kpiTotal: 'ਕੁੱਲ ਦਰਜ ਸਮੱਸਿਆਵਾਂ',
    kpiCrit: 'ਗੰਭੀਰ ਅਲਰਟ',
    kpiTime: 'ਔਸਤ ਸਮਾਂ',
    kpiImpact: 'ਨਾਗਰਿਕ ਪ੍ਰਭਾਵ',
  },
};

export const SAMPLE_IMAGES: Record<SampleKey | 'fixed', string> = {
  pothole:
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 400 220'%3E%3Crect width='400' height='220' fill='%23475569'/%3E%3Cpolygon points='0,115 400,105 400,220 0,220' fill='%23334155'/%3E%3Cellipse cx='210' cy='162' rx='115' ry='34' fill='%230f172a' stroke='%2394a3b8' stroke-width='4'/%3E%3Cellipse cx='215' cy='166' rx='88' ry='22' fill='%231e293b'/%3E%3Cpath d='M95 160 Q140 140 185 155 T320 158' stroke='%23cbd5e1' stroke-width='2' fill='none'/%3E%3C/svg%3E",
  wires:
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 400 220'%3E%3Crect width='400' height='220' fill='%231e3a5f'/%3E%3Crect x='188' y='20' width='16' height='200' fill='%2364748b'/%3E%3Cpath d='M0 55 Q195 120 400 60' stroke='%230f172a' stroke-width='4' fill='none'/%3E%3Cpath d='M195 52 Q235 130 215 190' stroke='%23ef4444' stroke-width='4' fill='none'/%3E%3Ccircle cx='215' cy='190' r='10' fill='%23fbbf24'/%3E%3C/svg%3E",
  water:
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 400 220'%3E%3Crect width='400' height='220' fill='%233b5978'/%3E%3Crect x='0' y='118' width='400' height='102' fill='%230284c7' opacity='.78'/%3E%3Cpath d='M25 150 Q90 140 155 150 T285 150' stroke='%23bae6fd' stroke-width='3' fill='none'/%3E%3C/svg%3E",
  fixed:
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 400 220'%3E%3Crect width='400' height='220' fill='%231e3a5f'/%3E%3Crect x='188' y='20' width='16' height='200' fill='%2364748b'/%3E%3Cpath d='M0 55 Q195 75 400 60' stroke='%2310b981' stroke-width='4' fill='none'/%3E%3Crect x='130' y='150' width='140' height='28' rx='6' fill='%23159D75'/%3E%3Ctext x='200' y='169' text-anchor='middle' fill='%23fff' font-family='sans-serif' font-weight='bold' font-size='13'%3EVERIFIED INSULATED%3C/text%3E%3C/svg%3E",
};

export const SAMPLE_DESCRIPTIONS: Record<SampleKey, string> = {
  pothole:
    'Deep asphalt pothole crater on main arterial road carriageway posing severe crash risk to two-wheelers and commuters.',
  wires:
    'Exposed low-hanging live overhead electrical distribution wire sparking near pedestrian footpath and street pole.',
  water:
    'Severe urban stormwater logging on road corridor caused by clogged drainage gully grates submerging pavement.',
};

export const INITIAL_ANALYSIS: TriageAnalysis = {
  id: 'CP-2026-1208-001',
  tt: '1.8',
  is_valid_civic_issue: true,
  category: 'Road',
  sub_category: 'Deep Asphalt Pothole',
  severity: 92,
  tier: 'CRITICAL',
  confidence: 96,
  department: 'Public Works Department (PWD)',
  SLA: '48 – 72 Hours',
  root_cause:
    'Sub-base water ingress and heavy axle fatigue causing structural pavement collapse.',
  safety_risks: [
    'High risk of two-wheeler night crash.',
    'Sudden lane swerving on arterial road.',
    'Rapid crater expansion during rain.',
  ],
  recommended_fix:
    'Saw-cut edges, compact aggregate base, and apply hot-mix asphalt patch.',
  resources: [
    '1 – 2 PWD Road Crews',
    '1 JCB & Vibratory Roller',
    'Within 48–72 Hours',
  ],
  estimated_cost_inr: 18500,
  affected_people_estimate: 420,
  score_factors:
    'Defect Depth (+32) • Arterial Traffic (+26) • School/Hospital Zone (+18) • Weather Risk (+16)',
  linked_hazards: ['Faded zebra crossing 4m ahead'],
};

export const TREND_PATHS: Record<TrendRange, { area: string; line: string }> = {
  '7D': {
    area: 'M10 74 L38 50 L66 56 L94 36 L122 48 L150 26 L178 34 L200 14 V82 H10 Z',
    line: 'M10 74 L38 50 L66 56 L94 36 L122 48 L150 26 L178 34 L200 14',
  },
  '30D': {
    area: 'M10 68 L38 60 L66 44 L94 48 L122 30 L150 38 L178 22 L200 18 V82 H10 Z',
    line: 'M10 68 L38 60 L66 44 L94 48 L122 30 L150 38 L178 22 L200 18',
  },
  '90D': {
    area: 'M10 76 L38 66 L66 60 L94 52 L122 42 L150 35 L178 24 L200 12 V82 H10 Z',
    line: 'M10 76 L38 66 L66 60 L94 52 L122 42 L150 35 L178 24 L200 12',
  },
};

export const TOUR_STEPS = [
  {
    title: '1. Automatic GeoMap Lock',
    text: 'CivicPulse automatically captures your live GPS and reverse-geocodes your street & municipality—or click the GeoMap to drop a pin anywhere.',
  },
  {
    title: '2. Unified Photo, Voice & Hazard Composer',
    text: 'Select a hazard category and urgency, upload or snap a live photo (auto-compressed with privacy blur & EXIF GPS lock), or speak in English, Hindi, or Punjabi.',
  },
  {
    title: '3. Instant Smart Triage & Live Registry Dispatch',
    text: 'Severity (1–100), SLA window, estimated INR repair cost, and trilingual grievance letter update in real time—submit directly to the municipal registry.',
  },
  {
    title: '4. Officer Field Verification',
    text: 'Switch to Municipal Officer in the header to update ticket lifecycle stages and verify resolutions.',
  },
];

export function haversineMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function computeEscalationLevel(
  ticket: Pick<CivicTicket, 'st' | 'slaHours' | 'createdAt'>,
  nowMs = Date.now()
): { label: string; breached: boolean; level: string } {
  const elapsedHrs = (nowMs - ticket.createdAt) / 3600000;
  const remaining = ticket.slaHours - elapsedHrs;
  if (ticket.st === 'Resolved' || ticket.st === 'Citizen-Confirmed') {
    return { label: 'Closed', breached: false, level: 'Resolved' };
  }
  if (remaining <= 0) {
    const overdue = Math.abs(Math.round(remaining));
    const level =
      overdue > 48
        ? 'L4: Commissioner'
        : overdue > 24
          ? 'L3: Exec. Engineer'
          : 'L2: SDO Escalated';
    return { label: `BREACHED (-${overdue}h)`, breached: true, level };
  }
  return {
    label: `${Math.ceil(remaining)}h left`,
    breached: false,
    level: 'L1: Junior Engineer',
  };
}

export function findNearbyDuplicate(
  tickets: CivicTicket[],
  cat: HazardCategory,
  lat: number,
  lng: number,
  radiusMeters = 50
): CivicTicket | undefined {
  return tickets.find(
    (t) =>
      t.st !== 'Resolved' &&
      t.st !== 'Citizen-Confirmed' &&
      t.cat.toLowerCase() === cat.toLowerCase() &&
      haversineMeters(lat, lng, t.lat, t.lng) <= radiusMeters
  );
}

export function generateUniqueTicketId(
  existingTickets: CivicTicket[],
  preferredId?: string
): string {
  const existingIds = new Set(existingTickets.map((t) => t.id));
  if (preferredId && !existingIds.has(preferredId)) {
    return preferredId;
  }
  let counter = existingTickets.length + 1;
  let candidate = `CP-2026-1208-${String(counter).padStart(3, '0')}`;
  while (existingIds.has(candidate)) {
    counter += 1;
    candidate = `CP-2026-1208-${String(counter).padStart(3, '0')}`;
  }
  return candidate;
}

// FIX: Generate globally collision-safe ticket IDs (real date + random suffix) so concurrent or multi-device submissions never overwrite each other in PostgreSQL
export function generateCollisionSafeTicketId(
  existingTickets: CivicTicket[],
  now = new Date()
): string {
  const existingIds = new Set(existingTickets.map((t) => t.id));
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

  const makeSuffix = (): string => {
    if (typeof globalThis.crypto?.getRandomValues === 'function') {
      const bytes = new Uint8Array(4);
      globalThis.crypto.getRandomValues(bytes);
      return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
    }
    return Array.from(
      { length: 4 },
      () => alphabet[Math.floor(Math.random() * alphabet.length)]
    ).join('');
  };

  let candidate = `CP-${yyyy}-${mm}${dd}-${makeSuffix()}`;
  while (existingIds.has(candidate)) {
    candidate = `CP-${yyyy}-${mm}${dd}-${makeSuffix()}`;
  }
  return candidate;
}

export function isEmergencyHazard(analysis: Pick<TriageAnalysis, 'category' | 'sub_category' | 'root_cause'>): boolean {
  return (
    analysis.category === 'Electrical' ||
    /fire|building collapse|bridge collapse|wall collapse|live wire|electrocution|gas leak/i.test(
      `${analysis.sub_category} ${analysis.root_cause}`
    )
  );
}

export function validateCitizenNotes(notes: string): { ok: boolean; error?: string } {
  if (/(spam|test123|asdf|idiot|stupid)/i.test(notes)) {
    return {
      ok: false,
      error: 'Invalid or abusive text detected. Please describe a real civic issue.',
    };
  }
  return { ok: true };
}

export function buildGrievanceLetter(params: {
  analysis: TriageAnalysis;
  dept: DeptInfo;
  city: string;
  ward: string;
  lat: number;
  lng: number;
  lang: UiLang;
  anonymous: boolean;
}): string {
  const { analysis: rep, dept, city, ward, lat, lng, lang, anonymous } = params;
  const anonNote = anonymous
    ? 'Submitted via CivicPulse Anonymous Citizen Shield'
    : 'Submitted by Verified Civic Guardian';

  if (lang === 'hi') {
    return `सेवा में, ${dept.name}\nविषय: [${rep.id}] तत्काल निवारण हेतु: ${rep.sub_category}\n\nमहोदय,\n${city} के ${ward} (GeoMap GPS: ${lat.toFixed(5)}° N, ${lng.toFixed(5)}° E) में एक गंभीर नागरिक समस्या (${rep.sub_category}, गंभीरता ${rep.severity}/100) दर्ज की गई है, जिससे लगभग ${rep.affected_people_estimate} नागरिक प्रभावित हैं।\nकृपया ${rep.SLA} के भीतर मरम्मत सुनिश्चित करें।\n\n${anonNote}`;
  }
  if (lang === 'pa') {
    return `ਸੇਵਾ ਵਿਖੇ, ${dept.name}\nਵਿਸ਼ਾ: [${rep.id}] ਤੁਰੰਤ ਕਾਰਵਾਈ ਹਿੱਤ: ${rep.sub_category}\n\nਸ੍ਰੀਮਾਨ ਜੀ,\n${city} ਦੇ ${ward} (GeoMap GPS: ${lat.toFixed(5)}° N, ${lng.toFixed(5)}° E) ਵਿਖੇ ਇੱਕ ਗੰਭੀਰ ਸਮੱਸਿਆ (${rep.sub_category}, ਗੰਭੀਰਤਾ ${rep.severity}/100) ਪਾਈ ਗਈ ਹੈ, ਜਿਸ ਨਾਲ ਲਗਭਗ ${rep.affected_people_estimate} ਨਾਗਰਿਕ ਪ੍ਰਭਾਵਿਤ ਹਨ।\nਕਿਰਪਾ ਕਰਕੇ ${rep.SLA} ਦੇ ਅੰਦਰ ਇਸ ਦਾ ਹੱਲ ਕੀਤਾ ਜਾਵੇ।\n\n${anonNote}`;
  }
  return `To: ${dept.name}\nSubject: [${rep.tier} - ${rep.id}] Urgent Action: ${rep.sub_category}\n\nDear Sir/Madam,\nA ${rep.tier.toLowerCase()} civic hazard (${rep.sub_category}, Severity ${rep.severity}/100) has been geo-tagged at ${ward}, ${city} (GeoMap GPS: ${lat.toFixed(5)}° N, ${lng.toFixed(5)}° E), impacting ~${rep.affected_people_estimate} citizens.\nRoot Cause: ${rep.root_cause}\nRecommended Fix: ${rep.recommended_fix} (Est. ₹${rep.estimated_cost_inr.toLocaleString('en-IN')}, SLA: ${rep.SLA}).\n\n${anonNote}`;
}

export function computeDashboardMetrics(tickets: CivicTicket[], nowMs = Date.now()) {
  const total = tickets.length;
  const critical = tickets.filter((t) => t.sev >= 85).length;
  const resolved = tickets.filter(
    (t) => t.st === 'Resolved' || t.st === 'Citizen-Confirmed'
  ).length;
  const breached = tickets.filter(
    (t) => computeEscalationLevel(t, nowMs).breached
  ).length;
  const citizensHelped = tickets.reduce((s, t) => s + (t.affected || 100), 0);
  const totalCost = tickets.reduce((s, t) => s + (t.cost || 10000), 0);
  const resolvedPct = total ? Math.round((resolved / total) * 100) : 0;
  const slaPct = total ? Math.max(0, Math.round(((total - breached) / total) * 100)) : 100;

  return {
    total,
    critical,
    resolved,
    breached,
    citizensHelped,
    totalCost,
    resolvedPct,
    slaPct,
  };
}

export function computeCategoryBreakdown(tickets: CivicTicket[]) {
  const cats: HazardCategory[] = ['Road', 'Drainage', 'Electrical', 'Sanitation'];
  const colors = ['#2878E5', '#FF9F1C', '#E5484D', '#8b5cf6'];
  const counts = cats.map((c) => tickets.filter((t) => t.cat === c).length);
  const sum = counts.reduce((a, b) => a + b, 0) || 1;
  let offset = 0;
  const segments = cats.map((cat, idx) => {
    const dash = (counts[idx] / sum) * 176;
    const item = {
      cat,
      color: colors[idx],
      count: counts[idx],
      pct: Math.round((counts[idx] / sum) * 100),
      dash,
      offset,
    };
    offset += dash;
    return item;
  });
  const top = [...segments].sort((a, b) => b.count - a.count)[0];
  return { segments, top };
}

export function detectHotspot(tickets: CivicTicket[]): { ward: string; count: number } | null {
  const wardCounts: Record<string, number> = {};
  for (const t of tickets) {
    wardCounts[t.ward] = (wardCounts[t.ward] || 0) + 1;
  }
  const found = Object.entries(wardCounts).find(([, c]) => c >= 2);
  return found ? { ward: found[0], count: found[1] } : null;
}

export function getStatusColor(status: string): string {
  if (status === 'Resolved' || status === 'Citizen-Confirmed') return '#10B981';
  if (status === 'In Progress' || status === 'Verified') return '#F59E0B';
  return '#EF4444';
}

export function getGaugeOffset(severity: number): number {
  const clamped = Math.min(100, Math.max(0, severity));
  return Math.max(8, Math.round(226 * (1 - clamped / 100)));
}

// SECURITY: Prevent CSV/Excel formula injection (DDE / spreadsheet execution) on exported user fields
export function sanitizeSpreadsheetCell(value: unknown, stripDelimiters = false): string {
  let text = String(value ?? '');
  if (stripDelimiters) {
    text = text.replace(/[\r\n\t]+/g, ' ');
  }
  if (/^[=+\-@\t\r]/.test(text)) {
    return `'${text}`;
  }
  return text;
}

export function buildCsvContent(tickets: CivicTicket[]): string {
  const rows = [
    ['ID', 'Category', 'Sub', 'Ward', 'City', 'Lat', 'Lng', 'Severity', 'Upvotes', 'Status'],
    ...tickets.map((t) => [
      t.id,
      t.cat,
      t.sub,
      t.ward,
      t.city,
      t.lat,
      t.lng,
      t.sev,
      t.upvotes,
      t.st,
    ]),
  ];
  return rows
    .map((r) =>
      r.map((v) => `"${sanitizeSpreadsheetCell(v).replace(/"/g, '""')}"`).join(',')
    )
    .join('\n');
}

export function buildTsvContent(tickets: CivicTicket[]): string {
  const rows = [
    ['ID', 'Category', 'Sub', 'Ward', 'City', 'Lat', 'Lng', 'Severity', 'Upvotes', 'Status'],
    ...tickets.map((t) => [
      t.id,
      t.cat,
      t.sub,
      t.ward,
      t.city,
      t.lat,
      t.lng,
      t.sev,
      t.upvotes,
      t.st,
    ]),
  ];
  return rows
    .map((r) => r.map((v) => sanitizeSpreadsheetCell(v, true)).join('\t'))
    .join('\n');
}

export function seedTicketsNear(
  lat: number,
  lng: number,
  city: string,
  ward: string,
  nowMs = Date.now()
): CivicTicket[] {
  return [
    {
      id: 'CP-2026-1208-001',
      city,
      cat: 'Road',
      sub: 'Deep Asphalt Pothole',
      ward,
      sev: 92,
      conf: 96,
      dept: 'Public Works Department (PWD)',
      st: 'Dispatched',
      upvotes: 37,
      affected: 420,
      cost: 18500,
      slaHours: 48,
      createdAt: nowMs - 3600000 * 3,
      lat,
      lng,
      officer: 'Er. R.K. Sharma (JE)',
      rating: 0,
    },
    {
      id: 'CP-2026-1208-002',
      city,
      cat: 'Drainage',
      sub: 'Clogged Storm Gully',
      ward,
      sev: 78,
      conf: 91,
      dept: 'Municipal Drainage & Storm Wing',
      st: 'In Progress',
      upvotes: 24,
      affected: 310,
      cost: 12000,
      slaHours: 24,
      createdAt: nowMs - 3600000 * 6,
      lat: +(lat + 0.0022).toFixed(5),
      lng: +(lng + 0.0018).toFixed(5),
      officer: 'Er. Manpreet Singh (SDO)',
      rating: 0,
    },
    {
      id: 'CP-2026-1208-003',
      city,
      cat: 'Electrical',
      sub: 'Exposed LT Feeder Wire',
      ward,
      sev: 95,
      conf: 98,
      dept: 'State Power & Grid Corp',
      st: 'Resolved',
      upvotes: 51,
      affected: 600,
      cost: 9500,
      slaHours: 4,
      createdAt: nowMs - 3600000 * 14,
      lat: +(lat - 0.0019).toFixed(5),
      lng: +(lng + 0.0025).toFixed(5),
      officer: 'Er. Harpreet Gill (AE)',
      rating: 5,
    },
  ];
}

export interface SmartTriageInput {
  category: HazardCategory;
  urgency: UrgencyLevel;
  notes: string;
  ward: string;
  city: string;
  hasPhoto: boolean;
  depts?: Record<HazardCategory, DeptInfo>;
  id?: string;
}

interface CategoryProfile {
  defaultSub: string;
  rootCause: string;
  safetyRisks: string[];
  recommendedFix: string;
  resources: string[];
  baseCost: number;
  baseAffected: number;
  linkedHazards: string[];
  catWeight: number;
}

const CATEGORY_PROFILES: Record<HazardCategory, CategoryProfile> = {
  Road: {
    defaultSub: 'Deep Asphalt Pothole',
    rootCause:
      'Sub-base water ingress and heavy axle fatigue causing structural pavement collapse.',
    safetyRisks: [
      'High risk of two-wheeler night crash.',
      'Sudden lane swerving on arterial road.',
      'Rapid crater expansion during rain.',
    ],
    recommendedFix:
      'Saw-cut edges, compact aggregate base, and apply hot-mix asphalt patch.',
    resources: [
      '1 – 2 PWD Road Crews',
      '1 JCB & Vibratory Roller',
      'Hot-Mix Asphalt & Traffic Cones',
    ],
    baseCost: 18500,
    baseAffected: 420,
    linkedHazards: ['Faded zebra crossing nearby'],
    catWeight: 3,
  },
  Electrical: {
    defaultSub: 'Exposed Live LT Feeder Wire',
    rootCause:
      'Insulation degradation and wind/load tension exposing energized overhead distribution line.',
    safetyRisks: [
      'Immediate electrocution risk to pedestrians & commuters.',
      'Arc-flash and fire hazard near street poles.',
      'Heightened ground-fault danger during wet conditions.',
    ],
    recommendedFix:
      'Isolate feeder supply immediately, insulate or replace damaged span, and tension-check pole insulators.',
    resources: [
      '1 Emergency Lineman Squad',
      'Insulated Bucket Truck & PPE',
      'Feeder Shutdown & Safety Cordon',
    ],
    baseCost: 11500,
    baseAffected: 580,
    linkedHazards: ['Low-clearance pole bracket stress'],
    catWeight: 6,
  },
  Drainage: {
    defaultSub: 'Severe Urban Waterlogging',
    rootCause:
      'Silt buildup and plastic debris choking stormwater gully grates and outfall culvert.',
    safetyRisks: [
      'Submerged road defects hidden from vehicles.',
      'Pedestrian slip and vector-borne health hazard.',
      'Traffic bottleneck along corridor during peak hours.',
    ],
    recommendedFix:
      'Deploy super-sucker desilting jetter, clear gully grates, and flush stormwater outfall line.',
    resources: [
      '1 Municipal Drainage Squad',
      'Super-Sucker Jetting Truck',
      'Gully Grate Replacement Kit',
    ],
    baseCost: 14200,
    baseAffected: 360,
    linkedHazards: ['Standing rainwater accelerating asphalt wear'],
    catWeight: 2,
  },
  Sanitation: {
    defaultSub: 'Overflowing Solid Waste Dump',
    rootCause:
      'Missed secondary collection cycle causing mixed municipal waste spillover onto public right-of-way.',
    safetyRisks: [
      'Foul odor and vector breeding near residential/market area.',
      'Stray animal congestion encroaching onto road lane.',
      'Leachate runoff contaminating roadside storm drains.',
    ],
    recommendedFix:
      'Dispatch mechanical loader and tipper fleet, sanitize pad with lime/disinfectant, and restore bin schedule.',
    resources: [
      '1 Swachh Sanitation Crew',
      'Compactor Tipper & Bobcat Loader',
      'Disinfectant & Odor Neutralizer',
    ],
    baseCost: 8400,
    baseAffected: 290,
    linkedHazards: ['Blocked roadside footpath access'],
    catWeight: 0,
  },
};

function inferSubCategory(category: HazardCategory, notes: string, fallback: string): string {
  const n = notes.toLowerCase();
  if (!n) return fallback;

  if (category === 'Road') {
    if (/manhole|cover|lid/.test(n)) return 'Uncovered Road Manhole';
    if (/sinkhole|collapse|caved|cave-in/.test(n)) return 'Road Surface Collapse';
    if (/crack|broken|damaged|uneven/.test(n)) return 'Damaged Carriageway Surface';
    if (/pothole|crater|pit/.test(n)) return 'Deep Asphalt Pothole';
  }
  if (category === 'Electrical') {
    if (/transformer|blast|smoke/.test(n)) return 'Faulty Distribution Transformer';
    if (/pole|leaning|tilt|fallen/.test(n)) return 'Leaning Utility Pole & Cables';
    if (/streetlight|street light|lamp|dark|bulb/.test(n)) return 'Streetlight Corridor Outage';
    if (/spark|live|wire|cable|shock/.test(n)) return 'Exposed Live LT Feeder Wire';
  }
  if (category === 'Drainage') {
    if (/sewage|sewer|gutter|foul/.test(n)) return 'Overflowing Sewer Line';
    if (/flood|submerged|knee|waist|waterlog/.test(n)) return 'Severe Urban Waterlogging';
    if (/clog|blocked|choked|grate|gully/.test(n)) return 'Clogged Storm Gully Grate';
  }
  if (category === 'Sanitation') {
    if (/dead|animal|bio|medical|hospital/.test(n)) return 'Bio-Hazard Waste Accumulation';
    if (/burn|fire|smoke/.test(n)) return 'Open Waste Burning Hazard';
    if (/bin|dustbin|container|overflow/.test(n)) return 'Overflowing Municipal Bin';
  }
  return fallback;
}

export function computeSmartTriage(input: SmartTriageInput): TriageAnalysis {
  const profile = CATEGORY_PROFILES[input.category] || CATEGORY_PROFILES.Road;
  const deptMap = input.depts || DEFAULT_DEPTS;
  const dept = deptMap[input.category] || DEFAULT_DEPTS.Road;
  const trimmedNotes = input.notes.trim();

  const urgencyBase: Record<UrgencyLevel, number> = {
    moderate: 58,
    high: 78,
    critical: 90,
  };

  let score = urgencyBase[input.urgency] + profile.catWeight;
  const factors: string[] = [
    `Urgency Baseline (+${urgencyBase[input.urgency]})`,
    `${input.category} Risk Weight (+${profile.catWeight})`,
  ];

  const hasLifeSafety =
    /spark|live wire|electrocution|fire|collapse|gas leak|accident|injury|open manhole|blast|shock/i.test(
      trimmedNotes
    );
  const hasSensitiveZone =
    /school|hospital|clinic|children|elderly|highway|main road|market|crossing|bus stop|metro/i.test(
      trimmedNotes
    );
  const hasEscalationTrigger =
    /rain|flood|night|dark|days|week|blocked|overflow|urgent|emergency|deep/i.test(
      trimmedNotes
    );

  if (hasLifeSafety) {
    score += 7;
    factors.push('Life-Safety Trigger (+7)');
  }
  if (hasSensitiveZone) {
    score += 5;
    factors.push('High-Footfall Zone (+5)');
  }
  if (hasEscalationTrigger) {
    score += 3;
    factors.push('Active Escalation Risk (+3)');
  }
  if (input.hasPhoto) {
    factors.push('Visual Evidence Verified');
  }

  const severity = Math.min(99, Math.max(35, Math.round(score)));
  const tier: SeverityTier =
    severity >= 85 ? 'CRITICAL' : severity >= 70 ? 'HIGH' : 'MODERATE';

  const sla =
    input.category === 'Electrical' && severity >= 85
      ? '2 – 4 Hours (Emergency)'
      : severity >= 85
        ? '12 – 24 Hours'
        : severity >= 70
          ? '24 – 48 Hours'
          : '48 – 72 Hours';

  const confidence = Math.min(
    99,
    88 + (input.hasPhoto ? 6 : 0) + (trimmedNotes.length >= 12 ? 4 : 0)
  );

  const urgencyMultiplier =
    input.urgency === 'critical' ? 1.25 : input.urgency === 'high' ? 1.0 : 0.75;
  const estimatedCost = Math.round((profile.baseCost * urgencyMultiplier) / 100) * 100;
  const affectedPeople = Math.round(
    profile.baseAffected * urgencyMultiplier * (hasSensitiveZone ? 1.3 : 1)
  );

  const subCategory = inferSubCategory(input.category, trimmedNotes, profile.defaultSub);

  const safetyRisks = [...profile.safetyRisks];
  if (hasSensitiveZone) {
    safetyRisks[2] = `Elevated impact near sensitive/high-footfall zone in ${input.ward || 'locality'}.`;
  }

  return {
    id: input.id || 'CP-2026-1208-001',
    tt: '0.2',
    is_valid_civic_issue: true,
    category: input.category,
    sub_category: subCategory,
    severity,
    tier,
    confidence,
    department: dept.name,
    SLA: sla,
    root_cause: trimmedNotes
      ? `${profile.rootCause} Citizen report: "${trimmedNotes.slice(0, 120)}".`
      : profile.rootCause,
    safety_risks: safetyRisks,
    recommended_fix: profile.recommendedFix,
    resources: profile.resources,
    estimated_cost_inr: estimatedCost,
    affected_people_estimate: affectedPeople,
    score_factors: factors.join(' • '),
    linked_hazards: profile.linkedHazards,
  };
}


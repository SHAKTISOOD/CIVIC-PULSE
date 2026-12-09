import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

export type HazardCategory = 'Road' | 'Electrical' | 'Drainage' | 'Sanitation';
export type SeverityTier = 'CRITICAL' | 'HIGH' | 'MODERATE';

export interface TriageResult {
  is_valid_civic_issue: boolean;
  rejection_reason: string;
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

export interface IncomingGeminiPart {
  text?: string;
  inline_data?: { mime_type?: string; data?: string };
  inlineData?: { mimeType?: string; data?: string };
}

export interface TriageRequestInput {
  parts?: IncomingGeminiPart[];
  notes?: string;
  city?: string;
  ward?: string;
  lat?: number;
  lng?: number;
}

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const MAX_BASE64_LENGTH = 10 * 1024 * 1024; // ~7.5MB binary image limit
const MAX_TEXT_LENGTH = 4000;
const GEMINI_MODEL = 'gemini-4-hydrogen';
const FALLBACK_GEMINI_MODEL = 'gemini-2.5-flash';

const TRIAGE_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    is_valid_civic_issue: {
      type: Type.BOOLEAN,
      description: 'True if the input depicts or describes a genuine public civic infrastructure, safety, utility, drainage, or sanitation issue.',
    },
    rejection_reason: {
      type: Type.STRING,
      description: 'Short explanation when is_valid_civic_issue is false; empty string otherwise.',
    },
    category: {
      type: Type.STRING,
      description: 'One of Road, Electrical, Drainage, or Sanitation.',
    },
    sub_category: {
      type: Type.STRING,
      description: 'Concise specific hazard subtype, e.g., Deep Asphalt Pothole.',
    },
    severity: {
      type: Type.INTEGER,
      description: 'Severity score from 1 to 100.',
    },
    tier: {
      type: Type.STRING,
      description: 'One of CRITICAL, HIGH, or MODERATE.',
    },
    confidence: {
      type: Type.INTEGER,
      description: 'Model confidence percentage from 0 to 100.',
    },
    department: {
      type: Type.STRING,
      description: 'Responsible municipal department name.',
    },
    SLA: {
      type: Type.STRING,
      description: 'Recommended resolution SLA timeframe, e.g., 24 – 48 Hours.',
    },
    root_cause: {
      type: Type.STRING,
      description: 'Concise technical root cause assessment.',
    },
    safety_risks: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Up to 3 concise public safety risk bullet points.',
    },
    recommended_fix: {
      type: Type.STRING,
      description: 'Actionable engineering or municipal remediation step.',
    },
    resources: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '3 required crew, equipment, and dispatch timing items.',
    },
    estimated_cost_inr: {
      type: Type.INTEGER,
      description: 'Estimated repair cost in Indian Rupees (INR).',
    },
    affected_people_estimate: {
      type: Type.INTEGER,
      description: 'Estimated number of daily commuters or residents impacted.',
    },
    score_factors: {
      type: Type.STRING,
      description: 'Short breakdown explaining how the severity score was computed.',
    },
    linked_hazards: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Secondary co-detected hazards, if any.',
    },
  },
  required: [
    'is_valid_civic_issue',
    'rejection_reason',
    'category',
    'sub_category',
    'severity',
    'tier',
    'confidence',
    'department',
    'SLA',
    'root_cause',
    'safety_risks',
    'recommended_fix',
    'resources',
    'estimated_cost_inr',
    'affected_people_estimate',
    'score_factors',
    'linked_hazards',
  ],
};

export function resolveGeminiApiKey(): string {
  const candidates = [
    process.env.GEMINI_API_KEY,
    process.env.GOOGLE_API_KEY,
    process.env.GOOGLE_GEMINI_API_KEY,
    process.env.GOOGLE_AI_API_KEY,
    process.env.GEMINI_API,
    process.env.API_KEY,
    process.env.VITE_GEMINI_API_KEY,
  ];
  for (const raw of candidates) {
    if (!raw) continue;
    const cleaned = raw.trim().replace(/^["']|["']$/g, '').trim();
    if (cleaned && cleaned !== 'MY_GEMINI_API_KEY') {
      return cleaned;
    }
  }
  return '';
}

export function isVertexExpressKey(apiKey: string): boolean {
  return apiKey.startsWith('AQ.');
}

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = resolveGeminiApiKey();
  if (!apiKey) {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    ...(isVertexExpressKey(apiKey) ? { vertexai: true } : {}),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function isGeminiConfigured(): boolean {
  return resolveGeminiApiKey().length > 0;
}

export function normalizeTriageResult(raw: Record<string, unknown>): TriageResult {
  const validCategories: HazardCategory[] = ['Road', 'Electrical', 'Drainage', 'Sanitation'];
  const rawCat = String(raw.category ?? 'Road');
  const category = (validCategories.find((c) => c.toLowerCase() === rawCat.toLowerCase()) ??
    'Road') as HazardCategory;

  const severity = Math.min(100, Math.max(1, Math.round(Number(raw.severity) || 65)));
  const confidence = Math.min(100, Math.max(1, Math.round(Number(raw.confidence) || 85)));

  const derivedTier: SeverityTier =
    severity >= 85 ? 'CRITICAL' : severity >= 70 ? 'HIGH' : 'MODERATE';
  const rawTier = String(raw.tier ?? derivedTier).toUpperCase();
  const tier: SeverityTier =
    rawTier === 'CRITICAL' || rawTier === 'HIGH' || rawTier === 'MODERATE'
      ? rawTier
      : derivedTier;

  const toStringArray = (val: unknown, fallback: string[]): string[] => {
    if (!Array.isArray(val)) return fallback;
    const cleaned = val
      .map((item) => String(item ?? '').trim())
      .filter(Boolean)
      .slice(0, 4);
    return cleaned.length > 0 ? cleaned : fallback;
  };

  return {
    is_valid_civic_issue: raw.is_valid_civic_issue !== false,
    rejection_reason: String(raw.rejection_reason ?? '').trim(),
    category,
    sub_category: String(raw.sub_category ?? 'Civic Infrastructure Hazard').trim().slice(0, 120),
    severity,
    tier,
    confidence,
    department: String(raw.department ?? 'Public Works Department (PWD)').trim().slice(0, 120),
    SLA: String(raw.SLA ?? '24 – 48 Hours').trim().slice(0, 60),
    root_cause: String(
      raw.root_cause ?? 'Infrastructure wear or utility damage requiring field inspection.'
    )
      .trim()
      .slice(0, 350),
    safety_risks: toStringArray(raw.safety_risks, [
      'Potential hazard to pedestrians and local commuters.',
    ]),
    recommended_fix: String(
      raw.recommended_fix ?? 'Dispatch municipal field inspection crew for remediation.'
    )
      .trim()
      .slice(0, 350),
    resources: toStringArray(raw.resources, [
      '1 Municipal Field Crew',
      'Standard Repair Kit',
      'Within SLA Window',
    ]),
    estimated_cost_inr: Math.max(500, Math.round(Number(raw.estimated_cost_inr) || 12000)),
    affected_people_estimate: Math.max(10, Math.round(Number(raw.affected_people_estimate) || 200)),
    score_factors: String(
      raw.score_factors ?? 'Hazard Severity • Local Commuter Exposure • Public Safety Risk'
    )
      .trim()
      .slice(0, 260),
    linked_hazards: Array.isArray(raw.linked_hazards)
      ? raw.linked_hazards
          .map((item) => String(item ?? '').trim())
          .filter(Boolean)
          .slice(0, 3)
      : [],
  };
}

export function buildSdkParts(input: TriageRequestInput): Array<
  | { text: string }
  | { inlineData: { mimeType: string; data: string } }
> {
  const city = String(input.city ?? 'Detected Municipality').trim().slice(0, 120);
  const ward = String(input.ward ?? 'Local Ward').trim().slice(0, 120);
  const lat = Number.isFinite(input.lat) ? Number(input.lat).toFixed(5) : '0.00000';
  const lng = Number.isFinite(input.lng) ? Number(input.lng).toFixed(5) : '0.00000';
  const extraNotes = String(input.notes ?? '').trim().slice(0, MAX_TEXT_LENGTH);

  const sdkParts: Array<
    | { text: string }
    | { inlineData: { mimeType: string; data: string } }
  > = [];

  const incomingParts = Array.isArray(input.parts) ? input.parts.slice(0, 4) : [];
  let hasImage = false;
  let hasUserText = false;

  for (const part of incomingParts) {
    if (!part || typeof part !== 'object') continue;
    if (typeof part.text === 'string' && part.text.trim()) {
      sdkParts.push({ text: part.text.trim().slice(0, MAX_TEXT_LENGTH) });
      hasUserText = true;
    }
    const inline = part.inlineData ?? part.inline_data;
    if (inline && typeof inline === 'object') {
      const mimeType = String(
        ('mimeType' in inline ? inline.mimeType : undefined) ??
          ('mime_type' in inline ? inline.mime_type : undefined) ??
          ''
      ).toLowerCase();
      const data = String(inline.data ?? '').trim();
      // SECURITY: Validate base64 alphabet in addition to MIME allowlist and size cap
      if (
        ALLOWED_IMAGE_MIME_TYPES.has(mimeType) &&
        data.length > 0 &&
        data.length <= MAX_BASE64_LENGTH &&
        /^[A-Za-z0-9+/=]+$/.test(data)
      ) {
        sdkParts.push({ inlineData: { mimeType, data } });
        hasImage = true;
      }
    }
  }

  if (!hasUserText) {
    const contextPrompt = `Analyze this civic hazard report at ${ward}, ${city} (GPS: ${lat}, ${lng}).${
      extraNotes ? ` Citizen report: "${extraNotes}".` : ''
    }${
      hasImage
        ? ' Inspect the attached image carefully.'
        : ' No photo is attached; triage directly from the citizen description.'
    }`;
    sdkParts.unshift({ text: contextPrompt });
  }

  return sdkParts;
}

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function runCivicTriageWithGemini(
  input: TriageRequestInput
): Promise<{ result: TriageResult; model: string }> {
  const ai = createGeminiClient();
  if (!ai) {
    const err = new Error(
      'GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY in your hosting Environment Variables (e.g. Vercel Project Settings > Environment Variables or AI Studio Settings > Secrets) and redeploy.'
    );
    (err as Error & { statusCode?: number }).statusCode = 503;
    throw err;
  }

  const sdkParts = buildSdkParts(input);
  if (sdkParts.length === 0) {
    const err = new Error('Please provide a hazard image or text description to analyze.');
    (err as Error & { statusCode?: number }).statusCode = 400;
    throw err;
  }

  const systemInstruction =
    'You are CivicPulse AI, a municipal civic triage engine. Evaluate public infrastructure, road, electrical, drainage, and sanitation hazards accurately and return structured JSON matching the schema. If an uploaded photo clearly shows a selfie, meme, or unrelated indoor item with no civic complaint text, set is_valid_civic_issue to false and give a polite rejection_reason. If a diagram, illustration, or valid civic description is provided, triage it constructively as a valid civic issue.';

  let lastError: unknown;
  const candidateModels = [GEMINI_MODEL, FALLBACK_GEMINI_MODEL];

  for (const modelName of candidateModels) {
    let shouldTryNextModel = false;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const config: Record<string, unknown> = {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: TRIAGE_RESPONSE_SCHEMA,
        };
        if (modelName === GEMINI_MODEL) {
          config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
        }

        const response = await ai.models.generateContent({
          model: modelName,
          contents: { parts: sdkParts },
          config,
        });

        const rawText = (response.text ?? '').trim();
        if (!rawText) {
          throw new Error('Gemini returned an empty response.');
        }
        const parsed = JSON.parse(rawText) as Record<string, unknown>;
        return {
          result: normalizeTriageResult(parsed),
          model: modelName,
        };
      } catch (error) {
        lastError = error;
        const status =
          typeof error === 'object' && error !== null && 'status' in error
            ? Number((error as { status?: number }).status)
            : 500;
        const msg = error instanceof Error ? error.message : '';
        if (status === 404 || /NOT_FOUND|is not found for API version|model.*not found/i.test(msg)) {
          shouldTryNextModel = true;
          break;
        }
        if (status === 429 || status >= 500) {
          if (attempt === 0) {
            await sleep(600);
            continue;
          }
        }
        break;
      }
    }
    if (!shouldTryNextModel) break;
  }

  const message =
    lastError instanceof Error ? lastError.message : 'Upstream Gemini API request failed.';
  const mappedError = new Error('AI triage service temporarily unavailable. Please retry shortly.') as Error & {
    statusCode?: number;
  };
  if (/API_KEY_INVALID|API key not valid|PERMISSION_DENIED|403/i.test(message)) {
    mappedError.statusCode = 401;
    mappedError.message = 'AI service authentication failed. Please contact the administrator.';
  } else if (/RESOURCE_EXHAUSTED|429/i.test(message)) {
    mappedError.statusCode = 429;
    mappedError.message = 'AI triage rate limit reached. Please retry in a moment.';
  } else {
    // SECURITY: Avoid leaking raw upstream SDK/network error internals to callers
    mappedError.statusCode = 502;
  }
  throw mappedError;
}

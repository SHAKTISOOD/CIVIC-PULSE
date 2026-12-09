import type { CivicTicket, TriageAnalysis } from './civicLogic';

declare global {
  interface Window {
    L?: {
      map: (el: HTMLElement, opts?: Record<string, unknown>) => LeafletMap;
      tileLayer: (url: string, opts?: Record<string, unknown>) => LeafletLayer;
      layerGroup: () => LeafletLayerGroup;
      marker: (latlng: [number, number], opts?: Record<string, unknown>) => LeafletMarker;
      circle: (latlng: [number, number], opts?: Record<string, unknown>) => LeafletLayer;
    };
    jspdf?: {
      jsPDF: new () => {
        setFillColor: (r: number, g: number, b: number) => void;
        rect: (x: number, y: number, w: number, h: number, style?: string) => void;
        setTextColor: (r: number, g: number, b: number) => void;
        setFontSize: (s: number) => void;
        text: (text: string | string[], x: number, y: number) => void;
        addImage: (img: string, fmt: string, x: number, y: number, w: number, h: number) => void;
        splitTextToSize: (text: string, width: number) => string[];
        save: (filename: string) => void;
      };
    };
    QRCode?: new (el: HTMLElement, opts: { text: string; width: number; height: number }) => unknown;
    SpeechRecognition?: new () => SpeechRecognitionInstance;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
  }
}

export interface SpeechRecognitionInstance {
  lang: string;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
}

export interface LeafletLayer {
  addTo(target: LeafletMap | LeafletLayerGroup): this;
  bindPopup(html: string): this;
}

export interface LeafletLayerGroup extends LeafletLayer {
  clearLayers: () => void;
}

export interface LeafletMarker extends LeafletLayer {
  on: (event: string, fn: () => void) => void;
  getLatLng: () => { lat: number; lng: number };
  setLatLng: (latlng: [number, number]) => void;
}

export interface LeafletMap {
  setView: (latlng: [number, number], zoom: number) => LeafletMap;
  flyTo: (latlng: [number, number], zoom: number) => void;
  on: (event: string, fn: (e: { latlng: { lat: number; lng: number } }) => void) => void;
  removeLayer: (layer: LeafletLayer) => void;
  hasLayer: (layer: LeafletLayer) => boolean;
  invalidateSize: () => void;
  remove: () => void;
}

export function safeJsonParse<T>(raw: string | null, fallback: T): T {
  try {
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

// SECURITY: Strict allowlist for uploaded image MIME types (blocks image/svg+xml script payloads)
export const ALLOWED_UPLOAD_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);
export const MAX_UPLOAD_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

// SECURITY: Validate raster image data URLs loaded from storage or backend
export function isSafeRasterDataUrl(raw: unknown): boolean {
  return (
    typeof raw === 'string' &&
    raw.length <= 700_000 &&
    /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(raw.trim())
  );
}

// SECURITY: Sanitize phone numbers before interpolating into external https://wa.me/ URLs
export function sanitizeWhatsAppPhone(phone: string): string {
  return String(phone ?? '').replace(/\D/g, '').slice(0, 18);
}

export async function extractExifGps(
  file: File
): Promise<{ lat: number; lng: number } | null> {
  try {
    const buf = await file.slice(0, 131072).arrayBuffer();
    const view = new DataView(buf);
    if (view.getUint16(0, false) !== 0xffd8) return null;
    let offset = 2;
    while (offset < view.byteLength - 4) {
      const marker = view.getUint16(offset, false);
      offset += 2;
      if (
        marker === 0xffe1 &&
        view.getUint32(offset + 2, false) === 0x45786966
      ) {
        const tiff = offset + 8;
        const le = view.getUint16(tiff, false) === 0x4949;
        const ifd0 = tiff + view.getUint32(tiff + 4, le);
        // SECURITY: Bound untrusted EXIF IFD entry counts to prevent malformed-file CPU DoS
        const entries = Math.min(128, view.getUint16(ifd0, le));
        for (let i = 0; i < entries; i++) {
          const ent = ifd0 + 2 + i * 12;
          if (ent + 12 > view.byteLength) break;
          if (view.getUint16(ent, le) === 0x8825) {
            const gpsIfd = tiff + view.getUint32(ent + 8, le);
            const gCount = Math.min(64, view.getUint16(gpsIfd, le));
            let latRef = 'N';
            let lngRef = 'E';
            let latArr: number[] | null = null;
            let lngArr: number[] | null = null;
            const readRat = (off: number) =>
              [0, 1, 2].map(
                (k) =>
                  view.getUint32(off + k * 8, le) /
                  (view.getUint32(off + k * 8 + 4, le) || 1)
              );
            for (let j = 0; j < gCount; j++) {
              const gEnt = gpsIfd + 2 + j * 12;
              if (gEnt + 12 > view.byteLength) break;
              const tag = view.getUint16(gEnt, le);
              if (tag === 1) latRef = String.fromCharCode(view.getUint8(gEnt + 8));
              if (tag === 2) latArr = readRat(tiff + view.getUint32(gEnt + 8, le));
              if (tag === 3) lngRef = String.fromCharCode(view.getUint8(gEnt + 8));
              if (tag === 4) lngArr = readRat(tiff + view.getUint32(gEnt + 8, le));
            }
            if (latArr && lngArr) {
              const lat =
                (latArr[0] + latArr[1] / 60 + latArr[2] / 3600) *
                (latRef === 'S' ? -1 : 1);
              const lng =
                (lngArr[0] + lngArr[1] / 60 + lngArr[2] / 3600) *
                (lngRef === 'W' ? -1 : 1);
              // SECURITY: Reject NaN or out-of-range GPS coordinates parsed from EXIF
              if (
                Number.isFinite(lat) &&
                Number.isFinite(lng) &&
                lat >= -90 &&
                lat <= 90 &&
                lng >= -180 &&
                lng <= 180
              ) {
                return { lat, lng };
              }
            }
          }
        }
      }
      const segmentLen = view.getUint16(offset, false);
      if (segmentLen < 2) break;
      offset += segmentLen;
    }
  } catch {
    // Ignore non-EXIF files
  }
  return null;
}

export function compressAndAnonymizeImage(
  file: File,
  blurFacesPlates: boolean
): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const maxDim = 1280;
      let w = img.width;
      let h = img.height;
      if (w > maxDim || h > maxDim) {
        if (w > h) {
          h = Math.round((h * maxDim) / w);
          w = maxDim;
        } else {
          w = Math.round((w * maxDim) / h);
          h = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        URL.revokeObjectURL(url);
        reject(new Error('Canvas context unavailable'));
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      if (blurFacesPlates) {
        ctx.save();
        ctx.filter = 'blur(6px)';
        ctx.drawImage(
          canvas,
          0,
          0,
          w,
          Math.round(h * 0.16),
          0,
          0,
          w,
          Math.round(h * 0.16)
        );
        ctx.restore();
      }
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = reject;
    img.src = url;
  });
}

export function compressDataUrlForStorage(
  dataUrl: string,
  maxDim = 800,
  quality = 0.72
): Promise<string> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) {
    return Promise.resolve('');
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      let w = img.naturalWidth || img.width || maxDim;
      let h = img.naturalHeight || img.height || maxDim;
      if (w > maxDim || h > maxDim) {
        if (w > h) {
          h = Math.round((h * maxDim) / w);
          w = maxDim;
        } else {
          w = Math.round((w * maxDim) / h);
          h = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve('');
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => resolve('');
    img.src = dataUrl;
  });
}

export function rasterizeDataUrlToJpeg(dataUrl: string): Promise<string | null> {
  if (dataUrl.startsWith('data:image/jpeg') || dataUrl.startsWith('data:image/png')) {
    return Promise.resolve(dataUrl);
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width || 400;
      canvas.height = img.height || 220;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(null);
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

const IDB_NAME = 'CivicPulseOfflineDB';

function openQueueDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('queue', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function enqueueOfflineTicket(ticket: CivicTicket): Promise<void> {
  try {
    const db = await openQueueDB();
    await new Promise<void>((res) => {
      const tx = db.transaction('queue', 'readwrite');
      tx.objectStore('queue').put(ticket);
      tx.oncomplete = () => res();
    });
  } catch {
    // Ignore IndexedDB unavailability
  }
}

export async function getOfflineQueue(): Promise<CivicTicket[]> {
  try {
    const db = await openQueueDB();
    return await new Promise<CivicTicket[]>((res) => {
      const tx = db.transaction('queue', 'readonly');
      const req = tx.objectStore('queue').getAll();
      req.onsuccess = () => res((req.result as CivicTicket[]) || []);
      req.onerror = () => res([]);
    });
  } catch {
    return [];
  }
}

// FIX: Allow removing synced tickets from IndexedDB offline queue after confirmed backend persistence
export async function removeOfflineTicket(id: string): Promise<void> {
  try {
    const db = await openQueueDB();
    await new Promise<void>((res) => {
      const tx = db.transaction('queue', 'readwrite');
      tx.objectStore('queue').delete(id);
      tx.oncomplete = () => res();
      tx.onerror = () => res();
    });
  } catch {
    // Ignore IndexedDB unavailability
  }
}

export async function reverseGeocodeLocation(
  lat: number,
  lng: number
): Promise<{ city: string; ward: string }> {
  try {
    const apiRes = await fetch(`/api/geocode?lat=${lat}&lng=${lng}`).catch(() => null);
    if (apiRes && apiRes.ok) {
      const data = (await apiRes.json()) as {
        address?: Record<string, string | undefined>;
      };
      const addr = data?.address || {};
      const city =
        addr.city ||
        addr.town ||
        addr.village ||
        addr.county ||
        addr.state_district ||
        'Detected Municipality';
      const region = addr.state || addr.country || '';
      const locality =
        addr.suburb ||
        addr.neighbourhood ||
        addr.road ||
        addr.residential ||
        'Geo-Zone 1';
      const postcode = addr.postcode ? ` (${addr.postcode})` : '';
      return {
        city: region ? `${city}, ${region}` : city,
        ward: `${locality}${postcode}`,
      };
    }
  } catch {
    // Fall back to coordinate grid label
  }
  return {
    city: `Geo-Grid (${lat.toFixed(2)}°, ${lng.toFixed(2)}°)`,
    ward: `Sector ${(Math.abs(Math.round(lat * 100)) % 99) + 1}`,
  };
}

export function triggerFileDownload(content: string, mimeType: string, filename: string): void {
  const a = document.createElement('a');
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function generatePdfWithQr(params: {
  customTickets?: CivicTicket[] | null;
  analysis?: TriageAnalysis | null;
  city: string;
  ward: string;
  lat: number;
  lng: number;
  imageDataUrl: string;
  grievanceText: string;
}): { ok: boolean; message: string } {
  if (!window.jspdf) {
    return { ok: false, message: 'PDF generator initializing...' };
  }
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF();
  doc.setFillColor(10, 28, 74);
  doc.rect(0, 0, 210, 28, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.text('CivicPulse AI — Municipal Escalation Dossier', 14, 17);
  doc.setFontSize(10);
  doc.text(`Generated: ${new Date().toLocaleString()}`, 14, 24);
  doc.setTextColor(15, 23, 42);

  if (Array.isArray(params.customTickets)) {
    doc.setFontSize(12);
    doc.text(
      `Master Municipal Registry Summary (${params.customTickets.length} tickets)`,
      14,
      38
    );
    let y = 48;
    params.customTickets.slice(0, 22).forEach((t) => {
      doc.setFontSize(9.5);
      doc.text(`${t.id} | ${t.cat} | ${t.ward} | Sev: ${t.sev}/100 | ${t.st}`, 14, y);
      y += 7;
    });
    doc.save('CivicPulse-Admin-Report.pdf');
    return { ok: true, message: 'Downloaded Admin PDF Report' };
  }

  const rep = params.analysis;
  if (!rep) return { ok: false, message: 'No active analysis to export.' };
  doc.setFontSize(11);
  doc.text(
    `GeoMap Location: ${params.ward}, ${params.city} (${params.lat.toFixed(5)}, ${params.lng.toFixed(5)})`,
    14,
    38
  );
  doc.text(
    `Category: ${rep.category} — ${rep.sub_category} | Severity: ${rep.severity}/100 (${rep.tier})`,
    14,
    45
  );
  doc.text(
    `Department: ${rep.department} | SLA: ${rep.SLA} | Est. Cost: INR ${rep.estimated_cost_inr}`,
    14,
    52
  );

  try {
    doc.addImage(params.imageDataUrl, 'JPEG', 14, 58, 90, 52);
  } catch {
    // Ignore non-JPEG preview image in PDF
  }

  if (window.QRCode) {
    const qrDiv = document.createElement('div');
    new window.QRCode(qrDiv, {
      text: `https://www.openstreetmap.org/?mlat=${params.lat}&mlon=${params.lng}#map=17/${params.lat}/${params.lng}`,
      width: 96,
      height: 96,
    });
    const qrCanvas = qrDiv.querySelector('canvas');
    if (qrCanvas) {
      doc.addImage(qrCanvas.toDataURL('image/png'), 'PNG', 155, 58, 38, 38);
      doc.setFontSize(8);
      doc.text('Scan for GeoMap Pin', 156, 101);
    }
  }

  doc.setFontSize(10);
  const lines = doc.splitTextToSize(params.grievanceText, 180);
  doc.text(lines, 14, 120);
  doc.save(`${rep.id}-Escalation-Dossier.pdf`);
  return {
    ok: true,
    message: `Downloaded ${rep.id}-Escalation-Dossier.pdf with GeoMap QR`,
  };
}

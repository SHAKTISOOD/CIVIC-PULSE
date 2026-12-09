import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import { AdminPortal } from './components/AdminPortal';
import { GeoMapCard } from './components/GeoMapCard';
import { GeoPickerModal } from './components/GeoPickerModal';
import { TicketDrawerModal } from './components/TicketDrawerModal';
// ANIM: Lightweight IntersectionObserver & requestAnimationFrame count-up hooks
import { useCountUp, useInViewOnce } from './lib/useMotionEffects';
import {
  ALLOWED_UPLOAD_IMAGE_TYPES,
  MAX_UPLOAD_FILE_BYTES,
  compressAndAnonymizeImage,
  compressDataUrlForStorage,
  enqueueOfflineTicket,
  extractExifGps,
  generatePdfWithQr,
  getOfflineQueue,
  isSafeRasterDataUrl,
  removeOfflineTicket,
  reverseGeocodeLocation,
  safeJsonParse,
  sanitizeWhatsAppPhone,
  triggerFileDownload,
} from './lib/browserUtils';
import {
  DEFAULT_COORDS,
  DEFAULT_DEPTS,
  DEFAULT_OFFICERS,
  I18N,
  SAMPLE_DESCRIPTIONS,
  SAMPLE_IMAGES,
  TICKET_STAGES,
  TOUR_STEPS,
  TREND_PATHS,
  buildCsvContent,
  buildGrievanceLetter,
  buildTsvContent,
  computeCategoryBreakdown,
  computeDashboardMetrics,
  computeEscalationLevel,
  computeSmartTriage,
  detectHotspot,
  findNearbyDuplicate,
  generateCollisionSafeTicketId,
  generateUniqueTicketId,
  getGaugeOffset,
  getStatusColor,
  haversineMeters,
  isEmergencyHazard,
  seedTicketsNear,
  validateCitizenNotes,
  type CivicTicket,
  type DeptInfo,
  type HazardCategory,
  type InputMode,
  type NavView,
  type OfficerRecord,
  type SampleKey,
  type TrendRange,
  type UiLang,
  type UrgencyLevel,
  type UserRole,
} from './lib/civicLogic';

const ADMIN_ROUTE = '#/command-access';

const CATEGORY_ICONS: Record<HazardCategory, string> = {
  Road: '🚧',
  Electrical: '⚡',
  Drainage: '💧',
  Sanitation: '🗑️',
};

const RESOURCE_ICONS = ['👷', '🚜', '📅'];

// SEO: Unique, keyword-optimized titles (50-60 chars) and meta descriptions (150-160 chars) per SPA view
const VIEW_SEO_META: Record<NavView, { title: string; description: string }> = {
  dashboard: {
    title: 'CivicPulse AI – Civic Hazard Reporting & Municipal Triage',
    description:
      'Report road potholes, live wires, waterlogging, and sanitation hazards with GPS GeoMap pinning, instant severity triage, and trilingual municipal dispatch.',
  },
  ledger: {
    title: 'Live Civic Ledger – Municipal Complaints | CivicPulse AI',
    description:
      'Browse the real-time municipal escalation ledger of reported potholes, electrical faults, drainage floods, and sanitation tickets with SLA countdown timers.',
  },
  tracker: {
    title: 'Track Civic Complaint Status & Impact | CivicPulse AI',
    description:
      'Track any municipal complaint by Incident ID, inspect SLA escalation stages, verify before-and-after civic repairs, and view your Civic Guardian impact score.',
  },
  analytics: {
    title: 'Municipal Department Analytics & SLA | CivicPulse AI',
    description:
      'Monitor municipal department resolution metrics, geo-zone civic health scores, category breakdowns, and predictive infrastructure alerts on CivicPulse AI.',
  },
  about: {
    title: 'About CivicPulse AI – Citizen Civic Reporting Field Guide',
    description:
      'Learn how CivicPulse AI combines automatic GPS GeoMap pinpointing, offline IndexedDB queuing, and trilingual PDF+QR municipal dossiers for safer cities.',
  },
};

export default function App() {
  // Navigation & global UI preferences
  const [activeView, setActiveView] = useState<NavView>('dashboard');
  const [uiLang, setUiLang] = useState<UiLang>('en');
  const [letterLang, setLetterLang] = useState<UiLang>('en');
  const [role, setRole] = useState<UserRole>('citizen');
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [largeText, setLargeText] = useState(false);

  // Location & GeoMap state
  const [city, setCity] = useState('Detecting Municipality…');
  const [ward, setWard] = useState('Acquiring GeoMap Locality…');
  const [lat, setLat] = useState(DEFAULT_COORDS.lat);
  const [lng, setLng] = useState(DEFAULT_COORDS.lng);
  const [accuracyMeters, setAccuracyMeters] = useState(0);
  const [locSource, setLocSource] = useState('Acquiring GPS…');
  const [geoPickerOpen, setGeoPickerOpen] = useState(false);

  // Capture / Report Composer state
  const [inputMode, setInputMode] = useState<InputMode>('photo');
  const [selectedCategory, setSelectedCategory] = useState<HazardCategory>('Road');
  const [urgency, setUrgency] = useState<UrgencyLevel>('critical');
  const [selectedSample, setSelectedSample] = useState<SampleKey>('pothole');
  const [isCustomUpload, setIsCustomUpload] = useState(false);
  const [imageDataUrl, setImageDataUrl] = useState<string>(SAMPLE_IMAGES.pothole);
  const [imgMetaBadge, setImgMetaBadge] = useState('Sample Ready');
  const [isDragging, setIsDragging] = useState(false);
  const [voiceLang, setVoiceLang] = useState('en-IN');
  const [description, setDescription] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [blurPrivacy, setBlurPrivacy] = useState(true);
  const [anonymousMode, setAnonymousMode] = useState(false);
  const [consentChecked, setConsentChecked] = useState(true);
  const [spoofDistanceKm, setSpoofDistanceKm] = useState<number | null>(null);

  // Smart Triage & Dispatch state
  const [submitting, setSubmitting] = useState(false);
  const [showWhyScore, setShowWhyScore] = useState(false);
  const [recentTimestamps, setRecentTimestamps] = useState<number[]>([]);
  const [grievanceDraft, setGrievanceDraft] = useState('');
  const [lastDispatchedTicket, setLastDispatchedTicket] = useState<{
    id: string;
    deptName: string;
    waUrl: string;
    syncedToCloud: boolean;
  } | null>(null);
  const [dismissedDupId, setDismissedDupId] = useState<string | null>(null);

  // Tickets, points, departments, officers & audit logs
  const [points, setPoints] = useState<number>(() =>
    Number(localStorage.getItem('cp_points') || 140)
  );
  const [tickets, setTickets] = useState<CivicTicket[]>(() => {
    const saved = safeJsonParse<CivicTicket[]>(localStorage.getItem('cp_tickets_v4'), []);
    if (saved.length > 0) {
      // SECURITY: Strip any tampered/non-raster photoData URLs restored from localStorage
      return saved.map((t) => ({
        ...t,
        photoData: t.photoData && isSafeRasterDataUrl(t.photoData) ? t.photoData : '',
      }));
    }
    return seedTicketsNear(
      DEFAULT_COORDS.lat,
      DEFAULT_COORDS.lng,
      'New Delhi, Delhi',
      'Raisina Hill (110001)'
    );
  });
  const [depts, setDepts] = useState<Record<HazardCategory, DeptInfo>>(() =>
    safeJsonParse<Record<HazardCategory, DeptInfo>>(
      localStorage.getItem('cp_depts_v1'),
      DEFAULT_DEPTS
    )
  );
  const [officers, setOfficers] = useState<OfficerRecord[]>(() =>
    safeJsonParse<OfficerRecord[]>(
      localStorage.getItem('cp_officers_v1'),
      DEFAULT_OFFICERS
    )
  );
  const [auditLogs, setAuditLogs] = useState<string[]>(() =>
    safeJsonParse<string[]>(localStorage.getItem('cp_admin_audit'), [])
  );

  // Modals, analytics, search, tracker & connectivity
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [trendRange, setTrendRange] = useState<TrendRange>('7D');
  const [trackInput, setTrackInput] = useState('');
  const [trackNotFound, setTrackNotFound] = useState<string | null>(null);
  const [baSlider, setBaSlider] = useState(50);
  const [tourOpen, setTourOpen] = useState(false);
  const [tourIdx, setTourIdx] = useState(0);
  const [adminGateOpen, setAdminGateOpen] = useState(
    () => window.location.hash === ADMIN_ROUTE
  );
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const [queuedCount, setQueuedCount] = useState(0);
  const [toast, setToast] = useState<{ msg: string; isError: boolean } | null>(null);

  // Refs
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const secretClicksRef = useRef(0);
  const secretTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestCoordsRef = useRef({ lat, lng });
  latestCoordsRef.current = { lat, lng };

  const showToast = useCallback((msg: string, isError = false) => {
    setToast({ msg, isError });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3800);
  }, []);

  // Persist local state
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    document.documentElement.dataset.largeText = String(largeText);
  }, [largeText]);

  // SEO: Dynamically sync document title, meta description, OG/Twitter tags, canonical URL, and html lang for SPA views
  useEffect(() => {
    const meta = VIEW_SEO_META[activeView] || VIEW_SEO_META.dashboard;
    document.title = meta.title;
    document.documentElement.lang =
      uiLang === 'hi' ? 'hi-IN' : uiLang === 'pa' ? 'pa-IN' : 'en-IN';

    const setMetaTag = (attr: 'name' | 'property', key: string, content: string) => {
      let el = document.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(attr, key);
        document.head.appendChild(el);
      }
      el.setAttribute('content', content);
    };

    const canonicalUrl = `${window.location.origin}${window.location.pathname}`;
    let canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.setAttribute('rel', 'canonical');
      document.head.appendChild(canonical);
    }
    canonical.setAttribute('href', canonicalUrl);

    setMetaTag('name', 'description', meta.description);
    setMetaTag('property', 'og:title', meta.title);
    setMetaTag('property', 'og:description', meta.description);
    setMetaTag('property', 'og:url', canonicalUrl);
    setMetaTag('name', 'twitter:title', meta.title);
    setMetaTag('name', 'twitter:description', meta.description);
  }, [activeView, uiLang]);

  useEffect(() => {
    localStorage.setItem('cp_tickets_v4', JSON.stringify(tickets));
  }, [tickets]);

  useEffect(() => {
    localStorage.setItem('cp_points', String(points));
  }, [points]);

  useEffect(() => {
    localStorage.setItem('cp_depts_v1', JSON.stringify(depts));
  }, [depts]);

  useEffect(() => {
    localStorage.setItem('cp_officers_v1', JSON.stringify(officers));
  }, [officers]);

  useEffect(() => {
    localStorage.setItem('cp_admin_audit', JSON.stringify(auditLogs.slice(0, 100)));
  }, [auditLogs]);

  // Instant deterministic Smart Triage derived live from composer inputs
  const nextDraftTicketId = useMemo(
    () => lastDispatchedTicket?.id ?? generateUniqueTicketId(tickets),
    [tickets, lastDispatchedTicket?.id]
  );

  const analysis = useMemo(
    () =>
      computeSmartTriage({
        category: selectedCategory,
        urgency,
        notes: description,
        ward,
        city,
        hasPhoto: isCustomUpload,
        depts,
        id: nextDraftTicketId,
      }),
    [selectedCategory, urgency, description, ward, city, isCustomUpload, depts, nextDraftTicketId]
  );

  // Keep grievance letter synced when inputs change
  useEffect(() => {
    const dept = depts[analysis.category] || depts.Road;
    setGrievanceDraft(
      buildGrievanceLetter({
        analysis,
        dept,
        city,
        ward,
        lat,
        lng,
        lang: letterLang,
        anonymous: anonymousMode,
      })
    );
  }, [analysis, depts, city, ward, lat, lng, letterLang, anonymousMode]);

  // Sync queue & network status
  const refreshQueueCount = useCallback(async () => {
    const q = await getOfflineQueue();
    setQueuedCount(q.length);
  }, []);

  const syncTicketToBackend = useCallback(
    async (ticket: CivicTicket): Promise<{ ok: boolean; reason?: string }> => {
      if (!navigator.onLine) {
        await enqueueOfflineTicket(ticket);
        await refreshQueueCount();
        return { ok: false, reason: 'offline' };
      }
      try {
        const res = await fetch('/api/tickets', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({ ticket }),
        });
        const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
        if (!res.ok || !data.ok) {
          throw new Error(data.error || `HTTP ${res.status}`);
        }
        return { ok: true };
      } catch (e) {
        await enqueueOfflineTicket(ticket);
        await refreshQueueCount();
        return { ok: false, reason: e instanceof Error ? e.message : 'sync-failed' };
      }
    },
    [refreshQueueCount]
  );

  // FIX: Flush IndexedDB offline-queued queries back to POST /api/tickets when online so queued queries are never lost
  const flushOfflineQueue = useCallback(async (): Promise<number> => {
    if (!navigator.onLine) return 0;
    const queued = await getOfflineQueue();
    if (queued.length === 0) return 0;
    let flushed = 0;
    for (const ticket of queued) {
      try {
        const res = await fetch('/api/tickets', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({ ticket }),
        });
        const data = (await res.json().catch(() => ({}))) as { ok?: boolean };
        if (res.ok && data.ok) {
          await removeOfflineTicket(ticket.id);
          flushed += 1;
        }
      } catch {
        // Keep remaining items queued until backend recovers
        break;
      }
    }
    await refreshQueueCount();
    return flushed;
  }, [refreshQueueCount]);

  const loadTicketsFromBackend = useCallback(async () => {
    if (!navigator.onLine) return;
    try {
      const res = await fetch('/api/tickets?limit=500', {
        headers: { Accept: 'application/json' },
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        tickets?: Array<{ ticket_data?: CivicTicket }>;
      };
      if (!res.ok || !data.ok || !Array.isArray(data.tickets) || data.tickets.length === 0) {
        return;
      }
      const cloudTickets = data.tickets
        .map((row) => row.ticket_data)
        .filter((item): item is CivicTicket => Boolean(item && item.id));
      if (cloudTickets.length === 0) return;

      setTickets((prev) => {
        const merged = new Map(prev.map((t) => [t.id, t]));
        for (const ct of cloudTickets) {
          merged.set(ct.id, { ...merged.get(ct.id), ...ct });
        }
        return [...merged.values()].sort(
          (a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0)
        );
      });

      const deptRes = await fetch('/api/departments', {
        headers: { Accept: 'application/json' },
      });
      const deptData = (await deptRes.json().catch(() => ({}))) as {
        ok?: boolean;
        departments?: Array<{
          catKey: HazardCategory;
          name: string;
          email?: string;
          phone?: string;
          helpline: string;
        }>;
      };
      if (deptRes.ok && deptData.ok && Array.isArray(deptData.departments) && deptData.departments.length > 0) {
        setDepts((prev) => {
          const next = { ...prev };
          for (const d of deptData.departments ?? []) {
            if (next[d.catKey]) {
              next[d.catKey] = {
                ...next[d.catKey],
                name: d.name || next[d.catKey].name,
                helpline: d.helpline || next[d.catKey].helpline,
                email: d.email || next[d.catKey].email,
                phone: d.phone || next[d.catKey].phone,
              };
            }
          }
          return next;
        });
      }
    } catch {
      // Offline or unreachable backend
    }
  }, []);

  const applyGeoLocation = useCallback(
    async (
      nextLat: number,
      nextLng: number,
      sourceLabel: string,
      accuracy = 0
    ) => {
      const rLat = +Number(nextLat).toFixed(5);
      const rLng = +Number(nextLng).toFixed(5);
      setLat(rLat);
      setLng(rLng);
      setAccuracyMeters(accuracy);
      setLocSource(sourceLabel);

      const geo = await reverseGeocodeLocation(rLat, rLng);
      setCity(geo.city);
      setWard(geo.ward);

      setTickets((prev) => {
        if (prev.length > 0) return prev;
        return seedTicketsNear(rLat, rLng, geo.city, geo.ward);
      });
    },
    []
  );

  const autoDetectGeoLocation = useCallback(
    (silent = false) => {
      setCity('Acquiring GeoMap GPS…');
      setLocSource('Locating…');
      if (!navigator.geolocation) {
        void applyGeoLocation(DEFAULT_COORDS.lat, DEFAULT_COORDS.lng, 'GeoMap Pin', 0);
        if (!silent) {
          showToast('Browser GPS unavailable — click GeoMap to drop pin.', true);
        }
        return;
      }
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          await applyGeoLocation(
            pos.coords.latitude,
            pos.coords.longitude,
            'Live GeoMap GPS',
            pos.coords.accuracy
          );
          if (!silent) showToast('GeoMap locked to your live GPS coordinates.');
        },
        async () => {
          await applyGeoLocation(DEFAULT_COORDS.lat, DEFAULT_COORDS.lng, 'GeoMap Pin', 0);
          if (!silent) {
            showToast('Enable location access or click GeoMap to set exact spot.', true);
          }
        },
        { enableHighAccuracy: true, timeout: 7000, maximumAge: 30000 }
      );
    },
    [applyGeoLocation, showToast]
  );

  // Initial mount effects
  useEffect(() => {
    autoDetectGeoLocation(true);
    void (async () => {
      await flushOfflineQueue();
      await refreshQueueCount();
      await loadTicketsFromBackend();
    })();

    const onOnline = () => {
      setIsOnline(true);
      void (async () => {
        const flushed = await flushOfflineQueue();
        await loadTicketsFromBackend();
        if (flushed > 0) {
          showToast(`Synced ${flushed} queued report(s) to database.`);
        }
      })();
    };
    const onOffline = () => {
      setIsOnline(false);
      void refreshQueueCount();
    };
    const onHashChange = () => {
      if (window.location.hash === ADMIN_ROUTE) {
        setAdminGateOpen(true);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        window.location.hash = ADMIN_ROUTE;
        setAdminGateOpen(true);
      }
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('hashchange', onHashChange);
    document.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('hashchange', onHashChange);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [autoDetectGeoLocation, flushOfflineQueue, loadTicketsFromBackend, refreshQueueCount, showToast]);

  // Derived data
  const metrics = useMemo(() => computeDashboardMetrics(tickets), [tickets]);
  const categoryBreakdown = useMemo(() => computeCategoryBreakdown(tickets), [tickets]);
  const hotspot = useMemo(() => detectHotspot(tickets), [tickets]);
  const nearbyDuplicate = useMemo(() => {
    const dup = findNearbyDuplicate(tickets, analysis.category, lat, lng, 50);
    if (!dup || dup.id === dismissedDupId) return null;
    return dup;
  }, [tickets, analysis.category, lat, lng, dismissedDupId]);

  const filteredLedgerTickets = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    if (!q) return tickets;
    return tickets.filter((t) =>
      `${t.id} ${t.cat} ${t.sub} ${t.ward} ${t.city} ${t.st}`
        .toLowerCase()
        .includes(q)
    );
  }, [tickets, ledgerSearch]);

  const selectedTicket = useMemo(
    () => tickets.find((t) => t.id === selectedTicketId) ?? null,
    [tickets, selectedTicketId]
  );

  const emergencyVisible = isEmergencyHazard(analysis);
  const dict = I18N[uiLang];
  const activeDept = depts[analysis.category] || depts.Road;

  // Handlers
  const handleFileSelected = async (file: File | undefined) => {
    // SECURITY: Enforce explicit raster image MIME allowlist (blocks SVG XSS) and 10 MB size cap
    if (!file || !ALLOWED_UPLOAD_IMAGE_TYPES.has(file.type.toLowerCase())) {
      showToast('Please select a valid JPG, PNG, or WebP image.', true);
      return;
    }
    if (file.size <= 0 || file.size > MAX_UPLOAD_FILE_BYTES) {
      showToast('Image exceeds the 10 MB upload limit. Please select a smaller photo.', true);
      return;
    }
    const exif = await extractExifGps(file);
    if (exif) {
      const distMeters = haversineMeters(
        latestCoordsRef.current.lat,
        latestCoordsRef.current.lng,
        exif.lat,
        exif.lng
      );
      if (distMeters > 5000) {
        setSpoofDistanceKm(+(distMeters / 1000).toFixed(1));
      } else {
        setSpoofDistanceKm(null);
      }
      await applyGeoLocation(exif.lat, exif.lng, 'Photo EXIF GPS', 0);
    } else {
      setSpoofDistanceKm(null);
    }

    try {
      const compressed = await compressAndAnonymizeImage(file, blurPrivacy);
      setImageDataUrl(compressed);
      setIsCustomUpload(true);
      setImgMetaBadge(`Compressed ${Math.round((compressed.length * 0.75) / 1024)} KB`);
      showToast(
        `Loaded "${file.name}" (${exif ? 'GeoMap auto-locked to EXIF GPS' : 'Using Live GeoMap'})`
      );
    } catch {
      showToast('Failed to process uploaded image.', true);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    void handleFileSelected(e.dataTransfer.files?.[0]);
  };

  const handleSampleClick = (key: SampleKey) => {
    setSelectedSample(key);
    setIsCustomUpload(false);
    setImageDataUrl(SAMPLE_IMAGES[key]);
    setImgMetaBadge('Preset Ready');
    setSpoofDistanceKm(null);
    setDismissedDupId(null);
    setLastDispatchedTicket(null);
    setDescription(SAMPLE_DESCRIPTIONS[key]);
    if (key === 'pothole') {
      setSelectedCategory('Road');
      setUrgency('critical');
    } else if (key === 'wires') {
      setSelectedCategory('Electrical');
      setUrgency('critical');
    } else {
      setSelectedCategory('Drainage');
      setUrgency('high');
    }
  };

  const handleResetImage = () => {
    setSelectedSample('pothole');
    setIsCustomUpload(false);
    setImageDataUrl(SAMPLE_IMAGES.pothole);
    setImgMetaBadge('Sample Ready');
    setSpoofDistanceKm(null);
    showToast('Uploaded photo removed.');
  };

  const handleStartVoice = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      setDescription('Deep pothole near main intersection causing traffic hazard');
      setLastDispatchedTicket(null);
      showToast('Speech API unsupported in this browser — sample note inserted');
      return;
    }
    const rec = new SR();
    rec.lang = voiceLang;
    setIsRecording(true);
    rec.onresult = (e) => {
      const transcript = e.results[0]?.[0]?.transcript || '';
      setDescription((prev) => (prev ? `${prev.trim()} ${transcript}` : transcript));
      setLastDispatchedTicket(null);
      showToast('Voice transcript captured');
    };
    rec.onend = () => setIsRecording(false);
    rec.start();
  };

  const handleSpeakSummary = () => {
    if (!window.speechSynthesis) {
      showToast('Text-to-speech unavailable', true);
      return;
    }
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(grievanceDraft);
    u.lang = letterLang === 'hi' ? 'hi-IN' : letterLang === 'pa' ? 'pa-IN' : 'en-IN';
    window.speechSynthesis.speak(u);
    showToast('Reading grievance summary aloud...');
  };

  const handleStartNewReport = () => {
    setLastDispatchedTicket(null);
    setDescription('');
    setIsCustomUpload(false);
    setImageDataUrl(SAMPLE_IMAGES[selectedSample]);
    setImgMetaBadge('Sample Ready');
    setSpoofDistanceKm(null);
    setDismissedDupId(null);
  };

  const handleDispatchTicket = async () => {
    if (submitting) return;
    if (!consentChecked) {
      showToast('Please check the reporting consent box first.', true);
      return;
    }

    const now = Date.now();
    const recent = recentTimestamps.filter((ts) => now - ts < 3600000);
    if (recent.length >= 15) {
      showToast('Rate limit reached (max 15 reports/hour). Please wait.', true);
      return;
    }

    const userNotes = description.trim();
    // FIX: Prevent blank submissions when user is in Text or Voice mode without a photo
    if ((inputMode === 'text' || inputMode === 'voice') && !userNotes && !isCustomUpload) {
      showToast('Please describe the civic hazard (or attach a photo) before submitting.', true);
      return;
    }
    const noteCheck = validateCitizenNotes(userNotes);
    if (!noteCheck.ok) {
      showToast(noteCheck.error || 'Invalid text input.', true);
      return;
    }

    setSubmitting(true);
    try {
      // FIX: Use collision-safe ID (real date + random suffix) so concurrent or multi-device queries never overwrite each other
      const id = generateCollisionSafeTicketId(tickets);
      const storedPhoto = isCustomUpload
        ? await compressDataUrlForStorage(imageDataUrl, 800, 0.72)
        : '';

      const dept = depts[analysis.category] || depts.Road;
      const finalLetter = grievanceDraft.includes(id)
        ? grievanceDraft
        : grievanceDraft.replace(analysis.id, id);

      const newTicket: CivicTicket = {
        id,
        city,
        cat: analysis.category,
        sub: analysis.sub_category,
        ward,
        sev: analysis.severity,
        conf: analysis.confidence,
        dept: dept.name,
        st: 'Reported',
        upvotes: 1,
        affected: analysis.affected_people_estimate,
        cost: analysis.estimated_cost_inr,
        slaHours: analysis.severity >= 90 ? 4 : analysis.severity >= 80 ? 24 : 48,
        createdAt: now,
        lat,
        lng,
        officer: 'Er. R.K. Sharma (JE)',
        rating: 0,
        notes: userNotes,
        grievanceLetter: finalLetter,
        photoData: storedPhoto,
      };

      setRecentTimestamps([...recent, now]);
      setTickets((prev) => [newTicket, ...prev]);
      setPoints((p) => p + 25);

      const waText = encodeURIComponent(
        `${finalLetter}\nGeoMap: https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`
      );
      // SECURITY: Sanitize department phone to digits only to prevent WhatsApp URL manipulation
      const safePhone = sanitizeWhatsAppPhone(dept.phone);
      const waUrl = `https://wa.me/${safePhone}?text=${waText}`;

      if (!navigator.onLine) {
        await enqueueOfflineTicket(newTicket);
        await refreshQueueCount();
        setLastDispatchedTicket({ id, deptName: dept.name, waUrl, syncedToCloud: false });
        showToast(`Offline: Saved ${id} to IndexedDB queue (+25 XP)`);
      } else {
        const saved = await syncTicketToBackend(newTicket);
        setLastDispatchedTicket({ id, deptName: dept.name, waUrl, syncedToCloud: saved.ok });
        if (saved.ok) {
          showToast(`Dispatched ${id} to ${dept.name} & synced to database (+25 XP)`);
        } else {
          // FIX: Surface the actual database sync failure clearly instead of masking it
          showToast(
            `Database save failed (${saved.reason || 'server unavailable'}). ${id} queued locally for auto-retry.`,
            true
          );
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpvoteTicket = (id: string) => {
    const existing = tickets.find((t) => t.id === id);
    if (!existing) return;
    const updated: CivicTicket = {
      ...existing,
      upvotes: existing.upvotes + 1,
      affected: existing.affected + 12,
      sev: Math.min(100, existing.sev + 1),
    };
    setTickets((prev) => prev.map((t) => (t.id === id ? updated : t)));
    void syncTicketToBackend(updated);
    showToast(`Upvoted ${id} (${updated.upvotes} citizens affected)`);
  };

  const handleAdvanceTicketStage = (id: string) => {
    const existing = tickets.find((t) => t.id === id);
    if (!existing) return;
    const idx = TICKET_STAGES.indexOf(
      existing.st as (typeof TICKET_STAGES)[number]
    );
    const nextStage = TICKET_STAGES[(idx + 1) % TICKET_STAGES.length];
    const updated: CivicTicket = { ...existing, st: nextStage };
    setTickets((prev) => prev.map((t) => (t.id === id ? updated : t)));
    void syncTicketToBackend(updated);
    showToast(`Status updated to ${updated.st}`);
  };

  const handleConfirmResolution = (id: string) => {
    const existing = tickets.find((t) => t.id === id);
    if (!existing) return;
    const updated: CivicTicket = { ...existing, st: 'Citizen-Confirmed', rating: 5 };
    setTickets((prev) => prev.map((t) => (t.id === id ? updated : t)));
    setPoints((p) => p + 50);
    void syncTicketToBackend(updated);
    showToast('Citizen confirmed resolution! +50 XP awarded.');
  };

  const handleCheckBackendHealth = async () => {
    try {
      const res = await fetch('/api/tickets?health=1', {
        headers: { Accept: 'application/json' },
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        storage?: string;
      };
      if (!res.ok || !data.ok) throw new Error('Health check failed');
      // FIX: Also flush any pending offline-queued tickets when verifying online health
      const flushed = await flushOfflineQueue();
      showToast(
        flushed > 0
          ? `Civic Registry Online (${data.storage || 'Database Synced'}) • Synced ${flushed} queued report(s)`
          : `Civic Registry Online (${data.storage || 'Database Synced'})`
      );
      await loadTicketsFromBackend();
    } catch {
      showToast('Backend unreachable (running in offline/local mode)', true);
    }
  };

  const handleExportCsv = () => {
    triggerFileDownload(buildCsvContent(tickets), 'text/csv', 'civicpulse-report.csv');
    showToast('Exported civicpulse-report.csv');
  };

  const handleExportXls = () => {
    triggerFileDownload(
      buildTsvContent(tickets),
      'application/vnd.ms-excel',
      'civicpulse-report.xls'
    );
    showToast('Exported civicpulse-report.xls');
  };

  const handleDownloadPdf = (allTickets?: CivicTicket[]) => {
    const res = generatePdfWithQr({
      customTickets: allTickets ?? null,
      analysis,
      city,
      ward,
      lat,
      lng,
      imageDataUrl,
      grievanceText: grievanceDraft,
    });
    showToast(res.message, !res.ok);
  };

  const handleTrackSearch = () => {
    const q = trackInput.trim().toUpperCase();
    const match = tickets.find((t) => t.id.toUpperCase() === q);
    if (!match) {
      setTrackNotFound(q || 'EMPTY');
      return;
    }
    setTrackNotFound(null);
    setSelectedTicketId(match.id);
  };

  const handleSecretEngineClick = () => {
    secretClicksRef.current += 1;
    if (secretTimerRef.current) clearTimeout(secretTimerRef.current);
    secretTimerRef.current = setTimeout(() => {
      secretClicksRef.current = 0;
    }, 2200);
    if (secretClicksRef.current >= 5) {
      secretClicksRef.current = 0;
      window.location.hash = ADMIN_ROUTE;
      setAdminGateOpen(true);
    }
  };

  const handleAdminOverrideTicket = async (
    ticket: CivicTicket,
    token: string
  ): Promise<boolean> => {
    try {
      const res = await fetch('/api/admin/tickets/override', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ ticket }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean };
      return Boolean(res.ok && data.ok);
    } catch {
      return false;
    }
  };

  // FIX: Hydrate admin console directly from authenticated GET /api/admin/state (including authoritative DB tickets)
  const handleHydrateAdminState = useCallback(async (token: string) => {
    try {
      const res = await fetch('/api/admin/state', {
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        tickets?: CivicTicket[];
        officers?: OfficerRecord[];
        departments?: Array<{
          catKey: HazardCategory;
          name: string;
          email?: string;
          phone?: string;
          helpline: string;
        }>;
        auditLogs?: string[];
      };
      if (!res.ok || !data.ok) return;
      if (Array.isArray(data.tickets)) {
        const queued = await getOfflineQueue();
        const merged = new Map<string, CivicTicket>();
        for (const t of data.tickets) {
          if (t && t.id) {
            merged.set(t.id, {
              ...t,
              photoData: t.photoData && isSafeRasterDataUrl(t.photoData) ? t.photoData : '',
            });
          }
        }
        for (const qt of queued) {
          if (qt && qt.id && !merged.has(qt.id)) {
            merged.set(qt.id, qt);
          }
        }
        setTickets(
          [...merged.values()].sort(
            (a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0)
          )
        );
      }
      if (Array.isArray(data.officers) && data.officers.length > 0) {
        setOfficers(data.officers);
      }
      if (Array.isArray(data.departments) && data.departments.length > 0) {
        setDepts((prev) => {
          const next = { ...prev };
          for (const d of data.departments ?? []) {
            if (next[d.catKey]) {
              next[d.catKey] = {
                ...next[d.catKey],
                name: d.name || next[d.catKey].name,
                helpline: d.helpline || next[d.catKey].helpline,
              };
            }
          }
          return next;
        });
      }
      if (Array.isArray(data.auditLogs)) {
        setAuditLogs(data.auditLogs);
      }
    } catch {
      // Keep cached state if unreachable
    }
  }, []);

  const handleAdminEscalate = (id: string, token: string) => {
    const existing = tickets.find((t) => t.id === id);
    if (!existing) return;
    const target: CivicTicket = {
      ...existing,
      createdAt: existing.createdAt - 3600000 * 30,
    };
    setTickets((prev) => prev.map((t) => (t.id === id ? target : t)));
    // FIX: Only confirm database sync after the authenticated override request succeeds
    void handleAdminOverrideTicket(target, token).then((ok) => {
      showToast(
        ok
          ? `Escalated SLA for ${id} & synced to database`
          : `Failed to sync SLA escalation for ${id} to database.`,
        !ok
      );
    });
  };

  const handleAdminForceResolve = (id: string, token: string) => {
    const existing = tickets.find((t) => t.id === id);
    if (!existing) return;
    const target: CivicTicket = { ...existing, st: 'Resolved' };
    setTickets((prev) => prev.map((t) => (t.id === id ? target : t)));
    // FIX: Only confirm database sync after the authenticated override request succeeds
    void handleAdminOverrideTicket(target, token).then((ok) => {
      showToast(
        ok
          ? `Force-resolved ${id} & synced to database`
          : `Failed to sync force-resolve for ${id} to database.`,
        !ok
      );
    });
  };

  const handleAdminAddOfficer = (email: string, dept: HazardCategory, token: string) => {
    const normalized = email.trim().toLowerCase();
    setOfficers((prev) => {
      const filtered = prev.filter((o) => o.email.toLowerCase() !== normalized);
      return [...filtered, { email: normalized, role: 'officer', dept }];
    });
    void fetch('/api/admin/officers', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ email: normalized, dept }),
    }).catch(() => {});
  };

  const handleAdminRevokeOfficer = (email: string, token: string) => {
    const normalized = email.trim().toLowerCase();
    setOfficers((prev) => prev.filter((o) => o.email.toLowerCase() !== normalized));
    void fetch('/api/admin/officers', {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ email: normalized }),
    }).catch(() => {});
  };

  const handleAdminSaveDept = (
    key: HazardCategory,
    name: string,
    helpline: string,
    token: string
  ) => {
    const current = depts[key];
    setDepts((prev) => ({
      ...prev,
      [key]: { ...prev[key], name, helpline },
    }));
    // FIX: Verify PUT /api/admin/departments response before showing database save confirmation
    void fetch('/api/admin/departments', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        catKey: key,
        name,
        helpline,
        email: current?.email ?? '',
        phone: current?.phone ?? '',
      }),
    })
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as { ok?: boolean };
        if (res.ok && data.ok) {
          showToast(`Saved ${key} department directory to database`);
        } else {
          showToast(`Failed to save ${key} department to database.`, true);
        }
      })
      .catch(() => {
        showToast(`Failed to save ${key} department to database.`, true);
      });
  };

  const handleAdminLogAudit = (actor: string, action: string, token: string) => {
    setAuditLogs((prev) => [
      `[${new Date().toLocaleString()}] ${actor} -> ${action}`,
      ...prev,
    ]);
    void fetch('/api/admin/audit', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ action }),
    }).catch(() => {});
  };

  const handleUiLangChange = (e: ChangeEvent<HTMLSelectElement>) => {
    const next = e.target.value as UiLang;
    setUiLang(next);
    setLetterLang(next);
  };

  const handleCloseAdmin = () => {
    setAdminGateOpen(false);
    if (window.location.hash === ADMIN_ROUTE) {
      window.history.replaceState(null, '', '#/');
    }
  };

  const geoZones = [
    { label: 'Core Pin (500m)', health: 76, trend: '+4%', color: '#2563eb' },
    { label: 'North Sector', health: 82, trend: '+5%', color: '#60a5fa' },
    { label: 'East Corridor', health: 69, trend: '-2%', color: '#fb923c' },
    { label: 'South Ring', health: 85, trend: '+6%', color: '#8b5cf6' },
  ];

  // ANIM: Scroll-triggered (play-once) viewport observers for charts, gauges, and bottom panels
  const kpiSection = useInViewOnce<HTMLElement>({ threshold: 0.08 });
  const gaugeSection = useInViewOnce<HTMLDivElement>({ threshold: 0.1 });
  const ledgerSection = useInViewOnce<HTMLElement>({ threshold: 0.1 });
  const analyticsSection = useInViewOnce<HTMLElement>({ threshold: 0.1 });
  const geoHealthSection = useInViewOnce<HTMLElement>({ threshold: 0.1 });

  // ANIM: Interactive hover sync between donut slices / geo-zone polygons and their legends
  const [hoveredDonutCat, setHoveredDonutCat] = useState<string | null>(null);
  const [hoveredZoneIdx, setHoveredZoneIdx] = useState<number | null>(null);

  // ANIM: Smooth count-up numbers for KPI metrics, severity gauge, confidence, and geo-zone scores
  const animTotal = useCountUp(metrics.total, kpiSection.inView, { duration: 950 });
  const animResolvedPct = useCountUp(metrics.resolvedPct, kpiSection.inView, { duration: 1000 });
  const animCritical = useCountUp(metrics.critical, kpiSection.inView, { duration: 950 });
  const animSlaPct = useCountUp(metrics.slaPct, kpiSection.inView, { duration: 1000 });
  const animTriageTime = useCountUp(Number(analysis.tt) || 0.2, kpiSection.inView, {
    duration: 900,
    decimals: 1,
  });
  const animCitizens = useCountUp(metrics.citizensHelped, kpiSection.inView, { duration: 1200 });
  const animInfraCost = useCountUp(metrics.totalCost, kpiSection.inView, { duration: 1250 });

  const animSeverity = useCountUp(analysis.severity, gaugeSection.inView, { duration: 1100 });
  const animConfidence = useCountUp(analysis.confidence, gaugeSection.inView, { duration: 1050 });
  const animAffected = useCountUp(analysis.affected_people_estimate, gaugeSection.inView, {
    duration: 1100,
  });
  const animRepairCost = useCountUp(Number(analysis.estimated_cost_inr) || 0, gaugeSection.inView, {
    duration: 1150,
  });

  const animZoneHealth = [
    useCountUp(geoZones[0].health, geoHealthSection.inView, { duration: 1050 }),
    useCountUp(geoZones[1].health, geoHealthSection.inView, { duration: 1100 }),
    useCountUp(geoZones[2].health, geoHealthSection.inView, { duration: 1150 }),
    useCountUp(geoZones[3].health, geoHealthSection.inView, { duration: 1200 }),
  ];

  return (
    <>
      {/* SIDEBAR */}
      <aside className="cp-sidebar" aria-label="CivicPulse Sidebar">
        <div className="brand-box">
          {/* SEO: Accessible role and label on brand SVG */}
          <svg
            className="brand-svg"
            viewBox="0 0 210 92"
            fill="none"
            role="img"
            aria-label="CivicPulse AI city skyline and pulse logo"
          >
            <rect x="68" y="24" width="12" height="28" rx="1.5" fill="#f8fafc" />
            <rect x="83" y="14" width="15" height="38" rx="1.5" fill="#FF9F1C" />
            <polygon points="90.5,6 86,14 95,14" fill="#FF9F1C" />
            <rect x="101" y="10" width="14" height="42" rx="1.5" fill="#f8fafc" />
            <rect x="118" y="20" width="13" height="32" rx="1.5" fill="#FF9F1C" />
            <rect x="134" y="28" width="10" height="24" rx="1.5" fill="#f8fafc" />
            <path
              d="M52 46 H74 L81 31 L89 53 L97 24 L106 50 L113 38 L122 46 H158"
              stroke="#FF9F1C"
              strokeWidth="3.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <text
              x="105"
              y="76"
              textAnchor="middle"
              fill="#ffffff"
              fontFamily="Inter,sans-serif"
              fontWeight="800"
              fontSize="22"
              letterSpacing="-0.5"
            >
              CivicPulse <tspan fill="#FF9F1C">AI</tspan>
            </text>
          </svg>
          <div className="brand-sub">Report • Analyze • Resolve</div>
        </div>

        {/* SEO: Semantic primary navigation landmark with aria-current */}
        <nav aria-label="Primary Navigation" className="flex flex-col gap-[5px]">
          <button
            type="button"
            className={`nav ${activeView === 'dashboard' ? 'on' : ''}`}
            aria-current={activeView === 'dashboard' ? 'page' : undefined}
            onClick={() => setActiveView('dashboard')}
          >
            <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12 3L2 12h3v8h6v-6h2v6h6v-8h3L12 3z" />
            </svg>
            <span>Dashboard</span>
          </button>

          <button
            type="button"
            className={`nav ${activeView === 'ledger' ? 'on' : ''}`}
            aria-current={activeView === 'ledger' ? 'page' : undefined}
            onClick={() => setActiveView('ledger')}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <rect x="3" y="4" width="18" height="6" rx="1.5" />
              <rect x="3" y="14" width="18" height="6" rx="1.5" />
              <circle cx="7" cy="7" r="1" fill="currentColor" />
              <circle cx="7" cy="17" r="1" fill="currentColor" />
            </svg>
            <span>Live Civic Ledger</span>
          </button>

          <button
            type="button"
            className={`nav ${activeView === 'tracker' ? 'on' : ''}`}
            aria-current={activeView === 'tracker' ? 'page' : undefined}
            onClick={() => setActiveView('tracker')}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="M21 21l-4.35-4.35" />
            </svg>
            <span>Track &amp; Impact</span>
          </button>

          <button
            type="button"
            className={`nav ${activeView === 'analytics' ? 'on' : ''}`}
            aria-current={activeView === 'analytics' ? 'page' : undefined}
            onClick={() => setActiveView('analytics')}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
              <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
            </svg>
            <span>Analytics</span>
          </button>

          <button
            type="button"
            className={`nav ${activeView === 'about' ? 'on' : ''}`}
            aria-current={activeView === 'about' ? 'page' : undefined}
            onClick={() => setActiveView('about')}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 16v-4M12 8h.01" />
            </svg>
            <span>About &amp; Guide</span>
          </button>
        </nav>

        <div className="sidebar-promo">
          {/* SEO: Descriptive alt, explicit width/height, lazy loading, and async decoding */}
          <img
            className="sidebar-promo-img"
            src="https://images.unsplash.com/photo-1587474260584-136574528ed5?auto=format&fit=crop&w=600&q=85"
            alt="Smart city urban skyline representing CivicPulse AI municipal infrastructure"
            width={220}
            height={228}
            loading="lazy"
            decoding="async"
            onError={(e) => {
              e.currentTarget.style.display = 'none';
            }}
          />
          <div className="promo-overlay">
            <div className="promo-title">
              Smarter City
              <br />
              Stronger Community
            </div>
            <div className="promo-divider" />
          </div>
        </div>
      </aside>

      {/* MOBILE BOTTOM NAV */}
      <nav className="mobile-nav" aria-label="Mobile Navigation">
        <button
          type="button"
          className={activeView === 'dashboard' ? 'on' : ''}
          onClick={() => setActiveView('dashboard')}
        >
          🏠<span>Home</span>
        </button>
        <button
          type="button"
          className={activeView === 'ledger' ? 'on' : ''}
          onClick={() => setActiveView('ledger')}
        >
          📋<span>Ledger</span>
        </button>
        <button
          type="button"
          onClick={() => cameraInputRef.current?.click()}
        >
          📷<span>Capture</span>
        </button>
        <button
          type="button"
          className={activeView === 'tracker' ? 'on' : ''}
          onClick={() => setActiveView('tracker')}
        >
          🔍<span>Track</span>
        </button>
      </nav>

      {/* MAIN SHELL */}
      <div className="shell">
        {emergencyVisible && (
          <div className="emergency-banner" role="alert">
            <div>
              <strong>🚨 CRITICAL LIFE-SAFETY HAZARD DETECTED:</strong>{' '}
              <span>
                {analysis.sub_category} detected at {ward}. Keep citizens clear and alert
                emergency responders immediately!
              </span>
            </div>
            <div className="emerg-calls">
              <a className="emerg-btn" href="tel:112" aria-label="Call 112 National Emergency">
                📞 112 National Emergency
              </a>
              <a className="emerg-btn" href="tel:101" aria-label="Call 101 Fire Emergency">
                🚒 101 Fire
              </a>
              <a className="emerg-btn" href="tel:108" aria-label="Call 108 Ambulance">
                🚑 108 Ambulance
              </a>
              <a className="emerg-btn" href="tel:1912" aria-label="Call 1912 Power Helpline">
                ⚡ 1912 Power Helpline
              </a>
            </div>
          </div>
        )}

        {/* HEADER */}
        <header className="sky-banner">
          <svg className="skyline-svg" viewBox="0 0 1200 130" preserveAspectRatio="none" aria-hidden="true">
            <g fill="#5b8fd9" opacity=".45">
              <rect x="460" y="38" width="26" height="75" />
              <rect x="492" y="24" width="32" height="89" />
              <rect x="560" y="18" width="36" height="95" />
              <rect x="640" y="12" width="34" height="101" />
              <rect x="730" y="15" width="30" height="98" />
              <rect x="810" y="22" width="28" height="91" />
            </g>
            <g fill="#1c498e" opacity=".72">
              <rect x="505" y="44" width="24" height="69" />
              <rect x="572" y="28" width="28" height="85" />
              <rect x="648" y="20" width="26" height="93" />
              <rect x="742" y="25" width="24" height="88" />
            </g>
            <rect x="0" y="114" width="1200" height="16" fill="#123d7a" />
            <path d="M0 115 Q300 107 600 114 T1200 113 V120 H0 Z" fill="#1a6b5c" />
          </svg>

          <div className="header-row">
            <div className="hero-title">
              <h1>
                {dict.brandFirst} <span>{dict.brandAccent}</span>
              </h1>
              <div className="sub1">{dict.subtitle}</div>
              <div className="sub2">{dict.tagline}</div>
            </div>

            <div className="flex flex-col items-end">
              <div className="header-controls">
                <button
                  type="button"
                  className="pill-btn"
                  title="Click to re-detect live GPS location via GeoMap"
                  onClick={() => autoDetectGeoLocation(false)}
                >
                  <span>🛰️</span>
                  <span>{city}</span>
                  <span>↻</span>
                </button>

                <select
                  className="pill-btn pill-select"
                  aria-label="Interface Language"
                  value={uiLang}
                  onChange={handleUiLangChange}
                >
                  <option value="en">🌐 EN</option>
                  <option value="hi">🌐 हिन्दी</option>
                  <option value="pa">🌐 ਪੰਜਾਬੀ</option>
                </select>

                <select
                  className="pill-btn pill-select"
                  aria-label="Public Role"
                  value={role}
                  onChange={(e) => {
                    const next = e.target.value === 'officer' ? 'officer' : 'citizen';
                    setRole(next);
                    showToast(`Switched view to ${next.toUpperCase()}`);
                  }}
                >
                  <option value="citizen">👤 Citizen ({points} pts)</option>
                  <option value="officer">🦺 Municipal Officer</option>
                </select>

                <button
                  type="button"
                  className="pill-btn"
                  title="Toggle Light/Dark Theme"
                  aria-label="Toggle Theme"
                  onClick={() => {
                    const next = theme === 'dark' ? 'light' : 'dark';
                    setTheme(next);
                    showToast(`Switched to ${next} theme`);
                  }}
                >
                  🌓
                </button>

                <button
                  type="button"
                  className="pill-btn"
                  title="Larger Text Accessibility"
                  aria-label="Toggle Large Text"
                  onClick={() => {
                    const next = !largeText;
                    setLargeText(next);
                    showToast(
                      next
                        ? 'Large text accessibility enabled'
                        : 'Standard text size restored'
                    );
                  }}
                >
                  A+
                </button>

                <button
                  type="button"
                  className="pill-btn"
                  title="Start Quick Guided Tour"
                  onClick={() => {
                    setTourIdx(0);
                    setTourOpen(true);
                  }}
                >
                  ❓ Tour
                </button>

                <button
                  type="button"
                  className="pill-btn"
                  title="Check Backend & Gemini API Connection"
                  onClick={() => void handleCheckBackendHealth()}
                >
                  <span className={`status-dot ${isOnline ? '' : 'off'}`} />
                  <span>{isOnline ? 'Online' : 'Offline'}</span>
                  {queuedCount > 0 && (
                    <span className="bg-orange-500 px-1.5 py-0.5 rounded-full text-[10px]">
                      {queuedCount} queued
                    </span>
                  )}
                </button>
              </div>
              <div className="slogan-stamp">
                A Smarter
                <br />
                City Together
              </div>
            </div>
          </div>
        </header>

        <main className="cp-main">
          {/* VIEW 1: COMMAND CENTER DASHBOARD */}
          {activeView === 'dashboard' && (
            <div className="page-section">
              {/* ANIM: KPI metric counters + progressive sparkline draw-in on viewport entry */}
              <section
                ref={kpiSection.ref}
                data-visible={kpiSection.inView ? 'true' : 'false'}
                className="kpi-grid"
                aria-label="Real-Time Civic Metrics"
              >
                <div className="kpi-card kpi-blue anim-enter">
                  <div className="kpi-icon">🛡️</div>
                  <div className="kpi-info">
                    <div className="kpi-label">{dict.kpiTotal}</div>
                    <div className="kpi-val-row">
                      <span className="kpi-val" data-testid="kpi-total">
                        {animTotal.toLocaleString()}
                      </span>
                      <span className="kpi-delta">{animResolvedPct}% resolved</span>
                    </div>
                  </div>
                  <svg className="kpi-spark" viewBox="0 0 70 34" aria-hidden="true">
                    <path
                      className="kpi-spark-path"
                      pathLength={100}
                      d="M2 30 L16 25 L28 27 L42 15 L54 18 L68 4"
                      stroke="#60a5fa"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      fill="none"
                    />
                  </svg>
                </div>

                <div className="kpi-card kpi-red anim-enter anim-delay-1">
                  <div className="kpi-icon">⚠️</div>
                  <div className="kpi-info">
                    <div className="kpi-label">{dict.kpiCrit}</div>
                    <div className="kpi-val-row">
                      <span className="kpi-val">{animCritical.toLocaleString()}</span>
                      <span className="kpi-delta">{animSlaPct}% SLA</span>
                    </div>
                  </div>
                  <svg className="kpi-spark" viewBox="0 0 70 34" aria-hidden="true">
                    <path
                      className="kpi-spark-path"
                      pathLength={100}
                      d="M2 29 L18 26 L30 20 L44 23 L56 12 L68 6"
                      stroke="#f472b6"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      fill="none"
                    />
                  </svg>
                </div>

                <div className="kpi-card kpi-green anim-enter anim-delay-2">
                  <div className="kpi-icon">⚡</div>
                  <div className="kpi-info">
                    <div className="kpi-label">{dict.kpiTime}</div>
                    <div className="kpi-val-row">
                      <span className="kpi-val">{animTriageTime.toFixed(1)}s</span>
                      <span className="kpi-check">✓</span>
                    </div>
                  </div>
                  <svg className="kpi-spark" viewBox="0 0 70 34" aria-hidden="true">
                    <path
                      className="kpi-spark-path"
                      pathLength={100}
                      d="M2 28 L18 23 L32 25 L46 14 L58 16 L68 5"
                      stroke="#34d399"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      fill="none"
                    />
                  </svg>
                </div>

                <div className="kpi-card kpi-amber anim-enter anim-delay-3">
                  <div className="kpi-icon">🌿</div>
                  <div className="kpi-info">
                    <div className="kpi-label">{dict.kpiImpact}</div>
                    <div className="kpi-val kpi-val-impact">
                      {animCitizens.toLocaleString()} Citizens
                    </div>
                    <div className="kpi-sub">
                      Est. ₹{animInfraCost.toLocaleString('en-IN')} infra value
                    </div>
                  </div>
                </div>
              </section>

              {/* 3-COLUMN WORKSPACE */}
              <section className="workspace-grid" aria-label="Civic Hazard Reporting and Triage Workspace">
                {/* LEFT: REPORT A CIVIC HAZARD */}
                {/* SEO: Semantic section landmark for the civic hazard report form */}
                {/* ANIM: Staggered panel entrance */}
                <section className="report-card anim-enter anim-delay-1" aria-labelledby="report-hazard-heading">
                  <div className="card-head">
                    <div className="head-badge" aria-hidden="true">📷</div>
                    <div>
                      <h2 id="report-hazard-heading">{dict.reportTitle}</h2>
                      <p>Upload photo, speak, or describe issue</p>
                    </div>
                  </div>

                  <div className="mode-tabs" role="tablist" aria-label="Hazard input mode">
                    <button
                      type="button"
                      className={`mode-tab ${inputMode === 'photo' ? 'active' : ''}`}
                      role="tab"
                      aria-selected={inputMode === 'photo'}
                      onClick={() => setInputMode('photo')}
                    >
                      📷 Photo
                    </button>
                    <button
                      type="button"
                      className={`mode-tab ${inputMode === 'voice' ? 'active' : ''}`}
                      role="tab"
                      aria-selected={inputMode === 'voice'}
                      onClick={() => setInputMode('voice')}
                    >
                      🎙️ Voice
                    </button>
                    <button
                      type="button"
                      className={`mode-tab ${inputMode === 'text' ? 'active' : ''}`}
                      role="tab"
                      aria-selected={inputMode === 'text'}
                      onClick={() => setInputMode('text')}
                    >
                      💬 Text
                    </button>
                  </div>

                  {/* SEO: Accessible labels on hidden file inputs */}
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    aria-label="Upload civic hazard photo from device"
                    hidden
                    onChange={(e) => void handleFileSelected(e.target.files?.[0])}
                  />
                  <input
                    ref={cameraInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    aria-label="Capture civic hazard photo using live camera"
                    hidden
                    onChange={(e) => void handleFileSelected(e.target.files?.[0])}
                  />

                  {inputMode === 'photo' && (
                    <div
                      role="button"
                      tabIndex={0}
                      aria-label="Upload civic hazard photo by clicking or dropping an image"
                      className={`dropzone ${isDragging ? 'drag' : ''}`}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setIsDragging(true);
                      }}
                      onDragLeave={() => setIsDragging(false)}
                      onDrop={handleDrop}
                      onClick={() => fileInputRef.current?.click()}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          fileInputRef.current?.click();
                        }
                      }}
                    >
                      <div className="dropzone-main">
                        Drag &amp; drop an image or click to upload
                      </div>
                      <div className="dropzone-sub">
                        Auto-compressed (&le;1280px) • EXIF GPS auto-locked
                      </div>
                      <div className="cam-row">
                        <button
                          type="button"
                          className="mini-pill"
                          onClick={(e) => {
                            e.stopPropagation();
                            fileInputRef.current?.click();
                          }}
                        >
                          📁 Choose File
                        </button>
                        <button
                          type="button"
                          className="mini-pill"
                          onClick={(e) => {
                            e.stopPropagation();
                            cameraInputRef.current?.click();
                          }}
                        >
                          📸 Live Camera
                        </button>
                      </div>
                    </div>
                  )}

                  {inputMode === 'voice' && (
                    <div className="voice-panel">
                      <div className="voice-controls">
                        <select
                          aria-label="Voice input language"
                          className="voice-lang-select"
                          value={voiceLang}
                          onChange={(e) => setVoiceLang(e.target.value)}
                        >
                          <option value="en-IN">English (en-IN)</option>
                          <option value="hi-IN">हिन्दी (hi-IN)</option>
                          <option value="pa-IN">ਪੰਜਾਬੀ (pa-IN)</option>
                        </select>
                        <button
                          type="button"
                          className={`voice-btn ${isRecording ? 'recording' : ''}`}
                          onClick={handleStartVoice}
                        >
                          🎙️ {isRecording ? 'Listening…' : 'Speak Hazard'}
                        </button>
                      </div>
                      {isRecording && (
                        <div className="waveform">
                          <span />
                          <span />
                          <span />
                          <span />
                          <span />
                        </div>
                      )}
                      <textarea
                        className="notes-input"
                        rows={2}
                        aria-label="Voice transcript"
                        placeholder="Spoken transcript (auto-translated for triage)..."
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                      />
                      <div className="cam-row mt-1.5">
                        <button
                          type="button"
                          className="mini-pill"
                          onClick={() => fileInputRef.current?.click()}
                        >
                          📎 Attach Photo
                        </button>
                        <button
                          type="button"
                          className="mini-pill"
                          onClick={() => cameraInputRef.current?.click()}
                        >
                          📸 Take Photo
                        </button>
                      </div>
                    </div>
                  )}

                  {inputMode === 'text' && (
                    <div className="text-panel">
                      <textarea
                        className="notes-input"
                        rows={3}
                        aria-label="Hazard description"
                        placeholder="Describe hazard, landmark, and urgency..."
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                      />
                      <div className="cam-row mt-1.5">
                        <button
                          type="button"
                          className="mini-pill"
                          onClick={() => fileInputRef.current?.click()}
                        >
                          📎 Attach Photo
                        </button>
                        <button
                          type="button"
                          className="mini-pill"
                          onClick={() => cameraInputRef.current?.click()}
                        >
                          📸 Take Photo
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="preview-strip">
                    {/* SEO: Descriptive alt text and intrinsic dimensions for above-the-fold preview image */}
                    <img
                      src={imageDataUrl}
                      alt={`Selected civic hazard preview: ${analysis.sub_category}`}
                      width={284}
                      height={66}
                      decoding="async"
                    />
                    <div className="scan-line" aria-hidden="true" />
                    <span className="preview-badge">{imgMetaBadge}</span>
                    <button
                      type="button"
                      className="preview-clear"
                      title="Reset image"
                      aria-label="Reset image"
                      onClick={handleResetImage}
                    >
                      ×
                    </button>
                  </div>

                  <div>
                    <div className="samples-label">Quick Samples:</div>
                    <div className="samples-grid">
                      {(
                        [
                          ['pothole', 'Deep Pothole'],
                          ['wires', 'Exposed Wires'],
                          ['water', 'Waterlogging'],
                        ] as Array<[SampleKey, string]>
                      ).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          className={`sample-btn ${
                            !isCustomUpload && selectedSample === key ? 'selected' : ''
                          }`}
                          onClick={() => handleSampleClick(key)}
                        >
                          {/* SEO: Descriptive alt text, dimensions, and lazy loading on preset thumbnails */}
                          <img
                            src={SAMPLE_IMAGES[key]}
                            alt={`${label} civic hazard sample`}
                            width={90}
                            height={44}
                            loading="lazy"
                            decoding="async"
                          />
                          <span>{label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="privacy-row">
                    <label>
                      <input
                        type="checkbox"
                        checked={blurPrivacy}
                        onChange={(e) => setBlurPrivacy(e.target.checked)}
                      />{' '}
                      Blur faces/plates
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={anonymousMode}
                        onChange={(e) => setAnonymousMode(e.target.checked)}
                      />{' '}
                      Anonymous
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={consentChecked}
                        onChange={(e) => setConsentChecked(e.target.checked)}
                      />{' '}
                      Consent
                    </label>
                  </div>

                  <div className="loc-row">
                    <div className="min-w-0">
                      <div className="text-[10px] font-bold text-slate-500">
                        🛰️ GeoMap <span>({locSource})</span>
                      </div>
                      <div className="loc-coords mono">
                        {lat.toFixed(4)}° N, {lng.toFixed(4)}° E
                      </div>
                    </div>
                    <div className="flex gap-1 shrink-0">
                      <button
                        type="button"
                        className="edit-btn"
                        title="Auto-detect GPS"
                        onClick={() => autoDetectGeoLocation(false)}
                      >
                        📡 GPS
                      </button>
                      <button
                        type="button"
                        className="edit-btn"
                        title="Pick exact pin on GeoMap"
                        onClick={() => setGeoPickerOpen(true)}
                      >
                        🗺️ Map
                      </button>
                    </div>
                  </div>

                  <div className="report-footer-stack">
                    <div className="dispatch-readiness-box">
                      <div className="readiness-top">
                        <span className="readiness-title">
                          <span className="readiness-dot" aria-hidden="true" />
                          Municipal Dispatch Ready
                        </span>
                        <span className="readiness-sla mono">{analysis.SLA}</span>
                      </div>
                      <div className="readiness-meta">
                        <span>✓ {analysis.category} Wing</span>
                        <span>✓ {isCustomUpload ? 'Photo Attached' : 'Geo-Verified'}</span>
                        <span>✓ {isOnline ? 'Live Registry' : 'Offline Queue'}</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      className="analyze-btn !mt-0"
                      disabled={submitting}
                      onClick={() => void handleDispatchTicket()}
                    >
                      <span>
                        {submitting
                          ? '⏳ Dispatching Report…'
                          : '🚀 Submit & Dispatch Report →'}
                      </span>
                    </button>
                  </div>
                </section>

                {/* CENTER: INSTANT SMART TRIAGE & EXPLAINABILITY */}
                {/* ANIM: Staggered panel entrance */}
                <section className="center-col anim-enter anim-delay-2" aria-label="Civic Hazard Triage Assessment">
                  <article className="analysis-shell">
                    <div className="analysis-banner">
                      <div className="banner-left">
                        <span className="check-circle" aria-hidden="true">✓</span>
                        <span>
                          Smart Triage Complete • {analysis.tt}s
                        </span>
                      </div>
                      <div className="flex gap-1.5 items-center">
                        <button
                          type="button"
                          className="incident-pill"
                          title="Read Summary Aloud"
                          onClick={handleSpeakSummary}
                        >
                          🔊 Listen
                        </button>
                        <button
                          type="button"
                          className="incident-pill"
                          title="Copy Incident ID"
                          onClick={() => {
                            void navigator.clipboard?.writeText(analysis.id);
                            showToast('Incident ID copied');
                          }}
                        >
                          <span className="mono">{analysis.id}</span> 📋
                        </button>
                      </div>
                    </div>

                    {nearbyDuplicate && (
                      <div className="alert-strip alert-dup">
                        <span>
                          ⚠️ <b>Similar open issue within 50m:</b> {nearbyDuplicate.id} (
                          {nearbyDuplicate.sub}) — {nearbyDuplicate.upvotes} citizens affected
                        </span>
                        <button
                          type="button"
                          className="act-btn !bg-[#FF9F1C] !text-[#0f172a] !border-0 px-2.5"
                          onClick={() => {
                            handleUpvoteTicket(nearbyDuplicate.id);
                            setDismissedDupId(nearbyDuplicate.id);
                          }}
                        >
                          👍 Me Too (+1 Upvote)
                        </button>
                      </div>
                    )}

                    {spoofDistanceKm !== null && (
                      <div className="alert-strip alert-spoof">
                        <span>
                          🛰️ <b>EXIF Location Mismatch:</b> Photo GPS differs from device GPS by{' '}
                          <b>{spoofDistanceKm} km</b>. Flagged for officer review.
                        </span>
                      </div>
                    )}

                    {/* ANIM: Radial severity gauge arc sweep, confidence bar scaleX fill, and count-up stats */}
                    <div
                      ref={gaugeSection.ref}
                      data-visible={gaugeSection.inView ? 'true' : 'false'}
                      className="analysis-top"
                    >
                      <div className="gauge-card">
                        <div className="gauge-wrap">
                          <svg width="130" height="92" viewBox="0 0 140 100" aria-hidden="true">
                            <defs>
                              <linearGradient id="gaugeGrad" x1="0%" y1="100%" x2="100%" y2="0%">
                                <stop offset="0%" stopColor="#E5484D" />
                                <stop offset="48%" stopColor="#FF9F1C" />
                                <stop offset="100%" stopColor="#159D75" />
                              </linearGradient>
                            </defs>
                            <path
                              d="M 18 82 A 52 52 0 1 1 122 82"
                              fill="none"
                              stroke="rgba(255,255,255,.14)"
                              strokeWidth="13"
                              strokeLinecap="round"
                            />
                            <path
                              className="gauge-arc"
                              d="M 18 82 A 52 52 0 1 1 122 82"
                              fill="none"
                              stroke="url(#gaugeGrad)"
                              strokeWidth="13"
                              strokeLinecap="round"
                              strokeDasharray="226"
                              strokeDashoffset={
                                gaugeSection.inView ? getGaugeOffset(analysis.severity) : 226
                              }
                            />
                          </svg>
                          <div className="gauge-center">
                            <div className="gauge-num">{animSeverity}</div>
                            <div className="gauge-denom">/100</div>
                          </div>
                          <div
                            className={`tier-badge ${
                              analysis.severity >= 85
                                ? ''
                                : analysis.severity >= 70
                                  ? 'high'
                                  : 'mod'
                            }`}
                          >
                            {analysis.tier}
                          </div>
                        </div>

                        <div className="meta-stack">
                          <div className="meta-item">
                            <small>Category &amp; Sub-Type</small>
                            <strong>
                              {CATEGORY_ICONS[analysis.category]} {analysis.category} •{' '}
                              {analysis.sub_category}
                            </strong>
                          </div>
                          <div className="meta-item">
                            <small>
                              AI Confidence: <b>{animConfidence}%</b>
                            </small>
                            <div className="conf-bar">
                              <div
                                className="conf-fill conf-fill-anim"
                                style={{ width: `${analysis.confidence}%` }}
                              />
                            </div>
                          </div>
                          <div className="meta-item">
                            <small>Impact &amp; Est. Repair Cost</small>
                            <strong>
                              👥 ~{animAffected} citizens • ₹
                              {animRepairCost.toLocaleString('en-IN')}
                            </strong>
                          </div>
                        </div>
                      </div>

                      <div className="dept-card">
                        <div>
                          <div className="text-[11.5px] font-bold text-slate-300">
                            🏛️ Department Routing
                          </div>
                          <div className="dept-name">
                            {analysis.department || activeDept.name}
                          </div>
                          <div className="text-[10.5px] text-slate-400">
                            Helpline: {activeDept.helpline} • {activeDept.email}
                          </div>
                        </div>
                        <div className="sla-row">
                          <div>
                            <div className="text-[10px] text-slate-400">
                              Est. Resolution SLA
                            </div>
                            <div className="sla-val">{analysis.SLA}</div>
                          </div>
                          <span className="text-[10px] bg-white/10 px-2 py-0.5 rounded">
                            Tier 1: JE
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="analysis-bottom">
                      <div className="sub-dark-card">
                        <div>
                          {/* SEO: Semantic h3 heading preserving exact .sub-title styles */}
                          <h3 className="sub-title m-0">
                            <span>⚠️ AI Root-Cause &amp; Safety</span>
                            <button
                              type="button"
                              className="why-btn"
                              onClick={() => setShowWhyScore((v) => !v)}
                            >
                              Why this score?
                            </button>
                          </h3>
                          <div className="assess-body">
                            <ul className="assess-list">
                              {analysis.safety_risks.map((risk, idx) => (
                                <li key={idx}>{risk}</li>
                              ))}
                            </ul>
                            {/* SEO: Descriptive alt text and explicit width/height for triage thumbnail */}
                            <img
                              className="assess-thumb"
                              src={imageDataUrl}
                              alt={`Triaged civic hazard evidence: ${analysis.sub_category} in ${ward}`}
                              width={70}
                              height={54}
                              decoding="async"
                            />
                          </div>
                          {showWhyScore && (
                            <div className="why-box">
                              <b>Score Breakdown:</b> {analysis.score_factors}
                            </div>
                          )}
                        </div>
                        <div className="rec-line">
                          🔧 <b>Recommended:</b> {analysis.recommended_fix}
                        </div>
                      </div>

                      <div className="sub-dark-card">
                        <div>
                          {/* SEO: Semantic h3 heading preserving exact .sub-title styles */}
                          <h3 className="sub-title m-0">🛠️ Resources &amp; Linked Hazards</h3>
                          <div className="res-list">
                            {analysis.resources.map((res, idx) => (
                              <div className="res-item" key={idx}>
                                {RESOURCE_ICONS[idx] || '•'} <span>{res}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                        {analysis.linked_hazards.length > 0 && (
                          <div className="mt-1.5 text-[10.5px] text-amber-200">
                            🔗 <b>Co-detected Hazard:</b>{' '}
                            {analysis.linked_hazards.join(', ')} (auto-linked)
                          </div>
                        )}
                      </div>
                    </div>
                  </article>
                </section>

                {/* RIGHT: LEAFLET MAP + TRILINGUAL GRIEVANCE LETTER */}
                {/* ANIM: Staggered panel entrance */}
                <div className="right-col anim-enter anim-delay-3">
                  <GeoMapCard
                    lat={lat}
                    lng={lng}
                    accuracyMeters={accuracyMeters}
                    ward={ward}
                    city={city}
                    tickets={tickets}
                    visible={activeView === 'dashboard'}
                    onSelectLocation={(newLat, newLng, src) => {
                      void applyGeoLocation(newLat, newLng, src, 0);
                    }}
                    onRecenterGps={() => autoDetectGeoLocation(false)}
                  />

                  {/* SEO: Semantic section landmark and h2 heading for grievance letter */}
                  <section className="letter-card" aria-labelledby="grievance-letter-heading">
                    <div className="letter-top">
                      <h2 id="grievance-letter-heading" className="letter-title m-0">
                        <span aria-hidden="true">📄</span>
                        <span>Grievance Letter</span>
                      </h2>
                      <div className="lang-switch">
                        {(
                          [
                            ['en', 'English'],
                            ['hi', 'हिन्दी'],
                            ['pa', 'ਪੰਜਾਬੀ'],
                          ] as Array<[UiLang, string]>
                        ).map(([code, label]) => (
                          <button
                            key={code}
                            type="button"
                            className={`lang-btn ${letterLang === code ? 'active' : ''}`}
                            onClick={() => setLetterLang(code)}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <textarea
                      className="letter-box"
                      aria-label="Official Grievance Letter"
                      value={grievanceDraft}
                      onChange={(e) => setGrievanceDraft(e.target.value)}
                    />

                    <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-slate-200/80 dark:border-white/10 bg-slate-50/80 dark:bg-white/5 text-[11px]">
                      {isCustomUpload ? (
                        <>
                          <div className="flex items-center gap-2 min-w-0">
                            {/* SEO: Descriptive alt and explicit dimensions */}
                            <img
                              src={imageDataUrl}
                              alt={`Attached civic complaint photo for ${analysis.sub_category}`}
                              width={32}
                              height={32}
                              decoding="async"
                              className="w-8 h-8 rounded object-cover border border-slate-300 dark:border-white/20 shrink-0"
                            />
                            <span className="font-semibold text-emerald-700 dark:text-emerald-300 truncate">
                              Evidence photo attached
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              className="edit-btn"
                              onClick={() => fileInputRef.current?.click()}
                            >
                              Change
                            </button>
                            <button
                              type="button"
                              className="edit-btn"
                              onClick={handleResetImage}
                            >
                              Remove
                            </button>
                          </div>
                        </>
                      ) : (
                        <>
                          <span className="text-slate-600 dark:text-slate-300 truncate">
                            Attach evidence photo to complaint
                          </span>
                          <button
                            type="button"
                            className="edit-btn shrink-0"
                            onClick={() => fileInputRef.current?.click()}
                          >
                            📎 Upload Photo
                          </button>
                        </>
                      )}
                    </div>

                    {lastDispatchedTicket?.waUrl && (
                      <div className="wa-link-bar">
                        <span>Escalation ticket {lastDispatchedTicket.id} logged.</span>
                        {/* SEO: External WhatsApp dispatch link with rel="noopener noreferrer nofollow" */}
                        <a
                          href={lastDispatchedTicket.waUrl}
                          target="_blank"
                          rel="noopener noreferrer nofollow"
                          className="font-bold underline"
                        >
                          Open WhatsApp Dispatch ↗
                        </a>
                      </div>
                    )}

                    <div className="letter-actions">
                      <button
                        type="button"
                        className="act-btn"
                        onClick={() => {
                          void navigator.clipboard?.writeText(grievanceDraft);
                          showToast('Grievance letter copied');
                        }}
                      >
                        📋 Copy
                      </button>
                      <button
                        type="button"
                        className="act-btn"
                        onClick={() => handleDownloadPdf()}
                      >
                        📄 PDF+QR
                      </button>
                      <button
                        type="button"
                        className="act-btn"
                        onClick={() => {
                          if (navigator.share) {
                            void navigator.share({
                              title: 'CivicPulse AI Report',
                              text: grievanceDraft,
                              url: window.location.href,
                            });
                          } else {
                            void navigator.clipboard?.writeText(grievanceDraft);
                            showToast('Copied shareable report text');
                          }
                        }}
                      >
                        🔗 Share
                      </button>
                      <button
                        type="button"
                        className="act-btn dispatch-btn"
                        disabled={submitting}
                        onClick={() => void handleDispatchTicket()}
                      >
                        {submitting ? '⏳ Sending…' : '➤ Dispatch'}
                      </button>
                    </div>
                  </section>
                </div>
              </section>

              {/* BOTTOM 3-COLUMN: LEDGER + ANALYTICS + GEO-ZONE HEALTH */}
              <section className="bottom-grid" aria-label="Civic Ledger, City Analytics, and Geo-Zone Health">
                {/* SEO: Semantic section landmark and h2 heading */}
                {/* ANIM: Scroll-triggered reveal (plays once) */}
                <section
                  ref={ledgerSection.ref}
                  data-visible={ledgerSection.inView ? 'true' : 'false'}
                  className="dark-panel anim-reveal anim-stagger-1"
                  aria-labelledby="live-ledger-heading"
                >
                  <div className="panel-head">
                    <h2 id="live-ledger-heading" className="panel-title m-0">
                      <span className="text-[#FF9F1C] animate-pulse" aria-hidden="true">((●))</span>
                      <span>Live Civic Ledger</span>
                    </h2>
                    <button
                      type="button"
                      className="view-all"
                      onClick={() => setActiveView('ledger')}
                    >
                      View All ({tickets.length}) →
                    </button>
                  </div>
                  <table className="ledger-table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Incident ID</th>
                        <th>Category</th>
                        <th>Upvotes</th>
                        <th>Status</th>
                        <th>Reported</th>
                      </tr>
                    </thead>
                    <tbody>
                      {tickets.slice(0, 4).map((t, idx) => (
                        <tr key={t.id} onClick={() => setSelectedTicketId(t.id)}>
                          <td>{idx + 1}</td>
                          <td className="mono">{t.id}</td>
                          <td>{t.cat}</td>
                          <td>👍 {t.upvotes}</td>
                          <td>
                            <span
                              className="st-pill"
                              style={{ color: getStatusColor(t.st) }}
                            >
                              <i
                                className="st-dot"
                                style={{ background: getStatusColor(t.st) }}
                              />
                              {t.st}
                            </span>
                          </td>
                          <td>
                            {new Date(t.createdAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>

                {/* SEO: Semantic section landmark and h2 heading for City Analytics */}
                {/* ANIM: Scroll-triggered line/area draw-in + donut slice sweep-in with legend hover sync */}
                <section
                  ref={analyticsSection.ref}
                  data-visible={analyticsSection.inView ? 'true' : 'false'}
                  className="dark-panel anim-reveal anim-stagger-2"
                  aria-labelledby="city-analytics-heading"
                >
                  <div className="panel-head">
                    <h2 id="city-analytics-heading" className="panel-title m-0">
                      <span aria-hidden="true">📊</span>
                      <span>City Analytics &amp; Predictive Alert</span>
                    </h2>
                    <div className="range-tabs">
                      {(['7D', '30D', '90D'] as TrendRange[]).map((range) => (
                        <button
                          key={range}
                          type="button"
                          className={`range-btn ${trendRange === range ? 'active' : ''}`}
                          onClick={() => setTrendRange(range)}
                        >
                          {range}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="analytics-body">
                    <div>
                      {/* ANIM: Keyed by trendRange so switching 7D/30D/90D smoothly redraws the line and fades the area */}
                      <svg viewBox="0 0 210 88" width="100%" height="84" aria-hidden="true">
                        <g key={trendRange}>
                          <path
                            className="trend-area-path"
                            d={TREND_PATHS[trendRange].area}
                            fill="rgba(255,159,28,.28)"
                          />
                          <path
                            className="trend-line-path"
                            pathLength={100}
                            d={TREND_PATHS[trendRange].line}
                            fill="none"
                            stroke="#FF9F1C"
                            strokeWidth="2.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </g>
                      </svg>
                      <div className="predictive-box">
                        🔮 Forecast: {categoryBreakdown.top.cat} tickets lead (
                        {categoryBreakdown.top.pct}%). Pre-stage crew near {ward}.
                      </div>
                    </div>
                    <div className="donut-wrap">
                      <svg
                        width="74"
                        height="74"
                        viewBox="0 0 80 80"
                        className="shrink-0"
                        aria-hidden="true"
                      >
                        {categoryBreakdown.segments.map((seg, idx) => {
                          const isHovered = hoveredDonutCat === seg.cat;
                          const isDimmed =
                            hoveredDonutCat !== null && hoveredDonutCat !== seg.cat;
                          return (
                            <circle
                              key={seg.cat}
                              className={`donut-slice ${isHovered ? 'is-hovered' : ''} ${
                                isDimmed ? 'is-dimmed' : ''
                              }`}
                              cx="40"
                              cy="40"
                              r="28"
                              fill="none"
                              stroke={seg.color}
                              strokeWidth="13"
                              strokeDasharray={
                                analyticsSection.inView ? `${seg.dash.toFixed(1)} 176` : '0 176'
                              }
                              strokeDashoffset={(-seg.offset).toFixed(1)}
                              style={{ transitionDelay: `${idx * 100}ms` }}
                              transform="rotate(-90 40 40)"
                              onMouseEnter={() => setHoveredDonutCat(seg.cat)}
                              onMouseLeave={() => setHoveredDonutCat(null)}
                            >
                              <title>{`${seg.cat}: ${seg.pct}%`}</title>
                            </circle>
                          );
                        })}
                      </svg>
                      <div className="legend-list">
                        {categoryBreakdown.segments.map((seg) => (
                          <div
                            className={`legend-row legend-row-interactive ${
                              hoveredDonutCat === seg.cat ? 'is-hovered' : ''
                            }`}
                            key={seg.cat}
                            onMouseEnter={() => setHoveredDonutCat(seg.cat)}
                            onMouseLeave={() => setHoveredDonutCat(null)}
                          >
                            <span className="legend-left">
                              <i
                                className="leg-dot"
                                style={{ background: seg.color }}
                              />
                              {seg.cat}
                            </span>
                            <b>{seg.pct}%</b>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </section>

                {/* SEO: Semantic section landmark and h2 heading for Geo-Zone Civic Health */}
                {/* ANIM: Scroll-triggered staggered polygon map reveal + count-up health scores */}
                <section
                  ref={geoHealthSection.ref}
                  data-visible={geoHealthSection.inView ? 'true' : 'false'}
                  className="dark-panel anim-reveal anim-stagger-3"
                  aria-labelledby="geozone-health-heading"
                >
                  <div className="panel-head">
                    <h2 id="geozone-health-heading" className="panel-title m-0">
                      <span aria-hidden="true">🏆</span>
                      <span>Geo-Zone Civic Health</span>
                    </h2>
                  </div>
                  <div className="ward-body">
                    <svg
                      width="76"
                      height="76"
                      viewBox="0 0 100 100"
                      className="shrink-0"
                    >
                      <polygon
                        className={`ward-poly ward-poly-anim ${hoveredZoneIdx === 2 ? 'is-hovered' : ''}`}
                        points="32,12 62,10 68,38 42,46 24,34"
                        fill="#fb923c"
                        stroke="#0c1d3d"
                        strokeWidth="2"
                        onMouseEnter={() => setHoveredZoneIdx(2)}
                        onMouseLeave={() => setHoveredZoneIdx(null)}
                      >
                        <title>East Corridor: 69/100 (-2%)</title>
                      </polygon>
                      <polygon
                        className={`ward-poly ward-poly-anim ${hoveredZoneIdx === 1 ? 'is-hovered' : ''}`}
                        points="62,10 88,26 84,54 68,38"
                        fill="#60a5fa"
                        stroke="#0c1d3d"
                        strokeWidth="2"
                        onMouseEnter={() => setHoveredZoneIdx(1)}
                        onMouseLeave={() => setHoveredZoneIdx(null)}
                      >
                        <title>North Sector: 82/100 (+5%)</title>
                      </polygon>
                      <polygon
                        className={`ward-poly ward-poly-anim ${hoveredZoneIdx === 0 ? 'is-hovered' : ''}`}
                        points="24,34 42,46 48,84 18,76 12,50"
                        fill="#2563eb"
                        stroke="#0c1d3d"
                        strokeWidth="2"
                        onMouseEnter={() => setHoveredZoneIdx(0)}
                        onMouseLeave={() => setHoveredZoneIdx(null)}
                      >
                        <title>Core Pin (500m): 76/100 (+4%)</title>
                      </polygon>
                      <polygon
                        className={`ward-poly ward-poly-anim ${hoveredZoneIdx === 3 ? 'is-hovered' : ''}`}
                        points="42,46 68,38 72,74 48,84"
                        fill="#8b5cf6"
                        stroke="#0c1d3d"
                        strokeWidth="2"
                        onMouseEnter={() => setHoveredZoneIdx(3)}
                        onMouseLeave={() => setHoveredZoneIdx(null)}
                      >
                        <title>South Ring: 85/100 (+6%)</title>
                      </polygon>
                    </svg>
                    <div className="legend-list">
                      {geoZones.map((z, idx) => (
                        <div
                          className={`legend-row legend-row-interactive ${
                            hoveredZoneIdx === idx ? 'is-hovered' : ''
                          }`}
                          key={z.label}
                          onMouseEnter={() => setHoveredZoneIdx(idx)}
                          onMouseLeave={() => setHoveredZoneIdx(null)}
                        >
                          <span className="legend-left">
                            <i className="leg-dot" style={{ background: z.color }} />
                            {z.label}
                          </span>
                          <b>
                            {animZoneHealth[idx]}/100{' '}
                            <small className="text-emerald-300">{z.trend}</small>
                          </b>
                        </div>
                      ))}
                    </div>
                  </div>
                </section>
              </section>
            </div>
          )}

          {/* VIEW 2: FULL LEDGER */}
          {activeView === 'ledger' && (
            <section className="page-section" aria-labelledby="full-ledger-heading">
              <div className="dark-panel">
                <div className="panel-head">
                  {/* SEO: Semantic h2 heading for Ledger view */}
                  <h2 id="full-ledger-heading" className="panel-title m-0">
                    <span>📋 Complete Municipal Escalation Ledger</span>
                  </h2>
                  <div className="flex gap-2 flex-wrap">
                    <input
                      type="search"
                      aria-label="Search ledger tickets"
                      placeholder="Search ID, location, status..."
                      value={ledgerSearch}
                      onChange={(e) => setLedgerSearch(e.target.value)}
                      className="px-2.5 py-1.5 rounded-md bg-[#071229] border border-white/20 text-white text-xs"
                    />
                    <button
                      type="button"
                      className="act-btn px-2.5"
                      onClick={handleExportCsv}
                    >
                      ⬇️ CSV
                    </button>
                    <button
                      type="button"
                      className="act-btn px-2.5"
                      onClick={handleExportXls}
                    >
                      📊 Excel
                    </button>
                    <button
                      type="button"
                      className="act-btn dispatch-btn px-3"
                      onClick={() => setActiveView('dashboard')}
                    >
                      ← Dashboard
                    </button>
                  </div>
                </div>

                {hotspot && (
                  <div className="mb-2.5 px-3 py-2 rounded-lg bg-red-500/20 border border-red-500/40 text-xs">
                    🔥 <b>Recurring Geo-Hotspot Detected:</b> <u>{hotspot.ward}</u> has{' '}
                    {hotspot.count} active complaints. Preventive audit recommended.
                  </div>
                )}

                <div className="overflow-x-auto">
                  <table className="ledger-table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Incident ID</th>
                        <th>Category</th>
                        <th>Geo-Location</th>
                        <th>Severity</th>
                        <th>Upvotes</th>
                        <th>SLA Timer</th>
                        <th>Status</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredLedgerTickets.map((t, idx) => {
                        const sla = computeEscalationLevel(t);
                        return (
                          <tr key={t.id} onClick={() => setSelectedTicketId(t.id)}>
                            <td>{idx + 1}</td>
                            <td className="mono">{t.id}</td>
                            <td>
                              {t.cat} • {t.sub}
                            </td>
                            <td>
                              {t.ward}
                              <br />
                              <small className="text-slate-400">
                                {t.lat.toFixed(4)}°, {t.lng.toFixed(4)}°
                              </small>
                            </td>
                            <td>
                              <b>{t.sev}/100</b>
                            </td>
                            <td>
                              <button
                                type="button"
                                className="act-btn px-2 py-0.5"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleUpvoteTicket(t.id);
                                }}
                              >
                                👍 {t.upvotes}
                              </button>
                            </td>
                            <td
                              className={`font-bold ${
                                sla.breached ? 'text-red-400' : 'text-emerald-300'
                              }`}
                            >
                              {sla.label}
                              <br />
                              <small>{sla.level}</small>
                            </td>
                            <td>
                              <span
                                className="st-pill"
                                style={{ color: getStatusColor(t.st) }}
                              >
                                <i
                                  className="st-dot"
                                  style={{ background: getStatusColor(t.st) }}
                                />
                                {t.st}
                              </span>
                            </td>
                            <td>
                              <button
                                type="button"
                                className="act-btn px-2 py-1"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedTicketId(t.id);
                                }}
                              >
                                {role === 'officer' ? 'Next Stage →' : 'Details'}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          )}

          {/* VIEW 3: PUBLIC COMPLAINT TRACKER & COMMUNITY IMPACT */}
          {activeView === 'tracker' && (
            <section className="page-section" aria-labelledby="tracker-view-heading">
              <div className="dark-panel">
                <div className="panel-head">
                  {/* SEO: Semantic h2 heading for Tracker view */}
                  <h2 id="tracker-view-heading" className="panel-title m-0">
                    <span>🔍 Public Complaint Tracker &amp; Citizen Gamification</span>
                  </h2>
                  <button
                    type="button"
                    className="act-btn dispatch-btn px-3"
                    onClick={() => setActiveView('dashboard')}
                  >
                    ← Dashboard
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  <div className="sub-dark-card">
                    {/* SEO: Semantic h3 heading */}
                    <h3 className="sub-title m-0">Track Any Complaint by Incident ID</h3>
                    <div className="flex gap-2 mb-2.5">
                      <input
                        type="text"
                        aria-label="Incident ID to track"
                        placeholder="e.g. CP-2026-1208-001"
                        value={trackInput}
                        onChange={(e) => setTrackInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleTrackSearch();
                        }}
                        className="flex-1 px-2.5 py-2 rounded-lg bg-[#071229] border border-white/20 text-white text-xs"
                      />
                      <button
                        type="button"
                        className="analyze-btn analyze-btn-sm"
                        onClick={handleTrackSearch}
                      >
                        Track
                      </button>
                    </div>
                    <div className="text-xs text-slate-300">
                      {trackNotFound ? (
                        <span className="text-red-400">
                          No complaint found with ID &ldquo;{trackNotFound}&rdquo;.
                        </span>
                      ) : (
                        'Enter an Incident ID or click any row in the ledger to inspect full lifecycle, SLA countdown, and escalation ladder.'
                      )}
                    </div>
                  </div>

                  <div className="sub-dark-card">
                    {/* SEO: Semantic h3 heading */}
                    <h3 className="sub-title m-0">🏅 Your Civic Guardian Profile &amp; Badges</h3>
                    <div className="text-[13px] mb-2">
                      Points: <b className="text-[#FF9F1C]">{points} XP</b> • Zone:{' '}
                      <b>{ward}</b>
                    </div>
                    <div className="flex gap-1.5 flex-wrap">
                      <span className="bg-emerald-500/20 border border-[#159D75] px-2.5 py-1 rounded-full text-[11px]">
                        🌱 First Report
                      </span>
                      <span className="bg-blue-500/20 border border-[#2878E5] px-2.5 py-1 rounded-full text-[11px]">
                        ✅ Verified Reporter
                      </span>
                      <span className="bg-orange-500/20 border border-[#FF9F1C] px-2.5 py-1 rounded-full text-[11px]">
                        🛡️ Street Guardian
                      </span>
                    </div>
                  </div>
                </div>

                <div className="sub-dark-card mt-3">
                  {/* SEO: Semantic h3 heading */}
                  <h3 className="sub-title m-0">
                    ✨ Resolved Community Impact Feed (Drag Slider for Before / After Proof)
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <div className="ba-wrap">
                        {/* SEO: Descriptive alt text, intrinsic dimensions, and lazy loading on below-the-fold proof images */}
                        <img
                          src={SAMPLE_IMAGES.wires}
                          alt="Exposed live overhead electrical wire hazard before municipal repair"
                          width={400}
                          height={150}
                          loading="lazy"
                          decoding="async"
                        />
                        <img
                          src={SAMPLE_IMAGES.fixed}
                          alt="Insulated and verified overhead electrical wire after municipal repair"
                          width={400}
                          height={150}
                          loading="lazy"
                          decoding="async"
                          style={{ clipPath: `inset(0 0 0 ${baSlider}%)` }}
                        />
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={baSlider}
                          className="ba-range"
                          aria-label="Before and after comparison slider"
                          onChange={(e) => setBaSlider(Number(e.target.value))}
                        />
                      </div>
                      <div className="flex justify-between items-center mt-1.5 text-[11.5px]">
                        <span>
                          <b>Main Feeder Line</b> • Fixed in 3h 20m
                        </span>
                        <button
                          type="button"
                          className="act-btn px-2.5"
                          onClick={() => {
                            void navigator.clipboard?.writeText(
                              'I got a live electrical wire hazard fixed in 3h 20m using CivicPulse AI! #SmartCity #CivicTech'
                            );
                            showToast('Impact card caption copied to share!');
                          }}
                        >
                          📤 Share Card
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* VIEW 4: ANALYTICS LEADERBOARD */}
          {activeView === 'analytics' && (
            <section className="page-section" aria-labelledby="analytics-view-heading">
              <div className="dark-panel">
                <div className="panel-head">
                  {/* SEO: Semantic h2 heading for Analytics view */}
                  <h2 id="analytics-view-heading" className="panel-title m-0">
                    <span>📈 Department Performance Leaderboard &amp; Geo Telemetry</span>
                  </h2>
                  <button
                    type="button"
                    className="act-btn dispatch-btn px-3"
                    onClick={() => setActiveView('dashboard')}
                  >
                    ← Dashboard
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {Object.values(depts).map((d) => {
                    const dTickets = tickets.filter((t) => t.dept === d.name);
                    const dRes = dTickets.filter(
                      (t) => t.st === 'Resolved' || t.st === 'Citizen-Confirmed'
                    ).length;
                    return (
                      <article className="sub-dark-card" key={d.name}>
                        {/* SEO: Semantic h3 heading for department card */}
                        <h3 className="sub-title m-0">{d.name}</h3>
                        <p className="text-xs text-slate-300 m-0">
                          Assigned: <b>{dTickets.length}</b> • Resolved:{' '}
                          <b className="text-emerald-400">{dRes}</b>
                          <br />
                          Helpline: <b>{d.helpline}</b>
                        </p>
                      </article>
                    );
                  })}
                </div>
              </div>
            </section>
          )}

          {/* VIEW 5: ABOUT & GUIDE */}
          {activeView === 'about' && (
            <section className="page-section" aria-labelledby="about-view-heading">
              <article className="dark-panel max-w-[760px]">
                <div className="panel-head">
                  {/* SEO: Semantic h2 heading for About & Guide view */}
                  <h2 id="about-view-heading" className="panel-title m-0">
                    <span>📘 System Overview &amp; Field Guide</span>
                  </h2>
                  <button
                    type="button"
                    className="act-btn dispatch-btn px-3"
                    onClick={() => setActiveView('dashboard')}
                  >
                    ← Dashboard
                  </button>
                </div>
                <div className="text-[12.5px] leading-relaxed text-slate-200 flex flex-col gap-2">
                  <p className="m-0">
                    <b>1. Zero-Selection GeoMap Pinpointing:</b> CivicPulse automatically
                    captures your device GPS, centers the GeoMap, and reverse-geocodes your
                    exact street, ward/locality, and municipality—or lets you drag the pin
                    directly on the map.
                  </p>
                  <p className="m-0">
                    <b>2. Server-Side Gemini Vision AI &amp; Persistent Ledger:</b> Photos
                    (&le;1280px with optional privacy blur) and voice/text notes are analyzed
                    by Gemini on the server via <code>/api/gemini</code> for structured
                    severity scoring and stored via <code>/api/tickets</code>.
                  </p>
                  <p className="m-0">
                    <b>3. Offline-First Dispatch &amp; Escalation Dossiers:</b> Reports queue
                    automatically in IndexedDB when offline and export as official PDF+QR
                    municipal escalation dossiers in English, Hindi, or Punjabi.
                  </p>
                </div>
              </article>
            </section>
          )}
        </main>

        <footer className="cp-footer">
          <div className="footer-left">
            <svg width="64" height="16" viewBox="0 0 70 18" aria-hidden="true">
              <path
                className="ecg-anim"
                d="M2 11h14l5-8 6 13 6-10 5 5h30"
                fill="none"
                stroke="#FF9F1C"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span>Together for a Cleaner, Safer and Smarter City</span>
          </div>
          <div className="footer-right">
            <span>🛡️ GeoMap Auto-GPS • IndexedDB Offline-Ready</span>
            <button
              type="button"
              className="engine-chip"
              onClick={handleSecretEngineClick}
            >
              ⚡ CivicPulse Neural Engine v2.6
            </button>
          </div>
        </footer>
      </div>

      {/* MODALS & OVERLAYS */}
      <TicketDrawerModal
        ticket={selectedTicket}
        role={role}
        onClose={() => setSelectedTicketId(null)}
        onUpvote={handleUpvoteTicket}
        onAdvanceStage={handleAdvanceTicketStage}
        onConfirmResolution={handleConfirmResolution}
      />

      <GeoPickerModal
        open={geoPickerOpen}
        initialLat={lat}
        initialLng={lng}
        onClose={() => setGeoPickerOpen(false)}
        onConfirm={(pickedLat, pickedLng) => {
          setGeoPickerOpen(false);
          void applyGeoLocation(pickedLat, pickedLng, 'GeoMap Pin Selected', 0);
          showToast(`Pinned to ${pickedLat.toFixed(4)}°, ${pickedLng.toFixed(4)}°`);
        }}
        onToast={showToast}
      />

      {tourOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Guided Tour">
          <div className="modal-card">
            <h3 className="text-base font-extrabold text-[#FF9F1C] m-0">
              {TOUR_STEPS[tourIdx].title}
            </h3>
            <p className="text-[13px] leading-relaxed text-slate-200 m-0">
              {TOUR_STEPS[tourIdx].text}
            </p>
            <div className="flex justify-between items-center mt-1.5">
              <span className="text-[11px] text-slate-400">
                Step {tourIdx + 1} of {TOUR_STEPS.length}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="act-btn px-3"
                  onClick={() => setTourOpen(false)}
                >
                  Close
                </button>
                <button
                  type="button"
                  className="analyze-btn analyze-btn-sm"
                  onClick={() => {
                    if (tourIdx < TOUR_STEPS.length - 1) setTourIdx((i) => i + 1);
                    else setTourOpen(false);
                  }}
                >
                  {tourIdx === TOUR_STEPS.length - 1 ? 'Finish ✓' : 'Next →'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <AdminPortal
        gateOpen={adminGateOpen}
        tickets={tickets}
        officers={officers}
        depts={depts}
        auditLogs={auditLogs}
        onCloseGate={handleCloseAdmin}
        onHydrateAdminState={handleHydrateAdminState}
        onEscalateTicket={handleAdminEscalate}
        onForceResolveTicket={handleAdminForceResolve}
        onAddOfficer={handleAdminAddOfficer}
        onRevokeOfficer={handleAdminRevokeOfficer}
        onSaveDept={handleAdminSaveDept}
        onLogAudit={handleAdminLogAudit}
        onExportCsv={handleExportCsv}
        onExportPdf={() => handleDownloadPdf(tickets)}
        onToast={showToast}
      />

      {toast && (
        <div
          className={`toast ${toast.isError ? 'error' : ''}`}
          role="status"
          aria-live="polite"
        >
          {toast.msg}
        </div>
      )}
    </>
  );
}

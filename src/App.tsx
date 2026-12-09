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
import {
  compressAndAnonymizeImage,
  compressDataUrlForStorage,
  enqueueOfflineTicket,
  extractExifGps,
  generatePdfWithQr,
  getOfflineQueue,
  rasterizeDataUrlToJpeg,
  reverseGeocodeLocation,
  safeJsonParse,
  triggerFileDownload,
} from './lib/browserUtils';
import {
  DEFAULT_COORDS,
  DEFAULT_DEPTS,
  DEFAULT_OFFICERS,
  I18N,
  INITIAL_ANALYSIS,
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
  detectHotspot,
  findNearbyDuplicate,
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
  type TriageAnalysis,
  type UiLang,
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

  // Capture / Input state
  const [inputMode, setInputMode] = useState<InputMode>('photo');
  const [selectedSample, setSelectedSample] = useState<SampleKey>('pothole');
  const [isCustomUpload, setIsCustomUpload] = useState(false);
  const [imageDataUrl, setImageDataUrl] = useState<string>(SAMPLE_IMAGES.pothole);
  const [imgMetaBadge, setImgMetaBadge] = useState('Sample Ready');
  const [isDragging, setIsDragging] = useState(false);
  const [voiceLang, setVoiceLang] = useState('en-IN');
  const [voiceText, setVoiceText] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [manualNotes, setManualNotes] = useState('');
  const [blurPrivacy, setBlurPrivacy] = useState(true);
  const [anonymousMode, setAnonymousMode] = useState(false);
  const [consentChecked, setConsentChecked] = useState(true);
  const [spoofDistanceKm, setSpoofDistanceKm] = useState<number | null>(null);

  // AI Triage state
  const [analysis, setAnalysis] = useState<TriageAnalysis>(INITIAL_ANALYSIS);
  const [analysisSource, setAnalysisSource] = useState<'sample' | 'live' | 'error'>('sample');
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeStepLabel, setAnalyzeStepLabel] = useState('');
  const [showWhyScore, setShowWhyScore] = useState(false);
  const [recentTimestamps, setRecentTimestamps] = useState<number[]>([]);
  const [grievanceDraft, setGrievanceDraft] = useState('');
  const [lastDispatchWaUrl, setLastDispatchWaUrl] = useState<string | null>(null);
  const [dismissedDupId, setDismissedDupId] = useState<string | null>(null);

  // Tickets, points, departments, officers & audit logs
  const [points, setPoints] = useState<number>(() =>
    Number(localStorage.getItem('cp_points') || 140)
  );
  const [tickets, setTickets] = useState<CivicTicket[]>(() => {
    const saved = safeJsonParse<CivicTicket[]>(localStorage.getItem('cp_tickets_v4'), []);
    return saved.length > 0
      ? saved
      : seedTicketsNear(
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
          headers: { 'Content-Type': 'application/json' },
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
    void refreshQueueCount();
    void loadTicketsFromBackend();

    const onOnline = () => {
      setIsOnline(true);
      void refreshQueueCount();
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
  }, [autoDetectGeoLocation, loadTicketsFromBackend, refreshQueueCount]);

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
    if (!file || !file.type.startsWith('image/')) {
      showToast('Please select a valid JPG/PNG image.', true);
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
    setImgMetaBadge('Sample Ready');
    setSpoofDistanceKm(null);
    setAnalysisError(null);
  };

  const handleResetImage = () => {
    setSelectedSample('pothole');
    setIsCustomUpload(false);
    setImageDataUrl(SAMPLE_IMAGES.pothole);
    setImgMetaBadge('Sample Ready');
    setSpoofDistanceKm(null);
    showToast('Preview reset to default sample.');
  };

  const handleStartVoice = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      setVoiceText('Deep pothole near main intersection causing traffic hazard');
      showToast('Speech API unsupported in this browser — sample note inserted');
      return;
    }
    const rec = new SR();
    rec.lang = voiceLang;
    setIsRecording(true);
    rec.onresult = (e) => {
      const transcript = e.results[0]?.[0]?.transcript || '';
      setVoiceText(transcript);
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

  const handleAnalyzeWithGemini = async () => {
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

    const userNotes = (voiceText || manualNotes || '').trim();
    const noteCheck = validateCitizenNotes(userNotes);
    if (!noteCheck.ok) {
      showToast(noteCheck.error || 'Invalid text input.', true);
      return;
    }

    setAnalyzing(true);
    setAnalysisError(null);
    const steps = [
      'Scanning image...',
      'Locking GeoMap...',
      'Running Gemini Vision...',
      'Routing department...',
    ];
    let stepIdx = 0;
    setAnalyzeStepLabel(steps[0]);
    const stepTimer = setInterval(() => {
      stepIdx = (stepIdx + 1) % steps.length;
      setAnalyzeStepLabel(steps[stepIdx]);
    }, 550);

    const t0 = performance.now();
    try {
      const contextNotes =
        userNotes ||
        (!isCustomUpload ? SAMPLE_DESCRIPTIONS[selectedSample] : '');

      const promptText = `Triage this civic hazard report at ${ward}, ${city} (GPS: ${lat.toFixed(5)}, ${lng.toFixed(5)}).${
        contextNotes ? ` Citizen observation: "${contextNotes}".` : ''
      } Inspect any attached visual evidence and return a structured municipal triage assessment.`;

      const parts: Array<
        { text: string } | { inline_data: { mime_type: string; data: string } }
      > = [{ text: promptText }];

      if (isCustomUpload) {
        const jpegUrl = await rasterizeDataUrlToJpeg(imageDataUrl);
        if (jpegUrl && jpegUrl.includes(',')) {
          const [meta, b64] = jpegUrl.split(',');
          const mimeMatch = meta.match(/:(.*?);/);
          if (mimeMatch?.[1] && b64) {
            parts.push({ inline_data: { mime_type: mimeMatch[1], data: b64 } });
          }
        }
      }

      const res = await fetch('/api/gemini', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          parts,
          notes: contextNotes,
          city,
          ward,
          lat,
          lng,
        }),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        result?: Omit<TriageAnalysis, 'id' | 'tt'>;
        error?: string;
      };

      const elapsed = ((performance.now() - t0) / 1000).toFixed(1);

      if (!res.ok || !payload.ok || !payload.result) {
        throw new Error(
          payload.error ||
            `Gemini API error (HTTP ${res.status}). Check GEMINI_API_KEY in Settings > Secrets.`
        );
      }

      if (payload.result.is_valid_civic_issue === false) {
        const reason =
          payload.result.rejection_reason ||
          'Please upload a clear photo of a public road, wire, drain, or waste issue.';
        setAnalysisError(`Not a civic hazard: ${reason}`);
        showToast(`Not a civic hazard: ${reason}`, true);
        return;
      }

      const nextId = generateUniqueTicketId(tickets);
      setRecentTimestamps([...recent, now]);
      setAnalysisSource('live');
      setDismissedDupId(null);
      setAnalysis({
        ...payload.result,
        id: nextId,
        tt: elapsed,
      });
      showToast(`Live Gemini Vision Triage Complete (${elapsed}s)`);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to reach Gemini triage endpoint.';
      setAnalysisSource('error');
      setAnalysisError(msg);
      showToast(msg, true);
    } finally {
      clearInterval(stepTimer);
      setAnalyzing(false);
    }
  };

  const handleDispatchTicket = async () => {
    const id = generateUniqueTicketId(tickets, analysis.id);
    const updatedAnalysis = { ...analysis, id };
    setAnalysis(updatedAnalysis);

    const storedPhoto = isCustomUpload
      ? await compressDataUrlForStorage(imageDataUrl, 800, 0.72)
      : '';

    const dept = depts[analysis.category] || depts.Road;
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
      createdAt: Date.now(),
      lat,
      lng,
      officer: 'Er. R.K. Sharma (JE)',
      rating: 0,
      notes: (voiceText || manualNotes || '').trim(),
      grievanceLetter: grievanceDraft,
      photoData: storedPhoto,
    };

    setTickets((prev) => [newTicket, ...prev]);
    setPoints((p) => p + 25);

    const waText = encodeURIComponent(
      `${grievanceDraft}\nGeoMap: https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`
    );
    setLastDispatchWaUrl(`https://wa.me/${dept.phone}?text=${waText}`);

    if (!navigator.onLine) {
      await enqueueOfflineTicket(newTicket);
      await refreshQueueCount();
      showToast(`Offline: Saved ${id} to IndexedDB queue (+25 XP)`);
    } else {
      const saved = await syncTicketToBackend(newTicket);
      if (saved.ok) {
        showToast(`Dispatched ${id} to ${dept.name} & synced to backend (+25 XP)`);
      } else {
        showToast(`${id} saved locally & queued for backend sync (+25 XP)`, true);
      }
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
        geminiConfigured?: boolean;
      };
      if (!res.ok || !data.ok) throw new Error('Health check failed');
      showToast(
        `Backend Online (${data.storage || 'Registry'}) • Gemini API: ${
          data.geminiConfigured ? 'Configured' : 'Key needed in Secrets'
        }`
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
  ) => {
    try {
      await fetch('/api/admin/tickets/override', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ ticket }),
      });
    } catch {
      // Fallback already persisted locally
    }
  };

  const handleHydrateAdminState = async (token: string) => {
    await loadTicketsFromBackend();
    try {
      const res = await fetch('/api/admin/state', {
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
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
      if (Array.isArray(data.auditLogs) && data.auditLogs.length > 0) {
        setAuditLogs(data.auditLogs);
      }
    } catch {
      // Keep cached state if unreachable
    }
  };

  const handleAdminEscalate = (id: string, token: string) => {
    const existing = tickets.find((t) => t.id === id);
    if (!existing) return;
    const target: CivicTicket = {
      ...existing,
      createdAt: existing.createdAt - 3600000 * 30,
    };
    setTickets((prev) => prev.map((t) => (t.id === id ? target : t)));
    void handleAdminOverrideTicket(target, token);
    showToast(`Escalated SLA for ${id} & synced to database`);
  };

  const handleAdminForceResolve = (id: string, token: string) => {
    const existing = tickets.find((t) => t.id === id);
    if (!existing) return;
    const target: CivicTicket = { ...existing, st: 'Resolved' };
    setTickets((prev) => prev.map((t) => (t.id === id ? target : t)));
    void handleAdminOverrideTicket(target, token);
    showToast(`Force-resolved ${id} & synced to database`);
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
    void fetch('/api/admin/departments', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        catKey: key,
        name,
        helpline,
        email: current?.email ?? '',
        phone: current?.phone ?? '',
      }),
    }).catch(() => {});
    showToast(`Saved ${key} department directory to database`);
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

  return (
    <>
      {/* SIDEBAR */}
      <aside className="cp-sidebar" aria-label="Primary Navigation">
        <div className="brand-box">
          <svg className="brand-svg" viewBox="0 0 210 92" fill="none">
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

        <button
          type="button"
          className={`nav ${activeView === 'dashboard' ? 'on' : ''}`}
          onClick={() => setActiveView('dashboard')}
        >
          <svg viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 3L2 12h3v8h6v-6h2v6h6v-8h3L12 3z" />
          </svg>
          <span>Dashboard</span>
        </button>

        <button
          type="button"
          className={`nav ${activeView === 'ledger' ? 'on' : ''}`}
          onClick={() => setActiveView('ledger')}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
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
          onClick={() => setActiveView('tracker')}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="11" cy="11" r="7" />
            <path d="M21 21l-4.35-4.35" />
          </svg>
          <span>Track &amp; Impact</span>
        </button>

        <button
          type="button"
          className={`nav ${activeView === 'analytics' ? 'on' : ''}`}
          onClick={() => setActiveView('analytics')}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
            <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
          </svg>
          <span>Analytics</span>
        </button>

        <button
          type="button"
          className={`nav ${activeView === 'about' ? 'on' : ''}`}
          onClick={() => setActiveView('about')}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 16v-4M12 8h.01" />
          </svg>
          <span>About &amp; Guide</span>
        </button>

        <div className="sidebar-promo">
          <img
            className="sidebar-promo-img"
            src="https://images.unsplash.com/photo-1587474260584-136574528ed5?auto=format&fit=crop&w=600&q=85"
            alt=""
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
              <a className="emerg-btn" href="tel:112">
                📞 112 National Emergency
              </a>
              <a className="emerg-btn" href="tel:101">
                🚒 101 Fire
              </a>
              <a className="emerg-btn" href="tel:108">
                🚑 108 Ambulance
              </a>
              <a className="emerg-btn" href="tel:1912">
                ⚡ 1912 Power Helpline
              </a>
            </div>
          </div>
        )}

        {/* HEADER */}
        <header className="sky-banner">
          <svg className="skyline-svg" viewBox="0 0 1200 130" preserveAspectRatio="none">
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
              <section className="kpi-grid" aria-label="Real-Time Civic Metrics">
                <div className="kpi-card kpi-blue">
                  <div className="kpi-icon">🛡️</div>
                  <div className="kpi-info">
                    <div className="kpi-label">{dict.kpiTotal}</div>
                    <div className="kpi-val-row">
                      <span className="kpi-val" data-testid="kpi-total">
                        {metrics.total.toLocaleString()}
                      </span>
                      <span className="kpi-delta">{metrics.resolvedPct}% resolved</span>
                    </div>
                  </div>
                  <svg className="kpi-spark" viewBox="0 0 70 34">
                    <path
                      d="M2 30 L16 25 L28 27 L42 15 L54 18 L68 4"
                      stroke="#60a5fa"
                      strokeWidth="2.5"
                      fill="none"
                    />
                  </svg>
                </div>

                <div className="kpi-card kpi-red">
                  <div className="kpi-icon">⚠️</div>
                  <div className="kpi-info">
                    <div className="kpi-label">{dict.kpiCrit}</div>
                    <div className="kpi-val-row">
                      <span className="kpi-val">{metrics.critical.toLocaleString()}</span>
                      <span className="kpi-delta">{metrics.slaPct}% SLA</span>
                    </div>
                  </div>
                  <svg className="kpi-spark" viewBox="0 0 70 34">
                    <path
                      d="M2 29 L18 26 L30 20 L44 23 L56 12 L68 6"
                      stroke="#f472b6"
                      strokeWidth="2.5"
                      fill="none"
                    />
                  </svg>
                </div>

                <div className="kpi-card kpi-green">
                  <div className="kpi-icon">⚡</div>
                  <div className="kpi-info">
                    <div className="kpi-label">{dict.kpiTime}</div>
                    <div className="kpi-val-row">
                      <span className="kpi-val">{analysis.tt}s</span>
                      <span className="kpi-check">✓</span>
                    </div>
                  </div>
                  <svg className="kpi-spark" viewBox="0 0 70 34">
                    <path
                      d="M2 28 L18 23 L32 25 L46 14 L58 16 L68 5"
                      stroke="#34d399"
                      strokeWidth="2.5"
                      fill="none"
                    />
                  </svg>
                </div>

                <div className="kpi-card kpi-amber">
                  <div className="kpi-icon">🌿</div>
                  <div className="kpi-info">
                    <div className="kpi-label">{dict.kpiImpact}</div>
                    <div className="kpi-val kpi-val-impact">
                      {metrics.citizensHelped.toLocaleString()} Citizens
                    </div>
                    <div className="kpi-sub">
                      Est. ₹{metrics.totalCost.toLocaleString('en-IN')} infra value
                    </div>
                  </div>
                </div>
              </section>

              {/* 3-COLUMN WORKSPACE */}
              <section className="workspace-grid">
                {/* LEFT: REPORT A CIVIC HAZARD */}
                <div className="report-card">
                  <div className="card-head">
                    <div className="head-badge">📷</div>
                    <div>
                      <h2>{dict.reportTitle}</h2>
                      <p>Upload photo, speak, or describe issue</p>
                    </div>
                  </div>

                  <div className="mode-tabs" role="tablist">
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

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    hidden
                    onChange={(e) => void handleFileSelected(e.target.files?.[0])}
                  />
                  <input
                    ref={cameraInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    hidden
                    onChange={(e) => void handleFileSelected(e.target.files?.[0])}
                  />

                  {inputMode === 'photo' && (
                    <div
                      className={`dropzone ${isDragging ? 'drag' : ''}`}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setIsDragging(true);
                      }}
                      onDragLeave={() => setIsDragging(false)}
                      onDrop={handleDrop}
                      onClick={() => fileInputRef.current?.click()}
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
                        value={voiceText}
                        onChange={(e) => setVoiceText(e.target.value)}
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
                        value={manualNotes}
                        onChange={(e) => setManualNotes(e.target.value)}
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
                    <img src={imageDataUrl} alt="Hazard preview" />
                    <div className="scan-line" />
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
                          <img src={SAMPLE_IMAGES[key]} alt={label} />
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

                  <button
                    type="button"
                    className="analyze-btn"
                    disabled={analyzing}
                    onClick={() => void handleAnalyzeWithGemini()}
                  >
                    <span>
                      {analyzing ? `⏳ ${analyzeStepLabel}` : '🔆 Analyze with AI →'}
                    </span>
                  </button>
                </div>

                {/* CENTER: REAL GEMINI AI TRIAGE & EXPLAINABILITY */}
                <div className="center-col">
                  <div className="analysis-shell">
                    <div className="analysis-banner">
                      <div className="banner-left">
                        <span className="check-circle">✓</span>
                        <span>
                          {analysisSource === 'live'
                            ? `Gemini Analysis Complete • ${analysis.tt}s`
                            : `Sample Preview Ready • ${analysis.tt}s`}
                        </span>
                        {analysisSource === 'live' || analysisSource === 'error' ? (
                          <span
                            className={`mode-chip ${
                              analysisSource === 'error' ? 'err' : ''
                            }`}
                            data-testid="engine-mode-chip"
                          >
                            {analysisSource === 'live' ? 'LIVE GEMINI AI' : 'API ERROR'}
                          </span>
                        ) : null}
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

                    {analysisError && (
                      <div className="alert-strip alert-spoof" role="alert">
                        <span>
                          ⚠️ <b>Gemini API Error:</b> {analysisError}
                        </span>
                      </div>
                    )}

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

                    <div className="analysis-top">
                      <div className="gauge-card">
                        <div className="gauge-wrap">
                          <svg width="130" height="92" viewBox="0 0 140 100">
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
                              strokeDashoffset={getGaugeOffset(analysis.severity)}
                            />
                          </svg>
                          <div className="gauge-center">
                            <div className="gauge-num">{analysis.severity}</div>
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
                              AI Confidence: <b>{analysis.confidence}%</b>
                            </small>
                            <div className="conf-bar">
                              <div
                                className="conf-fill"
                                style={{ width: `${analysis.confidence}%` }}
                              />
                            </div>
                          </div>
                          <div className="meta-item">
                            <small>Impact &amp; Est. Repair Cost</small>
                            <strong>
                              👥 ~{analysis.affected_people_estimate} citizens • ₹
                              {Number(analysis.estimated_cost_inr).toLocaleString('en-IN')}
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
                          <div className="sub-title">
                            <span>⚠️ AI Root-Cause &amp; Safety</span>
                            <button
                              type="button"
                              className="why-btn"
                              onClick={() => setShowWhyScore((v) => !v)}
                            >
                              Why this score?
                            </button>
                          </div>
                          <div className="assess-body">
                            <ul className="assess-list">
                              {analysis.safety_risks.map((risk, idx) => (
                                <li key={idx}>{risk}</li>
                              ))}
                            </ul>
                            <img
                              className="assess-thumb"
                              src={imageDataUrl}
                              alt="Analyzed hazard"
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
                          <div className="sub-title">🛠️ Resources &amp; Linked Hazards</div>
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
                  </div>
                </div>

                {/* RIGHT: LEAFLET MAP + TRILINGUAL GRIEVANCE LETTER */}
                <div className="right-col">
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

                  <div className="letter-card">
                    <div className="letter-top">
                      <div className="letter-title">
                        <span>📄</span>
                        <span>Grievance Letter</span>
                      </div>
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
                            <img
                              src={imageDataUrl}
                              alt="Attached complaint evidence"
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

                    {lastDispatchWaUrl && (
                      <div className="wa-link-bar">
                        <span>Escalation ticket logged.</span>
                        <a
                          href={lastDispatchWaUrl}
                          target="_blank"
                          rel="noopener noreferrer"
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
                        onClick={() => void handleDispatchTicket()}
                      >
                        ➤ Dispatch
                      </button>
                    </div>
                  </div>
                </div>
              </section>

              {/* BOTTOM 3-COLUMN: LEDGER + ANALYTICS + GEO-ZONE HEALTH */}
              <section className="bottom-grid">
                <div className="dark-panel">
                  <div className="panel-head">
                    <div className="panel-title">
                      <span className="text-[#FF9F1C] animate-pulse">((●))</span>
                      <span>Live Civic Ledger</span>
                    </div>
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
                </div>

                <div className="dark-panel">
                  <div className="panel-head">
                    <div className="panel-title">
                      <span>📊</span>
                      <span>City Analytics &amp; Predictive Alert</span>
                    </div>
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
                      <svg viewBox="0 0 210 88" width="100%" height="84">
                        <path
                          d={TREND_PATHS[trendRange].area}
                          fill="rgba(255,159,28,.28)"
                        />
                        <path
                          d={TREND_PATHS[trendRange].line}
                          fill="none"
                          stroke="#FF9F1C"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                        />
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
                      >
                        {categoryBreakdown.segments.map((seg) => (
                          <circle
                            key={seg.cat}
                            cx="40"
                            cy="40"
                            r="28"
                            fill="none"
                            stroke={seg.color}
                            strokeWidth="13"
                            strokeDasharray={`${seg.dash.toFixed(1)} 176`}
                            strokeDashoffset={(-seg.offset).toFixed(1)}
                            transform="rotate(-90 40 40)"
                          />
                        ))}
                      </svg>
                      <div className="legend-list">
                        {categoryBreakdown.segments.map((seg) => (
                          <div className="legend-row" key={seg.cat}>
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
                </div>

                <div className="dark-panel">
                  <div className="panel-head">
                    <div className="panel-title">
                      <span>🏆</span>
                      <span>Geo-Zone Civic Health</span>
                    </div>
                  </div>
                  <div className="ward-body">
                    <svg
                      width="76"
                      height="76"
                      viewBox="0 0 100 100"
                      className="shrink-0"
                    >
                      <polygon
                        className="ward-poly"
                        points="32,12 62,10 68,38 42,46 24,34"
                        fill="#fb923c"
                        stroke="#0c1d3d"
                        strokeWidth="2"
                      />
                      <polygon
                        className="ward-poly"
                        points="62,10 88,26 84,54 68,38"
                        fill="#60a5fa"
                        stroke="#0c1d3d"
                        strokeWidth="2"
                      />
                      <polygon
                        className="ward-poly"
                        points="24,34 42,46 48,84 18,76 12,50"
                        fill="#2563eb"
                        stroke="#0c1d3d"
                        strokeWidth="2"
                      />
                      <polygon
                        className="ward-poly"
                        points="42,46 68,38 72,74 48,84"
                        fill="#8b5cf6"
                        stroke="#0c1d3d"
                        strokeWidth="2"
                      />
                    </svg>
                    <div className="legend-list">
                      {geoZones.map((z) => (
                        <div className="legend-row" key={z.label}>
                          <span className="legend-left">
                            <i className="leg-dot" style={{ background: z.color }} />
                            {z.label}
                          </span>
                          <b>
                            {z.health}/100{' '}
                            <small className="text-emerald-300">{z.trend}</small>
                          </b>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </section>
            </div>
          )}

          {/* VIEW 2: FULL LEDGER */}
          {activeView === 'ledger' && (
            <div className="page-section">
              <div className="dark-panel">
                <div className="panel-head">
                  <div className="panel-title">
                    <span>📋 Complete Municipal Escalation Ledger</span>
                  </div>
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
            </div>
          )}

          {/* VIEW 3: PUBLIC COMPLAINT TRACKER & COMMUNITY IMPACT */}
          {activeView === 'tracker' && (
            <div className="page-section">
              <div className="dark-panel">
                <div className="panel-head">
                  <div className="panel-title">
                    <span>🔍 Public Complaint Tracker &amp; Citizen Gamification</span>
                  </div>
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
                    <div className="sub-title">Track Any Complaint by Incident ID</div>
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
                    <div className="sub-title">🏅 Your Civic Guardian Profile &amp; Badges</div>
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
                  <div className="sub-title">
                    ✨ Resolved Community Impact Feed (Drag Slider for Before / After Proof)
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <div className="ba-wrap">
                        <img src={SAMPLE_IMAGES.wires} alt="Before repair" />
                        <img
                          src={SAMPLE_IMAGES.fixed}
                          alt="After repair"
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
            </div>
          )}

          {/* VIEW 4: ANALYTICS LEADERBOARD */}
          {activeView === 'analytics' && (
            <div className="page-section">
              <div className="dark-panel">
                <div className="panel-head">
                  <div className="panel-title">
                    <span>📈 Department Performance Leaderboard &amp; Geo Telemetry</span>
                  </div>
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
                      <div className="sub-dark-card" key={d.name}>
                        <div className="sub-title">{d.name}</div>
                        <p className="text-xs text-slate-300 m-0">
                          Assigned: <b>{dTickets.length}</b> • Resolved:{' '}
                          <b className="text-emerald-400">{dRes}</b>
                          <br />
                          Helpline: <b>{d.helpline}</b>
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* VIEW 5: ABOUT & GUIDE */}
          {activeView === 'about' && (
            <div className="page-section">
              <div className="dark-panel max-w-[760px]">
                <div className="panel-head">
                  <div className="panel-title">
                    <span>📘 System Overview &amp; Field Guide</span>
                  </div>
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
              </div>
            </div>
          )}
        </main>

        <footer className="cp-footer">
          <div className="footer-left">
            <svg width="64" height="16" viewBox="0 0 70 18">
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

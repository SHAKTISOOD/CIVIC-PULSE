import 'dotenv/config';
import express, { type Express } from 'express';
import { isGeminiConfigured, runCivicTriageWithGemini } from './gemini.ts';
import type { TriageRequestInput } from './gemini.ts';
import { PersistentTicketRepository } from './neonStore.ts';
import { AdminAuthManager } from './adminAuth.ts';
// SECURITY: Import centralized security headers, CORS/origin guard, rate limiters, and error handler
import {
  createCorsAndOriginGuard,
  createRateLimiter,
  createSecurityHeadersMiddleware,
  jsonErrorHandler,
  rejectDangerousBodyKeys,
  safeServerLog,
} from './security.ts';

export function createApiApp(): Express {
  const app = express();
  const ticketRepo = new PersistentTicketRepository();
  const adminAuth = new AdminAuthManager();

  // SECURITY: Trust first reverse proxy (Vercel / Cloud Run) for accurate client IP rate limiting
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // SECURITY: Apply OWASP security headers and strict allowlisted CORS / cross-origin guard
  app.use(createSecurityHeadersMiddleware());
  app.use('/api', createCorsAndOriginGuard());

  // SECURITY: Route-scoped JSON body size limits (prevent 15MB DoS on auth/admin endpoints)
  const smallJsonParser = express.json({ limit: '100kb' });
  const ticketJsonParser = express.json({ limit: '2mb' });
  const geminiJsonParser = express.json({ limit: '12mb' });

  // SECURITY: Tiered API rate limiters (auth brute-force, public ticket spam, Gemini quota, geocode abuse)
  const apiGeneralLimiter = createRateLimiter({
    windowMs: 5 * 60_000,
    max: 240,
    keyPrefix: 'api-general',
  });
  const authLimiter = createRateLimiter({
    windowMs: 15 * 60_000,
    max: 15,
    keyPrefix: 'admin-auth',
    message: 'Too many authentication attempts. Please wait 15 minutes before retrying.',
  });
  const ticketWriteLimiter = createRateLimiter({
    windowMs: 15 * 60_000,
    max: 30,
    keyPrefix: 'ticket-write',
    message: 'Report submission rate limit reached. Please try again in a few minutes.',
  });
  const geminiLimiter = createRateLimiter({
    windowMs: 15 * 60_000,
    max: 20,
    keyPrefix: 'gemini-triage',
    message: 'AI analysis rate limit reached. Please wait before submitting another request.',
  });
  const geocodeLimiter = createRateLimiter({
    windowMs: 5 * 60_000,
    max: 60,
    keyPrefix: 'geocode',
    message: 'Location lookup rate limit reached. Please wait a moment.',
  });

  app.use('/api', apiGeneralLimiter);

  // Health & Gemini triage route
  app.get('/api/gemini/status', (_req, res) => {
    res.json({
      ok: true,
      configured: isGeminiConfigured(),
      model: 'gemini-4-hydrogen',
    });
  });

  app.post('/api/gemini', geminiLimiter, geminiJsonParser, rejectDangerousBodyKeys, async (req, res) => {
    try {
      const body = (req.body ?? {}) as TriageRequestInput;
      const { result, model } = await runCivicTriageWithGemini(body);
      res.json({ ok: true, model, result });
    } catch (error) {
      const statusCode =
        typeof error === 'object' && error !== null && 'statusCode' in error
          ? Number((error as { statusCode?: number }).statusCode) || 500
          : 500;
      // SECURITY: Only forward safe, mapped 4xx/503 messages; hide raw unexpected 500 errors
      const safeStatus = statusCode >= 400 && statusCode <= 599 ? statusCode : 500;
      const message =
        safeStatus !== 500 && error instanceof Error
          ? error.message
          : 'AI triage request failed. Please try again.';
      if (safeStatus >= 500) {
        safeServerLog('error', 'gemini_triage_error', { status: safeStatus });
      }
      res.status(safeStatus).json({ ok: false, error: message });
    }
  });

  // Municipal tickets persistence API (Neon PostgreSQL / Neon Data API + safe fallback)
  app.get('/api/tickets', async (req, res) => {
    try {
      if (typeof req.query.health === 'string' && req.query.health === '1') {
        const health = await ticketRepo.getHealth();
        res.json({
          ok: true,
          storage: health.storage,
          mode: health.mode,
          neonEndpointConfigured: health.neonEndpointConfigured,
          neonCredentialsConfigured: health.neonCredentialsConfigured,
          geminiConfigured: isGeminiConfigured(),
          count: health.count,
        });
        return;
      }
      const rawLimit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 500;
      const limit = Number.isFinite(rawLimit) ? Math.min(500, Math.max(1, rawLimit)) : 500;
      const { tickets: rows, mode } = await ticketRepo.list(limit);
      const tickets = rows.map((t) => ({
        id: t.id,
        cat: t.cat,
        ward: t.ward,
        sev: t.sev,
        st: t.st,
        ts: t.createdAt,
        dept: t.dept,
        lat: t.lat,
        lng: t.lng,
        summary: t.sub,
        city: t.city,
        ticket_data: t,
      }));
      res.json({ ok: true, mode, tickets });
    } catch {
      res.status(500).json({ ok: false, error: 'Failed to load tickets.' });
    }
  });

  app.post('/api/tickets', ticketWriteLimiter, ticketJsonParser, rejectDangerousBodyKeys, async (req, res) => {
    // FIX: Add safe structured server logs for query intake, validation, and database persistence outcome
    const incomingId =
      typeof req.body?.ticket?.id === 'string' ? req.body.ticket.id.slice(0, 48) : 'unknown';
    safeServerLog('info', 'ticket_submit_received', {
      id: incomingId,
      mode: ticketRepo.getMode(),
    });
    try {
      const outcome = await ticketRepo.upsert(req.body?.ticket);
      if (!outcome) {
        safeServerLog('warn', 'ticket_submit_validation_failed', { id: incomingId });
        res.status(400).json({ ok: false, error: 'Invalid ticket payload.' });
        return;
      }
      safeServerLog('info', 'ticket_submit_saved', {
        id: outcome.ticket.id,
        cat: outcome.ticket.cat,
        st: outcome.ticket.st,
        mode: outcome.mode,
        hasNotes: Boolean(outcome.ticket.notes),
        hasPhoto: Boolean(outcome.ticket.photoData),
      });
      res.status(201).json({ ok: true, mode: outcome.mode, ticket: outcome.ticket });
    } catch (err) {
      // FIX: Return 503 when database write fails so the client never displays a false success
      safeServerLog('error', 'ticket_submit_db_error', {
        id: incomingId,
        mode: ticketRepo.getMode(),
        reason: err instanceof Error ? err.message : 'unknown',
      });
      res.status(503).json({
        ok: false,
        error: 'Database is temporarily unavailable. Ticket could not be saved.',
      });
    }
  });

  // Safe reverse geocoding proxy (hardcoded allowlisted Nominatim host + strict lat/lng bounds)
  app.get('/api/geocode', geocodeLimiter, async (req, res) => {
    const lat = typeof req.query.lat === 'string' ? Number(req.query.lat) : Number.NaN;
    const lng = typeof req.query.lng === 'string' ? Number(req.query.lng) : Number.NaN;
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
      res.status(400).json({ ok: false, error: 'Valid latitude and longitude are required.' });
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const url = new URL('https://nominatim.openstreetmap.org/reverse');
      url.searchParams.set('format', 'jsonv2');
      url.searchParams.set('lat', lat.toFixed(6));
      url.searchParams.set('lon', lng.toFixed(6));

      const upstream = await fetch(url.toString(), {
        headers: {
          'User-Agent': 'CivicPulseAI/2.6 (municipal-triage-app)',
          Accept: 'application/json',
        },
        signal: controller.signal,
      });
      if (!upstream.ok) {
        res.status(502).json({ ok: false, error: 'Geocoder unavailable.' });
        return;
      }
      const data = await upstream.json();
      res.json(data);
    } catch {
      res.status(502).json({ ok: false, error: 'Geocoder request timed out.' });
    } finally {
      clearTimeout(timer);
    }
  });

  app.get('/api/departments', async (_req, res) => {
    try {
      const departments = await ticketRepo.listDepartments();
      res.json({ ok: true, departments });
    } catch {
      res.status(500).json({ ok: false, error: 'Failed to load departments.' });
    }
  });

  // Admin Command Access routes
  app.get('/api/admin/status', (_req, res) => {
    res.json({ ok: true, ...adminAuth.getStatus() });
  });

  app.post('/api/admin/claim', authLimiter, smallJsonParser, rejectDangerousBodyKeys, (req, res) => {
    const email = String(req.body?.email ?? '');
    const password = String(req.body?.password ?? '');
    const outcome = adminAuth.claimFirstRunAdmin(email, password);
    if (!outcome.ok) {
      safeServerLog('warn', 'admin_claim_rejected', { email });
      res.status(400).json(outcome);
      return;
    }
    safeServerLog('info', 'admin_claimed', { email: outcome.email });
    res.status(201).json(outcome);
  });

  app.post('/api/admin/login', authLimiter, smallJsonParser, rejectDangerousBodyKeys, (req, res) => {
    const email = String(req.body?.email ?? '');
    const password = String(req.body?.password ?? '');
    const clientKey = req.ip || 'local';
    const outcome = adminAuth.login(email, password, clientKey);
    if (!outcome.ok) {
      safeServerLog('warn', 'admin_login_failed', { status: outcome.status });
      res.status(outcome.status).json({ ok: false, error: outcome.error });
      return;
    }
    safeServerLog('info', 'admin_login_success', { email: outcome.email });
    res.json(outcome);
  });

  app.post('/api/admin/logout', smallJsonParser, (req, res) => {
    adminAuth.revokeToken(req.headers.authorization);
    res.json({ ok: true });
  });

  app.post('/api/admin/tickets/override', ticketJsonParser, rejectDangerousBodyKeys, async (req, res) => {
    const session = adminAuth.verifyBearerToken(req.headers.authorization);
    if (!session) {
      res.status(401).json({ ok: false, error: 'Unauthorized admin session.' });
      return;
    }
    try {
      const outcome = await ticketRepo.upsert(req.body?.ticket);
      if (!outcome) {
        res.status(400).json({ ok: false, error: 'Invalid ticket payload.' });
        return;
      }
      // FIX: Log confirmed database override persistence
      safeServerLog('info', 'admin_ticket_override_saved', {
        id: outcome.ticket.id,
        st: outcome.ticket.st,
        mode: outcome.mode,
        actor: session.email,
      });
      res.json({ ok: true, mode: outcome.mode, ticket: outcome.ticket, actor: session.email });
    } catch (err) {
      safeServerLog('error', 'admin_ticket_override_db_error', {
        actor: session.email,
        reason: err instanceof Error ? err.message : 'unknown',
      });
      res.status(503).json({ ok: false, error: 'Database unavailable. Failed to apply admin override.' });
    }
  });

  app.get('/api/admin/state', async (req, res) => {
    const session = adminAuth.verifyBearerToken(req.headers.authorization);
    if (!session) {
      res.status(401).json({ ok: false, error: 'Unauthorized admin session.' });
      return;
    }
    try {
      // FIX: Include database-backed tickets in the authenticated admin state endpoint (newest first)
      const [ticketList, officers, departments, auditLogs] = await Promise.all([
        ticketRepo.list(500),
        ticketRepo.listOfficers(),
        ticketRepo.listDepartments(),
        ticketRepo.listAuditLogs(100),
      ]);
      safeServerLog('info', 'admin_state_fetched', {
        actor: session.email,
        mode: ticketList.mode,
        ticketCount: ticketList.tickets.length,
        officerCount: officers.length,
      });
      res.json({
        ok: true,
        mode: ticketList.mode,
        tickets: ticketList.tickets,
        officers,
        departments,
        auditLogs,
      });
    } catch (err) {
      safeServerLog('error', 'admin_state_fetch_error', {
        actor: session.email,
        reason: err instanceof Error ? err.message : 'unknown',
      });
      res.status(500).json({ ok: false, error: 'Failed to load admin console state.' });
    }
  });

  app.post('/api/admin/officers', smallJsonParser, rejectDangerousBodyKeys, async (req, res) => {
    const session = adminAuth.verifyBearerToken(req.headers.authorization);
    if (!session) {
      res.status(401).json({ ok: false, error: 'Unauthorized admin session.' });
      return;
    }
    try {
      const saved = await ticketRepo.addOfficer(
        String(req.body?.email ?? ''),
        String(req.body?.dept ?? '')
      );
      if (!saved) {
        res.status(400).json({ ok: false, error: 'Valid officer email and department required.' });
        return;
      }
      res.status(201).json({ ok: true, officer: saved });
    } catch {
      res.status(500).json({ ok: false, error: 'Failed to save officer.' });
    }
  });

  app.delete('/api/admin/officers', smallJsonParser, rejectDangerousBodyKeys, async (req, res) => {
    const session = adminAuth.verifyBearerToken(req.headers.authorization);
    if (!session) {
      res.status(401).json({ ok: false, error: 'Unauthorized admin session.' });
      return;
    }
    try {
      const removed = await ticketRepo.revokeOfficer(String(req.body?.email ?? ''));
      if (!removed) {
        res.status(400).json({ ok: false, error: 'Valid officer email required.' });
        return;
      }
      res.json({ ok: true });
    } catch {
      res.status(500).json({ ok: false, error: 'Failed to revoke officer.' });
    }
  });

  app.put('/api/admin/departments', smallJsonParser, rejectDangerousBodyKeys, async (req, res) => {
    const session = adminAuth.verifyBearerToken(req.headers.authorization);
    if (!session) {
      res.status(401).json({ ok: false, error: 'Unauthorized admin session.' });
      return;
    }
    try {
      const saved = await ticketRepo.saveDepartment(
        String(req.body?.catKey ?? ''),
        String(req.body?.name ?? ''),
        String(req.body?.helpline ?? ''),
        String(req.body?.email ?? ''),
        String(req.body?.phone ?? '')
      );
      if (!saved) {
        res.status(400).json({
          ok: false,
          error: 'Valid department category, name, and helpline required.',
        });
        return;
      }
      res.json({ ok: true, department: saved });
    } catch {
      res.status(500).json({ ok: false, error: 'Failed to save department.' });
    }
  });

  app.post('/api/admin/audit', smallJsonParser, rejectDangerousBodyKeys, async (req, res) => {
    const session = adminAuth.verifyBearerToken(req.headers.authorization);
    if (!session) {
      res.status(401).json({ ok: false, error: 'Unauthorized admin session.' });
      return;
    }
    try {
      const action = String(req.body?.action ?? '').trim();
      if (!action) {
        res.status(400).json({ ok: false, error: 'Audit action is required.' });
        return;
      }
      const entry = await ticketRepo.addAuditLog(session.email, action);
      res.status(201).json({ ok: true, entry });
    } catch {
      res.status(500).json({ ok: false, error: 'Failed to record audit entry.' });
    }
  });

  // Always return JSON for unmatched /api/* routes (never plain-text or HTML 404)
  app.use('/api', (_req, res) => {
    res.status(404).json({ ok: false, error: 'API route not found.' });
  });

  // SECURITY: Catch JSON parse errors, payload-too-large errors, and unexpected exceptions without stack traces
  app.use(jsonErrorHandler);

  return app;
}

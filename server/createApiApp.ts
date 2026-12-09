import 'dotenv/config';
import express, { type Express } from 'express';
import { isGeminiConfigured, runCivicTriageWithGemini } from './gemini.ts';
import type { TriageRequestInput } from './gemini.ts';
import { PersistentTicketRepository } from './neonStore.ts';
import { AdminAuthManager } from './adminAuth.ts';

export function createApiApp(): Express {
  const app = express();
  const ticketRepo = new PersistentTicketRepository();
  const adminAuth = new AdminAuthManager();

  app.disable('x-powered-by');
  app.use(express.json({ limit: '15mb' }));

  // Health & Gemini triage route
  app.get('/api/gemini/status', (_req, res) => {
    res.json({
      ok: true,
      configured: isGeminiConfigured(),
      model: 'gemini-4-hydrogen',
    });
  });

  app.post('/api/gemini', async (req, res) => {
    try {
      const body = (req.body ?? {}) as TriageRequestInput;
      const { result, model } = await runCivicTriageWithGemini(body);
      res.json({ ok: true, model, result });
    } catch (error) {
      const statusCode =
        typeof error === 'object' && error !== null && 'statusCode' in error
          ? Number((error as { statusCode?: number }).statusCode) || 500
          : 500;
      const message = error instanceof Error ? error.message : 'Gemini triage failed.';
      res.status(statusCode).json({ ok: false, error: message });
    }
  });

  // Municipal tickets persistence API (Neon PostgreSQL / Neon Data API + safe fallback)
  app.get('/api/tickets', async (req, res) => {
    try {
      if (req.query.health === '1') {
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
      const limit = Number(req.query.limit) || 500;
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

  app.post('/api/tickets', async (req, res) => {
    try {
      const outcome = await ticketRepo.upsert(req.body?.ticket);
      if (!outcome) {
        res.status(400).json({ ok: false, error: 'Invalid ticket payload.' });
        return;
      }
      res.status(201).json({ ok: true, mode: outcome.mode, ticket: outcome.ticket });
    } catch {
      res.status(500).json({ ok: false, error: 'Failed to save ticket.' });
    }
  });

  // Safe reverse geocoding proxy (hardcoded allowlisted Nominatim host + strict lat/lng bounds)
  app.get('/api/geocode', async (req, res) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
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

  app.post('/api/admin/claim', (req, res) => {
    const email = String(req.body?.email ?? '');
    const password = String(req.body?.password ?? '');
    const outcome = adminAuth.claimFirstRunAdmin(email, password);
    if (!outcome.ok) {
      res.status(400).json(outcome);
      return;
    }
    res.status(201).json(outcome);
  });

  app.post('/api/admin/login', (req, res) => {
    const email = String(req.body?.email ?? '');
    const password = String(req.body?.password ?? '');
    const clientKey = req.ip || 'local';
    const outcome = adminAuth.login(email, password, clientKey);
    if (!outcome.ok) {
      res.status(outcome.status).json({ ok: false, error: outcome.error });
      return;
    }
    res.json(outcome);
  });

  app.post('/api/admin/logout', (req, res) => {
    adminAuth.revokeToken(req.headers.authorization);
    res.json({ ok: true });
  });

  app.post('/api/admin/tickets/override', async (req, res) => {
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
      res.json({ ok: true, mode: outcome.mode, ticket: outcome.ticket, actor: session.email });
    } catch {
      res.status(500).json({ ok: false, error: 'Failed to apply admin override.' });
    }
  });

  app.get('/api/admin/state', async (req, res) => {
    const session = adminAuth.verifyBearerToken(req.headers.authorization);
    if (!session) {
      res.status(401).json({ ok: false, error: 'Unauthorized admin session.' });
      return;
    }
    try {
      const [officers, departments, auditLogs] = await Promise.all([
        ticketRepo.listOfficers(),
        ticketRepo.listDepartments(),
        ticketRepo.listAuditLogs(100),
      ]);
      res.json({ ok: true, officers, departments, auditLogs });
    } catch {
      res.status(500).json({ ok: false, error: 'Failed to load admin console state.' });
    }
  });

  app.post('/api/admin/officers', async (req, res) => {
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

  app.delete('/api/admin/officers', async (req, res) => {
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

  app.put('/api/admin/departments', async (req, res) => {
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

  app.post('/api/admin/audit', async (req, res) => {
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

  return app;
}

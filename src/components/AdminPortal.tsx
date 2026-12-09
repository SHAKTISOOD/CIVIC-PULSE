import { useEffect, useState, type FormEvent } from 'react';
import {
  computeEscalationLevel,
  type CivicTicket,
  type DeptInfo,
  type HazardCategory,
  type OfficerRecord,
} from '../lib/civicLogic';

interface AdminSession {
  email: string;
  token: string;
}

interface AdminPortalProps {
  gateOpen: boolean;
  tickets: CivicTicket[];
  officers: OfficerRecord[];
  depts: Record<HazardCategory, DeptInfo>;
  auditLogs: string[];
  onCloseGate: () => void;
  onHydrateAdminState: (token: string) => Promise<void>;
  onEscalateTicket: (id: string, token: string) => void;
  onForceResolveTicket: (id: string, token: string) => void;
  onAddOfficer: (email: string, dept: HazardCategory, token: string) => void;
  onRevokeOfficer: (email: string, token: string) => void;
  onSaveDept: (key: HazardCategory, name: string, helpline: string, token: string) => void;
  onLogAudit: (actor: string, action: string, token: string) => void;
  onExportCsv: () => void;
  onExportPdf: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}

export function AdminPortal({
  gateOpen,
  tickets,
  officers,
  depts,
  auditLogs,
  onCloseGate,
  onHydrateAdminState,
  onEscalateTicket,
  onForceResolveTicket,
  onAddOfficer,
  onRevokeOfficer,
  onSaveDept,
  onLogAudit,
  onExportCsv,
  onExportPdf,
  onToast,
}: AdminPortalProps) {
  const [session, setSession] = useState<AdminSession | null>(null);
  const [authMode, setAuthMode] = useState<'env' | 'claimed' | 'unclaimed'>('env');
  const [emailInput, setEmailInput] = useState('');
  const [passInput, setPassInput] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [inspectedTicketId, setInspectedTicketId] = useState<string | null>(null);

  const [newOfficerEmail, setNewOfficerEmail] = useState('');
  const [newOfficerDept, setNewOfficerDept] = useState<HazardCategory>('Road');
  const [deptDrafts, setDeptDrafts] = useState<Record<HazardCategory, { name: string; helpline: string }>>({
    Road: { name: depts.Road.name, helpline: depts.Road.helpline },
    Electrical: { name: depts.Electrical.name, helpline: depts.Electrical.helpline },
    Drainage: { name: depts.Drainage.name, helpline: depts.Drainage.helpline },
    Sanitation: { name: depts.Sanitation.name, helpline: depts.Sanitation.helpline },
  });

  useEffect(() => {
    setDeptDrafts({
      Road: { name: depts.Road.name, helpline: depts.Road.helpline },
      Electrical: { name: depts.Electrical.name, helpline: depts.Electrical.helpline },
      Drainage: { name: depts.Drainage.name, helpline: depts.Drainage.helpline },
      Sanitation: { name: depts.Sanitation.name, helpline: depts.Sanitation.helpline },
    });
  }, [depts]);

  useEffect(() => {
    if (!gateOpen || session) return;
    setErrorMsg('');
    fetch('/api/admin/status', { headers: { Accept: 'application/json' } })
      .then(async (res) => {
        const raw = await res.text();
        try {
          return JSON.parse(raw) as { mode?: 'env' | 'claimed' | 'unclaimed' };
        } catch {
          return {};
        }
      })
      .then((data) => {
        if (data.mode) setAuthMode(data.mode);
      })
      .catch(() => {
        setAuthMode('env');
      });
  }, [gateOpen, session]);

    // FIX: Re-hydrate latest tickets and admin records whenever an authenticated admin reopens the console
  useEffect(() => {
    if (!gateOpen || !session?.token) return;
    void onHydrateAdminState(session.token);
  }, [gateOpen, session?.token, onHydrateAdminState]);

  if (!gateOpen) return null;

  const handleAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSubmitting(true);
    try {
      const endpoint = authMode === 'unclaimed' ? '/api/admin/claim' : '/api/admin/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ email: emailInput.trim(), password: passInput }),
      });
      const raw = await res.text();
      let data: {
        ok?: boolean;
        token?: string;
        email?: string;
        error?: string;
      };
      try {
        data = JSON.parse(raw) as {
          ok?: boolean;
          token?: string;
          email?: string;
          error?: string;
        };
      } catch {
        throw new Error(
          `Admin API (${endpoint}) is unavailable (HTTP ${res.status}). Ensure your serverless /api route and environment variables are deployed.`
        );
      }
      if (!res.ok || !data.ok || !data.token) {
        throw new Error(data.error || 'Invalid credentials');
      }
      const actor = data.email || emailInput.trim();
      setSession({ email: actor, token: data.token });
      setPassInput('');
      await onHydrateAdminState(data.token);
      onLogAudit(
        actor,
        authMode === 'unclaimed' ? 'ADMIN_CLAIMED_AND_SIGNED_IN' : 'ADMIN_LOGIN_SUCCESS',
        data.token
      );
      onToast('Command Access granted.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid credentials');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    if (session?.token) {
      await fetch('/api/admin/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.token}` },
      }).catch(() => {});
    }
    setSession(null);
    onCloseGate();
    onToast('Admin logged out.');
  };

  if (!session) {
    const isSetup = authMode === 'unclaimed';
    return (
      <section className="admin-gate-screen" aria-label="Command Access Authentication">
        <form className="admin-auth-card" autoComplete="off" onSubmit={handleAuthSubmit}>
          <div className="text-center">
            <div className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-orange-500/15 border border-[#FF9F1C] text-[22px] mb-2">
              🔐
            </div>
            <h2 className="text-xl font-black tracking-tight m-0">
              CivicPulse <span className="text-[#FF9F1C]">Command Access</span>
            </h2>
            <p className="text-[11.5px] text-slate-400 mt-1 mb-0">
              {isSetup
                ? 'First-Run Setup: Create initial administrator passphrase (min 8 chars)'
                : 'Restricted Municipal Governance & Audit Gateway'}
            </p>
          </div>

          {errorMsg && <div className="admin-error">{errorMsg}</div>}

          <label className="admin-field">
            Administrator Email
            <div className="admin-input-wrap">
              <input
                type="email"
                required
                placeholder="Enter authorized email"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
              />
            </div>
          </label>

          <label className="admin-field">
            {isSetup ? 'Set Security Passphrase' : 'Security Passphrase'}
            <div className="admin-input-wrap">
              <input
                type={showPass ? 'text' : 'password'}
                required
                placeholder="••••••••••••"
                value={passInput}
                onChange={(e) => setPassInput(e.target.value)}
              />
              <button
                type="button"
                className="eye-toggle"
                aria-label="Show or hide password"
                onClick={() => setShowPass((v) => !v)}
              >
                👁️
              </button>
            </div>
          </label>

          <button type="submit" className="analyze-btn" disabled={submitting}>
            {submitting
              ? 'Verifying…'
              : isSetup
                ? 'Claim & Enter Console →'
                : 'Authenticate Session →'}
          </button>

          <div className="flex justify-between items-center text-[11.5px] text-slate-400 mt-0.5">
            <button
              type="button"
              className="text-sky-400 font-semibold"
              onClick={onCloseGate}
            >
              ← Back to dashboard
            </button>
          </div>
        </form>
      </section>
    );
  }

  // FIX: Guarantee newest-first ordering in the admin Master Ticket Registry
  const sortedTickets = [...tickets].sort(
    (a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0)
  );
  const resolvedCount = sortedTickets.filter(
    (t) => t.st === 'Resolved' || t.st === 'Citizen-Confirmed'
  ).length;

  return (
    <section className="admin-console-overlay" aria-label="Admin Governance Console">
      <div className="admin-topbar">
        <div className="flex items-center gap-2.5 flex-wrap">
          <span className="bg-[#FF9F1C] text-[#06112b] font-black px-2.5 py-1 rounded-md text-xs">
            ADMIN CONSOLE
          </span>
          <strong className="text-[15px]">CivicPulse Municipal Command &amp; Audit</strong>
          <span className="mono text-[11.5px] text-slate-400">{session.email}</span>
        </div>
        <div className="flex gap-2 items-center flex-wrap">
          <button
            type="button"
            className="act-btn px-2.5"
            onClick={() => {
              onLogAudit(session.email, 'EXPORTED_CSV', session.token);
              onExportCsv();
            }}
          >
            ⬇️ Export CSV
          </button>
          <button
            type="button"
            className="act-btn px-2.5"
            onClick={() => {
              onLogAudit(session.email, 'EXPORTED_PDF', session.token);
              onExportPdf();
            }}
          >
            📄 Export PDF
          </button>
          <button type="button" className="act-btn px-2.5" onClick={onCloseGate}>
            Dashboard View
          </button>
          <button
            type="button"
            className="act-btn dispatch-btn px-3"
            onClick={() => void handleLogout()}
          >
            Logout
          </button>
        </div>
      </div>

      <div className="admin-grid">
        <div className="dark-panel admin-full">
          <div className="panel-head">
            <div className="panel-title">
              <span>🗂️ Master Ticket Registry &amp; Escalation Overrides</span>
            </div>
            <span className="text-[11.5px] text-slate-400">
              Total: {tickets.length} | Resolved: {resolvedCount} | Active Officers:{' '}
              {officers.length}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>Incident ID</th>
                  <th>Geo-Location</th>
                  <th>Category</th>
                  <th>Severity</th>
                  <th>Officer</th>
                  <th>SLA</th>
                  <th>Status</th>
                  <th>Admin Override</th>
                </tr>
              </thead>
              <tbody>
                {/* FIX: Handle zero queries gracefully with an explicit empty-state row */}
                {sortedTickets.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="text-center text-slate-400 py-4">
                      No civic queries recorded in the database yet.
                    </td>
                  </tr>
                ) : (
                sortedTickets.map((t) => {
                  const sla = computeEscalationLevel(t);
                  return (
                    <tr key={t.id}>
                      <td className="mono">
                        {t.id}
                        {t.photoData ? (
                          <span className="ml-1" title="Evidence photo attached">
                            📷
                          </span>
                        ) : null}
                      </td>
                      <td>
                        {t.city} • {t.ward}
                      </td>
                      <td>{t.cat}</td>
                      <td>
                        <b>{t.sev}/100</b>
                      </td>
                      <td>{t.officer}</td>
                      <td className={sla.breached ? 'text-red-400' : 'text-emerald-300'}>
                        {sla.level}
                      </td>
                      <td>{t.st}</td>
                      <td>
                        <div className="flex gap-1">
                          <button
                            type="button"
                            className="act-btn px-2 py-1"
                            onClick={() =>
                              setInspectedTicketId((cur) => (cur === t.id ? null : t.id))
                            }
                          >
                            {inspectedTicketId === t.id ? 'Hide' : 'View'}
                          </button>
                          <button
                            type="button"
                            className="act-btn px-2 py-1"
                            onClick={() => {
                              onEscalateTicket(t.id, session.token);
                              onLogAudit(session.email, `ESCALATED_SLA ${t.id}`, session.token);
                            }}
                          >
                            Escalate
                          </button>
                          <button
                            type="button"
                            className="act-btn px-2 py-1 !bg-[#159D75] !text-white !border-0"
                            onClick={() => {
                              onForceResolveTicket(t.id, session.token);
                              onLogAudit(session.email, `FORCE_RESOLVED ${t.id}`, session.token);
                            }}
                          >
                            Force Resolve
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
                )}
              </tbody>
            </table>
          </div>
          {(() => {
            const inspected = tickets.find((t) => t.id === inspectedTicketId);
            if (!inspected) return null;
            return (
              <div className="mt-3 p-3 rounded-lg bg-[#071229] border border-white/15 text-xs flex flex-col gap-2">
                <div className="flex justify-between items-center gap-2 flex-wrap">
                  <strong className="text-[#FF9F1C]">
                    Citizen Query Details — {inspected.id} ({inspected.sub})
                  </strong>
                  <span className="mono text-[11px] text-slate-400">
                    {/* FIX: Display formatted query submission date/time in admin inspection panel */}
                    {inspected.createdAt
                      ? `Submitted: ${new Date(inspected.createdAt).toLocaleString()} • `
                      : ''}
                    {inspected.ward}, {inspected.city} • {inspected.lat.toFixed(5)}°,{' '}
                    {inspected.lng.toFixed(5)}°
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 font-semibold">Citizen Notes: </span>
                  <span className="text-slate-200 whitespace-pre-wrap">
                    {inspected.notes || 'No additional text/voice notes attached.'}
                  </span>
                </div>
                {inspected.photoData &&
                /^data:image\/(jpeg|png|webp);base64,/.test(inspected.photoData) ? (
                  <div>
                    <div className="text-slate-400 font-semibold mb-1">
                      Uploaded Evidence Photo:
                    </div>
                    {/* SEO: Descriptive alt, intrinsic dimensions, and lazy loading */}
                    <img
                      src={inspected.photoData}
                      alt={`Uploaded civic hazard evidence for ${inspected.id}: ${inspected.sub}`}
                      width={480}
                      height={240}
                      loading="lazy"
                      decoding="async"
                      className="max-h-60 rounded-lg border border-white/15 bg-black/30 object-contain"
                    />
                  </div>
                ) : null}
                {inspected.grievanceLetter ? (
                  <div>
                    <div className="text-slate-400 font-semibold mb-1">
                      Submitted Grievance Letter:
                    </div>
                    <pre className="m-0 p-2 rounded bg-black/30 text-slate-200 whitespace-pre-wrap font-sans text-[11.5px] max-h-40 overflow-auto">
                      {inspected.grievanceLetter}
                    </pre>
                  </div>
                ) : null}
              </div>
            );
          })()}
        </div>

        <div className="dark-panel">
          <div className="panel-head">
            <div className="panel-title">
              <span>👥 Officer Role Management</span>
            </div>
          </div>
          <div className="flex gap-1.5 mb-2">
            {/* SEO: Accessible label for officer email input */}
            <input
              type="email"
              aria-label="Municipal officer email address"
              placeholder="officer@municipal.gov.in"
              value={newOfficerEmail}
              onChange={(e) => setNewOfficerEmail(e.target.value)}
              className="flex-1 px-2.5 py-1.5 rounded-md bg-[#071229] border border-white/20 text-white text-xs"
            />
            <select
              aria-label="Officer department"
              value={newOfficerDept}
              onChange={(e) => setNewOfficerDept(e.target.value as HazardCategory)}
              className="px-2 py-1.5 rounded-md bg-[#071229] border border-white/20 text-white text-xs"
            >
              <option value="Road">PWD</option>
              <option value="Electrical">PSPCL</option>
              <option value="Drainage">Drainage</option>
              <option value="Sanitation">Sanitation</option>
            </select>
            <button
              type="button"
              className="act-btn dispatch-btn px-2.5"
              onClick={() => {
                const email = newOfficerEmail.trim();
                if (!email) return;
                onAddOfficer(email, newOfficerDept, session.token);
                onLogAudit(
                  session.email,
                  `ASSIGNED_OFFICER ${email} -> ${newOfficerDept}`,
                  session.token
                );
                setNewOfficerEmail('');
              }}
            >
              + Assign
            </button>
          </div>
          <table className="ledger-table">
            <thead>
              <tr>
                <th>Account</th>
                <th>Role</th>
                <th>Department</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {officers.map((u, idx) => (
                <tr key={`${u.email}-${idx}`}>
                  <td className="mono">{u.email}</td>
                  <td>{u.role}</td>
                  <td>{u.dept}</td>
                  <td>
                    <button
                      type="button"
                      className="act-btn px-2 py-0.5 !text-red-400"
                      onClick={() => {
                        onRevokeOfficer(u.email, session.token);
                        onLogAudit(session.email, `REVOKED_OFFICER ${u.email}`, session.token);
                      }}
                    >
                      Revoke
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="dark-panel">
          <div className="panel-head">
            <div className="panel-title">
              <span>🏛️ Municipal Department Directory</span>
            </div>
          </div>
          <div className="flex flex-col gap-2 text-xs">
            {(Object.keys(depts) as HazardCategory[]).map((key) => (
              <div
                key={key}
                className="grid grid-cols-[84px_1fr_1fr_auto] gap-1.5 items-center"
              >
                <b>{key}</b>
                <input
                  type="text"
                  aria-label={`${key} department name`}
                  value={deptDrafts[key].name}
                  onChange={(e) =>
                    setDeptDrafts((prev) => ({
                      ...prev,
                      [key]: { ...prev[key], name: e.target.value },
                    }))
                  }
                  className="px-2 py-1 rounded bg-[#071229] border border-white/20 text-white"
                />
                <input
                  type="text"
                  aria-label={`${key} helpline`}
                  value={deptDrafts[key].helpline}
                  onChange={(e) =>
                    setDeptDrafts((prev) => ({
                      ...prev,
                      [key]: { ...prev[key], helpline: e.target.value },
                    }))
                  }
                  className="px-2 py-1 rounded bg-[#071229] border border-white/20 text-white"
                />
                <button
                  type="button"
                  className="act-btn px-2.5 py-1"
                  onClick={() => {
                    onSaveDept(
                      key,
                      deptDrafts[key].name.trim(),
                      deptDrafts[key].helpline.trim(),
                      session.token
                    );
                    onLogAudit(session.email, `UPDATED_DEPT ${key}`, session.token);
                  }}
                >
                  Save
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="dark-panel admin-full">
          <div className="panel-head">
            <div className="panel-title">
              <span>📜 Admin Action Audit Log</span>
            </div>
          </div>
          <div className="mono text-[11px] text-slate-300 max-h-[150px] overflow-auto flex flex-col gap-1">
            {auditLogs.length > 0 ? (
              auditLogs.map((line, i) => <div key={i}>• {line}</div>)
            ) : (
              <div>• No admin actions recorded in current window.</div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

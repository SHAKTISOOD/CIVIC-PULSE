import { AnimatePresence, motion } from 'motion/react';
import {
  TICKET_STAGES,
  computeEscalationLevel,
  type CivicTicket,
  type UserRole,
} from '../lib/civicLogic';

interface TicketDrawerModalProps {
  ticket: CivicTicket | null;
  role: UserRole;
  onClose: () => void;
  onUpvote: (id: string) => void;
  onAdvanceStage: (id: string) => void;
  onConfirmResolution: (id: string) => void;
}

export function TicketDrawerModal({
  ticket,
  role,
  onClose,
  onUpvote,
  onAdvanceStage,
  onConfirmResolution,
}: TicketDrawerModalProps) {
  const sla = ticket ? computeEscalationLevel(ticket) : null;
  const curIdx = ticket
    ? TICKET_STAGES.indexOf(ticket.st as (typeof TICKET_STAGES)[number])
    : -1;

  return (
    <AnimatePresence>
      {ticket && sla ? (
        <motion.div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Ticket Lifecycle"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={onClose}
        >
          <motion.div
            className="modal-card"
            initial={{ opacity: 0, y: 18, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-center">
              <h3 className="text-[15px] font-extrabold m-0">
                {ticket.id} — {ticket.sub}
              </h3>
              <button
                type="button"
                aria-label="Close ticket details"
                className="text-lg text-slate-400 hover:text-white transition-colors"
                onClick={onClose}
              >
                ✕
              </button>
            </div>

        <div className="text-xs leading-relaxed flex flex-col gap-2">
          <div>
            <b>GeoMap Location:</b> {ticket.ward} ({ticket.city}) •{' '}
            <span className="mono">
              {ticket.lat.toFixed(5)}°, {ticket.lng.toFixed(5)}°
            </span>
          </div>
          <div>
            <b>Assigned Officer:</b> {ticket.officer} • <b>Escalation:</b>{' '}
            <span className="text-[#FF9F1C]">{sla.level}</span> ({sla.label})
          </div>
          <div>
            <b>Status Pipeline:</b>
            <div className="flex flex-wrap items-center gap-1 mt-1">
              {TICKET_STAGES.map((stage, i) => (
                <span key={stage} className="inline-flex items-center gap-1">
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                      i <= curIdx ? 'bg-[#159D75] text-white' : 'bg-white/10 text-slate-300'
                    }`}
                  >
                    {stage}
                  </span>
                  {i < TICKET_STAGES.length - 1 ? <span className="text-slate-400">→</span> : null}
                </span>
              ))}
            </div>
          </div>

          {ticket.photoData &&
          /^data:image\/(jpeg|png|webp);base64,/.test(ticket.photoData) ? (
            <div className="bg-white/5 border border-white/10 rounded-lg p-2.5">
              <b className="block mb-1.5 text-slate-200">Uploaded Evidence Photo:</b>
              {/* SEO: Descriptive alt text, intrinsic dimensions, and lazy loading for modal evidence image */}
              <img
                src={ticket.photoData}
                alt={`Citizen uploaded civic hazard photo evidence for ticket ${ticket.id}: ${ticket.sub} in ${ticket.ward}`}
                width={520}
                height={224}
                loading="lazy"
                decoding="async"
                className="w-full max-h-56 object-contain rounded-md bg-black/30"
              />
            </div>
          ) : null}

          {ticket.notes ? (
            <div className="bg-white/5 border border-white/10 rounded-lg p-2.5">
              <b className="block mb-1 text-slate-200">Citizen Notes / Query:</b>
              <p className="m-0 text-slate-300 whitespace-pre-wrap">{ticket.notes}</p>
            </div>
          ) : null}

          {ticket.grievanceLetter ? (
            <div className="bg-white/5 border border-white/10 rounded-lg p-2.5">
              <b className="block mb-1 text-slate-200">Submitted Grievance Letter:</b>
              <p className="m-0 text-slate-300 whitespace-pre-wrap max-h-36 overflow-auto text-[11px]">
                {ticket.grievanceLetter}
              </p>
            </div>
          ) : null}

          <div className="flex gap-2 flex-wrap mt-2">
            <button
              type="button"
              className="act-btn px-3"
              onClick={() => onUpvote(ticket.id)}
            >
              👍 Upvote ({ticket.upvotes})
            </button>
            {role === 'officer' && (
              <button
                type="button"
                className="analyze-btn analyze-btn-sm"
                onClick={() => onAdvanceStage(ticket.id)}
              >
                Advance Lifecycle Stage
              </button>
            )}
            {ticket.st === 'Resolved' && (
              <button
                type="button"
                className="act-btn px-3"
                onClick={() => onConfirmResolution(ticket.id)}
              >
                ⭐ Confirm &amp; Rate 5/5
              </button>
            )}
          </div>
        </div>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

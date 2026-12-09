import { type DragEvent, type RefObject } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  SAMPLE_IMAGES,
  type HazardCategory,
  type SampleKey,
  type UrgencyLevel,
} from '../lib/civicLogic';

interface ReportComposerProps {
  title: string;
  category: HazardCategory;
  urgency: UrgencyLevel;
  description: string;
  voiceLang: string;
  isRecording: boolean;
  isDragging: boolean;
  isCustomUpload: boolean;
  selectedSample: SampleKey;
  imageDataUrl: string;
  imgMetaBadge: string;
  blurPrivacy: boolean;
  anonymousMode: boolean;
  consentChecked: boolean;
  lat: number;
  lng: number;
  locSource: string;
  submitting: boolean;
  lastDispatchedId: string | null;
  fileInputRef: RefObject<HTMLInputElement | null>;
  cameraInputRef: RefObject<HTMLInputElement | null>;
  onCategoryChange: (cat: HazardCategory) => void;
  onUrgencyChange: (urg: UrgencyLevel) => void;
  onDescriptionChange: (val: string) => void;
  onVoiceLangChange: (val: string) => void;
  onStartVoice: () => void;
  onDragStateChange: (dragging: boolean) => void;
  onDrop: (e: DragEvent<HTMLDivElement>) => void;
  onFileSelected: (file: File | undefined) => void;
  onResetImage: () => void;
  onSampleClick: (key: SampleKey) => void;
  onBlurPrivacyChange: (val: boolean) => void;
  onAnonymousChange: (val: boolean) => void;
  onConsentChange: (val: boolean) => void;
  onAutoDetectGps: () => void;
  onOpenGeoPicker: () => void;
  onSubmitReport: () => void;
}

const CATEGORIES: Array<{
  key: HazardCategory;
  icon: string;
  label: string;
  sub: string;
}> = [
  { key: 'Road', icon: '🚧', label: 'Road', sub: 'PWD Roads' },
  { key: 'Electrical', icon: '⚡', label: 'Electrical', sub: 'Power Grid' },
  { key: 'Drainage', icon: '💧', label: 'Drainage', sub: 'Storm Wing' },
  { key: 'Sanitation', icon: '🗑️', label: 'Sanitation', sub: 'Swachh Waste' },
];

const URGENCIES: Array<{
  key: UrgencyLevel;
  label: string;
  tone: string;
}> = [
  { key: 'moderate', label: 'Moderate', tone: 'mod' },
  { key: 'high', label: 'High', tone: 'high' },
  { key: 'critical', label: 'Critical', tone: 'crit' },
];

const SAMPLES: Array<[SampleKey, string]> = [
  ['pothole', 'Pothole'],
  ['wires', 'Live Wires'],
  ['water', 'Flooding'],
];

export function ReportComposer({
  title,
  category,
  urgency,
  description,
  voiceLang,
  isRecording,
  isDragging,
  isCustomUpload,
  selectedSample,
  imageDataUrl,
  imgMetaBadge,
  blurPrivacy,
  anonymousMode,
  consentChecked,
  lat,
  lng,
  locSource,
  submitting,
  lastDispatchedId,
  fileInputRef,
  cameraInputRef,
  onCategoryChange,
  onUrgencyChange,
  onDescriptionChange,
  onVoiceLangChange,
  onStartVoice,
  onDragStateChange,
  onDrop,
  onFileSelected,
  onResetImage,
  onSampleClick,
  onBlurPrivacyChange,
  onAnonymousChange,
  onConsentChange,
  onAutoDetectGps,
  onOpenGeoPicker,
  onSubmitReport,
}: ReportComposerProps) {
  const hasDetails = description.trim().length > 0 || isCustomUpload;
  const currentStep = lastDispatchedId ? 3 : hasDetails ? 2 : 1;

  return (
    <motion.div
      className="report-card"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
    >
      <div className="card-head">
        <div className="head-badge" aria-hidden="true">
          📢
        </div>
        <div className="min-w-0 flex-1">
          <h2>{title}</h2>
          <p>Smart instant triage • Photo, voice &amp; GPS ready</p>
        </div>
      </div>

      {/* Live 3-step report progress indicator */}
      <div className="report-stepper" aria-label="Report progress">
        {[
          { step: 1, label: 'Category' },
          { step: 2, label: 'Evidence' },
          { step: 3, label: 'Dispatched' },
        ].map(({ step, label }) => {
          const done = currentStep > step || (step === 3 && Boolean(lastDispatchedId));
          const active = currentStep === step && !done;
          return (
            <div
              key={step}
              className={`step-node ${done ? 'done' : active ? 'active' : ''}`}
            >
              <span className="step-dot">{done ? '✓' : step}</span>
              <span className="step-label">{label}</span>
            </div>
          );
        })}
      </div>

      {/* Hidden file/camera inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => onFileSelected(e.target.files?.[0])}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => onFileSelected(e.target.files?.[0])}
      />

      {/* Category 2x2 interactive selector */}
      <div>
        <div className="composer-section-label">1. Hazard Category</div>
        <div className="cat-grid" role="radiogroup" aria-label="Hazard category">
          {CATEGORIES.map((item) => {
            const selected = category === item.key;
            return (
              <motion.button
                key={item.key}
                type="button"
                role="radio"
                aria-checked={selected}
                className={`cat-card ${selected ? 'selected' : ''}`}
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.97 }}
                transition={{ duration: 0.14 }}
                onClick={() => onCategoryChange(item.key)}
              >
                <span className="cat-icon" aria-hidden="true">
                  {item.icon}
                </span>
                <span className="cat-text">
                  <strong>{item.label}</strong>
                  <small>{item.sub}</small>
                </span>
              </motion.button>
            );
          })}
        </div>
      </div>

      {/* Urgency selector with animated spring indicator */}
      <div>
        <div className="composer-section-label">2. Urgency Level</div>
        <div className="urgency-rail" role="radiogroup" aria-label="Hazard urgency">
          {URGENCIES.map((u) => {
            const active = urgency === u.key;
            return (
              <button
                key={u.key}
                type="button"
                role="radio"
                aria-checked={active}
                className={`urgency-btn urgency-${u.tone} ${active ? 'active' : ''}`}
                onClick={() => onUrgencyChange(u.key)}
              >
                {active && (
                  <motion.span
                    layoutId="urgency-active-bg"
                    className={`urgency-bg urgency-bg-${u.tone}`}
                    transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                  />
                )}
                <span className="relative z-10">{u.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Unified description + voice dictation */}
      <div className="desc-box">
        <div className="desc-head">
          <label htmlFor="hazard-description-input" className="composer-section-label !m-0">
            3. Describe Issue or Speak
          </label>
          <div className="flex items-center gap-1">
            <select
              aria-label="Voice input language"
              className="voice-lang-mini"
              value={voiceLang}
              onChange={(e) => onVoiceLangChange(e.target.value)}
            >
              <option value="en-IN">EN</option>
              <option value="hi-IN">हिन्दी</option>
              <option value="pa-IN">ਪੰਜਾਬੀ</option>
            </select>
            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              className={`voice-mini-btn ${isRecording ? 'recording' : ''}`}
              onClick={onStartVoice}
            >
              🎙️ {isRecording ? 'Listening…' : 'Speak'}
            </motion.button>
          </div>
        </div>

        <AnimatePresence>
          {isRecording && (
            <motion.div
              className="waveform"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 20 }}
              exit={{ opacity: 0, height: 0 }}
            >
              <span />
              <span />
              <span />
              <span />
              <span />
            </motion.div>
          )}
        </AnimatePresence>

        <textarea
          id="hazard-description-input"
          className="notes-input"
          rows={2}
          placeholder="e.g. Deep pothole near school gate, sparking street wire..."
          value={description}
          onChange={(e) => onDescriptionChange(e.target.value)}
        />
      </div>

      {/* Unified photo upload + live camera + preview */}
      <div
        className={`dropzone-compact ${isDragging ? 'drag' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          onDragStateChange(true);
        }}
        onDragLeave={() => onDragStateChange(false)}
        onDrop={onDrop}
        onClick={() => fileInputRef.current?.click()}
      >
        <div className="photo-row">
          <div className="photo-thumb-wrap">
            <motion.img
              key={imageDataUrl.slice(0, 64)}
              src={imageDataUrl}
              alt="Hazard preview"
              className="photo-thumb-img"
              initial={{ opacity: 0.4, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.2 }}
            />
            {isCustomUpload && (
              <button
                type="button"
                className="preview-clear"
                title="Remove uploaded photo"
                aria-label="Reset image"
                onClick={(e) => {
                  e.stopPropagation();
                  onResetImage();
                }}
              >
                ×
              </button>
            )}
          </div>
          <div className="min-w-0 flex-1 text-left">
            <div className="dropzone-main">
              {isCustomUpload ? 'Evidence Photo Ready' : 'Upload or Snap Photo'}
            </div>
            <div className="dropzone-sub truncate">
              {isCustomUpload ? imgMetaBadge : 'Drag & drop • Auto-compressed • EXIF GPS'}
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
                📁 Upload
              </button>
              <button
                type="button"
                className="mini-pill"
                onClick={(e) => {
                  e.stopPropagation();
                  cameraInputRef.current?.click();
                }}
              >
                📸 Camera
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Compact Quick Presets */}
      <div className="samples-inline">
        <span className="samples-label">Quick Presets:</span>
        <div className="samples-chips">
          {SAMPLES.map(([key, label]) => (
            <motion.button
              key={key}
              type="button"
              whileTap={{ scale: 0.95 }}
              className={`preset-chip ${
                !isCustomUpload && selectedSample === key ? 'selected' : ''
              }`}
              onClick={() => onSampleClick(key)}
            >
              <img src={SAMPLE_IMAGES[key]} alt="" className="preset-thumb" />
              <span>{label}</span>
            </motion.button>
          ))}
        </div>
      </div>

      {/* Privacy & GeoMap Lock */}
      <div className="privacy-row">
        <label>
          <input
            type="checkbox"
            checked={blurPrivacy}
            onChange={(e) => onBlurPrivacyChange(e.target.checked)}
          />{' '}
          Blur faces
        </label>
        <label>
          <input
            type="checkbox"
            checked={anonymousMode}
            onChange={(e) => onAnonymousChange(e.target.checked)}
          />{' '}
          Anonymous
        </label>
        <label>
          <input
            type="checkbox"
            checked={consentChecked}
            onChange={(e) => onConsentChange(e.target.checked)}
          />{' '}
          Consent
        </label>
      </div>

      <div className="loc-row">
        <div className="min-w-0">
          <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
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
            onClick={onAutoDetectGps}
          >
            📡 GPS
          </button>
          <button
            type="button"
            className="edit-btn"
            title="Pick exact pin on GeoMap"
            onClick={onOpenGeoPicker}
          >
            🗺️ Map
          </button>
        </div>
      </div>

      {/* Primary Submit & Dispatch Action */}
      <motion.button
        type="button"
        className="analyze-btn submit-dispatch-btn"
        disabled={submitting}
        whileHover={{ y: -1.5, scale: 1.01 }}
        whileTap={{ scale: 0.98 }}
        transition={{ duration: 0.14 }}
        onClick={onSubmitReport}
      >
        <span>
          {submitting ? '⏳ Dispatching to Municipal Registry…' : '🚀 Submit & Dispatch Report →'}
        </span>
      </motion.button>
    </motion.div>
  );
}

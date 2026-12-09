import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  reverseGeocodeLocation,
  type LeafletMap,
  type LeafletMarker,
} from '../lib/browserUtils';

interface GeoPickerModalProps {
  open: boolean;
  initialLat: number;
  initialLng: number;
  onClose: () => void;
  onConfirm: (lat: number, lng: number) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

export function GeoPickerModal({
  open,
  initialLat,
  initialLng,
  onClose,
  onConfirm,
  onToast,
}: GeoPickerModalProps) {
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const markerRef = useRef<LeafletMarker | null>(null);

  const [pendingLat, setPendingLat] = useState(initialLat);
  const [pendingLng, setPendingLng] = useState(initialLng);
  const [addrLabel, setAddrLabel] = useState('Resolving address…');

  const resolvePreview = async (lat: number, lng: number) => {
    const rLat = +lat.toFixed(5);
    const rLng = +lng.toFixed(5);
    setPendingLat(rLat);
    setPendingLng(rLng);
    setAddrLabel('Resolving GeoMap address…');
    const geo = await reverseGeocodeLocation(rLat, rLng);
    setAddrLabel(`${geo.ward}, ${geo.city}`);
  };

  useEffect(() => {
    if (!open) return;
    setPendingLat(initialLat);
    setPendingLng(initialLng);
    void resolvePreview(initialLat, initialLng);

    const timer = setTimeout(() => {
      if (!mapElRef.current || !window.L) return;
      if (!mapRef.current) {
        const L = window.L;
        const map = L.map(mapElRef.current).setView([initialLat, initialLng], 16);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19,
          attribution: '© OSM',
        }).addTo(map);
        const marker = L.marker([initialLat, initialLng], { draggable: true }).addTo(
          map
        ) as LeafletMarker;
        marker.on('dragend', () => {
          const p = marker.getLatLng();
          void resolvePreview(p.lat, p.lng);
        });
        map.on('click', (e) => {
          marker.setLatLng([e.latlng.lat, e.latlng.lng]);
          void resolvePreview(e.latlng.lat, e.latlng.lng);
        });
        mapRef.current = map;
        markerRef.current = marker;
      } else {
        mapRef.current.invalidateSize();
        mapRef.current.setView([initialLat, initialLng], 16);
        markerRef.current?.setLatLng([initialLat, initialLng]);
      }
    }, 80);

    return () => clearTimeout(timer);
  }, [open, initialLat, initialLng]);

  const handleUseLiveGps = () => {
    if (!navigator.geolocation) {
      onToast('GPS permission unavailable', true);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        mapRef.current?.setView([latitude, longitude], 17);
        markerRef.current?.setLatLng([latitude, longitude]);
        void resolvePreview(latitude, longitude);
        onToast('Live GPS pin updated on GeoMap');
      },
      () => onToast('GPS permission unavailable', true)
    );
  };

  useEffect(() => {
    return () => {
      mapRef.current?.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, []);

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="GeoMap Pinpoint Picker"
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
                🗺️ GeoMap Pinpoint &amp; Live GPS Lock
              </h3>
              <button
                type="button"
                aria-label="Close GeoMap picker"
                className="text-lg text-slate-400 hover:text-white transition-colors"
                onClick={onClose}
              >
                ✕
              </button>
            </div>
            <p className="text-[11.5px] text-slate-300 m-0">
              Click anywhere on the GeoMap or drag the marker to fine-tune the exact hazard coordinates.
            </p>
            <div className="picker-map-wrap">
              <div ref={mapElRef} className="leaflet-container-box" />
            </div>
            <div className="bg-[#071229] border border-white/15 rounded-lg p-2.5 text-[11.5px]">
              <div>
                <b>Detected Address:</b> <span>{addrLabel}</span>
              </div>
              <div className="mono text-sky-400 mt-1">
                {pendingLat.toFixed(5)}° N, {pendingLng.toFixed(5)}° E
              </div>
            </div>
            <div className="flex gap-2 justify-between flex-wrap">
              <button type="button" className="act-btn px-3" onClick={handleUseLiveGps}>
                📡 Use My Live GPS
              </button>
              <button
                type="button"
                className="analyze-btn analyze-btn-sm"
                onClick={() => onConfirm(pendingLat, pendingLng)}
              >
                Confirm GeoMap Pin ✓
              </button>
            </div>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

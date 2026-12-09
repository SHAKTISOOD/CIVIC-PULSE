import { useEffect, useRef, useState } from 'react';
import type { CivicTicket } from '../lib/civicLogic';
import type {
  LeafletLayer,
  LeafletLayerGroup,
  LeafletMap,
  LeafletMarker,
} from '../lib/browserUtils';

interface GeoMapCardProps {
  lat: number;
  lng: number;
  accuracyMeters: number;
  ward: string;
  city: string;
  tickets: CivicTicket[];
  visible: boolean;
  onSelectLocation: (lat: number, lng: number, source: string) => void;
  onRecenterGps: () => void;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function GeoMapCard({
  lat,
  lng,
  accuracyMeters,
  ward,
  city,
  tickets,
  visible,
  onSelectLocation,
  onRecenterGps,
}: GeoMapCardProps) {
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const markerRef = useRef<LeafletMarker | null>(null);
  const accuracyRef = useRef<LeafletLayer | null>(null);
  const streetRef = useRef<LeafletLayer | null>(null);
  const satRef = useRef<LeafletLayer | null>(null);
  const heatGroupRef = useRef<LeafletLayerGroup | null>(null);
  const onSelectRef = useRef(onSelectLocation);
  onSelectRef.current = onSelectLocation;

  const [isSat, setIsSat] = useState(false);
  const [showHeat, setShowHeat] = useState(true);

  useEffect(() => {
    if (!mapElRef.current || !window.L || mapRef.current) return;
    const L = window.L;
    const map = L.map(mapElRef.current, { zoomControl: true }).setView([lat, lng], 15);
    const street = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '© OSM',
    }).addTo(map);
    const sat = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      { maxZoom: 19, attribution: '© Esri' }
    );
    const heatGroup = L.layerGroup().addTo(map);

    const marker = L.marker([lat, lng], { draggable: true }).addTo(map) as LeafletMarker;
    marker.on('dragend', () => {
      const pos = marker.getLatLng();
      onSelectRef.current(pos.lat, pos.lng, 'GeoMap Pin Dragged');
    });
    map.on('click', (e) => {
      onSelectRef.current(e.latlng.lat, e.latlng.lng, 'GeoMap Clicked');
    });

    mapRef.current = map;
    markerRef.current = marker;
    streetRef.current = street;
    satRef.current = sat;
    heatGroupRef.current = heatGroup;

    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
      heatGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const marker = markerRef.current;
    if (!map || !marker || !window.L) return;

    map.setView([lat, lng], 16);
    marker.setLatLng([lat, lng]);
    if (accuracyRef.current) {
      map.removeLayer(accuracyRef.current);
      accuracyRef.current = null;
    }
    if (accuracyMeters > 0 && accuracyMeters < 1500) {
      accuracyRef.current = window.L.circle([lat, lng], {
        radius: accuracyMeters,
        color: '#2878E5',
        fillColor: '#2878E5',
        fillOpacity: 0.12,
        weight: 1,
      }).addTo(map);
    }
  }, [lat, lng, accuracyMeters]);

  useEffect(() => {
    const heatGroup = heatGroupRef.current;
    if (!heatGroup || !window.L) return;
    heatGroup.clearLayers();
    for (const t of tickets) {
      if (!Number.isFinite(t.lat) || !Number.isFinite(t.lng)) continue;
      const col = t.sev >= 85 ? '#E5484D' : t.sev >= 70 ? '#FF9F1C' : '#159D75';
      window.L.circle([t.lat, t.lng], {
        radius: 85,
        color: col,
        fillColor: col,
        fillOpacity: 0.25,
        weight: 1.5,
      })
        .bindPopup(`<b>${escapeHtml(t.id)}</b><br>${escapeHtml(t.sub)} (${t.sev}/100)`)
        .addTo(heatGroup);
    }
  }, [tickets]);

  useEffect(() => {
    if (visible && mapRef.current) {
      const timer = setTimeout(() => mapRef.current?.invalidateSize(), 150);
      return () => clearTimeout(timer);
    }
  }, [visible]);

  const handleToggleSat = () => {
    const map = mapRef.current;
    if (!map || !streetRef.current || !satRef.current) return;
    const next = !isSat;
    setIsSat(next);
    if (next) {
      map.removeLayer(streetRef.current);
      satRef.current.addTo(map);
    } else {
      map.removeLayer(satRef.current);
      streetRef.current.addTo(map);
    }
  };

  const handleToggleHeat = () => {
    const map = mapRef.current;
    const heat = heatGroupRef.current;
    if (!map || !heat) return;
    const next = !showHeat;
    setShowHeat(next);
    if (next) {
      heat.addTo(map);
    } else if (map.hasLayer(heat)) {
      map.removeLayer(heat);
    }
  };

  const fullMapHref = `https://www.openstreetmap.org/?mlat=${lat.toFixed(6)}&mlon=${lng.toFixed(6)}#map=17/${lat.toFixed(6)}/${lng.toFixed(6)}`;

  return (
    // SEO: Semantic section landmark and h2 heading preserving exact visual styles
    <section className="map-card" aria-labelledby="live-geomap-heading">
      <div className="map-head">
        <h2 id="live-geomap-heading" className="map-head-left m-0">
          <span aria-hidden="true">📍</span>
          <span>Live GeoMap</span>
        </h2>
        <div className="flex gap-1 flex-wrap">
          <button
            type="button"
            className="edit-btn"
            title="Center on Live GPS"
            aria-label="Center map on live GPS"
            onClick={onRecenterGps}
          >
            🎯 GPS
          </button>
          <button
            type="button"
            className="edit-btn"
            aria-label={isSat ? 'Switch to street map view' : 'Switch to satellite map view'}
            onClick={handleToggleSat}
          >
            {isSat ? '🗺️ Map' : '🛰️ Sat'}
          </button>
          <button
            type="button"
            className="edit-btn"
            aria-label="Toggle civic hazard heatmap overlay"
            onClick={handleToggleHeat}
          >
            🔥 Heat
          </button>
          {/* SEO: External link with descriptive aria-label and rel="noopener noreferrer" */}
          <a
            href={fullMapHref}
            target="_blank"
            rel="noopener noreferrer"
            className="edit-btn"
            title="Open pinned location in OpenStreetMap"
            aria-label="Open pinned civic hazard location on OpenStreetMap in a new tab"
          >
            ↗ Full
          </a>
        </div>
      </div>
      <div className="map-box">
        <div
          ref={mapElRef}
          className="leaflet-container-box"
          data-testid="live-geomap"
          role="region"
          aria-label={`Interactive civic hazard map centered on ${ward}, ${city}`}
        />
        <div className="map-tag">
          {ward} • {city}
        </div>
      </div>
    </section>
  );
}

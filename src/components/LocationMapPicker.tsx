import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

interface LocationMapPickerProps {
  lat: number;
  lng: number;
  rangeKm: number;
  onSelect: (lat: number, lng: number) => void;
}

export const LocationMapPicker: React.FC<LocationMapPickerProps> = ({
  lat,
  lng,
  rangeKm,
  onSelect,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.CircleMarker | null>(null);
  const circleRef = useRef<L.Circle | null>(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [lat, lng],
      zoom: 11,
      scrollWheelZoom: false,
      attributionControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 18,
    }).addTo(map);

    const accent =
      getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#2563eb';

    const circle = L.circle([lat, lng], {
      radius: rangeKm * 1000,
      color: accent,
      fillColor: accent,
      fillOpacity: 0.14,
      weight: 1.5,
    }).addTo(map);

    const marker = L.circleMarker([lat, lng], {
      radius: 8,
      color: '#ffffff',
      weight: 2.5,
      fillColor: accent,
      fillOpacity: 1,
    }).addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      onSelectRef.current(
        Math.round(e.latlng.lat * 10000) / 10000,
        Math.round(e.latlng.lng * 10000) / 10000
      );
    });

    mapRef.current = map;
    markerRef.current = marker;
    circleRef.current = circle;

    // Ensure proper layout after modal mounts
    const timer = setTimeout(() => map.invalidateSize(), 120);

    return () => {
      clearTimeout(timer);
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
      circleRef.current = null;
    };
    // Initialize map once; prop changes handled in dedicated effect below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const marker = markerRef.current;
    const circle = circleRef.current;
    if (!map || !marker || !circle) return;

    const accent =
      getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#2563eb';

    marker.setLatLng([lat, lng]);
    marker.setStyle({ fillColor: accent });
    circle.setLatLng([lat, lng]);
    circle.setRadius(Math.max(1, rangeKm) * 1000);
    circle.setStyle({ color: accent, fillColor: accent });

    const currentCenter = map.getCenter();
    const moved = Math.hypot(currentCenter.lat - lat, currentCenter.lng - lng);
    if (moved > 0.01) {
      map.setView([lat, lng], map.getZoom(), { animate: true });
    }
  }, [lat, lng, rangeKm]);

  return (
    <div className="space-y-1.5">
      <div
        ref={containerRef}
        className="w-full h-56 sm:h-64 rounded-xl overflow-hidden border"
        style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-surface)' }}
      />
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
        <span>Tap or click anywhere on the map to pin your exact location</span>
        <span className="font-mono-num">
          {lat.toFixed(4)}, {lng.toFixed(4)}
        </span>
      </div>
    </div>
  );
};

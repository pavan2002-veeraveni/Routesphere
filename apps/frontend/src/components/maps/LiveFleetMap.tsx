'use client';

import React, { useEffect, useRef } from 'react';
import 'leaflet/dist/leaflet.css';

export interface MapMarkerPoint {
  id: string;
  label: string;
  sublabel?: string;
  lat: number;
  lng: number;
  kind?: 'vehicle' | 'warehouse' | 'stop';
}

export interface LiveFleetMapProps {
  markers: MapMarkerPoint[];
  polyline?: Array<[number, number]>;
  heightClass?: string;
}

export function LiveFleetMap({ markers, polyline, heightClass = 'h-80' }: LiveFleetMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<import('leaflet').Map | null>(null);

  useEffect(() => {
    let mounted = true;

    async function initMap() {
      const L = (await import('leaflet')).default;
      if (!mounted || !containerRef.current) return;

      if (!mapRef.current) {
        const defaultCenter: [number, number] =
          markers.length > 0 ? [markers[0].lat, markers[0].lng] : [41.8868, -87.6572];
        mapRef.current = L.map(containerRef.current).setView(defaultCenter, 8);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '&copy; OpenStreetMap contributors',
        }).addTo(mapRef.current);
      }

      const map = mapRef.current;
      // Clear previous non-tile layers
      map.eachLayer((layer) => {
        if (!(layer instanceof L.TileLayer)) {
          map.removeLayer(layer);
        }
      });

      const bounds: Array<[number, number]> = [];
      for (const m of markers) {
        const color = m.kind === 'vehicle' ? '#2563eb' : m.kind === 'warehouse' ? '#0f172a' : '#16a34a';
        const circle = L.circleMarker([m.lat, m.lng], {
          radius: 8,
          fillColor: color,
          color: '#ffffff',
          weight: 2,
          opacity: 1,
          fillOpacity: 0.9,
        }).addTo(map);
        circle.bindPopup(`<strong>${m.label}</strong>${m.sublabel ? `<br/>${m.sublabel}` : ''}`);
        bounds.push([m.lat, m.lng]);
      }

      if (polyline && polyline.length >= 2) {
        L.polyline(polyline, { color: '#2563eb', weight: 3, dashArray: '6 4' }).addTo(map);
        bounds.push(...polyline);
      }

      if (bounds.length > 1) {
        map.fitBounds(bounds, { padding: [30, 30] });
      } else if (bounds.length === 1) {
        map.setView(bounds[0], 11);
      }
    }

    void initMap();
    return () => {
      mounted = false;
    };
  }, [markers, polyline]);

  useEffect(() => {
    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  return <div ref={containerRef} className={`w-full rounded-xl border border-slate-200 ${heightClass}`} />;
}

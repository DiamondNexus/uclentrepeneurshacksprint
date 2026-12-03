import { useEffect, useMemo } from 'react';
import { CircleMarker, MapContainer, Polyline, TileLayer, Tooltip, useMap } from 'react-leaflet';
import { CRIME_LABEL, routeColor } from '../format.js';

const LONDON = [51.5074, -0.1278];
const toLatLng = (coords) => coords.map(([lng, lat]) => [lat, lng]);

function FitBounds({ result }) {
  const map = useMap();
  useEffect(() => {
    if (!result) return;
    const pts = result.routes.flatMap((r) => toLatLng(r.coords));
    if (pts.length) map.fitBounds(pts, { padding: [40, 40], maxZoom: 16 });
  }, [result, map]);
  return null;
}

export default function RouteMap({ result, selectedId, onSelect, showCrimes, showUnlit }) {
  const ordered = useMemo(() => {
    if (!result) return [];
    // Draw the selected route last so it sits on top.
    return [...result.routes].sort((a, b) => (a.id === selectedId) - (b.id === selectedId));
  }, [result, selectedId]);
  const selected = result?.routes.find((r) => r.id === selectedId);

  return (
    <MapContainer center={LONDON} zoom={13} zoomControl={false} className="h-full w-full" preferCanvas>
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>'
        url="https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png"
      />
      <FitBounds result={result} />

      {ordered.map((r) => {
        const isSel = r.id === selectedId;
        const latlngs = toLatLng(r.coords);
        return (
          <Polyline
            key={`${r.id}-${isSel}`}
            positions={latlngs}
            pathOptions={{ color: routeColor(r.id), weight: isSel ? 7 : 4, opacity: isSel ? 0.95 : 0.45, lineCap: 'round', lineJoin: 'round' }}
            eventHandlers={{ click: () => onSelect(r.id) }}
          >
            <Tooltip sticky>Route {r.id.slice(1)} · {r.overall}/100</Tooltip>
          </Polyline>
        );
      })}

      {showUnlit &&
        selected?.metrics.lighting.unlitPoints.map(([lng, lat], i) => (
          <CircleMarker key={`u${i}`} center={[lat, lng]} radius={3} pathOptions={{ color: '#0f172a', fillColor: '#0f172a', fillOpacity: 0.9, weight: 0 }} />
        ))}

      {showCrimes &&
        result?.crimes.map((c) => (
          <CircleMarker key={c.id} center={[c.lat, c.lng]} radius={3.5} pathOptions={{ color: '#e11d48', fillColor: '#f43f5e', fillOpacity: 0.55, weight: 1 }}>
            <Tooltip>
              {CRIME_LABEL(c.category)}
              {c.street ? ` · ${c.street}` : ''}
            </Tooltip>
          </CircleMarker>
        ))}

      {result && (
        <>
          <CircleMarker center={[result.origin.lat, result.origin.lng]} radius={8} pathOptions={{ color: '#fff', weight: 3, fillColor: '#0f172a', fillOpacity: 1 }}>
            <Tooltip permanent direction="top" offset={[0, -8]}>{result.origin.name}</Tooltip>
          </CircleMarker>
          <CircleMarker center={[result.destination.lat, result.destination.lng]} radius={8} pathOptions={{ color: '#fff', weight: 3, fillColor: '#4f46e5', fillOpacity: 1 }}>
            <Tooltip permanent direction="top" offset={[0, -8]}>{result.destination.name}</Tooltip>
          </CircleMarker>
        </>
      )}
    </MapContainer>
  );
}

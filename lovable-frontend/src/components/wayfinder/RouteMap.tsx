import { useEffect, useRef } from "react";
import "leaflet/dist/leaflet.css";
import L from "leaflet";
import type { PlanResponse } from "@/lib/wayfinder-api";

const COLORS = ["var(--route-1)", "var(--route-2)", "var(--route-3)", "var(--route-4)"];
const resolve = (v: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(v.slice(4, -1)).trim() || "#2dd4bf";

export default function RouteMap({ plan, selectedId, onSelect }: { plan: PlanResponse | null; selectedId: string | null; onSelect: (id: string) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const fitted = useRef<PlanResponse | null>(null);

  useEffect(() => {
    if (!el.current || map.current) return;
    map.current = L.map(el.current, { zoomControl: true }).setView([51.5246, -0.134], 13);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap contributors" }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    return () => { map.current?.remove(); map.current = null; };
  }, []);

  useEffect(() => {
    const m = map.current, g = layer.current;
    if (!m || !g) return;
    g.clearLayers();
    if (!plan) return;
    const sorted = [...plan.routes].sort((a, b) => a.rank - b.rank);
    const ordered = [...sorted].sort((a) => (a.id === selectedId ? 1 : -1));
    ordered.forEach((r) => {
      const idx = sorted.findIndex((s) => s.id === r.id);
      const color = resolve(COLORS[idx % 4]!);
      const sel = r.id === selectedId;
      const latlngs = r.coords.map(([lng, lat]) => [lat, lng] as [number, number]);
      L.polyline(latlngs, { color: "#0b1220", weight: sel ? 10 : 7, opacity: sel ? 0.5 : 0.25 }).addTo(g);
      L.polyline(latlngs, { color, weight: sel ? 6 : 4, opacity: sel ? 1 : 0.55, dashArray: sel ? undefined : "6 8" })
        .on("click", () => onSelect(r.id)).bindTooltip(`#${r.rank} · ${r.overall}/100`).addTo(g);
    });
    const sel = plan.routes.find((r) => r.id === selectedId);
    if (sel?.metrics?.lighting.available) {
      sel.metrics.lighting.unlitPoints.forEach(([lng, lat]) =>
        L.circleMarker([lat, lng], { radius: 3, color: "#f59e0b", fillOpacity: 0.9, weight: 1 }).bindTooltip("Unlit section").addTo(g));
    }
    plan.crimes.slice(0, 400).forEach((c) =>
      L.circleMarker([c.lat, c.lng], { radius: 2.5, color: "#f43f5e", weight: 0, fillOpacity: 0.45 })
        .bindTooltip(`${c.category.replace(/-/g, " ")} — ${c.street}`).addTo(g));
    const pin = (p: { lat: number; lng: number; name: string }, label: string, color: string) =>
      L.marker([p.lat, p.lng], { icon: L.divIcon({ className: "", html: `<div class="wf-pin" style="background:${color}">${label}</div>`, iconSize: [28, 28], iconAnchor: [14, 14] }) })
        .bindTooltip(p.name).addTo(g);
    pin(plan.origin, "A", resolve("var(--route-2)"));
    pin(plan.destination, "B", resolve("var(--route-1)"));
    const all = plan.routes.flatMap((r) => r.coords.map(([lng, lat]) => [lat, lng] as [number, number]));
    if (all.length && fitted.current !== plan) { fitted.current = plan; m.fitBounds(L.latLngBounds(all), { padding: [40, 40] }); }
  }, [plan, selectedId, onSelect]);

  return <div ref={el} className="h-full w-full" aria-label="Route map" />;
}

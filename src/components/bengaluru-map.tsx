"use client";

import { useEffect, useRef, useState } from "react";
import { Focus, LocateFixed, Navigation2 } from "lucide-react";
import type { LayerGroup, Map as LeafletMap, Marker, Polyline } from "leaflet";

import { MAHADEVAPURA_CENTER, MAHADEVAPURA_LOCATIONS } from "../data/locations";
import { pointAtDistance, ROAD_BOUNDS, slicePath } from "../domain/road-graph";
import { roadFactorFor } from "../domain/travel";
import type { GeoPoint, RoutePlan } from "../domain/types";
import type { TripStatus } from "./trip-status";

export type MapMarker = {
  id: string;
  label: string;
  location: GeoPoint;
  kind: "vehicle" | "bin" | "report" | "signal" | "recommendation" | "user" | "pickup";
  detail?: string;
  overflow?: boolean;
};
type Props = {
  markers: MapMarker[];
  route?: GeoPoint[];
  vehiclePaths?: RoutePlan["roadPathByVehicle"];
  geometrySource?: RoutePlan["roadGeometrySource"];
  tripStatus?: TripStatus | null;
  height?: number | string;
  userLocation?: GeoPoint | null;
  onSelectLocation?: (point: GeoPoint) => void;
};
type MapView = {
  L: typeof import("leaflet");
  map: LeafletMap;
  pins: LayerGroup;
  truck?: Marker;
  past: Polyline;
  future: Polyline;
  current: Polyline;
  outline: Polyline;
  fit?: () => void;
  geometry?: string;
  progress?: number;
};
const pair = (p: GeoPoint): [number, number] => [p.lat, p.lng];
function popup(content: string) {
  const node = document.createElement("span");
  node.textContent = content;
  return node;
}
const colors = {
  bin: "#e48212",
  report: "#da514a",
  signal: "#058e86",
  pickup: "#058e86",
  user: "#2067cc",
  recommendation: "#8351b8",
};
const truckIcon =
  '<svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><path d="M2 17V5h12v12H8m-4 0H2m12-9h4l4 5v4h-2m-4 0h-2"/><circle cx="6" cy="17" r="2.2"/><circle cx="18" cy="17" r="2.2"/></svg>';

export function BengaluruMap({
  markers,
  route,
  vehiclePaths,
  geometrySource = "osm_overpass",
  tripStatus: trip,
  height = 420,
  userLocation,
  onSelectLocation,
}: Props) {
  const root = useRef<HTMLDivElement>(null);
  const view = useRef<MapView | null>(null);
  const [ready, setReady] = useState(false);
  const [offline, setOffline] = useState(false);
  const [following, setFollowing] = useState(false);
  useEffect(() => {
    let disposed = false;
    let observer: ResizeObserver | undefined;
    void import("leaflet").then((L) => {
      if (disposed || !root.current) return;
      const map = L.map(root.current, {
        zoomControl: false,
        scrollWheelZoom: true,
        attributionControl: true,
        zoomSnap: 1,
        minZoom: 12,
        maxZoom: 19,
        zoomAnimation: false,
        markerZoomAnimation: false,
      }).setView(pair(MAHADEVAPURA_CENTER), 13);
      map.attributionControl.setPrefix(false);
      map.on("dragstart", () => setFollowing(false));
      L.control.zoom({ position: "topright" }).addTo(map);
      const { minLat, minLng, maxLat, maxLng } = ROAD_BOUNDS;
      map.setMaxBounds([
        [minLat - 0.02, minLng - 0.02],
        [maxLat + 0.02, maxLng + 0.02],
      ]);
      map.attributionControl.addAttribution(
        '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
      );
      const pane = map.createPane("streetLayer");
      pane.style.zIndex = "300";
      pane.style.pointerEvents = "none";
      const renderer = L.canvas({ pane: "streetLayer", padding: 0.25 });
      const streets = fetch("/api/streets")
        .then(async (res) => {
          if (!res.ok) throw Error();
          const { major, minor } = (await res.json()) as {
            major: [number, number][][];
            minor: [number, number][][];
          };
          if (disposed) return;
          const draw = (points: [number, number][][], color: string, weight: number) =>
            L.polyline(points, { renderer, interactive: false, smoothFactor: 0, color, weight }).addTo(map);
          const lanes = draw(minor, "#fff", 2);
          const border = draw(major, "#d2d9cd", 6);
          const roads = draw(major, "#fffdf4", 4);
          function resize() {
            const width = Math.min(16, Math.max(2, 2 ** (map.getZoom() - 14)));
            lanes.setStyle({ weight: width });
            border.setStyle({ weight: width * 1.8 + 2 });
            roads.setStyle({ weight: width * 1.8 });
          }
          resize();
          map.on("zoomend", resize);
          for (const { label, location } of Object.values(MAHADEVAPURA_LOCATIONS).slice(0, 8)) {
            L.marker(pair(location), {
              interactive: false,
              keyboard: false,
              pane: "streetLayer",
              icon: L.divIcon({ className: "street-label", html: label, iconSize: [130, 18] }),
            }).addTo(map);
          }
          setReady(true);
        })
        .catch(() => {
          if (!disposed) setOffline(true);
        });
      void streets;
      const line = (color: string, weight: number, dashArray?: string) =>
        L.polyline([], { color, weight, dashArray, interactive: false, smoothFactor: 0 }).addTo(map);
      view.current = {
        L,
        map,
        pins: L.layerGroup().addTo(map),
        past: line("#899c9a", 4, "4 6"),
        outline: line("#fff", 9),
        future: line("#667ee9", 5),
        current: line("#2046dd", 7),
      };
      observer = new ResizeObserver(() => {
        map.invalidateSize();
        view.current?.fit?.();
      });
      observer.observe(root.current);
    });
    return () => {
      disposed = true;
      observer?.disconnect();
      view.current?.map.remove();
      view.current = null;
    };
  }, []);

  useEffect(() => {
    const v = view.current;
    if (!ready || !v || !onSelectLocation) return;
    const select = ({ latlng }: { latlng: GeoPoint }) =>
      onSelectLocation({ lat: latlng.lat, lng: latlng.lng });
    v.map.on("click", select);
    return () => {
      v.map.off("click", select);
    };
  }, [ready, onSelectLocation]);
  const lead = vehiclePaths?.[0];
  const points = lead?.path ?? route;
  const vehicle = markers.find((m) => m.kind === "vehicle");
  // Polls deserialize fresh arrays. Compare coordinates, never object identity.
  const geometry = JSON.stringify(points?.length ? points : (userLocation ?? null));
  const pinKey = JSON.stringify([
    markers.filter((m) => m.kind !== "vehicle"),
    lead?.stopPoints,
    userLocation,
    trip?.nextStopIndex,
    trip?.parked,
  ]);
  useEffect(() => {
    const v = view.current;
    if (!v || !ready) return;
    const { L, map, pins } = v;
    pins.clearLayers();
    const stops = lead?.stopPoints ?? [];
    for (const m of markers) {
      if (m.kind === "vehicle" || stops.some((s) => s.lat === m.location.lat && s.lng === m.location.lng))
        continue;
      L.circleMarker(pair(m.location), {
        radius: m.overflow ? 9 : 6,
        color: "white",
        weight: 2,
        fillColor: m.overflow ? "#b72e26" : colors[m.kind],
        fillOpacity: 1,
      })
        .bindPopup(popup(m.label + " · " + (m.detail ?? m.kind)))
        .addTo(pins);
    }
    if (userLocation)
      L.circleMarker(pair(userLocation), {
        radius: 8,
        color: "#fff",
        weight: 3,
        fillColor: colors.user,
        fillOpacity: 1,
      })
        .bindPopup(popup("Your location"))
        .addTo(pins);
    const pin = (point: GeoPoint, text: string, kind: string, title: string) => {
      L.marker(pair(point), {
        title,
        zIndexOffset: kind === "next" ? 400 : 50,
        icon: L.divIcon({
          html: text,
          className: "stop-pin " + kind,
          iconSize: [28, 28],
          iconAnchor: [14, 14],
        }),
      })
        .bindPopup(popup(title))
        .addTo(pins);
    };
    if (lead?.path.length) pin(lead.path.at(-1)!, "D", "depot", "Collection depot");
    stops.forEach((p, i) => {
      const kind =
        trip?.nextStopIndex === i ? "next" : i < (trip?.nextStopIndex ?? stops.length) ? "done" : "";
      const match = markers.find(
        (m) => m.kind !== "vehicle" && p.lat === m.location.lat && p.lng === m.location.lng,
      );
      pin(
        p,
        String(i + 1),
        kind,
        match?.label ?? (kind === "next" ? trip?.nextStopLabel : "") ?? "Stop " + (i + 1),
      );
    });
    const bounds = L.latLngBounds([
      ...(!markers.length && !userLocation
        ? Object.values(MAHADEVAPURA_LOCATIONS)
            .slice(0, 8)
            .map((m) => pair(m.location))
        : []),
      ...(points ?? []).map(pair),
      ...markers.map((m) => pair(m.location)),
      ...(userLocation ? [pair(userLocation)] : []),
    ]);
    v.fit = () => {
      if (bounds.isValid())
        map.fitBounds(bounds, {
          paddingTopLeft: [35, 46],
          paddingBottomRight: [60, trip ? 116 : 42],
          maxZoom: 15,
          animate: false,
        });
    };
    if (v.geometry !== geometry) {
      v.geometry = geometry;
      v.progress = undefined;
      if (userLocation && !points?.length)
        map.setView(pair(userLocation), Math.max(15, map.getZoom()), { animate: false });
      else v.fit();
    }
    // pinKey represents the full stationary layer, excluding truck motion.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, pinKey, geometry]);

  useEffect(() => {
    const v = view.current;
    if (!v || !ready) return;
    if (!vehicle) {
      v.truck?.remove();
      delete v.truck;
      for (const line of [v.current, v.past, v.outline, v.future]) line.setLatLngs([]);
      return;
    }
    const { map, L } = v;
    const truck = (v.truck ??= L.marker(pair(vehicle.location), {
      title: vehicle.label,
      zIndexOffset: 1200,
      icon: L.divIcon({
        className: "truck-marker",
        html: truckIcon,
        iconSize: [40, 40],
        iconAnchor: [20, 20],
      }),
    })
      .bindPopup(popup(vehicle.label))
      .addTo(map));
    if (!points || !trip) {
      truck.setLatLng(pair(vehicle.location));
      for (const line of [v.current, v.past, v.outline, v.future]) line.setLatLngs([]);
      return;
    }
    const factor = roadFactorFor(geometrySource);
    const end = trip.nextStopKm ?? trip.totalKm;
    const target = trip.progressKm;
    const initial = v.progress ?? target;
    const jump =
      trip.replay ||
      trip.servicing ||
      trip.parked ||
      target < initial ||
      target - initial > 0.3 ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const begin = performance.now();
    let frame = 0;
    v.future.setLatLngs(slicePath(points, end, trip.totalKm, factor).map(pair));
    const render = (now: number) => {
      const fraction = jump ? 1 : Math.min(1, (now - begin) / 950);
      const km = initial + (target - initial) * fraction;
      v.progress = km;
      const position = pointAtDistance(points, km, factor)?.location ?? vehicle.location;
      truck.setLatLng(pair(position));
      if (following && !map.getBounds().pad(-0.23).contains(pair(position)))
        map.panTo(pair(position), { animate: false });
      v.past.setLatLngs(slicePath(points, 0, km, factor).map(pair));
      v.outline.setLatLngs(slicePath(points, km, trip.totalKm, factor).map(pair));
      v.current.setLatLngs(slicePath(points, km, end, factor).map(pair));
      if (fraction < 1 && target !== initial) frame = requestAnimationFrame(render);
    };
    render(begin);
    return () => cancelAnimationFrame(frame);
  }, [ready, vehicle, trip, points, geometrySource, following]);

  return (
    <section className="map-frame" aria-label="Mahadevapura collection map">
      <div ref={root} style={{ height }} className="leaflet-map" />
      <div className="map-tools">
        {vehicle && (
          <button
            type="button"
            title="Follow truck"
            aria-label="Follow truck"
            aria-pressed={following}
            onClick={() => {
              if (!following) {
                const v = view.current;
                if (v?.truck) v.map.setView(v.truck.getLatLng(), Math.max(16, v.map.getZoom()));
              }
              setFollowing(!following);
            }}
          >
            <LocateFixed size={19} />
          </button>
        )}
        <button
          type="button"
          title="Fit map"
          aria-label="Fit map"
          onClick={() => {
            setFollowing(false);
            view.current?.fit?.();
          }}
        >
          <Focus size={19} />
        </button>
      </div>
      {offline && <small className="offline-map">Street map unavailable. Use the location list.</small>}
      {trip && (
        <div className="route-status">
          <Navigation2 size={20} />
          <div>
            <strong>
              {trip.replay ? "Preview · " : ""}
              {trip.label}
            </strong>
            <small>{trip.sub}</small>
          </div>
        </div>
      )}
      <details className="map-access-list">
        <summary>Map locations</summary>
        <ul>
          {userLocation && <li>Your location</li>}
          {!userLocation &&
            !markers.length &&
            Object.values(MAHADEVAPURA_LOCATIONS)
              .slice(0, 8)
              .map((m) => <li key={m.label}>{m.label}</li>)}
          {markers.map((m) => (
            <li key={m.id}>
              {m.label} · {m.detail ?? m.kind}
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}

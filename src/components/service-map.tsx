"use client";
import Image from "next/image";
import { Focus, MapPin } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { SERVICE_AREAS } from "../data/locations";
import { ROAD_BOUNDS } from "../domain/road-graph";

// Public coverage only. Private route screens continue to use the exact
// street graph for both rendering and routing, with no third-party requests.
export function ServiceMap({ kn }: { kn: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const focus = useRef<(area: string) => void>(() => {});
  const [ready, setReady] = useState(false);
  const [area, setArea] = useState("");
  const [failed, setFailed] = useState(false);
  const [imageError, setImageError] = useState(false);
  useEffect(() => {
    const container = host.current;
    if (!container) return;
    let disposed = false;
    let remove: (() => void) | undefined;
    async function init() {
      const L = await import("leaflet");
      if (disposed || !container) return;
      const { minLat, maxLat, minLng, maxLng } = ROAD_BOUNDS;
      const bounds = L.latLngBounds([minLat, minLng], [maxLat, maxLng]);
      const map = L.map(container, {
        zoomControl: false,
        minZoom: 12,
        zoomSnap: 0.1,
        maxZoom: 19,
        maxBounds: bounds,
        maxBoundsViscosity: 1,
        zoomAnimation: false,
      });
      const observer = new ResizeObserver(() => {
        const atOverview = map.getZoom() === map.getMinZoom();
        map.invalidateSize({ pan: false });
        if (atOverview) fit();
      });
      remove = () => {
        observer.disconnect();
        map.remove();
      };
      map.attributionControl.setPrefix(false);
      map.attributionControl.addAttribution(
        '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
      );
      L.control.zoom({ position: "topright" }).addTo(map);
      const centres = L.latLngBounds(
        SERVICE_AREAS.map(({ location }) => L.latLng(location.lat, location.lng)),
      );
      const fit = () => {
        map.setMinZoom(12);
        map.fitBounds(centres, {
          paddingTopLeft: [44, 60],
          paddingBottomRight: [60, 36],
          maxZoom: 14.25,
          animate: false,
        });
        map.setMinZoom(map.getZoom());
      };
      fit();
      observer.observe(container);
      const overview = L.imageOverlay("/service-area.svg", bounds, { interactive: false, zIndex: 1 });
      const visible = () => {
        if (!disposed) setReady(true);
      };
      overview.on("load", visible).addTo(map);
      const tiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        noWrap: true,
        keepBuffer: 1,
      });
      // An opaque detailed layer can replace the local overview. Never hide
      // the overview if the tile service is blocked or times out.
      const tilePane = map.getPane("tilePane")!;
      tilePane.style.zIndex = "410";
      tiles.once("tileload", visible);
      tiles.once("tileerror", () => {
        if (disposed) return;
        tiles.remove();
        map.setMaxZoom(16);
        setReady(overview.getElement()?.naturalWidth ? true : false);
        setFailed(true);
      });
      tiles.addTo(map);
      const places = SERVICE_AREAS.map(({ label, location }) => {
        const marker = L.marker(location, {
          title: label,
          alt: label,
          icon: L.divIcon({
            className: "street-label service-pin",
            html: label,
            iconSize: [110, 26],
            iconAnchor: [55, 13],
          }),
        }).addTo(map);
        marker.on("click", () => focus.current(label));
        return { label, marker };
      });
      focus.current = (label) => {
        const selected = places.find((p) => p.label === label);
        if (selected) map.setView(selected.marker.getLatLng(), 16, { animate: false });
        else fit();
        setArea(label);
      };
      map.on("dragstart", () => setArea(""));
    }
    void init().catch(() => {
      if (!disposed) setFailed(true);
    });
    return () => {
      disposed = true;
      remove?.();
    };
  }, []);
  return (
    <section className="map-frame service-map" aria-label="Mahadevapura service area map">
      <div ref={host} className="leaflet-map" />
      {!ready && (
        <div className="map-overview">
          <Image
            unoptimized
            fill
            loading="eager"
            src="/service-area.svg#labels"
            onError={() => setImageError(true)}
            alt="Street map of Mahadevapura, from Bellanduru to Whitefield and Hoodi"
          />
          {(failed || imageError) && (
            <button className="secondary-button" onClick={() => location.reload()}>
              {kn ? "ನಕ್ಷೆ ಮರುಲೋಡ್ ಮಾಡಿ" : "Reload map"}
            </button>
          )}
          <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>
        </div>
      )}
      {ready && (
        <>
          <label className="map-locality">
            <MapPin size={17} />
            <select aria-label="Find a locality" value={area} onChange={(e) => focus.current(e.target.value)}>
              <option value="">{kn ? "ಎಲ್ಲಾ ಪ್ರದೇಶಗಳು" : "All localities"}</option>
              {SERVICE_AREAS.map((p) => (
                <option key={p.label}>{p.label}</option>
              ))}
            </select>
          </label>
          <div className="map-tools">
            <button type="button" title="Fit map" aria-label="Fit map" onClick={() => focus.current("")}>
              <Focus size={19} />
            </button>
          </div>
        </>
      )}
    </section>
  );
}

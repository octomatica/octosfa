import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect, useRef } from "react";
import { useT } from "@/i18n";
import type { MapTiles } from "@/lib/config";
import type { PointKind, PointRow } from "@/lib/day-map";
import { useTheme } from "@/theme/preference";

/** Raster tiles of Stadia Maps, as in the mobile day map (ADR-0048 п. 1); `{r}` — `@2x` on retina. */
const STADIA = {
  light: "https://tiles.stadiamaps.com/tiles/alidade_smooth/{z}/{x}/{y}{r}.png",
  dark: "https://tiles.stadiamaps.com/tiles/alidade_smooth_dark/{z}/{x}/{y}{r}.png",
};
const ATTRIBUTION =
  '&copy; <a href="https://stadiamaps.com/" target="_blank" rel="noreferrer">Stadia Maps</a> &copy; <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">OpenMapTiles</a> &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>';

/** Before the first point: Central Europe, where the projects are. */
const NO_POINTS: [L.LatLngExpression, number] = [[51, 15], 4];
const MAX_FIT_ZOOM = 16;

const BASE =
  "flex size-7 items-center justify-center border-2 text-xs font-semibold shadow-sm outline-offset-2";
/** Marks by source, as in the legend (the mockup of L.1): a filled circle starts, a ring finishes. */
export const MARK: Record<PointKind, string> = {
  start: `${BASE} rounded-full border-background bg-primary text-primary-foreground`,
  finish: `${BASE} rounded-full border-primary bg-card text-link`,
  photo: `${BASE} rounded-md border-background bg-warning text-background`,
  map: `${BASE} rounded-md border-background bg-muted-foreground text-background`,
  other: `${BASE} rounded-md border-muted-foreground bg-card text-foreground`,
};
const SELECTED = "outline-3 outline-foreground";

/**
 * The points of a day on a Leaflet map (ADR-0124 п. 13): numbered marks by source, no lines between
 * them; the chosen point and the one under the pointer show their accuracy circle. Without `tiles`
 * the map has no base layer and makes no request: a grey plate with the marks (as the mobile map
 * without its key, ADR-0048).
 */
export function PointMap({
  rows,
  selected,
  onSelect,
  tiles,
}: {
  rows: readonly PointRow[];
  selected: string | undefined;
  onSelect: (id: string) => void;
  tiles: MapTiles | undefined;
}) {
  const element = useRef<HTMLElement>(null);
  const map = useRef<L.Map | undefined>(undefined);
  const marks = useRef<L.LayerGroup | undefined>(undefined);
  const circles = useRef<L.LayerGroup | undefined>(undefined);
  const markers = useRef(new Map<string, { marker: L.Marker; icon: HTMLElement; row: PointRow }>());
  const pick = useRef(onSelect);
  pick.current = onSelect;
  const hovered = useRef<string | undefined>(undefined);
  /** The points the view was fitted to: names arriving later or another language keep the zoom. */
  const fitted = useRef<string | undefined>(undefined);
  const chosen = useRef(selected);
  chosen.current = selected;
  const { resolved } = useTheme();
  const texts = useT();
  const m = texts.dayMap;

  // Created once: zoom titles keep the language the map opened in.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    const el = element.current;
    if (!el) return;
    const created = L.map(el, { zoomControl: false, attributionControl: false }).setView(
      ...NO_POINTS,
    );
    L.control
      .zoom({ zoomInTitle: texts.dayMap.zoomIn, zoomOutTitle: texts.dayMap.zoomOut })
      .addTo(created);
    marks.current = L.layerGroup().addTo(created);
    circles.current = L.layerGroup().addTo(created);
    map.current = created;
    // The map follows its box: the side menu hides, the window narrows.
    const resize =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(() => created.invalidateSize());
    resize?.observe(el);
    return () => {
      resize?.disconnect();
      created.remove();
      map.current = undefined;
    };
  }, []);

  useEffect(() => {
    const target = map.current;
    if (!target || !tiles) return;
    const attribution = L.control.attribution({ prefix: false }).addTo(target);
    const layer = L.tileLayer(STADIA[resolved], {
      attribution: ATTRIBUTION,
      maxZoom: 20,
      // The admin sends no referrer (nginx `no-referrer`); Stadia authorizes the domain by it, so
      // tiles get the origin alone — never the path of the screen.
      referrerPolicy: "strict-origin",
    }).addTo(target);
    attribution.addAttribution(ATTRIBUTION);
    return () => {
      layer.remove();
      attribution.remove();
    };
  }, [tiles, resolved]);

  useEffect(() => {
    const target = map.current;
    const group = marks.current;
    if (!target || !group) return;
    group.clearLayers();
    markers.current.clear();
    hovered.current = undefined;
    for (const row of rows) {
      const icon = document.createElement("span");
      icon.className = MARK[row.kind];
      icon.textContent = String(row.n);
      const label = m.mark(row.n, row.time, row.source);
      const marker = L.marker([row.lat, row.lon], {
        icon: L.divIcon({ html: icon, className: "", iconSize: [28, 28] }),
        title: label,
        alt: label,
        riseOnHover: true,
      })
        .on("click", () => pick.current(row.id))
        .on("keypress", (e) => {
          if (e.originalEvent.key !== "Enter" && e.originalEvent.key !== " ") return;
          // Space on a button does not scroll the page.
          e.originalEvent.preventDefault();
          pick.current(row.id);
        })
        .on("mouseover", () => {
          hovered.current = row.id;
          drawCircles(circles.current, [chosen.current, hovered.current], markers.current);
        })
        .on("mouseout", () => {
          hovered.current = undefined;
          drawCircles(circles.current, [chosen.current, hovered.current], markers.current);
        })
        .addTo(group);
      marker.getElement()?.setAttribute("role", "button");
      marker.getElement()?.setAttribute("aria-label", label);
      markers.current.set(row.id, { marker, icon, row });
    }
    // Same points with new names or in another language: the user's view stays.
    const points = rows.map((r) => r.id).join();
    if (points !== fitted.current) fit(target, rows);
    fitted.current = points;
    drawCircles(circles.current, [chosen.current, hovered.current], markers.current);
  }, [rows, m]);

  // After new rows too: their marks are drawn unchosen.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    for (const [id, { marker, icon, row }] of markers.current) {
      const on = id === selected;
      icon.className = on ? `${MARK[row.kind]} ${SELECTED}` : MARK[row.kind];
      marker.setZIndexOffset(on ? 1000 : 0);
      marker.getElement()?.setAttribute("aria-pressed", String(on));
      if (on) {
        const target = map.current;
        const at = L.latLng(row.lat, row.lon);
        if (target && !target.getBounds().contains(at)) target.panTo(at);
      }
    }
    drawCircles(circles.current, [chosen.current, hovered.current], markers.current);
  }, [selected, rows]);

  return (
    <div className="relative size-full min-h-80">
      <section
        ref={element}
        aria-label={m.map}
        className="day-map absolute inset-0 rounded-lg border bg-muted"
      />
      {!tiles && (
        <p className="pointer-events-none absolute bottom-2 left-2 z-[1000] rounded-md bg-card px-2 py-1 text-xs text-muted-foreground">
          {m.noTiles}
        </p>
      )}
    </div>
  );
}

type Marks = ReadonlyMap<string, { row: PointRow }>;

/** Accuracy circles of the chosen point and of the one under the pointer, once each. */
function drawCircles(group: L.LayerGroup | undefined, ids: (string | undefined)[], marks: Marks) {
  if (!group) return;
  group.clearLayers();
  for (const id of new Set(ids)) {
    const row = id ? marks.get(id)?.row : undefined;
    if (!row) continue;
    L.circle([row.lat, row.lon], {
      radius: Math.max(row.accuracy, 1),
      className: "day-map-accuracy",
      interactive: false,
    }).addTo(group);
  }
}

/** The view over all points of the day; none — Central Europe. */
function fit(target: L.Map, rows: readonly PointRow[]) {
  const first = rows[0];
  if (rows.length === 1 && first) target.setView([first.lat, first.lon], MAX_FIT_ZOOM);
  else if (first) {
    target.fitBounds(L.latLngBounds(rows.map((r) => [r.lat, r.lon])), {
      padding: [40, 40],
      maxZoom: MAX_FIT_ZOOM,
    });
  } else target.setView(...NO_POINTS);
}

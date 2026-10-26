// «Day map» on Leaflet (task L.6, ADR-0124 п. 12–13): numbered marks by source, no lines, the
// accuracy circle of the chosen point, no base map and no request without tiles.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";
import type { PointRow } from "@/lib/day-map";
import { PointMap } from "./point-map";

const row = (n: number, over: Partial<PointRow> = {}): PointRow => ({
  id: `p${n}`,
  n,
  kind: "map",
  lat: 54.37 + n / 1000,
  lon: 18.6 + n / 1000,
  accuracy: 20,
  low: false,
  time: `0${n}:00`,
  source: "Map in the app",
  ...over,
});

const ROWS = [
  row(1),
  row(2, { kind: "start", source: "Visit start" }),
  row(3, { kind: "photo", source: "Photo" }),
  row(4, { kind: "finish", source: "Visit finish" }),
];

const marks = () => screen.getAllByRole("button", { name: /^\d\. / });
const paths = (container: HTMLElement) => container.querySelectorAll(".leaflet-overlay-pane path");

describe("point map", () => {
  test("a numbered mark per point, its look by source, and no lines between them", () => {
    const { container } = render(
      <PointMap rows={ROWS} selected={undefined} onSelect={() => {}} tiles={undefined} />,
    );
    expect(marks().map((m) => m.getAttribute("aria-label"))).toEqual([
      "1. 01:00, Map in the app",
      "2. 02:00, Visit start",
      "3. 03:00, Photo",
      "4. 04:00, Visit finish",
    ]);
    expect(marks().map((m) => m.textContent)).toEqual(["1", "2", "3", "4"]);
    const looks = marks().map((m) => m.querySelector("span")?.className ?? "");
    expect(looks[1]).toMatch(/rounded-full.*bg-primary/);
    expect(looks[3]).toMatch(/rounded-full.*bg-card/);
    expect(looks[2]).toMatch(/rounded-md.*bg-warning/);
    // Nothing is drawn but marks: no polyline, and no circle until a point is chosen.
    expect(container.querySelectorAll("path, polyline")).toHaveLength(0);
  });

  test("without tiles: no base layer, no tile request, a note on the plate", () => {
    const { container } = render(
      <PointMap rows={ROWS} selected={undefined} onSelect={() => {}} tiles={undefined} />,
    );
    expect(container.querySelectorAll(".leaflet-tile, .leaflet-tile-container")).toHaveLength(0);
    expect(screen.getByText("No base map in this build: points only")).toBeTruthy();
    expect(container.querySelector(".leaflet-control-attribution")).toBeNull();
  });

  test("with tiles: Stadia Maps with its attribution, sending only the origin", () => {
    const { container } = render(
      <PointMap rows={ROWS} selected={undefined} onSelect={() => {}} tiles="stadia" />,
    );
    const tiles = [...container.querySelectorAll<HTMLImageElement>("img.leaflet-tile")];
    expect(tiles.length).toBeGreaterThan(0);
    expect(tiles[0]?.src).toMatch(/^https:\/\/tiles\.stadiamaps\.com\/tiles\/alidade_smooth\//);
    expect(tiles[0]?.referrerPolicy).toBe("strict-origin");
    expect(container.querySelector(".leaflet-control-attribution")?.textContent).toMatch(
      /Stadia Maps.*OpenMapTiles.*OpenStreetMap/,
    );
    expect(screen.queryByText("No base map in this build: points only")).toBeNull();
  });

  test("a mark picks its point; the chosen one is outlined with its accuracy circle", async () => {
    const onSelect = vi.fn();
    const { container, rerender } = render(
      <PointMap rows={ROWS} selected={undefined} onSelect={onSelect} tiles={undefined} />,
    );
    await userEvent.click(marks()[1] as HTMLElement);
    expect(onSelect).toHaveBeenCalledWith("p2");

    rerender(<PointMap rows={ROWS} selected="p2" onSelect={onSelect} tiles={undefined} />);
    expect(marks()[1]?.querySelector("span")?.className).toMatch(/outline-foreground/);
    expect(marks()[1]?.getAttribute("aria-pressed")).toBe("true");
    expect(marks()[0]?.getAttribute("aria-pressed")).toBe("false");
    expect(marks()[0]?.querySelector("span")?.className).not.toMatch(/outline-foreground/);
    expect(paths(container)).toHaveLength(1);
    expect(paths(container)[0]?.getAttribute("class")).toMatch(/day-map-accuracy/);

    // The click left the pointer over the mark: its circle stays until the pointer leaves.
    await userEvent.unhover(marks()[1] as HTMLElement);
    expect(paths(container)).toHaveLength(1);
    rerender(<PointMap rows={ROWS} selected={undefined} onSelect={onSelect} tiles={undefined} />);
    expect(paths(container)).toHaveLength(0);
  });

  test("the pointer over a mark shows its accuracy circle, leaving hides it", async () => {
    const { container } = render(
      <PointMap rows={ROWS} selected={undefined} onSelect={() => {}} tiles={undefined} />,
    );
    await userEvent.hover(marks()[0] as HTMLElement);
    expect(paths(container)).toHaveLength(1);
    await userEvent.unhover(marks()[0] as HTMLElement);
    expect(paths(container)).toHaveLength(0);
  });

  test("Enter on a focused mark picks it; a day without points has no marks", async () => {
    const onSelect = vi.fn();
    const { rerender } = render(
      <PointMap rows={ROWS} selected={undefined} onSelect={onSelect} tiles={undefined} />,
    );
    (marks()[2] as HTMLElement).focus();
    await userEvent.keyboard("{Enter}");
    expect(onSelect).toHaveBeenCalledWith("p3");
    rerender(
      <PointMap rows={[row(1)]} selected={undefined} onSelect={onSelect} tiles={undefined} />,
    );
    expect(marks()).toHaveLength(1);
    rerender(<PointMap rows={[]} selected={undefined} onSelect={onSelect} tiles={undefined} />);
    expect(screen.queryAllByRole("button", { name: /^\d\. / })).toHaveLength(0);
  });
});

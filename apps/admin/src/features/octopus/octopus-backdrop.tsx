import { useEffect, useRef, useSyncExternalStore } from "react";
import { useTheme } from "@/theme/preference";
import { themes } from "@/theme/tokens";
import { createOctopus, type Octopus, type OctopusColors } from "./engine";

const REDUCED_QUERY = "(prefers-reduced-motion: reduce)";

function subscribeReduced(listener: () => void) {
  if (typeof window.matchMedia !== "function") return () => {};
  const query = window.matchMedia(REDUCED_QUERY);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}
const readReduced = () =>
  typeof window.matchMedia === "function" && window.matchMedia(REDUCED_QUERY).matches;

/** The OS asks for less motion; re-renders when that changes. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReduced, readReduced);
}

/** The octopus in the theme's colours: digits as text, flashes in the accent of links. */
export function octopusColors(theme: keyof typeof themes): OctopusColors {
  return { ink: themes[theme].foreground, accent: themes[theme].link };
}

/**
 * The living octopus behind the sign-in form (issue 143). It fills its parent, is decoration only
 * (hidden from screen readers), draws in the current theme and stands still when the OS asks for
 * less motion. Nothing is loaded from the network.
 */
export function OctopusBackdrop() {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const octopusRef = useRef<Octopus | null>(null);
  const { ink, accent } = octopusColors(useTheme().resolved);
  const reduced = useReducedMotion();
  // The first values for createOctopus; later changes go through the effects below.
  const initial = useRef({ colors: { ink, accent }, reduced });

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return;
    const octopus = createOctopus(host, canvas, initial.current);
    if (!octopus) return;
    octopusRef.current = octopus;
    const resize =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => octopus.resize());
    resize?.observe(host);
    // Stops when scrolled out of sight; without IntersectionObserver it just runs.
    const seen =
      typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver(
            (entries) => {
              for (const entry of entries) octopus.setVisible(entry.isIntersecting);
            },
            { threshold: 0.01 },
          );
    seen?.observe(host);
    return () => {
      resize?.disconnect();
      seen?.disconnect();
      octopus.destroy();
      octopusRef.current = null;
    };
  }, []);

  useEffect(() => {
    octopusRef.current?.setColors({ ink, accent });
  }, [ink, accent]);

  useEffect(() => {
    octopusRef.current?.setReduced(reduced);
  }, [reduced]);

  return (
    <div ref={hostRef} aria-hidden="true" className="absolute inset-0 overflow-hidden">
      <canvas
        ref={canvasRef}
        data-testid="octopus"
        className="block size-full"
        style={{ touchAction: "pan-y" }}
      />
    </div>
  );
}

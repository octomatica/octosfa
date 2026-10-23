import { useEffect, useRef, useState, useSyncExternalStore } from "react";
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
export function OctopusBackdrop({ hint }: { hint?: string }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const octopusRef = useRef<Octopus | null>(null);
  const { ink, accent } = octopusColors(useTheme().resolved);
  const reduced = useReducedMotion();
  // Without a 2D canvas there is no octopus, so nothing to hint at.
  const [alive, setAlive] = useState(false);
  // The first values for createOctopus; later changes go through the effects below.
  const initial = useRef({ colors: { ink, accent }, reduced });

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return;
    const octopus = createOctopus(host, canvas, initial.current);
    if (!octopus) return;
    octopusRef.current = octopus;
    setAlive(true);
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
      setAlive(false);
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
      {/* Inside the aria-hidden box: it speaks of a picture screen readers do not get. */}
      {hint && alive && !reduced && (
        <p className="pointer-events-none absolute bottom-6 left-6 hidden text-muted-foreground text-xs md:block">
          {hint}
        </p>
      )}
    </div>
  );
}

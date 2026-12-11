"use client";

import * as React from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

let registered = false;

/**
 * Registers GSAP ScrollTrigger once on the client.
 */
export function ensureGsapPlugins(): void {
  if (typeof window !== "undefined" && !registered) {
    gsap.registerPlugin(ScrollTrigger);
    registered = true;
  }
}

/**
 * Runs GSAP choreography strictly inside gsap.context() + gsap.matchMedia()
 * honoring (prefers-reduced-motion: no-preference) and reverting cleanly on unmount.
 * Always pair ScrollTrigger animations with `once: true` and `immediateRender: false`
 * so SSR and reduced-motion views never remain trapped at opacity: 0.
 */
export function useEditorialGsap(
  scopeRef: React.RefObject<HTMLElement | null>,
  setup: (ctx: { gsap: typeof gsap; ScrollTrigger: typeof ScrollTrigger }) => void,
  dependencyKey?: unknown
): void {
  const setupRef = React.useRef(setup);

  React.useEffect(() => {
    setupRef.current = setup;
  });

  React.useEffect(() => {
    const root = scopeRef.current;
    if (!root) return;

    ensureGsapPlugins();
    const mm = gsap.matchMedia();
    mm.add("(prefers-reduced-motion: no-preference) and (min-width: 1024px)", () => {
      const ctx = gsap.context(() => setupRef.current({ gsap, ScrollTrigger }), root);
      return () => ctx.revert();
    });

    return () => mm.revert();
  }, [scopeRef, dependencyKey]);
}

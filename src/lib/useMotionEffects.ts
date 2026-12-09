// ANIM: Lightweight, zero-dependency motion hooks (IntersectionObserver + requestAnimationFrame + prefers-reduced-motion)
import { useEffect, useRef, useState } from 'react';

/**
 * Pure ease-out cubic curve (0 -> 1) used for smooth counter & chart interpolations.
 */
export function easeOutCubic(progress: number): number {
  const clamped = Math.min(1, Math.max(0, progress));
  return 1 - Math.pow(1 - clamped, 3);
}

/**
 * Interpolates a numeric display value with optional decimal precision.
 */
export function interpolateCount(
  from: number,
  to: number,
  progress: number,
  decimals = 0
): number {
  const eased = easeOutCubic(progress);
  const raw = from + (to - from) * eased;
  if (decimals <= 0) return Math.round(raw);
  const factor = Math.pow(10, decimals);
  return Math.round(raw * factor) / factor;
}

/**
 * Safely checks whether the user prefers reduced motion.
 */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Observes when an element enters the viewport and latches `inView = true` once.
 * Falls back immediately to `true` when IntersectionObserver is unavailable or reduced motion is enabled.
 */
export function useInViewOnce<T extends HTMLElement>(
  options: IntersectionObserverInit = { threshold: 0.12, rootMargin: '0px 0px -20px 0px' }
) {
  const ref = useRef<T | null>(null);
  const [inView, setInView] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    if (prefersReducedMotion()) return true;
    return typeof IntersectionObserver === 'undefined';
  });

  useEffect(() => {
    if (inView) return;
    const node = ref.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }

    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          setInView(true);
          observer.disconnect();
          break;
        }
      }
    }, options);

    observer.observe(node);
    return () => observer.disconnect();
  }, [inView, options.rootMargin, options.threshold]);

  return { ref, inView };
}

/**
 * Smoothly counts a numeric metric up to its target value using requestAnimationFrame.
 * Respects `prefers-reduced-motion` and transitions cleanly if the target updates later.
 */
export function useCountUp(
  target: number,
  active: boolean,
  options: { duration?: number; decimals?: number } = {}
): number {
  const { duration = 1050, decimals = 0 } = options;
  const reduced = prefersReducedMotion();
  const [display, setDisplay] = useState<number>(() => (reduced ? target : 0));
  const prevTargetRef = useRef<number>(reduced ? target : 0);

  useEffect(() => {
    if (!active) return;
    if (reduced || typeof window === 'undefined' || typeof requestAnimationFrame === 'undefined') {
      prevTargetRef.current = target;
      setDisplay(target);
      return;
    }

    const startVal = prevTargetRef.current;
    if (startVal === target) {
      setDisplay(target);
      return;
    }

    let rafId = 0;
    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = duration <= 0 ? 1 : Math.min(1, elapsed / duration);
      const next = interpolateCount(startVal, target, progress, decimals);
      setDisplay(next);

      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        prevTargetRef.current = target;
        setDisplay(target);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [target, active, duration, decimals, reduced]);

  return display;
}

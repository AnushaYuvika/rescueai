import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Loads data now and then every `ms` milliseconds while the tab is visible.
 * Keeps showing the previous data while refreshing, so lists do not flicker.
 */
export function usePoll(fn, ms, deps = []) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [updatedAt, setUpdatedAt] = useState(null);
  const fnRef = useRef(fn);
  useEffect(() => {
    fnRef.current = fn;
  });

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const d = await fnRef.current();
      setData(d);
      setUpdatedAt(Date.now());
      setError(null);
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    const first = setTimeout(() => load(true), 0);
    if (!ms) return () => { alive = false; clearTimeout(first); };
    const t = setInterval(() => {
      if (alive && document.visibilityState === 'visible') load(true);
    }, ms);
    return () => {
      alive = false;
      clearTimeout(first);
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ms, load, ...deps]);

  return { data, error, loading, updatedAt, reload: () => load(true), setData };
}

/** Animated number for KPI cards. */
export function useCountUp(target, duration = 700) {
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (typeof target !== 'number' || Number.isNaN(target)) return undefined;
    const from = 0;
    const start = performance.now();
    let raf;
    const tick = (now) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - (1 - p) ** 3;
      setValue(from + (target - from) * eased);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);
  return value;
}




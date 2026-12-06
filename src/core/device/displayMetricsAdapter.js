/**
 * Reads display metrics from the existing WebView and applies a bounded render
 * pixel ratio. It never changes Android system DPI or device resolution.
 */
const positive = value => Number.isFinite(value) && value > 0 ? value : null;

export function createDisplayMetricsAdapter({
  windowRef = globalThis.window,
  minPixelRatio = 0.5,
  maxPixelRatio = 2
} = {}) {
  let disposed = false;
  const minimum = positive(minPixelRatio) ?? 0.5;
  const maximum = Math.max(minimum, positive(maxPixelRatio) ?? 2);

  function getSnapshot() {
    if (disposed) return Object.freeze({ available: false, width: null, height: null, devicePixelRatio: null, orientation: null });
    const visual = windowRef?.visualViewport;
    const width = positive(windowRef?.innerWidth) ?? positive(visual?.width);
    const height = positive(windowRef?.innerHeight) ?? positive(visual?.height);
    const ratio = positive(windowRef?.devicePixelRatio) ?? 1;
    const orientation = windowRef?.screen?.orientation?.type ??
      (width && height ? (width >= height ? 'landscape' : 'portrait') : null);
    return Object.freeze({ available: Boolean(width && height), width, height, devicePixelRatio: ratio, orientation });
  }

  return Object.freeze({
    getSnapshot,
    getRenderPixelRatio(profile = {}) {
      const ratio = positive(windowRef?.devicePixelRatio) ?? 1;
      const cap = positive(profile?.pixelRatioCap) ?? 1;
      return Math.max(minimum, Math.min(ratio, cap, maximum));
    },
    dispose() { disposed = true; },
    get disposed() { return disposed; }
  });
}

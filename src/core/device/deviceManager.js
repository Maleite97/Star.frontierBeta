function measurement(value, source, available = value !== null && value !== undefined) {
  return Object.freeze({ value: available ? value : null, source: available ? source : 'unavailable', available });
}

function readGpu(renderer) {
  try {
    const gl = renderer?.getContext?.();
    if (!gl) return measurement(null, 'webgl-context-unavailable');
    const extension = gl.getExtension('WEBGL_debug_renderer_info');
    const vendor = extension ? gl.getParameter(extension.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR);
    const rendererName = extension ? gl.getParameter(extension.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    return measurement({ vendor: vendor || null, renderer: rendererName || null }, extension ? 'webgl-debug-renderer-info' : 'webgl-limited-info');
  } catch {
    return measurement(null, 'webgl-query-failed');
  }
}

/**
 * Reads only capabilities exposed by the current WebView. It never creates a
 * second WebGL context and never presents estimates as exact hardware facts.
 */
export function createDeviceManager({
  navigatorRef = globalThis.navigator,
  windowRef = globalThis.window,
  getRenderer = () => null,
  getBattery = () => navigatorRef?.getBattery?.()
} = {}) {
  let disposed = false;

  return Object.freeze({
    async getSnapshot() {
      if (disposed) throw new Error('O Device Manager foi encerrado.');
      const width = Number.isFinite(windowRef?.innerWidth) ? windowRef.innerWidth : null;
      const height = Number.isFinite(windowRef?.innerHeight) ? windowRef.innerHeight : null;
      const dpr = Number.isFinite(windowRef?.devicePixelRatio) ? windowRef.devicePixelRatio : null;
      const orientation = windowRef?.screen?.orientation?.type ??
        (width !== null && height !== null ? (width >= height ? 'landscape' : 'portrait') : null);

      let battery = null;
      try { battery = await getBattery?.(); } catch { battery = null; }

      return Object.freeze({
        logicalCores: measurement(Number.isFinite(navigatorRef?.hardwareConcurrency) ? navigatorRef.hardwareConcurrency : null, 'navigator.hardwareConcurrency'),
        memoryGiBEstimate: measurement(Number.isFinite(navigatorRef?.deviceMemory) ? navigatorRef.deviceMemory : null, 'navigator.deviceMemory'),
        viewport: measurement(width !== null && height !== null ? { width, height } : null, 'window.innerWidth/innerHeight'),
        devicePixelRatio: measurement(dpr, 'window.devicePixelRatio'),
        physicalDpi: measurement(null, 'native-bridge-not-implemented'),
        orientation: measurement(orientation, 'screen.orientation-or-viewport'),
        gpu: readGpu(getRenderer?.()),
        battery: measurement(battery && Number.isFinite(battery.level) ? {
          level: battery.level,
          charging: typeof battery.charging === 'boolean' ? battery.charging : null
        } : null, 'navigator.getBattery')
      });
    },
    dispose() { disposed = true; },
    get disposed() { return disposed; }
  });
}

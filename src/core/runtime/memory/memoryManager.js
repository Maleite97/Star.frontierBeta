import { normalizeGraphicsQuality } from '../../../ui/graphicsQuality.js';

const PROFILE_BUDGETS = Object.freeze({
  Suave: Object.freeze({ maxTiles: 32, maxCachedTiles: 64 }),
  'Padrão': Object.freeze({ maxTiles: 48, maxCachedTiles: 96 }),
  Alto: Object.freeze({ maxTiles: 48, maxCachedTiles: 96 }),
  Ultra: Object.freeze({ maxTiles: 48, maxCachedTiles: 96 })
});
const ADAPTIVE_FACTORS = Object.freeze([1, 0.85, 0.7]);

const finiteOrNull = value => Number.isFinite(value) ? value : null;

function readSceneCounts(scene) {
  const counts = { objects: 0, meshes: 0 };
  if (typeof scene?.traverse !== 'function') return counts;
  try {
    scene.traverse(object => {
      counts.objects += 1;
      if (object?.isMesh || object?.isLine || object?.isPoints) counts.meshes += 1;
    });
  } catch { return { objects: null, meshes: null }; }
  return counts;
}

function readHeap(memoryReader) {
  try {
    const memory = memoryReader?.();
    if (!memory || !Number.isFinite(memory.usedJSHeapSize)) return null;
    return {
      usedBytes: memory.usedJSHeapSize,
      limitBytes: finiteOrNull(memory.jsHeapSizeLimit),
      totalBytes: finiteOrNull(memory.totalJSHeapSize)
    };
  } catch {
    return null;
  }
}

/** Observes measurable resources and adjusts only existing Earth streaming/cache budgets. */
export function createRuntimeMemoryManager({
  getRenderer = () => null,
  getScene = () => null,
  getEarthSystem = () => null,
  getQualityProfile = () => 'Padrão',
  getPerformanceMemory = () => globalThis.performance?.memory ?? null
} = {}) {
  const readQualityProfile = () => {
    try { return normalizeGraphicsQuality(getQualityProfile?.()); }
    catch { return 'Padrão'; }
  };
  let profile = readQualityProfile();
  let adaptiveLevel = 0;
  let averageFrameMs = null;
  let slowFrames = 0;
  let stableFrames = 0;
  let frameSamples = 0;
  let disposed = false;
  let lastAppliedKey = null;

  const currentBudget = () => {
    const base = PROFILE_BUDGETS[profile] ?? PROFILE_BUDGETS['Padrão'];
    const factor = ADAPTIVE_FACTORS[adaptiveLevel] ?? 1;
    return {
      maxTiles: Math.max(8, Math.floor(base.maxTiles * factor)),
      // DEM samples also feed collision; keep the established 96-tile LRU cap
      // until cache pinning can explicitly protect every active collision region.
      maxCachedTiles: 96
    };
  };

  const applyBudget = () => {
    if (disposed) return false;
    try {
      const earth = getEarthSystem?.();
      if (typeof earth?.setTerrainMemoryBudget !== 'function') return false;
      const budget = currentBudget();
      const key = `${profile}:${adaptiveLevel}:${budget.maxTiles}:${budget.maxCachedTiles}`;
      if (key === lastAppliedKey) return true;
      const result = earth.setTerrainMemoryBudget(budget);
      if (!result) return false;
      lastAppliedKey = key;
      return true;
    } catch { return false; }
  };

  const readSnapshot = () => {
    let renderer = null;
    let scene = null;
    try { renderer = getRenderer?.(); } catch { /* Diagnostics are non-fatal. */ }
    try { scene = getScene?.(); } catch { /* Diagnostics are non-fatal. */ }
    let earthStatus = null;
    try { earthStatus = getEarthSystem?.()?.getStatus?.() ?? null; } catch { earthStatus = null; }
    const rendererMemory = renderer?.info?.memory ?? {};
    const renderStats = renderer?.info?.render ?? {};
    const sceneCounts = readSceneCounts(scene);
    const terrain = earthStatus?.terrain ?? {};
    const regionalSurface = terrain.regionalSurface ?? {};
    const regionalDem = terrain.regionalDem ?? {};
    const heap = readHeap(getPerformanceMemory);
    return {
      status: disposed ? 'encerrado' : renderer ? 'ativo' : 'aguardando-mundo',
      profile,
      adaptiveLevel,
      budget: currentBudget(),
      performance: {
        frameTimeMs: averageFrameMs === null ? null : Number(averageFrameMs.toFixed(1)),
        fps: averageFrameMs && averageFrameMs > 0 ? Math.round(1000 / averageFrameMs) : null,
        samples: frameSamples
      },
      resources: {
        objects: sceneCounts.objects,
        meshes: sceneCounts.meshes,
        geometries: finiteOrNull(rendererMemory.geometries),
        textures: finiteOrNull(rendererMemory.textures),
        drawCalls: finiteOrNull(renderStats.calls),
        triangles: finiteOrNull(renderStats.triangles)
      },
      terrain: {
        activeTiles: finiteOrNull(regionalSurface.activeTiles),
        queuedTiles: finiteOrNull(regionalSurface.queuedTiles),
        preparedTiles: finiteOrNull(regionalSurface.preparedTiles),
        maxTiles: finiteOrNull(regionalSurface.maxTiles),
        cachedDemTiles: finiteOrNull(regionalDem.cachedTiles),
        pendingDemTiles: finiteOrNull(regionalDem.pendingTiles),
        maxCachedDemTiles: finiteOrNull(regionalDem.maxCachedTiles)
      },
      jsHeap: heap
    };
  };

  const service = {
    getSnapshot: readSnapshot,
    update(deltaSeconds) {
      if (disposed || !Number.isFinite(deltaSeconds) || deltaSeconds <= 0) return false;
      const nextProfile = readQualityProfile();
      if (nextProfile !== profile) {
        profile = nextProfile; adaptiveLevel = 0; slowFrames = 0; stableFrames = 0;
        lastAppliedKey = null; applyBudget();
      }
      const frameMs = deltaSeconds * 1000;
      averageFrameMs = averageFrameMs === null ? frameMs : averageFrameMs * 0.9 + frameMs * 0.1;
      frameSamples += 1;
      const heap = readHeap(getPerformanceMemory);
      const heapPressure = Boolean(heap?.limitBytes && heap.usedBytes / heap.limitBytes >= 0.88);
      if (frameMs >= 38 || heapPressure) { slowFrames += 1; stableFrames = 0; }
      else if (frameMs <= 24 && !heapPressure) { stableFrames += 1; slowFrames = 0; }
      else { slowFrames = 0; stableFrames = 0; }

      if (slowFrames >= 90 && adaptiveLevel < ADAPTIVE_FACTORS.length - 1) {
        adaptiveLevel += 1; slowFrames = 0; stableFrames = 0; lastAppliedKey = null; applyBudget();
      } else if (stableFrames >= 300 && adaptiveLevel > 0) {
        adaptiveLevel -= 1; slowFrames = 0; stableFrames = 0; lastAppliedKey = null; applyBudget();
      } else applyBudget();
      return true;
    },
    dispose() { disposed = true; }
  };

  return {
    priority: 30,
    initialize(context = {}) { context.memoryManager = service; applyBudget(); },
    update(deltaSeconds) { service.update(deltaSeconds); },
    shutdown(context = {}) { if (context.memoryManager === service) delete context.memoryManager; },
    service
  };
}

export function createPauseMenuRuntimeSystem({
  runtime, document, state, resetInputs = () => {}, memoryManager = null,
  getSessionSnapshot = () => ({}),
  now = () => globalThis.performance?.now?.() ?? Date.now()
}) {
  if (!runtime || typeof runtime.pause !== 'function' || typeof runtime.resume !== 'function') {
    throw new TypeError('O controlador do menu de pausa precisa de uma ponte Runtime válida.');
  }
  if (!document || typeof document.getElementById !== 'function') {
    throw new TypeError('O controlador do menu de pausa precisa de um documento válido.');
  }
  let bindings = [];
  let fpsWindowStart = null;
  let fpsWindowFrames = 0;
  const bind = (id, handler) => {
    const element = document.getElementById(id);
    if (!element) return;
    element.addEventListener('click', handler);
    bindings.push({ element, handler });
  };
  const setText = (id, value) => {
    const element = document.getElementById(id);
    if (element) element.textContent = String(value ?? '--');
  };
  const count = value => Number.isFinite(value) ? Math.round(value).toLocaleString('pt-BR') : '--';
  const renderMemoryPanel = () => {
    const snapshot = memoryManager?.getSnapshot?.();
    if (!snapshot) { setText('pause-memory-state', 'AGUARDANDO DADOS'); return false; }
    const p = snapshot.performance ?? {}, r = snapshot.resources ?? {}, t = snapshot.terrain ?? {};
    const b = snapshot.budget ?? {}, heap = snapshot.jsHeap;
    setText('pause-memory-state', snapshot.status === 'ativo' ? 'AUTOMÁTICO' : 'AGUARDANDO MUNDO');
    setText('pause-memory-fps', Number.isFinite(p.fps) ? p.fps : '--');
    setText('pause-memory-frame-time', Number.isFinite(p.frameTimeMs) ? p.frameTimeMs.toFixed(1).replace('.', ',') + ' ms' : '--');
    setText('pause-memory-geometries', count(r.geometries));
    setText('pause-memory-textures', count(r.textures));
    setText('pause-memory-objects', count(r.objects) + ' / ' + count(r.meshes));
    setText('pause-memory-tiles', count(t.activeTiles) + ' / ' + count(b.maxTiles));
    setText('pause-memory-dem', count(t.cachedDemTiles) + ' / ' + count(b.maxCachedTiles));
    setText('pause-memory-heap', heap ? (heap.usedBytes / 1048576).toFixed(1).replace('.', ',') + ' MB' : 'Não disponível');
    setText('pause-memory-profile', snapshot.profile + ' · nível adaptativo ' + snapshot.adaptiveLevel);
    setText('pause-memory-queues', 'Fila de tiles: ' + count(t.queuedTiles) + ' · DEM pendente: ' + count(t.pendingDemTiles));
    return true;
  };
  const renderSessionOverview = () => {
    let snapshot = {};
    try { snapshot = getSessionSnapshot?.() ?? {}; } catch { snapshot = {}; }
    setText('pause-session-character', snapshot.character || 'Explorador');
    setText('pause-session-captain', snapshot.captain || 'Perfil local');
    setText('pause-session-environment', snapshot.environment || 'Ambiente indisponível');
    setText('pause-session-mode', snapshot.mode || 'A pé');
    setText('pause-session-ship', snapshot.ship || 'Aurora-7');
    return snapshot;
  };

  const setActiveNavigation = activeId => {
    (document.querySelectorAll?.('#pause-menu-actions .pause-nav-link') || []).forEach(button => {
      const selected = button.id === activeId;
      button.classList.toggle('is-selected', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
  };
  const resetPauseView = () => {
    document.getElementById('pause-overview-panel')?.classList.remove('hidden');
    document.getElementById('pause-settings-panel')?.classList.add('hidden');
    document.getElementById('pause-memory-panel')?.classList.add('hidden');
    setActiveNavigation('pause-overview-btn');
  };
  const openMemory = () => {
    document.getElementById('pause-overview-panel')?.classList.add('hidden');
    document.getElementById('pause-settings-panel')?.classList.add('hidden');
    document.getElementById('pause-memory-panel')?.classList.remove('hidden');
    setActiveNavigation('pause-memory-btn');
    renderMemoryPanel();
    return true;
  };
  const closeMemory = () => {
    resetPauseView();
    return true;
  };
  const open = () => {
    const modal = document.getElementById('game-menu-modal');
    if (!modal) return false;
    resetPauseView();
    renderSessionOverview();
    resetInputs();
    if (state) { state.throttle = false; state.braking = false; state.warpDriveButton = false; }
    modal.classList.remove('hidden');
    modal.setAttribute?.('aria-hidden', 'false');
    if (runtime.status === 'running') runtime.pause();
    return true;
  };
  const resume = () => {
    const modal = document.getElementById('game-menu-modal');
    if (!modal) return false;
    resetPauseView();
    modal.classList.add('hidden');
    modal.setAttribute?.('aria-hidden', 'true');
    if (runtime.status === 'paused') runtime.resume();
    return true;
  };
  return {
    initialize() {
      if (bindings.length) return;
      bind('character-menu-btn', open);
      bind('game-menu-btn', open);
      bind('pause-overview-btn', resetPauseView);
      bind('resume-btn', resume);
      bind('pause-memory-btn', openMemory);
      bind('pause-memory-back-btn', closeMemory);
    },
    shutdown() {
      for (const { element, handler } of bindings) element.removeEventListener('click', handler);
      bindings = [];
      const modal = document.getElementById('game-menu-modal');
      modal?.classList.add('hidden');
      modal?.setAttribute?.('aria-hidden', 'true');
    },
    update() {
      const timestamp = Number(now());
      if (!Number.isFinite(timestamp)) return;
      if (fpsWindowStart === null) fpsWindowStart = timestamp;
      fpsWindowFrames += 1;
      const elapsed = timestamp - fpsWindowStart;
      if (elapsed >= 500) {
        const measuredFps = Math.round(Math.max(0, fpsWindowFrames - 1) * 1000 / elapsed);
        fpsWindowStart = timestamp; fpsWindowFrames = 0;
        const readout = document.getElementById('pause-fps-value');
        if (readout) readout.textContent = String(measuredFps);
      }
      const panel = document.getElementById('pause-memory-panel');
      if (panel && !panel.classList.contains('hidden')) renderMemoryPanel();
    },
    open, resume, openMemory, renderMemoryPanel
  };
}

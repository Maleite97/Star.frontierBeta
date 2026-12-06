import * as THREE from 'three';
import { createProceduralShip, getProceduralShipProfiles } from '../procedural/shipGenerator.js';

function disposeModel(model) {
  if (model?.userData?.disposeProceduralShip) {
    model.userData.disposeProceduralShip();
    return;
  }
  model?.traverse?.(object => {
    object.geometry?.dispose?.();
    const materials = Array.isArray(object.material) ? object.material : object.material ? [object.material] : [];
    materials.forEach(material => material?.dispose?.());
  });
}

export function createShipyardEditor({ ownership, onReturn = () => {}, onShipChanged = () => {}, documentRef = globalThis.document } = {}) {
  if (!ownership || !documentRef?.body) throw new TypeError('Estaleiro e documento são obrigatórios.');
  let currentShip = null;
  let renderer = null;
  let scene = null;
  let camera = null;
  let model = null;
  let frame = null;
  let resizeHandler = null;
  let pendingRender = false;
  let closed = true;

  const overlay = documentRef.createElement('section');
  overlay.id = 'shipyard-editor-environment';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'Editor tridimensional de naves');
  overlay.style.cssText = 'position:fixed;inset:0;z-index:10050;background:radial-gradient(ellipse at 50% 28%,#183b55 0%,#071725 58%,#030912 100%);color:#e8f6ff;display:none;overflow:auto;font-family:inherit;padding:16px;box-sizing:border-box;';
  documentRef.body.append(overlay);
  const responsiveStyle = documentRef.createElement('style');
  responsiveStyle.textContent = '@media(max-width:760px){#shipyard-editor-environment .shipyard-editor-grid{grid-template-columns:1fr!important}#shipyard-editor-environment #shipyard-editor-canvas{height:42vh!important;min-height:260px}}';
  documentRef.head?.append(responsiveStyle);

  function dimensionsFor(ship) {
    const profile = getProceduralShipProfiles()[ship.classId] || getProceduralShipProfiles().scout;
    const saved = ship.design?.dimensions || {};
    return {
      length: Number(saved.length) || profile.length,
      width: Number(saved.width) || profile.width,
      height: Number(saved.height) || profile.height
    };
  }

  function stopRenderer() {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    if (resizeHandler) window.removeEventListener('resize', resizeHandler);
    resizeHandler = null;
    if (renderer) {
      renderer.dispose();
      renderer.forceContextLoss?.();
      renderer.domElement?.remove?.();
    }
    disposeModel(model);
    renderer = null;
    scene = null;
    camera = null;
    model = null;
  }

  function rebuildModel() {
    if (closed || !currentShip || !currentShip.editable || !renderer || !scene || !camera) return;
    const canvas = overlay.querySelector('#shipyard-editor-canvas');
    if (!canvas) return;
    if (model) {
      scene.remove(model);
      disposeModel(model);
      model = null;
    }
    const latest = ownership.getSnapshot().ships.find(ship => ship.id === currentShip.id) || currentShip;
    currentShip = latest;
    model = createProceduralShip({
      THREE,
      seed: latest.seed,
      classId: latest.classId,
      name: latest.name,
      design: latest.design
    });
    scene.add(model);
    renderer.render(scene, camera);
  }

  function scheduleModelRebuild() {
    if (pendingRender) return;
    pendingRender = true;
    requestAnimationFrame(() => {
      pendingRender = false;
      rebuildModel();
    });
  }

  function startRenderer() {
    const canvas = overlay.querySelector('#shipyard-editor-canvas');
    if (!canvas) return;
    stopRenderer();
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x061321);
    camera = new THREE.PerspectiveCamera(38, 1, 0.1, 500);
    const dimensions = dimensionsFor(currentShip);
    const span = Math.max(dimensions.length, dimensions.width, dimensions.height);
    camera.position.set(span * 1.35, span * 0.85, span * 1.8);
    camera.lookAt(0, 0, 0);
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'low-power' });
    } catch (error) {
      const message = overlay.querySelector('[data-editor-status]');
      if (message) message.textContent = 'A visualização 3D não pôde ser iniciada. Os dados salvos foram preservados.';
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.2));
    renderer.setClearColor(0x061321, 1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    scene.add(new THREE.HemisphereLight(0xb9e5ff, 0x172638, 1.8));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(70, 100, 80);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x39cfff, 1.1);
    rim.position.set(-80, 25, -70);
    scene.add(rim);
    const resize = () => {
      if (!renderer || !canvas.isConnected) return;
      const width = Math.max(1, canvas.clientWidth);
      const height = Math.max(1, canvas.clientHeight);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
    };
    resizeHandler = resize;
    window.addEventListener('resize', resize);
    resize();
    let pointerX = null;
    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', event => {
      pointerX = event.clientX;
      canvas.setPointerCapture?.(event.pointerId);
    });
    canvas.addEventListener('pointermove', event => {
      if (pointerX === null || !model) return;
      const delta = event.clientX - pointerX;
      pointerX = event.clientX;
      model.rotation.y += delta * 0.008;
      renderer?.render(scene, camera);
    });
    const endPointer = () => { pointerX = null; };
    canvas.addEventListener('pointerup', endPointer);
    canvas.addEventListener('pointercancel', endPointer);
    rebuildModel();
    let lastFrameAt = 0;
    const tick = timestamp => {
      if (closed || !renderer || !scene || !camera) return;
      if (timestamp - lastFrameAt >= 33) {
        if (model) model.rotation.y += 0.0028;
        renderer.render(scene, camera);
        lastFrameAt = timestamp;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  }

  function saveDimensions(key, value) {
    const dimensions = dimensionsFor(currentShip);
    dimensions[key] = Number(value);
    const result = ownership.updateShip(currentShip.id, { design: { dimensions } });
    if (result.ok) {
      currentShip = result.ship;
      onShipChanged(result.ship);
      const output = overlay.querySelector('[data-dimension-value="' + key + '"]');
      if (output) output.textContent = String(dimensions[key]) + ' m';
      const status = overlay.querySelector('[data-editor-status]');
      if (status) status.textContent = 'Salvo automaticamente no projeto ' + result.ship.id.toUpperCase() + '.';
      scheduleModelRebuild();
    }
  }

  function bindControls() {
    overlay.querySelectorAll('[data-ship-dimension]').forEach(input => {
      input.addEventListener('input', () => saveDimensions(input.dataset.shipDimension, input.value));
    });
    overlay.querySelector('[data-ship-hull-profile]')?.addEventListener('change', event => {
      const result = ownership.updateShip(currentShip.id, { design: { hullProfile: event.target.value } });
      if (result.ok) {
        currentShip = result.ship;
        onShipChanged(result.ship);
        const status = overlay.querySelector('[data-editor-status]');
        if (status) status.textContent = 'Formato do casco salvo automaticamente.';
        rebuildModel();
      }
    });
    overlay.querySelector('[data-editor-regenerate]')?.addEventListener('click', () => {
      const seed = Math.floor(Math.random() * 0xffffffff) >>> 0;
      const result = ownership.updateShip(currentShip.id, { seed });
      if (result.ok) {
        currentShip = result.ship;
        onShipChanged(result.ship);
        const status = overlay.querySelector('[data-editor-status]');
        if (status) status.textContent = 'Novo arranjo gerado e salvo automaticamente.';
        rebuildModel();
      }
    });
    overlay.querySelector('[data-editor-new-ship]')?.addEventListener('click', () => {
      const seed = Math.floor(Math.random() * 0xffffffff) >>> 0;
      const result = ownership.createShip({ classId: currentShip.classId, seed, select: false });
      if (result.ok) {
        currentShip = result.ship;
        onShipChanged(result.ship);
        render();
      }
    });
    overlay.querySelector('[data-editor-exit]')?.addEventListener('click', () => close());
  }

  function render() {
    const dims = dimensionsFor(currentShip);
    overlay.innerHTML = '<div style="max-width:1180px;margin:0 auto;display:grid;gap:14px;">' +
      '<header style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">' +
      '<div><small style="letter-spacing:.18em;color:#79cce9;">STAR FRONTIER // ESTALEIRO</small><h1 style="margin:5px 0;font-size:clamp(22px,4vw,34px);">Editor de nave</h1><p style="margin:0;color:#a9c1d1;">Ambiente de personalização 3D · alterações salvas automaticamente</p></div>' +
      '<button type="button" data-editor-exit style="padding:12px 18px;border:1px solid #5a8199;border-radius:10px;background:#102a3d;color:#e8f6ff;font-weight:700;">VOLTAR À SELEÇÃO</button></header>' +
      '<div class="shipyard-editor-grid" style="display:grid;grid-template-columns:minmax(0,1.5fr) minmax(260px,1fr);gap:14px;">' +
      '<section style="min-height:380px;border:1px solid #31536a;border-radius:16px;overflow:hidden;background:#061321;display:flex;flex-direction:column;">' +
      '<div style="padding:12px 15px;display:flex;justify-content:space-between;gap:8px;"><b>' + currentShip.name.replace(/[&<>"]/g, '') + '</b><small style="color:#80cce8;">MODELO 3D INTERATIVO</small></div>' +
      '<canvas id="shipyard-editor-canvas" style="width:100%;height:clamp(300px,48vh,560px);display:block;touch-action:pan-y;"></canvas></section>' +
      '<section style="border:1px solid #31536a;border-radius:16px;background:rgba(8,25,39,.94);padding:16px;display:grid;align-content:start;gap:14px;">' +
      '<div><small style="letter-spacing:.15em;color:#79cce9;">DIMENSÕES DO CASCO</small><h2 style="margin:5px 0 0;font-size:20px;">Geometria real</h2></div>' +
      '<label style="display:grid;gap:7px;">Comprimento <output data-dimension-value="length">' + dims.length + ' m</output><input type="range" min="18" max="100" step="1" value="' + dims.length + '" data-ship-dimension="length"></label>' +
      '<label style="display:grid;gap:7px;">Largura <output data-dimension-value="width">' + dims.width + ' m</output><input type="range" min="10" max="60" step="1" value="' + dims.width + '" data-ship-dimension="width"></label>' +
      '<label style="display:grid;gap:7px;">Altura <output data-dimension-value="height">' + dims.height + ' m</output><input type="range" min="4" max="22" step="1" value="' + dims.height + '" data-ship-dimension="height"></label>' +
      '<label style="display:grid;gap:7px;">Formato do casco<select data-ship-hull-profile style="padding:10px;border-radius:8px;background:#102a3d;color:#e8f6ff;border:1px solid #45677e;"><option value="standard" ' + ((currentShip.design?.hullProfile || 'standard') === 'standard' ? 'selected' : '') + '>Padrão</option><option value="needle" ' + (currentShip.design?.hullProfile === 'needle' ? 'selected' : '') + '>Afilado</option><option value="broad" ' + (currentShip.design?.hullProfile === 'broad' ? 'selected' : '') + '>Largo</option></select></label>' +
      '<button type="button" data-editor-regenerate style="padding:12px;border:1px solid #4384a5;border-radius:10px;background:#123c56;color:#e8f6ff;font-weight:700;">GERAR OUTRO FORMATO</button>' +
      '<button type="button" data-editor-new-ship style="padding:12px;border:1px solid #4384a5;border-radius:10px;background:#0d293c;color:#e8f6ff;font-weight:700;">GERAR NOVA NAVE</button>' +
      '<p data-editor-status style="margin:0;color:#9fc4d8;font-size:13px;">Projeto salvo automaticamente. ID: ' + currentShip.id.toUpperCase() + '</p>' +
      '</section></div>' +
      '<footer style="padding:12px 15px;border:1px solid #31536a;border-radius:12px;color:#a9c1d1;background:rgba(8,25,39,.7);">A nave permanece em edição até você voltar à seleção. A confirmação definitiva da nave acontece no menu de seleção.</footer></div>';
    bindControls();
    startRenderer();
  }

  function open(ship) {
    if (!ship || ship.id === 'aurora-7' || !ship.editable) return { ok: false, reason: 'editing-locked' };
    currentShip = ship;
    closed = false;
    overlay.style.display = 'block';
    render();
    return { ok: true };
  }

  function close({ notify = true } = {}) {
    if (closed) return;
    const shipId = currentShip?.id;
    closed = true;
    stopRenderer();
    overlay.style.display = 'none';
    if (notify) onReturn(shipId);
  }

  function destroy() {
    close();
    overlay.remove();
    responsiveStyle.remove();
  }

  return Object.freeze({ open, close, destroy, isOpen: () => !closed });
}

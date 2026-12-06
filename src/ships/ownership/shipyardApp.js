import * as THREE from 'three';
import { createExplorationShip } from '../exploration.js';
import { createProceduralShip } from '../procedural/shipGenerator.js';
import { createShipOwnershipManager } from './shipOwnershipManager.js';
import { createShipyardEditor } from './shipyardEditor.js';

const CLASS_LABELS = Object.freeze({
  scout: 'Batedora',
  escort: 'Escolta',
  frigate: 'Fragata',
  explorer: 'Exploração'
});

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
}

function disposeObject(root) {
  root?.traverse?.(object => {
    object.geometry?.dispose?.();
    const materials = Array.isArray(object.material)
      ? object.material
      : object.material ? [object.material] : [];
    materials.forEach(material => material?.dispose?.());
  });
}

/**
 * Main-menu shipyard. It owns only the fleet UI and preview renderer;
 * flight systems remain under the game runtime and are not mutated here.
 */
export function createShipyardApp({ container, state, persist = () => {}, onConfirm = () => {} } = {}) {
  if (!container || !state) throw new TypeError('Container e estado do personagem são obrigatórios.');

  const ownership = createShipOwnershipManager({ state, persist });
  let pendingShipId = ownership.getSnapshot().selectedShipId;
  let visible = false;
  let renderer = null;
  let scene = null;
  let camera = null;
  let previewModel = null;
  let animationFrame = null;
  let resizeHandler = null;

  function stopPreview() {
    if (animationFrame !== null) cancelAnimationFrame(animationFrame);
    animationFrame = null;
    if (resizeHandler) window.removeEventListener('resize', resizeHandler);
    resizeHandler = null;
    if (renderer) {
      renderer.dispose();
      renderer.forceContextLoss?.();
      renderer.domElement?.remove?.();
    }
    disposeObject(previewModel);
    previewModel = null;
    renderer = null;
    scene = null;
    camera = null;
  }

  function renderPreview(ship) {
    stopPreview();
    const canvas = container.querySelector('#shipyard-preview-canvas');
    if (!canvas) return;

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x061321);
    camera = new THREE.PerspectiveCamera(34, 1, 0.1, 1200);
    const isAurora = ship.id === 'aurora-7';
    const baseDistance = isAurora ? 155 : ({ scout: 72, escort: 94, frigate: 125, explorer: 112 }[ship.classId] || 82);
    const dimensions = ship.design?.dimensions || {};
    const distance = Math.max(baseDistance, Math.max(Number(dimensions.length) || 0, Number(dimensions.width) || 0, Number(dimensions.height) || 0) * 2.2);
    camera.position.set(distance * 0.72, distance * 0.42, distance);
    camera.lookAt(0, 0, 0);

    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: false,
        alpha: false,
        powerPreference: 'low-power'
      });
    } catch (error) {
      const note = document.createElement('p');
      note.className = 'shipyard-preview-fallback';
      note.textContent = 'A visualização 3D não pôde ser iniciada neste momento. A frota continua disponível.';
      canvas.replaceWith(note);
      stopPreview();
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.15));
    renderer.setClearColor(0x061321, 1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const ambient = new THREE.HemisphereLight(0xb9e5ff, 0x172638, 1.75);
    scene.add(ambient);
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(80, 110, 90);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x39cfff, 1.15);
    rim.position.set(-90, 25, -75);
    scene.add(rim);

    try {
      if (isAurora) {
        const original = createExplorationShip();
        previewModel = original.visual;
        previewModel.scale.setScalar(0.72);
      } else {
        previewModel = createProceduralShip({
          THREE,
          seed: ship.seed,
          classId: ship.classId,
          name: ship.name,
          design: ship.design
        });
      }
      previewModel.rotation.y = -0.35;
      scene.add(previewModel);
    } catch (error) {
      const note = document.createElement('p');
      note.className = 'shipyard-preview-fallback';
      note.textContent = 'Não foi possível montar esta visualização. Os dados da nave foram preservados.';
      canvas.replaceWith(note);
      stopPreview();
      return;
    }

    const resize = () => {
      if (!renderer || !canvas.isConnected) return;
      const width = Math.max(1, canvas.clientWidth);
      const height = Math.max(1, canvas.clientHeight);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    resizeHandler = resize;
    window.addEventListener('resize', resize);
    resize();

    let lastFrameAt = 0;
    const tick = timestamp => {
      if (!visible || !renderer || !scene || !camera) return;
      if (timestamp - lastFrameAt >= 33) {
        previewModel.rotation.y += 0.0036;
        renderer.render(scene, camera);
        lastFrameAt = timestamp;
      }
      animationFrame = requestAnimationFrame(tick);
    };
    animationFrame = requestAnimationFrame(tick);
  }

  const editor = createShipyardEditor({
    ownership,
    onShipChanged: ship => { pendingShipId = ship.id; },
    onReturn: shipId => { if (shipId) pendingShipId = shipId; if (visible) render(); }
  });

  function render() {
    const snapshot = ownership.getSnapshot();
    if (!snapshot.ships.some(ship => ship.id === pendingShipId)) pendingShipId = snapshot.selectedShipId;
    const selected = snapshot.ships.find(ship => ship.id === pendingShipId) || snapshot.selectedShip;
    const shipCards = snapshot.ships.map(ship => {
      const isSelected = ship.id === pendingShipId;
      const type = ship.kind === 'historical' ? 'NAVE HISTÓRICA' : 'PROJETO DO PERSONAGEM';
      return '<button class="shipyard-fleet-card ' + (isSelected ? 'is-selected' : '') + '" type="button" data-ship-select="' + escapeHtml(ship.id) + '" aria-pressed="' + String(isSelected) + '">' +
        '<span class="shipyard-fleet-type">' + type + '</span><b>' + escapeHtml(ship.name) + '</b>' +
        '<small>' + escapeHtml(CLASS_LABELS[ship.classId] || 'Exploração') + ' · ' + (ship.status === 'operational' ? 'OPERACIONAL' : escapeHtml(ship.status.toUpperCase())) + '</small>' +
        '<span class="shipyard-fleet-owner">CAPITÃO: ' + escapeHtml(ship.captainId) + '</span>' +
        '<span class="shipyard-fleet-state">' + (isSelected ? 'ESCOLHIDA PARA CONFIRMAÇÃO' : 'VISUALIZAR ↗') + '</span></button>';
    }).join('');

    const playerName = String(snapshot.ownerId || 'local-player');
    container.innerHTML =
      '<header class="aurora-page-heading shipyard-heading"><div><span class="aurora-eyebrow">STAR FRONTIER // FROTA PESSOAL</span><h1>Seleção de nave</h1><p>Escolha uma única nave principal para este personagem.</p></div>' +
      '<button class="aurora-back-button" type="button" data-aurora-view="home">← INÍCIO</button></header>' +
      '<section class="shipyard-layout"><aside class="shipyard-fleet">' +
      '<div class="shipyard-section-heading"><div><span class="aurora-eyebrow">REGISTRO DE PROPRIEDADE</span><h2>Minhas naves</h2></div><span class="aurora-chip">' + snapshot.ships.length + ' NAVES</span></div>' +
      '<div class="shipyard-fleet-list">' + shipCards + '</div>' +
      '<section class="shipyard-create-card"><span class="aurora-eyebrow">ESTALEIRO</span><h3>Criação e edição</h3>' +
      '<p>Crie uma nave nova ou personalize um projeto existente em um ambiente exclusivo de edição 3D. A Aurora-7 permanece protegida.</p>' +
      '<button class="aurora-action-button" type="button" data-shipyard-open-editor>' + (selected.editable ? 'EDITAR NAVE SELECIONADA' : 'CRIAR NOVA NAVE') + '</button>' +
      '<small>' + (selected.editable ? 'As alterações são salvas automaticamente neste projeto.' : 'Uma nova nave será criada para este personagem e aberta no editor.') + '</small></section></aside>' +
      '<section class="shipyard-detail"><div class="shipyard-preview-wrap">' +
      '<div class="shipyard-preview-top"><span class="aurora-eyebrow">VISUALIZAÇÃO 3D</span><span class="aurora-chip">' + (selected.kind === 'historical' ? 'MODELO ORIGINAL' : 'GERAÇÃO PROCEDURAL') + '</span></div>' +
      '<canvas id="shipyard-preview-canvas" aria-label="Toque para abrir o editor tridimensional da nave selecionada" style="cursor:' + (selected.editable ? 'pointer' : 'default') + '"></canvas>' +
      '<div class="shipyard-preview-caption"><b>' + escapeHtml(selected.name) + '</b><span>' + escapeHtml(CLASS_LABELS[selected.classId] || 'Nave histórica') + ' · ' + (selected.editable ? 'EDIÇÃO DISPONÍVEL' : 'EDIÇÃO PROTEGIDA') + '</span></div></div>' +
      '<div class="shipyard-detail-card"><div class="shipyard-section-heading"><div><span class="aurora-eyebrow">CONFIRMAÇÃO DO PERSONAGEM</span><h2>' + escapeHtml(selected.name) + '</h2></div><span class="aurora-chip">' + (selected.editable ? 'PERSONALIZÁVEL' : 'ORIGINAL') + '</span></div>' +
      '<div class="shipyard-ownership-grid"><div><small>JOGADOR / CAPITÃO</small><b>' + escapeHtml(playerName) + '</b></div>' +
      '<div><small>NAVE ESCOLHIDA</small><b>' + escapeHtml(selected.name) + '</b></div>' +
      '<div><small>ID DA NAVE</small><b>' + escapeHtml(selected.id.toUpperCase()) + '</b></div>' +
      '<div><small>PROPRIEDADE</small><b>' + escapeHtml(selected.ownerId) + '</b></div></div>' +
      '<button class="aurora-action-button" type="button" data-shipyard-confirm>CONFIRMAR NAVE E IR AO HANGAR</button>' +
      '<p class="aurora-footnote">A escolha só se torna definitiva ao confirmar. O personagem terá uma única nave principal selecionada; a nave anterior deixa de ser a ativa.</p></div></section></section>';
    renderPreview(selected);
    bindActions();
  }

  function bindActions() {
    container.querySelectorAll('[data-ship-select]').forEach(button => {
      button.addEventListener('click', () => {
        pendingShipId = button.dataset.shipSelect;
        render();
      });
    });

    const openEditor = () => {
      let ship = ownership.getSnapshot().ships.find(item => item.id === pendingShipId);
      if (!ship) return;
      if (!ship.editable) {
        const created = ownership.createShip({ classId: 'scout', select: false });
        if (!created.ok) return;
        ship = created.ship;
        pendingShipId = ship.id;
      }
      editor.open(ship);
    };
    container.querySelector('[data-shipyard-open-editor]')?.addEventListener('click', openEditor);
    container.querySelector('#shipyard-preview-canvas')?.addEventListener('click', () => {
      const ship = ownership.getSnapshot().ships.find(item => item.id === pendingShipId);
      if (ship?.editable) editor.open(ship);
    });

    container.querySelector('[data-shipyard-confirm]')?.addEventListener('click', () => {
      const result = ownership.selectShip(pendingShipId);
      if (!result.ok) return;
      container.dispatchEvent(new CustomEvent('starfrontier:ship-selection-confirmed', {
        bubbles: true,
        detail: { shipId: result.ship.id, ownerId: result.ship.ownerId, ship: result.ship }
      }));
      onConfirm(result.ship);
    });
  }

  function show() {
    visible = true;
    pendingShipId = ownership.getSnapshot().selectedShipId;
    render();
  }

  function hide() {
    visible = false;
    editor.close({ notify: false });
    stopPreview();
  }

  function destroy() {
    hide();
    editor.destroy();
    container.replaceChildren();
  }

  return Object.freeze({ show, hide, destroy, getSnapshot: ownership.getSnapshot });
}

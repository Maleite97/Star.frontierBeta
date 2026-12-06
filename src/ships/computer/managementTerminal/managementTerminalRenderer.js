import template from './management-terminal.html?raw';
import './management-terminal.css';

const MODULE_LABELS = Object.freeze({
  overview: 'Visão geral',
  navigation: 'Navegação',
  tactical: 'Sensores e tático',
  weapons: 'Arsenal',
  engineering: 'Energia do núcleo',
  'warp-core': 'Núcleo de dobra',
  defense: 'Defesa',
  diagnostics: 'Diagnósticos',
  'onboard-ai': 'ALEXIA · IA de bordo'
});

function humanizeKey(value) {
  return String(value).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toUpperCase();
}

function formatValue(value) {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'boolean') return value ? 'ATIVO' : 'INATIVO';
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : value.toFixed(2);
  if (Array.isArray(value)) return value.length ? value.map(item => typeof item === 'object' ? JSON.stringify(item) : String(item)).join(' · ') : 'NENHUM';
  if (typeof value === 'object') return Object.keys(value).length ? Object.entries(value).map(([key, item]) => `${humanizeKey(key)}: ${formatValue(item)}`).join(' | ') : 'SEM DADOS';
  return String(value);
}

function collectTelemetry(value, prefix = '', rows = []) {
  if (rows.length >= 24) return rows;
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, item] of Object.entries(value)) {
      if (rows.length >= 24) break;
      const label = prefix ? `${prefix} / ${humanizeKey(key)}` : humanizeKey(key);
      if (item && typeof item === 'object' && !Array.isArray(item) && Object.keys(item).length) collectTelemetry(item, label, rows);
      else rows.push([label, formatValue(item)]);
    }
  } else if (value !== undefined) rows.push([prefix || 'VALOR', formatValue(value)]);
  return rows;
}

export function createShipManagementTerminalRenderer({ root, html = template } = {}) {
  if (!root || typeof root.append !== 'function') throw new TypeError('O elemento raiz do HUD de gerenciamento não foi encontrado.');
  let layer = null;
  let selectedModule = 'overview';
  let openHandler = null;
  let closeHandler = null;
  let selectHandler = null;
  let commandHandler = null;
  let aiActionHandler = null;
  let aiMessageHandler = null;

  function mount({ onOpen = () => {}, onClose = () => {}, onModuleSelect = () => {}, onCommand = () => ({ ok: false }), onAIAction = () => ({ ok: false }), onAIMessage = () => ({ ok: false }) } = {}) {
    if (layer) return false;
    const wrapper = document.createElement('div');
    wrapper.className = 'ship-management-hud-layer';
    wrapper.innerHTML = html.trim();
    if (!wrapper.firstElementChild) throw new Error('O template do HUD de gerenciamento está vazio.');
    layer = wrapper;
    openHandler = onOpen;
    closeHandler = onClose;
    selectHandler = onModuleSelect;
    commandHandler = onCommand;
    aiActionHandler = onAIAction;
    aiMessageHandler = onAIMessage;
    layer.addEventListener('submit', event => {
      const form = event.target.closest('[data-ai-chat-form]');
      if (!form) return;
      event.preventDefault();
      const input = form.querySelector('[data-ai-chat-input]');
      const message = String(input?.value || '').trim();
      if (!message) return;
      const history = layer.querySelector('[data-ai-chat-history]');
      const previousMessageCount = history?.childElementCount ?? 0;
      const result = aiMessageHandler?.(message);
      if (input) input.value = '';
      // O Ship Computer pode publicar a nova conversa sincronamente. Só
      // acrescenta localmente se nenhum refresh já atualizou o histórico.
      if ((history?.childElementCount ?? 0) === previousMessageCount) {
        appendAIMessage('user', message);
        if (result?.response) appendAIMessage('assistant', result.response);
      }
      showAIResult(result);
      if (history) history.scrollTop = history.scrollHeight;
    });
    layer.addEventListener('click', event => {
      if (event.target.closest('[data-management-open]')) { openHandler?.(); return; }
      if (event.target.closest('[data-management-close]')) { closeHandler?.(); return; }
      const aiAction = event.target.closest('[data-ai-action]');
      if (aiAction) {
        const result = aiActionHandler?.(aiAction.dataset.aiAction);
        // A ação pode atualizar o Ship Computer e redesenhar a área de detalhes.
        // Consulta o feedback depois do callback para não escrever num nó removido.
        const feedback = layer.querySelector('[data-ai-feedback]');
        if (feedback) feedback.textContent = result?.ok
          ? 'SOLICITAÇÃO PROCESSADA · ' + (result.report ? result.report.systemsChecked + ' SISTEMAS VERIFICADOS' : 'COMANDO ENCAMINHADO')
          : 'AÇÃO NÃO DISPONÍVEL · ' + (result?.reason || 'ERRO');
        return;
      }
      if (event.target.closest('[data-shield-toggle]')) {
        const enabled = event.target.closest('[data-shield-toggle]').dataset.enabled === 'true';
        const response = commandHandler?.('shields', 'setEnabled', { enabled: !enabled });
        const feedback = layer.querySelector('[data-shield-feedback]');
        if (feedback) feedback.textContent = response?.ok && response.result?.accepted ? (!enabled ? 'ESCUDOS ATIVADOS' : 'ESCUDOS DESATIVADOS') : 'COMANDO NÃO AUTORIZADO';
        return;
      }
      if (event.target.closest('[data-power-transfer]')) {
        const input = layer.querySelector('[data-power-transfer-amount]');
        const response = commandHandler?.('power', 'transferRefinedDilithium', { amount: Number(input?.value) });
        const result = response?.result;
        const feedback = layer.querySelector('[data-power-transfer-feedback]');
        if (feedback) {
          if (response?.ok && result?.accepted) {
            feedback.textContent = 'TRANSFERÊNCIA CONCLUÍDA · ' + Number(result.transferred).toFixed(2) + ' u';
            if (input) input.value = '';
          } else {
            const reason = result?.reason || response?.reason || 'transfer-failed';
            const messages = {
              'invalid-amount': 'Informe uma quantidade válida.',
              'insufficient-refined-stock': 'Estoque refinado insuficiente.',
              'core-capacity-exceeded': 'Espaço insuficiente no reservatório de dobra.',
              'management-terminal-required': 'Comando não autorizado neste terminal.',
              'refinery-transfer-unavailable': 'Sistema da Refinaria indisponível.',
              'ship-unavailable': 'Nave indisponível.'
            };
            feedback.textContent = messages[reason] || 'TRANSFERÊNCIA RECUSADA · ' + reason;
          }
        }
        return;
      }
      const button = event.target.closest('[data-management-module]');
      if (!button) return;
      selectedModule = button.dataset.managementModule;
      selectHandler?.(selectedModule);
      updateSelection();
    });
    root.append(layer);
    return true;
  }

  function appendAIMessage(role, content) {
    if (!layer || !content) return;
    const history = layer.querySelector('[data-ai-chat-history]');
    if (!history) return;
    const bubble = document.createElement('div');
    bubble.className = 'management-ai-message ' + (role === 'user' ? 'user' : 'assistant');
    const label = document.createElement('small');
    label.textContent = role === 'user' ? 'OPERADOR' : 'ALEXIA';
    const body = document.createElement('p');
    body.textContent = String(content);
    bubble.append(label, body);
    history.append(bubble);
  }

  function showAIResult(result) {
    if (!layer) return;
    const feedback = layer.querySelector('[data-ai-feedback]');
    if (!feedback) return;
    if (!result) { feedback.textContent = 'Não foi possível encaminhar a mensagem.'; return; }
    feedback.textContent = result.ok
      ? 'RESPOSTA RECEBIDA · ' + String(result.intent || 'CHAT').toUpperCase()
      : 'SOLICITAÇÃO NÃO PROCESSADA · ' + (result.reason || 'ERRO');
  }

  function updateSelection() {
    if (!layer) return;
    layer.querySelectorAll('[data-management-module]').forEach(button => {
      const selected = button.dataset.managementModule === selectedModule;
      button.classList.toggle('is-selected', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
  }

  function selectModule(moduleId) { selectedModule = moduleId; updateSelection(); }

  function renderTelemetry(moduleData, selectedModuleId) {
    const output = layer.querySelector('[data-management-detail-output]');
    if (!output) return;
    output.classList.toggle('is-ai-chat', selectedModuleId === 'onboard-ai');

    // Atualizações do Ship Computer não devem substituir o formulário de chat.
    // O histórico é atualizado dentro do painel existente, preservando o input
    // e o foco que mantém o teclado virtual disponível no Android.
    const existingAIPanel = selectedModuleId === 'onboard-ai'
      ? output.querySelector('.management-ai-panel')
      : null;
    if (existingAIPanel && moduleData?.available && moduleData.data) {
      const history = existingAIPanel.querySelector('[data-ai-chat-history]');
      if (history) {
        history.replaceChildren();
        const messages = Array.isArray(moduleData.conversation) ? moduleData.conversation.slice(-40) : [];
        if (!messages.length) {
          const welcome = document.createElement('div');
          welcome.className = 'management-ai-message assistant';
          welcome.textContent = 'Ponte de comando conectada. Sou Alexia. Posso consultar a telemetria, verificar sistemas e pesquisar meu banco de conhecimento.';
          history.append(welcome);
        } else {
          for (const message of messages) {
            const bubble = document.createElement('div');
            bubble.className = 'management-ai-message ' + (message.role === 'user' ? 'user' : 'assistant');
            bubble.dataset.messageId = message.id || '';
            const role = document.createElement('small');
            role.textContent = message.role === 'user' ? 'OPERADOR' : 'ALEXIA';
            const body = document.createElement('p');
            body.textContent = message.content || '';
            bubble.append(role, body);
            history.append(bubble);
          }
        }
        history.scrollTop = history.scrollHeight;
      }
      const status = existingAIPanel.querySelector('.management-ai-status');
      if (status) status.textContent = moduleData.data?.voice?.state === 'listening' ? 'ESCUTANDO' : 'ONLINE';
      return;
    }

    output.replaceChildren();
    if (!moduleData?.available || !moduleData.data) {
      const empty = document.createElement('div');
      empty.className = 'management-telemetry-empty';
      empty.textContent = moduleData?.message || 'Este aplicativo está preparado para integração. A telemetria operacional será conectada em uma próxima etapa.';
      output.append(empty);
      return;
    }
    const rows = collectTelemetry(moduleData.data);
    if (!rows.length) {
      const empty = document.createElement('div');
      empty.className = 'management-telemetry-empty';
      empty.textContent = 'Sistema conectado. Aguardando dados de telemetria.';
      output.append(empty);
      return;
    }
    if (selectedModuleId === 'onboard-ai') {
      const panel = document.createElement('section');
      panel.className = 'management-telemetry-card management-ai-panel';
      const header = document.createElement('div'); header.className = 'management-ai-heading';
      const identity = document.createElement('div');
      const title = document.createElement('b'); title.textContent = 'ALEXIA · ASSISTENTE DE BORDO';
      const description = document.createElement('small'); description.textContent = 'Canal único de conversa · texto e voz compartilham o mesmo histórico.';
      identity.append(title, description);
      const status = document.createElement('span'); status.className = 'management-ai-status'; status.textContent = moduleData.data?.voice?.state === 'listening' ? 'ESCUTANDO' : 'ONLINE';
      header.append(identity, status);
      const controls = document.createElement('div'); controls.className = 'management-ai-controls';
      for (const [action, label] of [['voice','FALAR COM A ALEXIA'],['patrol','INICIAR RONDA'],['diagnose','DIAGNÓSTICO GERAL'],['stop-voice','ENCERRAR ESCUTA']]) {
        const button = document.createElement('button'); button.type = 'button'; button.dataset.aiAction = action; button.textContent = label; controls.append(button);
      }
      const history = document.createElement('div'); history.className = 'management-ai-chat-history'; history.dataset.aiChatHistory = 'true'; history.setAttribute('aria-live', 'polite');
      const messages = Array.isArray(moduleData.conversation) ? moduleData.conversation.slice(-40) : [];
      if (!messages.length) {
        const welcome = document.createElement('div'); welcome.className = 'management-ai-message assistant';
        welcome.textContent = 'Ponte de comando conectada. Sou Alexia. Posso consultar a telemetria, verificar sistemas e pesquisar meu banco de conhecimento.';
        history.append(welcome);
      } else {
        for (const message of messages) {
          const bubble = document.createElement('div');
          bubble.className = 'management-ai-message ' + (message.role === 'user' ? 'user' : 'assistant');
          bubble.dataset.messageId = message.id || '';
          const role = document.createElement('small'); role.textContent = message.role === 'user' ? 'OPERADOR' : 'ALEXIA';
          const body = document.createElement('p'); body.textContent = message.content || '';
          bubble.append(role, body); history.append(bubble);
        }
      }
      const form = document.createElement('form'); form.className = 'management-ai-chat-form'; form.dataset.aiChatForm = 'true';
      const input = document.createElement('input'); input.type = 'text'; input.maxLength = 2000; input.autocomplete = 'off'; input.inputMode = 'text'; input.enterKeyHint = 'send';
      input.placeholder = 'Escreva uma mensagem para Alexia…'; input.setAttribute('aria-label', 'Mensagem para Alexia'); input.dataset.aiChatInput = 'true';
      const send = document.createElement('button'); send.type = 'submit'; send.textContent = 'ENVIAR';
      form.append(input, send);
      const feedback = document.createElement('small'); feedback.className = 'management-ai-feedback'; feedback.dataset.aiFeedback = 'true'; feedback.textContent = 'Canal seguro do Ship Computer.';
      panel.append(header, controls, history, form, feedback);
      output.append(panel);
      history.scrollTop = history.scrollHeight;
      return;
    }
    for (const [label, value] of rows) {
      const card = document.createElement('article');
      card.className = 'management-telemetry-card';
      const caption = document.createElement('small');
      caption.textContent = label;
      const reading = document.createElement('b');
      reading.textContent = value;
      card.append(caption, reading);
      output.append(card);
    }
    if (selectedModuleId === 'defense') {
      const shield = moduleData.data;
      const action = document.createElement('section'); action.className = 'management-telemetry-card management-shield-control';
      const title = document.createElement('b'); title.textContent = 'CONTROLE DOS ESCUDOS';
      const button = document.createElement('button'); button.type = 'button'; button.dataset.shieldToggle = 'true'; button.dataset.enabled = String(Boolean(shield.enabled)); button.textContent = shield.enabled ? 'DESLIGAR ESCUDOS' : 'LIGAR ESCUDOS'; button.disabled = !moduleData.available;
      const feedback = document.createElement('small'); feedback.dataset.shieldFeedback = 'true'; feedback.textContent = shield.enabled ? 'Escudos ativos · consumo de EPS em andamento' : 'Escudos desligados · sem consumo de EPS';
      action.append(title, button, feedback); output.append(action);
    }
  }

  function render({ snapshot, present, interactionAvailable, open, modules = [], selectedModuleId, moduleData } = {}) {
    if (!layer) return;
    layer.hidden = !present && !open;
    layer.dataset.mode = open ? 'interactive' : 'passive';
    layer.setAttribute('aria-hidden', String(!present && !open));
    const openButton = layer.querySelector('[data-management-open]');
    if (openButton) { openButton.hidden = !interactionAvailable || open; openButton.disabled = !interactionAvailable || open; }
    const interaction = layer.querySelector('[data-management-interaction]');
    if (interaction) interaction.hidden = !open;
    const online = Boolean(snapshot?.online);
    layer.querySelectorAll('[data-management-status]').forEach(status => {
      status.textContent = online ? 'ONLINE' : 'EM ESPERA';
      status.dataset.state = online ? 'online' : 'standby';
    });
    const systemStates = new Map((snapshot?.systems ?? []).map(system => [system.id, system.status]));
    layer.querySelectorAll('[data-management-module]').forEach(button => {
      const systemId = button.dataset.systemId;
      const state = systemId ? systemStates.get(systemId) : null;
      const stateLabel = button.querySelector('[data-module-state]');
      if (stateLabel) stateLabel.textContent = state ? String(state).toUpperCase() : 'PREPARADO';
    });
    const connection = layer.querySelector('[data-management-connection]');
    if (connection) connection.textContent = online ? 'LINK CENTRAL ESTABELECIDO' : 'AGUARDANDO CONEXÃO CENTRAL';
    const moduleCount = layer.querySelector('[data-management-module-count]');
    if (moduleCount) moduleCount.textContent = String(modules.length).padStart(2, '0');
    const centralState = layer.querySelector('[data-management-central-state]');
    if (centralState) centralState.textContent = online ? 'ONLINE' : 'EM ESPERA';
    const systemList = layer.querySelector('[data-management-system-list]');
    if (systemList) {
      systemList.replaceChildren();
      const systems = snapshot?.systems ?? [];
      for (const system of systems) {
        const row = document.createElement('div');
        row.className = 'management-system-row';
        const name = document.createElement('span');
        name.textContent = humanizeKey(system.id);
        const status = document.createElement('small');
        status.textContent = String(system.status ?? 'STANDBY').toUpperCase();
        status.dataset.state = String(system.status ?? '').toLowerCase() === 'online' ? 'online' : 'standby';
        row.append(name, status);
        systemList.append(row);
      }
      if (!systems.length) {
        const empty = document.createElement('span');
        empty.textContent = 'Nenhum subsistema reportado.';
        systemList.append(empty);
      }
    }
    const activeModuleId = selectedModuleId || selectedModule;
    const isOverview = activeModuleId === 'overview';
    const overviewPanel = layer.querySelector('[data-management-overview]');
    const activePanel = layer.querySelector('[data-management-active]');
    if (overviewPanel) overviewPanel.hidden = !isOverview;
    if (activePanel) activePanel.hidden = isOverview;
    const module = modules.find(item => item.id === activeModuleId);
    const title = module?.label || MODULE_LABELS[activeModuleId] || 'Sistema da nave';
    const pageTitle = layer.querySelector('[data-management-page-title]');
    const pageDescription = layer.querySelector('[data-management-page-description]');
    if (pageTitle) pageTitle.textContent = isOverview ? 'Visão geral da nave' : title;
    if (pageDescription) pageDescription.textContent = isOverview
      ? 'Estado de conexão, telemetria e informações da Aurora-7.'
      : moduleData?.available
        ? 'Telemetria atual recebida do sistema de bordo.'
        : moduleData?.message || module?.scope || 'Aplicativo preparado para integração com o computador central.';
    const titleNode = layer.querySelector('[data-management-detail-title]');
    const headingNode = layer.querySelector('[data-management-detail-heading]');
    const description = layer.querySelector('[data-management-detail-description]');
    if (titleNode) titleNode.textContent = title.toUpperCase();
    if (headingNode) headingNode.textContent = title;
    if (description) description.textContent = moduleData?.available
      ? 'Telemetria atual recebida do sistema de bordo.'
      : moduleData?.message || module?.scope || 'Aplicativo preparado para integração com o computador central.';
    const detailState = layer.querySelector('[data-management-detail-state]');
    if (detailState) {
      detailState.textContent = moduleData?.available ? 'SISTEMA CONECTADO' : 'MÓDULO PREPARADO';
      detailState.dataset.state = moduleData?.available ? 'online' : 'standby';
    }
    renderTelemetry(moduleData, selectedModuleId);
    const transferPanel = layer.querySelector('[data-power-transfer-panel]');
    if (transferPanel) {
      const powerSelected = (selectedModuleId || selectedModule) === 'warp-core';
      transferPanel.hidden = !powerSelected;
      const refinery = moduleData?.data?.refinery;
      const buffer = Math.max(0, Number(refinery?.refinedBuffer) || 0);
      const free = Math.max(0, Number(refinery?.coreRemainingCapacity) || 0);
      const transferable = Math.min(buffer, free);
      const core = moduleData?.data?.warpCore || {};
      const rawOre = Math.max(0, Number(refinery?.rawOre) || 0);
      const bufferNode = layer.querySelector('[data-power-transfer-buffer]');
      const coreNode = layer.querySelector('[data-power-transfer-core]');
      const capacityNode = layer.querySelector('[data-power-transfer-capacity]');
      const rawNode = layer.querySelector('[data-warp-core-raw]');
      const personalRawNode = layer.querySelector('[data-warp-core-personal-raw]');
      const consumptionNode = layer.querySelector('[data-warp-core-consumption]');
      const stageNode = layer.querySelector('[data-warp-core-stage]');
      const consumedNode = layer.querySelector('[data-warp-core-consumed-total]');
      const processingNode = layer.querySelector('[data-warp-core-processing]');
      const refiningRateNode = layer.querySelector('[data-warp-core-refining-rate]');
      const autoTransferNode = layer.querySelector('[data-warp-core-auto-transfer]');
      const transferRateNode = layer.querySelector('[data-warp-core-transfer-rate]');
      const plasmaNode = layer.querySelector('[data-warp-core-plasma]');
      const plasmaRateNode = layer.querySelector('[data-warp-core-plasma-rate]');
      const throttleNode = layer.querySelector('[data-warp-core-throttle]');
      const input = layer.querySelector('[data-power-transfer-amount]');
      const button = layer.querySelector('[data-power-transfer]');
      if (bufferNode) bufferNode.textContent = buffer.toFixed(2) + ' u';
      if (coreNode) coreNode.textContent = (Number(refinery?.coreDilithium) || 0).toFixed(2) + ' u';
      if (capacityNode) capacityNode.textContent = free.toFixed(2) + ' u';
      if (rawNode) rawNode.textContent = rawOre.toFixed(2) + ' u';
      if (personalRawNode) personalRawNode.textContent = (Number(moduleData?.data?.personalRawDilithiumOre) || 0).toFixed(2) + ' u';
      if (consumptionNode) consumptionNode.textContent = (Number(core.consumptionRate) || 0).toFixed(3) + ' u/s';
      if (stageNode) stageNode.textContent = core.active ? `DOBRA ${Number(core.stage) || 0} · ATIVA` : 'DESATIVADA';
      if (consumedNode) consumedNode.textContent = (Number(core.consumedTotal) || 0).toFixed(2) + ' u';
      if (processingNode) processingNode.textContent = refinery?.refineryEnabled ? 'ATIVO' : 'DESLIGADO';
      if (refiningRateNode) refiningRateNode.textContent = (Number(refinery?.refiningRate) || 0).toFixed(3) + ' u/s';
      if (autoTransferNode) autoTransferNode.textContent = refinery?.transferEnabled ? 'ATIVA' : 'DESLIGADA';
      if (transferRateNode) transferRateNode.textContent = (Number(refinery?.transferRate) || 0).toFixed(3) + ' u/s';
      if (plasmaNode) plasmaNode.textContent = (Number(moduleData?.data?.plasma?.amount) || 0).toFixed(2) + ' u';
      if (plasmaRateNode) plasmaRateNode.textContent = (Number(moduleData?.data?.plasma?.consumptionRate) || 0).toFixed(3) + ' u/s';
      if (throttleNode) throttleNode.textContent = core.conventionalThrottleActive ? 'ATIVO' : 'DESLIGADO';
      if (input) input.max = transferable.toFixed(2);
      if (button) button.disabled = !moduleData?.available || !refinery?.available || transferable <= 0;
    }
    updateSelection();
  }

  function unmount() {
    layer?.remove();
    layer = null;
    openHandler = null;
    closeHandler = null;
    selectHandler = null;
    commandHandler = null;
    aiActionHandler = null;
    aiMessageHandler = null;
  }
  return Object.freeze({ mount, render, selectModule, showAIResult, unmount });
}

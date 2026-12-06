/**
 * Full-screen crew control panel connected to the Ship Computer's single
 * positronic crew controller. The contextual circle is intentionally removed.
 */
export function createCharacterInteractionMenu({ root, camera, actor, onConfirm, isConnected = () => true }) {
  if (!root || !camera || !actor) throw new TypeError('Painel de tripulante sem dependências.');

  const panel = document.createElement('section');
  panel.className = 'crew-control-screen hidden';
  panel.setAttribute('aria-label', 'Controle da tripulante Alexia');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.innerHTML = `
    <div class="crew-control-shell">
      <header class="crew-control-header">
        <div class="crew-control-brand">
          <span class="crew-control-kicker">SHIP COMPUTER // AURORA-7</span>
          <h2>ALEXIA <small>CONTROLE DE TRIPULANTE</small></h2>
        </div>
        <div class="crew-control-header-actions">
          <span class="crew-control-link" data-crew-link>● LINK SHIP COMPUTER</span>
          <button class="crew-control-close" type="button" aria-label="Fechar painel">×</button>
        </div>
      </header>
      <div class="crew-control-scroll">
        <section class="crew-control-identity">
          <div class="crew-control-avatar" aria-hidden="true">A</div>
          <div class="crew-control-identity-copy">
            <span class="crew-control-kicker">UNIDADE DE TRIPULAÇÃO</span>
            <h3>Alexia</h3>
            <p>Android positrônico · Núcleo único conectado ao Ship Computer</p>
            <span class="crew-control-state" data-crew-state>● NÚCLEO DESLIGADO</span>
          </div>
        </section>

        <section class="crew-control-section">
          <div class="crew-control-section-heading">
            <div><span class="crew-control-kicker">ESTADO OPERACIONAL</span><h3>Sistemas positrônicos</h3></div>
            <span class="crew-control-readout" data-crew-diagnostic>AGUARDANDO INICIALIZAÇÃO</span>
          </div>
          <div class="crew-control-systems">
            <article><b>01</b><span><strong>Raciocínio</strong><small>Processamento e decisão</small></span><em data-crew-branch="reasoning">STANDBY</em></article>
            <article><b>02</b><span><strong>Memória</strong><small>Memória distribuída e persistente</small></span><em data-crew-branch="memory">STANDBY</em></article>
            <article><b>03</b><span><strong>Mobilidade</strong><small>Controle do corpo físico</small></span><em data-crew-branch="mobility">STANDBY</em></article>
            <article><b>04</b><span><strong>Comunicação</strong><small>Vínculo com o Ship Computer</small></span><em data-crew-branch="communication">STANDBY</em></article>
          </div>
        </section>

        <section class="crew-control-section crew-control-actions">
          <div class="crew-control-section-heading">
            <div><span class="crew-control-kicker">COMANDOS DO COMPUTADOR</span><h3>Controle da Alexia</h3></div>
          </div>
          <p>Os comandos abaixo atuam no mesmo núcleo positrônico. Acompanhar permanece independente do acionamento.</p>
          <div class="crew-control-buttons">
            <button class="crew-control-button primary" type="button" data-crew-action="power">⏻ <span>LIGAR NÚCLEO</span></button>
            <button class="crew-control-button secondary" type="button" data-crew-action="follow" disabled>↗ <span>SEGUIR JOGADOR</span></button>
          </div>
          <p class="crew-control-feedback" data-crew-feedback>Conectado ao Ship Computer. Aguardando comando do operador.</p>
        </section>
      </div>
      <footer class="crew-control-footer">
        <span>AURORA OS · POSITRONIC CREW MANAGEMENT</span>
        <span>CONTROLE LOCAL // SHIP COMPUTER</span>
      </footer>
    </div>`;

  root.appendChild(panel);
  const closeButton = panel.querySelector('.crew-control-close');
  const powerButton = panel.querySelector('[data-crew-action="power"]');
  const followButton = panel.querySelector('[data-crew-action="follow"]');
  const stateLabel = panel.querySelector('[data-crew-state]');
  const diagnosticLabel = panel.querySelector('[data-crew-diagnostic]');
  const feedback = panel.querySelector('[data-crew-feedback]');
  const branchLabels = new Map([...panel.querySelectorAll('[data-crew-branch]')]
    .map(element => [element.dataset.crewBranch, element]));
  let powered = false;
  let following = false;
  let diagnostics = null;

  function setPowered(value) {
    powered = Boolean(value);
    powerButton.querySelector('span').textContent = powered ? 'DESLIGAR NÚCLEO' : 'LIGAR NÚCLEO';
    powerButton.classList.toggle('is-active', powered);
    followButton.disabled = !powered;
    stateLabel.textContent = powered ? '● NÚCLEO OPERACIONAL' : '● NÚCLEO DESLIGADO';
    stateLabel.classList.toggle('is-online', powered);
    if (!powered) setFollowing(false);
    if (!diagnostics) {
      diagnosticLabel.textContent = powered ? 'INICIALIZAÇÃO CONCLUÍDA' : 'AGUARDANDO INICIALIZAÇÃO';
    }
  }

  function setFollowing(value) {
    following = Boolean(value);
    followButton.querySelector('span').textContent = following ? 'PARAR DE SEGUIR' : 'SEGUIR JOGADOR';
    followButton.classList.toggle('is-active', following);
    feedback.textContent = following
      ? 'Acompanhamento ativo. Alexia seguirá a posição do jogador.'
      : powered
        ? 'Núcleo ativo. Aguardando comando de acompanhamento.'
        : 'Conectado ao Ship Computer. Aguardando comando do operador.';
  }

  function setDiagnostics(report) {
    diagnostics = report || null;
    const checks = new Map((report?.checks || []).map(item => [item.id, item]));
    const branches = report?.branches || {};
    for (const [id, element] of branchLabels) {
      const result = checks.get('branch:' + id);
      const status = branches[id] || (result?.ok ? 'online' : result ? 'fault' : 'standby');
      element.textContent = status.toUpperCase();
      element.classList.toggle('is-online', status === 'online');
      element.classList.toggle('is-fault', status === 'fault' || status === 'degraded');
    }
    const findings = report?.findings?.length || 0;
    diagnosticLabel.textContent = findings
      ? 'OPERACIONAL · ' + findings + ' AVISO(S)'
      : report ? 'AUTODIAGNÓSTICO APROVADO' : 'AGUARDANDO INICIALIZAÇÃO';
    feedback.textContent = findings
      ? 'Núcleo ativo com avisos de diagnóstico. Consulte os estados das ramificações.'
      : report ? 'Autodiagnóstico concluído. A Alexia está conectada ao Ship Computer.'
        : feedback.textContent;
  }

  function setConnection(connected) {
    const link = panel.querySelector('[data-crew-link]');
    link.textContent = connected ? '● LINK SHIP COMPUTER' : '○ LINK INDISPONÍVEL';
    link.classList.toggle('is-disconnected', !connected);
  }

  function close() {
    panel.classList.add('hidden');
  }

  function open() {
    panel.classList.remove('hidden');
    setConnection(Boolean(isConnected?.()));
    setPowered(powered);
  }

  function updatePosition() {
    // Full-screen panel; it is no longer positioned over the character.
  }

  powerButton.addEventListener('click', () => {
    onConfirm?.(powered ? 'power-off' : 'power-on');
  });
  followButton.addEventListener('click', () => {
    if (powered) onConfirm?.(following ? 'stop-follow' : 'follow');
  });
  closeButton.addEventListener('click', close);
  panel.addEventListener('click', event => {
    if (event.target === panel) close();
  });

  setPowered(false);
  setConnection(true);

  return Object.freeze({
    open, close, updatePosition, setFollowing, setPowered, setDiagnostics, setConnection,
    dispose: () => panel.remove(),
    isOpen: () => !panel.classList.contains('hidden')
  });
}

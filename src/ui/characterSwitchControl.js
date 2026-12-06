const CHARACTER_LABELS = Object.freeze({
  'player-primary': 'Max',
  'alexia-crew': 'Alexia'
});

const STYLE_ID = 'character-switch-control-styles';

function ensureStyles(documentRef) {
  if (documentRef.getElementById(STYLE_ID)) return;
  const style = documentRef.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .sf-character-switch { position:absolute; z-index:45; right:max(16px,env(safe-area-inset-right)); top:max(16px,env(safe-area-inset-top)); display:flex; flex-direction:column; align-items:center; gap:7px; font:600 10px/1.2 Arial,sans-serif; color:#dff8ff; }
    .sf-character-switch button { color:inherit; font:inherit; cursor:pointer; -webkit-tap-highlight-color:transparent; }
    .sf-character-switch__trigger { width:54px; height:54px; border:1px solid rgba(113,220,255,.85); border-radius:50%; background:rgba(4,20,36,.82); box-shadow:0 0 14px rgba(55,190,255,.24),inset 0 0 12px rgba(55,190,255,.12); display:grid; place-items:center; }
    .sf-character-switch__glyph { width:28px; height:28px; border:1.5px solid #8de8ff; border-radius:50%; position:relative; display:block; overflow:hidden; }
    .sf-character-switch__glyph:before { content:""; position:absolute; left:50%; top:0; bottom:0; width:1px; background:#8de8ff; }
    .sf-character-switch__glyph:after { content:""; position:absolute; left:0; right:0; top:50%; height:1px; background:rgba(141,232,255,.38); }
    .sf-character-switch__label { letter-spacing:.12em; text-shadow:0 0 8px #35b9ef; }
    .sf-character-switch__panel { position:absolute; top:64px; right:0; width:min(230px,calc(100vw - 32px)); padding:12px; border:1px solid rgba(113,220,255,.58); border-radius:16px; background:rgba(3,15,29,.96); box-shadow:0 10px 32px rgba(0,0,0,.45),0 0 18px rgba(55,190,255,.16); display:grid; gap:9px; }
    .sf-character-switch__panel[hidden], .sf-character-switch__dialog[hidden] { display:none; }
    .sf-character-switch__heading { margin:0 0 2px; color:#9beaff; font-size:11px; letter-spacing:.12em; }
    .sf-character-switch__choice { min-height:42px; border:1px solid rgba(113,220,255,.35); border-radius:10px; background:rgba(19,54,76,.7); text-align:left; padding:9px 12px; }
    .sf-character-switch__choice[aria-current="true"] { border-color:#7ce6ff; background:rgba(29,105,132,.45); }
    .sf-character-switch__dialog { position:fixed; inset:0; z-index:100; display:grid; place-items:center; padding:24px; background:rgba(0,7,15,.72); }
    .sf-character-switch__dialog-card { width:min(280px,100%); padding:20px; border:1px solid rgba(113,220,255,.65); border-radius:20px; background:rgba(4,19,34,.98); text-align:center; box-shadow:0 0 28px rgba(55,190,255,.2); }
    .sf-character-switch__dialog-title { margin:0 0 8px; color:#a8edff; font-size:13px; letter-spacing:.1em; }
    .sf-character-switch__dialog-copy { margin:0 0 18px; color:#d4e9f1; font-size:13px; }
    .sf-character-switch__actions { display:flex; justify-content:center; gap:14px; }
    .sf-character-switch__action { width:68px; height:68px; border:1px solid #70dfff; border-radius:50%; background:rgba(15,65,88,.72); display:grid; place-items:center; gap:2px; }
    .sf-character-switch__action--cancel { border-color:rgba(190,208,220,.55); background:rgba(48,59,70,.7); }
    .sf-character-switch button:focus-visible { outline:2px solid #fff; outline-offset:3px; }
    @media (max-width:600px) { .sf-character-switch { top:max(84px,env(safe-area-inset-top)); } }
  `;
  documentRef.head.append(style);
}

export function createCharacterSwitchControl({
  manager,
  root,
  documentRef = globalThis.document,
  onUnavailable = () => {}
} = {}) {
  if (!manager || typeof manager.list !== 'function' || typeof manager.select !== 'function' ||
      !root || !documentRef?.createElement) {
    throw new TypeError('O seletor de personagens precisa do gerenciador, da gameplay e do documento.');
  }

  ensureStyles(documentRef);
  const host = documentRef.createElement('section');
  host.className = 'sf-character-switch';
  host.setAttribute('aria-label', 'Troca de personagem');

  const trigger = documentRef.createElement('button');
  trigger.type = 'button';
  trigger.className = 'sf-character-switch__trigger';
  trigger.setAttribute('aria-label', 'Selecionar personagem');
  trigger.setAttribute('aria-expanded', 'false');
  const glyph = documentRef.createElement('span');
  glyph.className = 'sf-character-switch__glyph';
  glyph.setAttribute('aria-hidden', 'true');
  trigger.append(glyph);

  const label = documentRef.createElement('span');
  label.className = 'sf-character-switch__label';
  label.textContent = 'PERSONAGEM';

  const panel = documentRef.createElement('div');
  panel.className = 'sf-character-switch__panel';
  panel.hidden = true;
  panel.setAttribute('role', 'group');
  panel.setAttribute('aria-label', 'Escolha um personagem');

  const heading = documentRef.createElement('p');
  heading.className = 'sf-character-switch__heading';
  heading.textContent = 'SELECIONE';
  panel.append(heading);

  const dialog = documentRef.createElement('div');
  dialog.className = 'sf-character-switch__dialog';
  dialog.hidden = true;
  dialog.setAttribute('role', 'presentation');
  const card = documentRef.createElement('div');
  card.className = 'sf-character-switch__dialog-card';
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  card.setAttribute('aria-labelledby', 'sf-character-switch-dialog-title');
  const dialogTitle = documentRef.createElement('h2');
  dialogTitle.className = 'sf-character-switch__dialog-title';
  dialogTitle.id = 'sf-character-switch-dialog-title';
  const dialogCopy = documentRef.createElement('p');
  dialogCopy.className = 'sf-character-switch__dialog-copy';
  const actions = documentRef.createElement('div');
  actions.className = 'sf-character-switch__actions';
  const confirm = documentRef.createElement('button');
  confirm.type = 'button';
  confirm.className = 'sf-character-switch__action';
  confirm.innerHTML = '<span aria-hidden="true">✓</span><span>CONFIRMAR</span>';
  const cancel = documentRef.createElement('button');
  cancel.type = 'button';
  cancel.className = 'sf-character-switch__action sf-character-switch__action--cancel';
  cancel.innerHTML = '<span aria-hidden="true">×</span><span>CANCELAR</span>';
  actions.append(confirm, cancel);
  card.append(dialogTitle, dialogCopy, actions);
  dialog.append(card);

  host.append(trigger, label, panel);
  root.append(host);
  documentRef.body.append(dialog);

  let pendingProfileId = null;
  let disposed = false;

  function activeId() {
    return manager.getActiveId?.() || manager.getActive?.()?.id || '';
  }

  function closePicker() {
    panel.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
  }

  function closeDialog() {
    dialog.hidden = true;
    pendingProfileId = null;
  }

  function renderChoices() {
    panel.querySelectorAll('[data-profile-id]').forEach(node => node.remove());
    const profiles = manager.list().filter(profile => CHARACTER_LABELS[profile.id]);
    for (const profile of profiles) {
      const choice = documentRef.createElement('button');
      choice.type = 'button';
      choice.className = 'sf-character-switch__choice';
      choice.dataset.profileId = profile.id;
      choice.textContent = CHARACTER_LABELS[profile.id];
      choice.setAttribute('aria-current', String(profile.id === activeId()));
      choice.disabled = profile.id === activeId();
      choice.addEventListener('click', () => requestSelection(profile.id));
      panel.append(choice);
    }
    if (profiles.length < 2) onUnavailable('Os dois personagens ainda não estão disponíveis.');
  }

  function requestSelection(profileId) {
    if (disposed || !CHARACTER_LABELS[profileId]) return false;
    if (profileId === activeId()) {
      closePicker();
      return false;
    }
    const profile = manager.get?.(profileId) || manager.list().find(item => item.id === profileId);
    if (!profile) {
      onUnavailable('Não foi possível localizar esse personagem.');
      return false;
    }
    pendingProfileId = profileId;
    dialogTitle.textContent = 'CONFIRMAR TROCA';
    dialogCopy.textContent = 'Assumir o controle de ' + CHARACTER_LABELS[profileId] + '?';
    dialog.hidden = false;
    closePicker();
    return true;
  }

  function commitSelection() {
    const profileId = pendingProfileId;
    if (!profileId) return false;
    const result = manager.select(profileId);
    if (!result?.accepted) {
      closeDialog();
      onUnavailable('A troca não foi concluída. O personagem atual foi mantido.');
      renderChoices();
      return false;
    }
    closeDialog();
    renderChoices();
    return true;
  }

  function onKeyDown(event) {
    if (event.key === 'Escape') {
      closeDialog();
      closePicker();
    }
  }

  trigger.addEventListener('click', () => {
    if (dialog.hidden === false) return;
    renderChoices();
    panel.hidden = !panel.hidden;
    trigger.setAttribute('aria-expanded', String(!panel.hidden));
  });
  confirm.addEventListener('click', commitSelection);
  cancel.addEventListener('click', closeDialog);
  dialog.addEventListener('click', event => {
    if (event.target === dialog) closeDialog();
  });
  documentRef.addEventListener('keydown', onKeyDown);

  renderChoices();

  return Object.freeze({
    requestSelection,
    close() { closePicker(); closeDialog(); },
    dispose() {
      if (disposed) return;
      disposed = true;
      documentRef.removeEventListener('keydown', onKeyDown);
      host.remove();
      dialog.remove();
    }
  });
}

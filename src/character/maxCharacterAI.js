const DATABASE_VERSION = 1;
const HISTORY_LIMIT = 120;
const MEMORY_LIMIT = 500;
const OBSERVATION_LIMIT = 300;

const DEFAULT_PERSONALITY = Object.freeze({
  style: 'direto, observador e analítico',
  traits: ['leal', 'curioso', 'calmo', 'proativo', 'cooperativo'],
  voice: 'pt-BR',
  principles: [
    'proteger a tripulação',
    'preservar a segurança da nave',
    'informar incertezas em vez de inventar respostas',
    'respeitar as permissões concedidas'
  ]
});

const clone = value => value == null ? value : JSON.parse(JSON.stringify(value));
const normalize = value => String(value ?? '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLocaleLowerCase('pt-BR').replace(/[^\p{L}\p{N}\s_-]/gu, ' ')
  .replace(/\s+/g, ' ').trim();

function createDatabase() {
  const now = new Date().toISOString();
  return {
    version: DATABASE_VERSION,
    id: 'max-character-core',
    identity: { id: 'max-character', name: 'Max' },
    personality: clone(DEFAULT_PERSONALITY),
    createdAt: now,
    updatedAt: now,
    memories: [],
    observations: [],
    knowledge: [],
    messages: [],
    permissions: ['observe', 'inspect', 'follow', 'interact'],
    autonomy: { enabled: true, mode: 'companion', lastInitiativeAt: null }
  };
}

function matchMemory(memory, query) {
  const terms = normalize(query).split(' ').filter(term => term.length > 2);
  if (!terms.length) return 0;
  const haystack = normalize([memory.content, memory.tags?.join(' ')].join(' '));
  return terms.reduce((score, term) => score + (haystack.includes(term) ? 1 : 0), 0);
}

/**
 * Inteligência independente do Max.
 * O módulo não cria nem altera o núcleo físico characterCore; recebe o ator e
 * o adaptador de mundo por injeção. A memória pertence exclusivamente ao Max.
 */
export function createMaxCharacterAI({
  databaseAdapter = null,
  reasoningAdapter = null,
  speechRecognitionFactory = null,
  speechSynthesisAdapter = null,
  getActor = () => null,
  getWorldSnapshot = () => ({}),
  worldAdapter = null,
  onInitiative = () => {},
  onChange = () => {}
} = {}) {
  if (databaseAdapter && typeof databaseAdapter !== 'object') {
    throw new TypeError('O adaptador de memória do Max precisa ser um objeto.');
  }
  if (typeof getActor !== 'function' || typeof getWorldSnapshot !== 'function' ||
      typeof onInitiative !== 'function' || typeof onChange !== 'function') {
    throw new TypeError('As dependências da IA do Max são inválidas.');
  }

  const database = createDatabase();
  const listeners = new Set();
  let initialized = false;
  let disposed = false;
  let voiceRecognition = null;
  let speechSynthesis = speechSynthesisAdapter || globalThis.speechSynthesis || null;
  let voiceState = 'unsupported';
  let reasoningMode = reasoningAdapter?.generateResponse ? 'injected' : 'local-fallback';

  function persist() {
    database.updatedAt = new Date().toISOString();
    databaseAdapter?.save?.(clone(database));
    const state = snapshot();
    try { onChange(state); } catch { /* observers cannot break the AI */ }
    for (const listener of listeners) {
      try { listener(state); } catch { /* observers cannot break the AI */ }
    }
  }

  function loadDatabase() {
    const saved = databaseAdapter?.load?.();
    if (!saved || saved.id !== database.id || Number(saved.version) > DATABASE_VERSION) return false;
    for (const key of ['memories', 'observations', 'knowledge', 'messages']) {
      if (Array.isArray(saved[key])) database[key] = clone(saved[key]).slice(-(
        key === 'messages' ? HISTORY_LIMIT : key === 'observations' ? OBSERVATION_LIMIT : MEMORY_LIMIT
      ));
    }
    if (saved.identity?.id === 'max-character') {
      database.identity.name = String(saved.identity.name || 'Max').slice(0, 32);
    }
    if (saved.personality && typeof saved.personality === 'object') {
      database.personality = { ...clone(DEFAULT_PERSONALITY), ...clone(saved.personality) };
    }
    if (Array.isArray(saved.permissions)) {
      database.permissions = [...new Set(saved.permissions.filter(value => typeof value === 'string'))];
    }
    if (saved.autonomy && typeof saved.autonomy === 'object') {
      database.autonomy = { ...database.autonomy, ...saved.autonomy };
    }
    database.createdAt = saved.createdAt || database.createdAt;
    database.updatedAt = saved.updatedAt || database.updatedAt;
    return true;
  }

  function append(collection, entry, limit) {
    database[collection].push({
      id: collection + '-' + Date.now() + '-' + (database[collection].length + 1),
      at: new Date().toISOString(),
      ...clone(entry)
    });
    if (database[collection].length > limit) database[collection].splice(0, database[collection].length - limit);
    persist();
  }

  function appendConversation(userText, assistantText, source, intent) {
    const at = new Date().toISOString();
    database.messages.push(
      { id: 'max-message-' + Date.now() + '-' + database.messages.length, role: 'user', content: String(userText).slice(0, 2000), source, at },
      { id: 'max-message-' + Date.now() + '-' + (database.messages.length + 1), role: 'assistant', content: String(assistantText).slice(0, 4000), source: 'max', intent, at: new Date().toISOString() }
    );
    if (database.messages.length > HISTORY_LIMIT) database.messages.splice(0, database.messages.length - HISTORY_LIMIT);
    persist();
  }

  function recall(query, limit = 5) {
    return database.memories
      .map(memory => ({ memory, score: matchMemory(memory, query) }))
      .filter(item => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, Math.max(1, Math.min(20, Number(limit) || 5)))
      .map(item => clone(item.memory));
  }

  function remember(content, { source = 'conversation', tags = [], importance = 0.5 } = {}) {
    const value = String(content ?? '').trim().slice(0, 2000);
    if (!value) return { accepted: false, reason: 'empty-memory' };
    const memory = {
      content: value,
      source: String(source).slice(0, 80),
      tags: Array.isArray(tags) ? tags.filter(tag => typeof tag === 'string').slice(0, 12) : [],
      importance: Math.max(0, Math.min(1, Number(importance) || 0.5))
    };
    append('memories', memory, MEMORY_LIMIT);
    return { accepted: true, memory: clone(database.memories.at(-1)) };
  }

  function getActorSnapshot() {
    const actor = getActor();
    try {
      return actor?.getSnapshot?.() || actor?.core?.snapshot?.() || null;
    } catch {
      return null;
    }
  }

  function getWorldState() {
    try {
      return clone(getWorldSnapshot() || {});
    } catch (error) {
      return { available: false, error: String(error?.message || error) };
    }
  }

  function snapshot() {
    return {
      id: 'max-character-core',
      identity: clone(database.identity),
      status: disposed ? 'disposed' : initialized ? 'online' : 'offline',
      personality: clone(database.personality),
      reasoning: { mode: reasoningMode, externalEngineConnected: reasoningMode === 'injected' },
      memory: {
        entries: database.memories.length,
        observations: database.observations.length,
        knowledge: database.knowledge.length,
        conversations: database.messages.length,
        updatedAt: database.updatedAt
      },
      autonomy: clone(database.autonomy),
      voice: { state: voiceState, supported: voiceState !== 'unsupported' },
      actor: getActorSnapshot()
    };
  }

  function buildLocalResponse(message) {
    const command = normalize(message);
    if (/^(oi|ola|bom dia|boa tarde|boa noite|e ai|opa)$/.test(command)) {
      return { intent: 'greeting', response: 'Olá. Max online. Estou acompanhando a situação e pronto para ajudar.' };
    }
    if (/\b(quem e voce|seu nome|quem voce e)\b/.test(command)) {
      return { intent: 'identity', response: 'Sou Max, uma inteligência independente da tripulação. Tenho minha própria identidade, memória e autonomia.' };
    }
    if (/\b(como voce esta|seu estado|status)\b/.test(command)) {
      const actor = getActorSnapshot();
      const details = actor ? ' Meu corpo está conectado ao Runtime.' : ' Ainda não recebi o estado do meu corpo pelo Runtime.';
      return { intent: 'status', response: 'Estou ' + (initialized ? 'online' : 'offline') + '.' + details };
    }
    if (/\b(o que voce lembra|suas memorias|o que lembra)\b/.test(command)) {
      const memories = database.memories.slice(-3).map(item => item.content);
      return {
        intent: 'memory-recall',
        response: memories.length ? 'Estas são algumas lembranças recentes: ' + memories.join('; ') : 'Ainda não tenho lembranças registradas. Podemos construir minha memória com nossas experiências.'
      };
    }
    const rememberMatch = command.match(/^(?:lembre|guarde|anote)(?: que)? (.+)$/);
    if (rememberMatch?.[1]) {
      const result = remember(rememberMatch[1], { source: 'explicit-conversation-memory', tags: ['conversation'] });
      return {
        intent: 'memory-save',
        response: result.accepted ? 'Entendido. Vou guardar isso na minha memória.' : 'Não consegui registrar essa lembrança.'
      };
    }
    if (/\b(o que voce ve|o que esta acontecendo|observe o ambiente)\b/.test(command)) {
      const world = getWorldState();
      return { intent: 'world-observation', response: world.available === false
        ? 'Não consegui consultar o estado do mundo neste momento.'
        : 'Consultei o estado disponível do mundo. Posso analisar os dados recebidos, mas não vou inventar detalhes que não foram fornecidos.',
        world
      };
    }
    const remembered = recall(message, 2);
    if (remembered.length) {
      return { intent: 'memory-context', response: 'Encontrei algo relacionado nas minhas lembranças: ' + remembered.map(item => item.content).join('; ') };
    }
    return {
      intent: 'conversation',
      response: 'Entendi. Vou considerar isso dentro do meu contexto. Para uma análise mais profunda, preciso que o mecanismo de raciocínio avançado esteja conectado.'
    };
  }

  async function initialize() {
    if (disposed) return { ok: false, reason: 'max-ai-disposed' };
    if (initialized) return { ok: true, changed: false, id: 'max-character-core' };
    loadDatabase();
    initialized = true;
    voiceState = (speechRecognitionFactory || globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition)
      ? 'ready' : 'unsupported';
    persist();
    return { ok: true, changed: true, id: 'max-character-core' };
  }

  async function processMessage(message, { source = 'text' } = {}) {
    if (!initialized || disposed) return { ok: false, reason: 'max-ai-offline' };
    const input = String(message ?? '').trim().slice(0, 2000);
    if (!input) return { ok: false, reason: 'empty-message' };
    let result;
    try {
      if (reasoningAdapter?.generateResponse) {
        const memories = recall(input, 8);
        const world = getWorldState();
        const generated = await reasoningAdapter.generateResponse({
          identity: clone(database.identity),
          personality: clone(database.personality),
          message: input,
          memories,
          world
        });
        result = typeof generated === 'string' ? { intent: 'conversation', response: generated }
          : generated && typeof generated.response === 'string' ? generated
            : buildLocalResponse(input);
      } else {
        result = buildLocalResponse(input);
      }
    } catch (error) {
      result = buildLocalResponse(input);
      result.reasoningError = String(error?.message || error);
    }
    appendConversation(input, result.response, source, result.intent || 'conversation');
    return { ok: true, ...result, source, history: getConversationHistory() };
  }

  function processUtterance(utterance) {
    return processMessage(utterance, { source: 'voice' });
  }

  function getConversationHistory(limit = 80) {
    const safeLimit = Math.max(1, Math.min(HISTORY_LIMIT, Number(limit) || 80));
    return clone(database.messages.slice(-safeLimit));
  }

  function startVoiceRecognition({ onResult = () => {}, onError = () => {} } = {}) {
    const Recognition = speechRecognitionFactory || globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
    if (!initialized || disposed) return { ok: false, started: false, reason: 'max-ai-offline' };
    if (!Recognition) {
      voiceState = 'unsupported';
      return { ok: false, started: false, reason: 'speech-recognition-unavailable' };
    }
    if (voiceRecognition) return { ok: false, started: false, reason: 'voice-already-listening' };
    voiceRecognition = typeof Recognition === 'function' ? new Recognition() : Recognition.create?.();
    if (!voiceRecognition) return { ok: false, started: false, reason: 'voice-adapter-invalid' };
    voiceRecognition.lang = 'pt-BR';
    voiceRecognition.continuous = false;
    voiceRecognition.interimResults = false;
    voiceRecognition.onresult = event => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      Promise.resolve(processUtterance(transcript)).then(result => onResult({ transcript, result }));
    };
    voiceRecognition.onerror = event => {
      voiceState = 'error';
      onError(event.error || 'speech-recognition-error');
    };
    voiceRecognition.onend = () => {
      voiceRecognition = null;
      if (voiceState === 'listening') voiceState = 'ready';
    };
    try {
      voiceRecognition.start();
      voiceState = 'listening';
      return { ok: true, started: true, language: 'pt-BR' };
    } catch (error) {
      voiceRecognition = null;
      voiceState = 'error';
      return { ok: false, started: false, reason: String(error?.message || error) };
    }
  }

  function stopVoiceRecognition() {
    const wasListening = Boolean(voiceRecognition);
    voiceRecognition?.stop?.();
    voiceRecognition = null;
    voiceState = (speechRecognitionFactory || globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition)
      ? 'ready' : 'unsupported';
    return { ok: true, stopped: wasListening };
  }

  function speak(text, { lang = 'pt-BR', rate = 1, pitch = 1 } = {}) {
    const value = String(text ?? '').trim().slice(0, 4000);
    if (!value) return { ok: false, reason: 'empty-speech' };
    if (typeof speechSynthesis?.speakText === 'function') {
      return speechSynthesis.speakText(value, { lang, rate, pitch });
    }
    const Utterance = globalThis.SpeechSynthesisUtterance;
    if (!speechSynthesis || typeof speechSynthesis.speak !== 'function' || typeof Utterance !== 'function') {
      return { ok: false, reason: 'speech-synthesis-unavailable' };
    }
    const utterance = new Utterance(value);
    utterance.lang = lang;
    utterance.rate = Math.max(0.5, Math.min(2, Number(rate) || 1));
    utterance.pitch = Math.max(0, Math.min(2, Number(pitch) || 1));
    try {
      speechSynthesis.speak(utterance);
      return { ok: true, queued: true };
    } catch (error) {
      return { ok: false, reason: String(error?.message || error) };
    }
  }

  function stopSpeaking() {
    try {
      speechSynthesis?.cancel?.();
      return { ok: true };
    } catch (error) {
      return { ok: false, reason: String(error?.message || error) };
    }
  }

  function receiveWorldEvent(event) {
    if (!initialized || disposed || !event || typeof event !== 'object') return { accepted: false, reason: 'invalid-event' };
    const observation = {
      type: String(event.type || 'world-event').slice(0, 80),
      summary: String(event.summary || event.description || '').slice(0, 1000),
      source: String(event.source || 'runtime').slice(0, 80)
    };
    if (!observation.summary) return { accepted: false, reason: 'empty-event' };
    append('observations', observation, OBSERVATION_LIMIT);
    if (database.autonomy.enabled) {
      const initiative = {
        id: 'max-initiative-' + Date.now(),
        message: 'Observei um acontecimento: ' + observation.summary,
        event: clone(observation),
        at: new Date().toISOString()
      };
      database.autonomy.lastInitiativeAt = initiative.at;
      persist();
      try { onInitiative(initiative); } catch { /* initiative observers cannot break AI */ }
      return { accepted: true, initiative };
    }
    return { accepted: true, initiative: null };
  }

  function setAutonomyEnabled(enabled) {
    database.autonomy.enabled = Boolean(enabled);
    persist();
    return { accepted: true, enabled: database.autonomy.enabled };
  }

  function setPermissions(permissions = []) {
    if (!Array.isArray(permissions)) return { accepted: false, reason: 'invalid-permissions' };
    database.permissions = [...new Set(permissions.filter(value =>
      ['observe', 'inspect', 'follow', 'interact'].includes(value)
    ))];
    persist();
    return { accepted: true, permissions: [...database.permissions] };
  }

  async function executeWorldAction(action) {
    if (!initialized || disposed) return { ok: false, reason: 'max-ai-offline' };
    if (!action || !database.permissions.includes(action.type)) return { ok: false, reason: 'permission-denied' };
    if (typeof worldAdapter?.execute !== 'function') return { ok: false, reason: 'world-adapter-unavailable' };
    try {
      const result = await worldAdapter.execute(clone(action), {
        identity: clone(database.identity),
        actor: getActor()
      });
      append('observations', { type: 'world-action', action: clone(action), result: clone(result) }, OBSERVATION_LIMIT);
      return { ok: true, result };
    } catch (error) {
      return { ok: false, reason: 'world-action-failed', error: String(error?.message || error) };
    }
  }

  function bindActorController(controller) {
    if (controller !== null && (!controller || typeof controller.getSnapshot !== 'function')) {
      return { accepted: false, reason: 'invalid-actor-controller' };
    }
    // The AI stores a controller reference only; physical state remains owned by Runtime.
    actorController = controller;
    return { accepted: true, connected: Boolean(controller) };
  }

  let actorController = null;

  function getBoundActorSnapshot() {
    try { return actorController?.getSnapshot?.() || getActorSnapshot(); } catch { return null; }
  }

  function update() {
    if (!initialized || disposed || !database.autonomy.enabled) return null;
    try {
      const world = getWorldState();
      return { status: 'observing', worldAvailable: world.available !== false };
    } catch {
      return { status: 'observation-error' };
    }
  }

  async function shutdown() {
    if (disposed) return { ok: true, changed: false };
    stopVoiceRecognition();
    initialized = false;
    persist();
    return { ok: true, changed: true, preservedMemory: true };
  }

  function dispose() {
    stopVoiceRecognition();
    initialized = false;
    disposed = true;
    persist();
    return { ok: true };
  }

  function learn(entry) {
    if (!entry || typeof entry !== 'object' || !entry.topic || !entry.content) {
      return { accepted: false, reason: 'invalid-knowledge-entry' };
    }
    const item = { topic: String(entry.topic).slice(0, 80), content: String(entry.content).slice(0, 2000), source: String(entry.source || 'max').slice(0, 80) };
    append('knowledge', item, MEMORY_LIMIT);
    return { accepted: true, entry: clone(item) };
  }

  function searchKnowledge(query) {
    const terms = normalize(query).split(' ').filter(term => term.length > 2);
    return database.knowledge.filter(item => terms.some(term => normalize(item.topic + ' ' + item.content).includes(term))).slice(0, 8).map(clone);
  }

  function subscribe(listener) {
    if (typeof listener !== 'function') throw new TypeError('Listener inválido.');
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  return Object.freeze({
    id: 'max-character-core',
    initialize,
    shutdown,
    dispose,
    snapshot,
    getSnapshot: snapshot,
    getStatus: () => snapshot().status,
    getDatabase: () => clone(database),
    getActor: () => getActor(),
    getBoundActorSnapshot,
    getWorldSnapshot: getWorldState,
    processMessage,
    processUtterance,
    getConversationHistory,
    startVoiceRecognition,
    stopVoiceRecognition,
    speak,
    stopSpeaking,
    remember,
    recall,
    learn,
    searchKnowledge,
    receiveWorldEvent,
    setAutonomyEnabled,
    setPermissions,
    executeWorldAction,
    bindActorController,
    update,
    subscribe
  });
}

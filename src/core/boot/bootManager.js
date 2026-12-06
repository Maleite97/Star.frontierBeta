const TERMINAL_STATES = new Set(['ready', 'failed', 'cancelled']);

function normalizeWeight(value) {
  if (!Number.isFinite(value) || value <= 0) {
    throw new TypeError('O peso da etapa precisa ser um número positivo.');
  }
  return value;
}

/**
 * Runs real startup work in weighted stages. Progress advances only after a
 * stage resolves; no timers or synthetic percentage increments are used.
 */
export function createBootManager({ onChange = () => {} } = {}) {
  if (typeof onChange !== 'function') {
    throw new TypeError('onChange precisa ser uma função.');
  }

  const stages = [];
  const results = Object.create(null);
  let status = 'created';
  let currentStage = null;
  let completedWeight = 0;
  let totalWeight = 0;
  let lastError = null;

  function snapshot() {
    return Object.freeze({
      status,
      currentStage,
      progress: totalWeight > 0 ? Math.round((completedWeight / totalWeight) * 100) : 0,
      completedWeight,
      totalWeight,
      error: lastError
    });
  }

  function publish() {
    try { onChange(snapshot()); } catch { /* UI observers cannot break boot. */ }
  }

  return Object.freeze({
    getSnapshot: snapshot,
    registerStage(name, { run, weight = 1, required = true } = {}) {
      if (status !== 'created') throw new Error('Etapas só podem ser registradas antes do boot.');
      if (typeof name !== 'string' || !name.trim()) throw new TypeError('A etapa precisa de um nome.');
      if (stages.some(stage => stage.name === name)) throw new Error('Etapa duplicada: ' + name);
      if (typeof run !== 'function') throw new TypeError('A etapa precisa fornecer run(context).');
      const normalizedWeight = normalizeWeight(weight);
      stages.push({ name, run, weight: normalizedWeight, required: required !== false });
      totalWeight += normalizedWeight;
      return this;
    },
    async run(context = {}) {
      if (status !== 'created') throw new Error('O boot já foi iniciado.');
      if (stages.length === 0) throw new Error('Nenhuma etapa de boot foi registrada.');
      status = 'running';
      publish();

      for (const stage of stages) {
        currentStage = stage.name;
        publish();
        try {
          results[stage.name] = await stage.run(context);
        } catch (error) {
          if (stage.required) {
            lastError = error instanceof Error ? error : new Error(String(error));
            status = 'failed';
            publish();
            throw lastError;
          }
          results[stage.name] = { skipped: true, error };
        }
        completedWeight += stage.weight;
        publish();
      }

      currentStage = null;
      status = 'ready';
      publish();
      return Object.freeze({ ...results });
    },
    getResult(name) {
      return results[name];
    }
  });
}

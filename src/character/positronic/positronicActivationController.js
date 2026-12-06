const DEFAULT_BRANCHES = Object.freeze([
  { id: 'reasoning', required: true },
  { id: 'perception', required: true },
  { id: 'communication', required: true },
  { id: 'mobility', required: true },
  { id: 'navigation', required: false },
  { id: 'engineering', required: false },
  { id: 'memory', required: true },
  { id: 'security', required: true }
]);

const OK = value => value === true || value?.ok === true || value?.available === true;
const clone = value => value == null ? value : JSON.parse(JSON.stringify(value));

function safeCall(callback, fallback = { ok: true }) {
  try {
    const result = callback?.();
    return result === undefined ? fallback : result;
  } catch (error) {
    return { ok: false, reason: String(error?.message || error) };
  }
}

/**
 * Sequenciador do núcleo positrônico da Alexia.
 * Representa inicialização operacional e verificável de software;
 * não declara consciência biológica ou literal.
 */
export function createPositronicActivationController({
  getEnergyStatus = () => ({ available: true }),
  restoreConsciousness = () => ({ ok: true }),
  saveConsciousness = () => ({ ok: true }),
  checkCoreIntegrity = () => ({ ok: true }),
  checkMemoryIntegrity = () => ({ ok: true }),
  branches = DEFAULT_BRANCHES,
  branchAdapters = {},
  onStateChange = () => {}
} = {}) {
  const branchDefinitions = branches.map(branch => ({
    id: String(branch.id),
    required: branch.required !== false
  }));
  const branchStates = new Map(branchDefinitions.map(({ id }) => [id, 'offline']));
  let state = 'offline';
  let lastReport = null;
  let consciousnessRestored = false;

  function publish(nextState, detail = null) {
    state = nextState;
    try { onStateChange(snapshot(), detail); } catch { /* UI listeners cannot break core startup. */ }
  }

  function check(name, callback) {
    const result = safeCall(callback);
    return {
      id: name,
      status: OK(result) ? 'online' : 'fault',
      ok: OK(result),
      reason: result?.reason || null
    };
  }

  function runDiagnostics({ energyCheck = null } = {}) {
    const checks = [
      energyCheck || check('energy', getEnergyStatus),
      check('core-integrity', checkCoreIntegrity),
      check('memory-integrity', checkMemoryIntegrity)
    ];
    for (const branch of branchDefinitions) {
      const adapter = branchAdapters[branch.id] || {};
      const result = check(`branch:${branch.id}`, adapter.diagnose || (() => ({
        ok: typeof adapter.activate === 'function',
        reason: 'branch-adapter-not-registered'
      })));
      checks.push(result);
      if (!result.ok && branchStates.get(branch.id) === 'online') {
        branchStates.set(branch.id, 'degraded');
      }
    }
    const report = {
      state,
      checkedAt: new Date().toISOString(),
      checks,
      findings: checks.filter(item => !item.ok)
    };
    lastReport = report;
    return clone(report);
  }

  function shutdownActiveBranches() {
    for (const branch of [...branchDefinitions].reverse()) {
      if (branchStates.get(branch.id) !== 'online') continue;
      safeCall(branchAdapters[branch.id]?.shutdown);
      branchStates.set(branch.id, 'offline');
    }
  }

  function powerOn() {
    if (state === 'online' || state === 'degraded') {
      return { ok: true, alreadyOnline: true, snapshot: snapshot() };
    }
    if (state !== 'offline' && state !== 'fault') {
      return { ok: false, reason: 'activation-in-progress', snapshot: snapshot() };
    }

    publish('powering');
    const energy = check('energy', getEnergyStatus);
    if (!energy.ok) {
      lastReport = { state: 'fault', checks: [energy], findings: [energy] };
      publish('fault', lastReport);
      return { ok: false, reason: 'insufficient-positronic-energy', report: snapshot().diagnostics };
    }

    publish('consciousness');
    const restored = safeCall(restoreConsciousness);
    if (!OK(restored)) {
      lastReport = {
        state: 'fault',
        checks: [{ id: 'consciousness', status: 'fault', ok: false, reason: restored?.reason || 'restore-failed' }],
        findings: []
      };
      publish('fault', lastReport);
      return { ok: false, reason: 'consciousness-restore-failed', report: snapshot().diagnostics };
    }
    consciousnessRestored = true;

    publish('diagnosing');
    const report = runDiagnostics({ energyCheck: energy });
    const criticalFailures = report.findings.filter(item => {
      if (item.id === 'energy' || item.id === 'core-integrity' || item.id === 'memory-integrity') return true;
      const id = item.id.replace('branch:', '');
      return branchDefinitions.find(branch => branch.id === id)?.required !== false;
    });
    if (criticalFailures.length) {
      lastReport = report;
      shutdownActiveBranches();
      publish('fault', report);
      return { ok: false, reason: 'critical-positronic-diagnostic-failure', report };
    }

    publish('activating-branches');
    const activationFailures = [];
    for (const branch of branchDefinitions) {
      const adapter = branchAdapters[branch.id] || {};
      const diagnostic = report.checks.find(item => item.id === `branch:${branch.id}`);
      if (diagnostic && !diagnostic.ok) {
        branchStates.set(branch.id, 'fault');
        continue;
      }
      const result = safeCall(adapter.activate);
      if (OK(result)) {
        branchStates.set(branch.id, 'online');
      } else {
        branchStates.set(branch.id, 'fault');
        activationFailures.push({
          id: `branch:${branch.id}`,
          status: 'fault',
          ok: false,
          reason: result?.reason || 'activation-failed',
          required: branch.required
        });
        if (branch.required) {
          shutdownActiveBranches();
          lastReport = { ...report, state: 'fault', findings: [...report.findings, ...activationFailures] };
          publish('fault', lastReport);
          return { ok: false, reason: 'required-branch-activation-failed', report: snapshot().diagnostics };
        }
      }
    }

    const degraded = activationFailures.length > 0 || report.findings.length > 0;
    lastReport = {
      ...report,
      state: degraded ? 'degraded' : 'online',
      findings: [...report.findings, ...activationFailures]
    };
    publish(degraded ? 'degraded' : 'online', lastReport);
    return { ok: true, state, report: snapshot().diagnostics };
  }

  function powerOff() {
    if (state === 'offline') return { ok: true, alreadyOffline: true, snapshot: snapshot() };
    publish('shutting-down');
    shutdownActiveBranches();
    const saved = consciousnessRestored ? safeCall(saveConsciousness) : { ok: true };
    consciousnessRestored = false;
    if (!OK(saved)) {
      lastReport = {
        state: 'fault',
        findings: [{ id: 'consciousness-save', status: 'fault', reason: saved?.reason || 'save-failed' }]
      };
      publish('fault', lastReport);
      return { ok: false, reason: 'consciousness-save-failed', snapshot: snapshot() };
    }
    publish('offline');
    return { ok: true, snapshot: snapshot() };
  }

  function snapshot() {
    return {
      state,
      powered: !['offline', 'fault'].includes(state),
      consciousness: consciousnessRestored ? 'restored' : 'not-restored',
      branches: Object.fromEntries(branchStates),
      diagnostics: lastReport ? clone(lastReport) : null
    };
  }

  return Object.freeze({
    powerOn,
    powerOff,
    runDiagnostics,
    snapshot,
    isOnline: () => state === 'online' || state === 'degraded'
  });
}

export { DEFAULT_BRANCHES as ALEXIA_POSITRONIC_BRANCHES };

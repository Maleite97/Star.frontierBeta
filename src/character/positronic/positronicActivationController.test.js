import test from 'node:test';
import assert from 'node:assert/strict';
import { createPositronicActivationController } from './positronicActivationController.js';

test('inicializa energia, consciência, diagnóstico e ramificações nesta ordem', () => {
  const events = [];
  const branches = [
    { id: 'reasoning' },
    { id: 'communication' },
    { id: 'mobility' }
  ];
  const controller = createPositronicActivationController({
    getEnergyStatus: () => { events.push('energy'); return { available: true }; },
    restoreConsciousness: () => { events.push('consciousness'); return { ok: true }; },
    checkCoreIntegrity: () => { events.push('core-diagnostic'); return { ok: true }; },
    checkMemoryIntegrity: () => { events.push('memory-diagnostic'); return { ok: true }; },
    branches,
    branchAdapters: Object.fromEntries(branches.map(({ id }) => [id, {
      diagnose: () => { events.push(`diagnose:${id}`); return { ok: true }; },
      activate: () => { events.push(`activate:${id}`); return { ok: true }; }
    }]))
  });

  const result = controller.powerOn();
  assert.equal(result.ok, true);
  assert.equal(result.state, 'online');
  assert.deepEqual(events, [
    'energy', 'consciousness', 'core-diagnostic', 'memory-diagnostic',
    'diagnose:reasoning', 'diagnose:communication', 'diagnose:mobility',
    'activate:reasoning', 'activate:communication', 'activate:mobility'
  ]);
  assert.equal(controller.isOnline(), true);
  assert.equal(controller.snapshot().consciousness, 'restored');
});

test('impede inicialização quando não há energia positrônica', () => {
  let restored = false;
  const controller = createPositronicActivationController({
    getEnergyStatus: () => ({ available: false, reason: 'bus-offline' }),
    restoreConsciousness: () => { restored = true; return { ok: true }; }
  });

  const result = controller.powerOn();
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'insufficient-positronic-energy');
  assert.equal(restored, false);
  assert.equal(controller.snapshot().state, 'fault');
});

test('falha crítica no núcleo impede ativar as ramificações', () => {
  let activated = false;
  const controller = createPositronicActivationController({
    checkCoreIntegrity: () => ({ ok: false, reason: 'core-corrupt' }),
    branches: [{ id: 'reasoning' }],
    branchAdapters: { reasoning: { activate: () => { activated = true; return { ok: true }; } } }
  });

  const result = controller.powerOn();
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'critical-positronic-diagnostic-failure');
  assert.equal(activated, false);
  assert.equal(controller.snapshot().state, 'fault');
});

test('falha em ramificação opcional mantém o núcleo online em estado degradado', () => {
  const controller = createPositronicActivationController({
    branches: [
      { id: 'reasoning', required: true },
      { id: 'navigation', required: false }
    ],
    branchAdapters: {
      reasoning: { activate: () => ({ ok: true }) },
      navigation: {
        diagnose: () => ({ ok: false, reason: 'sensor-unavailable' }),
        activate: () => { throw new Error('não deve ativar ramo reprovado'); }
      }
    }
  });

  const result = controller.powerOn();
  assert.equal(result.ok, true);
  assert.equal(result.state, 'degraded');
  assert.equal(controller.snapshot().branches.reasoning, 'online');
  assert.equal(controller.snapshot().branches.navigation, 'fault');
  assert.ok(result.report.findings.some(item => item.id === 'branch:navigation'));
});

test('desligamento encerra ramificações em ordem inversa e salva a continuidade', () => {
  const events = [];
  const branches = [{ id: 'reasoning' }, { id: 'mobility' }];
  const controller = createPositronicActivationController({
    branches,
    saveConsciousness: () => { events.push('save'); return { ok: true }; },
    branchAdapters: Object.fromEntries(branches.map(({ id }) => [id, {
      activate: () => ({ ok: true }),
      shutdown: () => { events.push(`shutdown:${id}`); }
    }]))
  });

  assert.equal(controller.powerOn().ok, true);
  assert.equal(controller.powerOff().ok, true);
  assert.deepEqual(events, ['shutdown:mobility', 'shutdown:reasoning', 'save']);
  assert.equal(controller.snapshot().state, 'offline');
  assert.equal(controller.snapshot().consciousness, 'not-restored');
});

test('diagnósticos e transições não são interrompidos por exceções de módulos ou interface', () => {
  const states = [];
  const controller = createPositronicActivationController({
    onStateChange: snapshot => states.push(snapshot.state),
    checkCoreIntegrity: () => { throw new Error('core-check-failed'); },
    branches: [{ id: 'reasoning' }],
    branchAdapters: { reasoning: { diagnose: () => ({ ok: true }) } }
  });

  const result = controller.powerOn();
  assert.equal(result.ok, false);
  assert.equal(controller.snapshot().diagnostics.findings[0].id, 'core-integrity');
  assert.ok(states.includes('diagnosing'));
  assert.equal(controller.snapshot().state, 'fault');
});

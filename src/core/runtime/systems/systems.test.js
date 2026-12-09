import test from 'node:test';
import assert from 'node:assert/strict';
import { EntityManager } from '../../entities/EntityManager.js';
import { registerGameRuntimeSystems } from './registerGameRuntimeSystems.js';
import { createRuntimeBridge } from '../RuntimeBridge.js';
import { createMaxCharacterAI } from '../../../character/maxCharacterAI.js';

function fakeRuntime() {
  const systems = [];
  return {
    systems,
    registerSystem(name, system) { systems.push({ name, ...system }); }
  };
}

function orbitalKernels() {
  const shipFlightKernel = {
    backend: 'javascript-fallback',
    earthGravitationalParameter: 3.986004418e14,
    gravityAcceleration: position => [-1, 0, 0],
    integrateOrbitStep: (position, velocity) => ({
      position: [...position],
      velocity: [...velocity]
    })
  };
  const gravityKernel = {
    backend: 'javascript-fallback',
    acceleration: () => [0, -9.8, 0],
    integrateVelocity: (velocity, acceleration) =>
      velocity.map((value, axis) => value + acceleration[axis])
  };
  return { shipFlightKernel, gravityKernel };
}

const dependencies = () => {
  const kernels = orbitalKernels();
  const profiles = [
    { id: 'player-primary', name: 'Max', data: {} },
    { id: 'alexia-crew', name: 'Alexia', data: {} }
  ];
  const registry = new Map(profiles.map(profile => [profile.id, profile]));
  const characterActors = {
    manager: {
      list: () => [...registry.values()],
      getActive: () => registry.get('player-primary'),
      get: id => registry.get(id) || null,
      update(id, changes) {
        const current = registry.get(id);
        if (!current) return { accepted: false };
        registry.set(id, { ...current, ...changes });
        return { accepted: true };
      }
    },
    resolveActor: profile => ({
      group: {
        position: {
          x: 0, y: 0, z: 0,
          set(x, y, z) { this.x = x; this.y = y; this.z = z; }
        },
        rotation: { y: 0 },
        userData: {}
      },
      core: {
        snapshot: () => ({ initialized: true }),
        setMovement() {}
      },
      initialize() {},
      update() {}
    })
  };
  return {
    characterActors,
    character: { core: { initialize() {} } },
    world: { isReady: () => true, initializeWorld() {} },
    shipComputer: { registerSystems() {}, boot() {} },
    orbitalPhysics: {
      getShipFlightKernel: () => kernels.shipFlightKernel,
      getGravityKernel: () => kernels.gravityKernel
    },
    gameplay: {
      updateEnvironment() {},
      updateCharacterMode() {},
      updateLanding() {},
      updateWorld() {},
      render() {},
      updateHud() {}
    }
  };
};

test('game runtime systems are registered in deterministic lifecycle order', () => {
  const runtime = fakeRuntime();
  registerGameRuntimeSystems(runtime, dependencies());

  assert.deepEqual(runtime.systems.map(system => system.name), [
    'entity-manager', 'character', 'character-runtime-manager', 'world',
    'world-entity-bindings', 'ship-computer', 'alexia-crew', 'raycast-core',
    'warp-core-power', 'gameplay', 'deflector-core', 'orbital-physics'
  ]);
  assert.deepEqual(runtime.systems.map(system => system.priority), [5, 10, 25, 20, 30, 30, 40, 80, 39, 40, 45, 45]);
});



test('registra entidades do mundo somente depois que Max e Alexia foram preparados', async () => {
  const runtime = fakeRuntime();
  const deps = dependencies();
  const prepared = new Set();
  const registeredWithActors = [];

  deps.characterActors.resolveActor = profile => ({
    group: { position: { x: 0, y: 0, z: 0 }, rotation: { y: 0 }, userData: {} },
    core: { snapshot: () => ({ initialized: true }), setMovement() {} },
    initialize() { prepared.add(profile.id); },
    update() {}
  });
  deps.world = {
    isReady: () => true,
    initializeWorld() {},
    registerEntities() {
      registeredWithActors.push([...prepared].sort());
    }
  };

  registerGameRuntimeSystems(runtime, deps);
  const context = {};
  const ordered = ['world', 'character-runtime-manager', 'world-entity-bindings']
    .map(name => runtime.systems.find(system => system.name === name))
    .sort((a, b) => a.priority - b.priority);

  for (const system of ordered) await system.initialize?.(context);

  assert.deepEqual(registeredWithActors, [['alexia-crew', 'player-primary']]);
});

test('não registra o sistema físico da Alexia quando o gerenciador central não foi fornecido', () => {
  const runtime = fakeRuntime();
  const deps = dependencies();
  delete deps.characterActors;

  registerGameRuntimeSystems(runtime, deps);

  assert.equal(runtime.systems.some(system => system.name === 'character-runtime-manager'), false);
  assert.equal(runtime.systems.some(system => system.name === 'alexia-crew'), false);
});

test('Runtime registra o gerenciador central após o Ship Computer usando a IA de bordo existente', () => {
  const runtime = fakeRuntime();
  const ai = {
    snapshot: () => ({ id: 'alexia-onboard-ai', status: 'online' }),
    getDatabase: () => ({ messages: [], knowledge: [] }),
    getConversationHistory: () => [],
    processMessage: () => ({ ok: true }),
    processUtterance: () => ({ ok: true }),
    startVoiceRecognition: () => ({ ok: true }),
    stopVoiceRecognition: () => ({ ok: true }),
    executeAuthorized: () => ({ ok: true }),
    bindCrewController: () => ({ accepted: true })
  };
  registerGameRuntimeSystems(runtime, {
    ...dependencies(),
    shipComputer: { registerSystems() {}, boot() {}, onboardAI: ai }
  });
  const computerIndex = runtime.systems.findIndex(system => system.name === 'ship-computer');
  const managerIndex = runtime.systems.findIndex(system => system.name === 'character-ai-manager');
  const crewIndex = runtime.systems.findIndex(system => system.name === 'alexia-crew');
  assert.ok(managerIndex > computerIndex);
  assert.ok(crewIndex > managerIndex);
  assert.equal(runtime.systems[managerIndex].priority, 36);
});


test('Runtime registra o núcleo independente do Max no gerenciador central mesmo sem Ship Computer', () => {
  const runtime = fakeRuntime();
  const maxAIProvider = createMaxCharacterAI();
  registerGameRuntimeSystems(runtime, {
    ...dependencies(),
    maxAIProvider
  });
  const managerSystem = runtime.systems.find(system => system.name === 'character-ai-manager');
  assert.ok(managerSystem);
  assert.equal(managerSystem.priority, 36);
});

test('camera runtime is registered before gameplay at its dedicated priority', () => {
  const runtime = fakeRuntime();
  const cameraRuntime = {
    priority: 35,
    initialize() {},
    update() {},
    shutdown() {}
  };
  registerGameRuntimeSystems(runtime, { ...dependencies(), cameraRuntime });

  const cameraIndex = runtime.systems.findIndex(system => system.name === 'camera-runtime');
  const gameplayIndex = runtime.systems.findIndex(system => system.name === 'gameplay');
  assert.equal(cameraIndex >= 0, true);
  assert.equal(runtime.systems[cameraIndex].priority, 35);
  assert.equal(cameraIndex < gameplayIndex, true);
});

test('EntityManager is exposed in runtime context and detached without losing its data', async () => {
  const runtime = fakeRuntime();
  const manager = new EntityManager({ idFactory: () => 'ship-01', eventEmitter() {} });
  const entity = manager.create({ type: 'ship', name: 'Nave exploradora' });
  registerGameRuntimeSystems(runtime, { ...dependencies(), entityManager: manager });

  const entitySystem = runtime.systems.find(system => system.name === 'entity-manager');
  const context = {};
  entitySystem.initialize(context);

  assert.equal(context.entityManager, manager);
  assert.equal(context.entityManager.get(entity.id), entity);

  entitySystem.shutdown(context);
  assert.equal('entityManager' in context, false);
  assert.equal(manager.get(entity.id), entity);
});

test('runtime creates an EntityManager when one is not injected', () => {
  const runtime = fakeRuntime();
  registerGameRuntimeSystems(runtime, dependencies());
  const entitySystem = runtime.systems.find(system => system.name === 'entity-manager');
  const context = {};

  entitySystem.initialize(context);

  assert.ok(context.entityManager instanceof EntityManager);
});

test('orbital physics service exposes the existing kernels through runtime context', () => {
  const runtime = fakeRuntime();
  const deps = dependencies();
  registerGameRuntimeSystems(runtime, deps);
  const system = runtime.systems.find(entry => entry.name === 'orbital-physics');
  const context = {};

  system.initialize(context);

  assert.equal(context.orbitalPhysics.backend, 'javascript-fallback');
  assert.equal(context.orbitalPhysics.gravityBackend, 'javascript-fallback');
  assert.equal(context.orbitalPhysics.earthGravitationalParameter, 3.986004418e14);
  assert.equal(context.orbitalPhysics.controlAuthority.actuationEnabled, false);
  assert.equal(context.orbitalPhysics.controlAuthority.proposalEnabled, false);
  assert.equal(context.orbitalPhysics.calibrateControlAuthority({
    worldUnitsPerMeter: 0.001,
    validationSamples: 4,
    maximumResidualMeters: 0.5
  }), true);
  assert.equal(context.orbitalPhysics.setControlProposalEnabled(true, 0.05), true);
  const correction = context.orbitalPhysics.proposeControlCorrection({
    gravityAccelerationMetersPerSecond2: [0, -9.8, 0],
    deltaSeconds: 0.016
  });
  assert.ok(correction);
  assert.equal(correction.actuationEnabled, false);
  assert.equal(context.orbitalPhysics.controlAuthority.actuationEnabled, false);
  context.orbitalPhysics.setControlProposalEnabled(false);
  assert.deepEqual(context.orbitalPhysics.gravityAcceleration([7000000, 0, 0]), [-1, 0, 0]);
  assert.deepEqual(
    context.orbitalPhysics.integrateOrbitStep([7, 0, 0], [0, 7, 0], 10, 1),
    { position: [7, 0, 0], velocity: [0, 7, 0] }
  );
  assert.deepEqual(context.orbitalPhysics.acceleration({ position: [0, 0, 0] }), [0, -9.8, 0]);
  assert.deepEqual(context.orbitalPhysics.integrateVelocity([0, 1, 0], [0, -1, 0], 1), [0, 0, 0]);

  const service = context.orbitalPhysics;
  system.shutdown(context);
  assert.equal('orbitalPhysics' in context, false);
  assert.equal(service.backend, 'javascript-fallback');
});


test('orbital runtime samples the ship in Earth-centred SI coordinates after gameplay', () => {
  const runtime = fakeRuntime();
  const deps = dependencies();
  let shipPosition = [11, 0, 0];
  registerGameRuntimeSystems(runtime, {
    ...deps,
    orbitalPhysics: {
      ...deps.orbitalPhysics,
      getEarthOrbitalFrame: () => ({
        originWorld: [10, 0, 0],
        orientationWorld: [0, 0, 0, 1],
        visualUnitsPerKm: 1
      }),
      getShipWorldPosition: () => shipPosition,
      getShipForwardWorld: () => [1, 0, 0]
    }
  });

  const system = runtime.systems.find(entry => entry.name === 'orbital-physics');
  const context = {};
  system.initialize(context);
  system.update(0.5, context);

  assert.deepEqual(context.orbitalState.positionMeters, [1000, 0, 0]);
  assert.equal(context.orbitalState.velocityMetersPerSecond, null);
  assert.equal(context.orbitalState.coordinateFrame, 'earth-centred-global-axes');
  assert.equal(context.orbitalState.authority, 'telemetry-only');
  assert.equal(context.orbitalState.actuationEnabled, false);

  shipPosition = [12, 0, 0];
  system.update(0.5, context);
  assert.deepEqual(context.orbitalState.positionMeters, [2000, 0, 0]);
  assert.deepEqual(context.orbitalState.velocityMetersPerSecond, [2000, 0, 0]);
  assert.deepEqual(context.orbitalState.forwardDirection, [1, 0, 0]);
  assert.equal(context.orbitalState.velocityDirectionAlignment, 1);
  assert.deepEqual(context.orbitalState.gravityAccelerationMetersPerSecond2, [-1, 0, 0]);
  assert.deepEqual(context.orbitalState.predictedNextPositionMeters, [2000, 0, 0]);
  assert.deepEqual(context.orbitalState.predictedNextVelocityMetersPerSecond, [2000, 0, 0]);
  assert.equal(context.orbitalState.gravityPredictionEnabled, true);
  assert.equal(context.orbitalState.actuationEnabled, false);
  assert.equal(context.orbitalPhysics.state.positionMeters[0], 2000);

  shipPosition = [11.5, 0, 0];
  system.update(0.5, context);
  assert.equal(context.orbitalState.velocityDirectionAlignment, -1);
  assert.deepEqual(context.orbitalState.predictionResidualMeters, [-500, 0, 0]);

  system.shutdown(context);
  assert.equal('orbitalState' in context, false);
});

test('orbital physics system rejects kernels that are not ready after world initialization', () => {
  const runtime = fakeRuntime();
  registerGameRuntimeSystems(runtime, {
    ...dependencies(),
    orbitalPhysics: {
      getShipFlightKernel: () => null,
      getGravityKernel: () => null
    }
  });
  const system = runtime.systems.find(entry => entry.name === 'orbital-physics');

  assert.throws(
    () => system.initialize({}),
    /kernels físicos não estão prontos/
  );
});

test('character, world and ship computer initialization is owned by runtime systems', async () => {
  const runtime = fakeRuntime();
  const calls = [];
  registerGameRuntimeSystems(runtime, {
    ...dependencies(),
    character: {
      core: {
        initialize: () => calls.push('character:init'),
        setStamina: () => calls.push('character:stamina'),
        setMode: () => calls.push('character:mode')
      },
      resetTransientState: () => calls.push('state:reset'),
      updateHUD: () => calls.push('character:hud')
    },
    world: {
      isReady: () => false,
      initializeWorld: async () => calls.push('world:init')
    },
    shipComputer: {
      registerSystems: () => calls.push('computer:register'),
      boot: () => calls.push('computer:boot')
    }
  });

  const context = {};
  for (const system of runtime.systems) await system.initialize?.(context);

  assert.ok(context.entityManager instanceof EntityManager);
  assert.ok(context.orbitalPhysics);
  assert.deepEqual(calls, [
    'state:reset',
    'character:init',
    'character:stamina',
    'character:mode',
    'character:hud',
    'world:init',
    'computer:register',
    'computer:boot'
  ]);
});

test('world system does not initialize an already-created world twice', async () => {
  const runtime = fakeRuntime();
  let calls = 0;
  registerGameRuntimeSystems(runtime, {
    ...dependencies(),
    world: { isReady: () => true, initializeWorld: () => calls++ }
  });

  await runtime.systems.find(system => system.name === 'world').initialize();
  assert.equal(calls, 0);
});

test('RuntimeBridge runs gameplay phases before sampling orbital telemetry', async () => {
  const calls = [];
  const deps = dependencies();
  const phases = [
    'updateEnvironment',
    'updateCharacterMode',
    'updateLanding',
    'updateWorld',
    'render',
    'updateHud'
  ];
  deps.gameplay = Object.fromEntries(phases.map(name => [
    name,
    () => calls.push('gameplay:' + name)
  ]));
  deps.orbitalPhysics = {
    ...deps.orbitalPhysics,
    getEarthOrbitalFrame: () => {
      calls.push('orbital:earth-frame');
      return {
        originWorld: [10, 0, 0],
        orientationWorld: [0, 0, 0, 1],
        visualUnitsPerKm: 1
      };
    },
    getShipWorldPosition: () => [11, 0, 0],
    getShipForwardWorld: () => [1, 0, 0]
  };

  const kernel = {
    status: 'created',
    frameCount: 0,
    elapsedSeconds: 0,
    initialize() {
      this.status = 'ready';
      this.frameCount = 0;
      this.elapsedSeconds = 0;
      return true;
    },
    start() { this.status = 'running'; return true; },
    pause() { this.status = 'paused'; return true; },
    resume() { this.status = 'running'; return true; },
    stop() { this.status = 'stopped'; return true; },
    tick(deltaSeconds) {
      if (this.status !== 'running') return 0;
      const safeDelta = Math.min(deltaSeconds, 0.04);
      this.frameCount += 1;
      this.elapsedSeconds += safeDelta;
      return safeDelta;
    }
  };
  const bridge = createRuntimeBridge(kernel);
  registerGameRuntimeSystems(bridge, deps);

  assert.equal(await bridge.initialize(), true);
  assert.equal(bridge.start(), true);
  assert.equal(bridge.update(0.016), 0.016);

  assert.deepEqual(calls, [
    ...phases.map(name => 'gameplay:' + name),
    'orbital:earth-frame'
  ]);
  assert.equal(bridge.frameCount, 1);
  await bridge.shutdown();
});


test('Runtime registra o terminal e o ciclo da Refinaria quando injetados',()=>{const runtime=fakeRuntime();const refinery={initialize:async()=>{},update(){},shutdown(){}};const refineryTerminal={initialize(){},shutdown(){}};registerGameRuntimeSystems(runtime,{...dependencies(),refinery,refineryTerminal});assert.ok(runtime.systems.some(x=>x.name==='refinery-terminal'&&x.priority===38));assert.ok(runtime.systems.some(x=>x.name==='dilithium-refinery'&&x.priority===46));});


test('Runtime liga o núcleo de dobra ao barramento do núcleo do defletor', () => {
  const runtime = fakeRuntime();
  registerGameRuntimeSystems(runtime, dependencies());
  const warpCore = runtime.systems.find(system => system.name === 'warp-core-power');
  const deflector = runtime.systems.find(system => system.name === 'deflector-core');
  assert.ok(warpCore);
  assert.equal(deflector.snapshot().powerBusConnected, true);
  warpCore.update(1);
  deflector.update(0.5);
  assert.ok(deflector.snapshot().energy > 0);
  assert.equal(warpCore.snapshot().buses.critical.energy > 0, true);
});

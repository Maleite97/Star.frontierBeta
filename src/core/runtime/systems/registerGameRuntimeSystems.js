import { EntityManager } from '../../entities/EntityManager.js';
import { state } from '../../state.js';
import { saveState } from '../../storage.js';
import { createEntityRuntimeSystem } from './entitySystem.js';
import { createCharacterRuntimeSystem } from './characterSystem.js';
import { createCharacterRosterRuntimeSystem } from './characterRosterSystem.js';
import { createCharacterRuntimeManager } from '../../../character/characterRuntimeManager.js';
import { createCharacterIdentityRuntimeSystem } from '../../../character/characterIdentityRuntimeSystem.js';
import { createWorldRuntimeSystem } from './worldSystem.js';
import { createShipComputerRuntimeSystem } from './shipComputerSystem.js';
import { createShipManagementTerminalRuntimeSystem } from '../../../ships/computer/managementTerminal/managementTerminalController.js';
import { createEngineeringTerminalRuntimeSystem } from '../../../ships/computer/engineeringTerminalController.js';
import { createPauseMenuRuntimeSystem } from './pauseMenuSystem.js';
import { createOrbitalPhysicsRuntimeSystem } from './orbitalPhysicsSystem.js';
import { createGameplayRuntimeSystem } from './gameplaySystem.js';
import { createDeflectorRuntimeSystem } from '../../../ships/systems/deflectorRuntimeSystem.js';
import { createWarpCorePowerSystem } from '../../../ships/systems/warpCorePowerSystem.js';
import { createDilithiumRefineryRuntimeSystem } from '../../../ships/systems/dilithiumRefinerySystem.js';
import { createRefineryTerminalRuntimeSystem } from '../../../ships/computer/refineryTerminalController.js';
import { createDeflectorTerminalRuntimeSystem } from '../../../ships/computer/deflectorTerminalController.js';
import { createDilithiumMatrixTerminalRuntimeSystem } from '../../../ships/computer/dilithiumMatrixTerminalController.js';
import { createAlexiaCrewRuntimeSystem } from '../../../character/alexiaCrewRuntimeSystem.js';
import { createCharacterAIManager } from '../../../character/characterAIManager.js';
import { createAlexiaAIProviderAdapter } from '../../../character/alexiaAIProviderAdapter.js';
import { createCharacterAIManagerRuntimeSystem } from './characterAIManagerSystem.js';
import { createAudioMicrophoneRuntimeSystem } from './audioMicrophoneSystem.js';
import { createRaycastRuntimeSystem } from './raycastRuntimeSystem.js';

export function registerGameRuntimeSystems(runtime, dependencies) {
  if (!runtime || typeof runtime.registerSystem !== 'function') {
    throw new TypeError('O Runtime não está disponível para registrar os sistemas.');
  }

  const {
    entityManager = new EntityManager(),
    character,
    characterManager,
    characterActors = null,
    isAlexiaPlayerControlled = () => false,
    onCharacterProfileChange = () => {},
    world,
    shipComputer,
    shipManagementTerminal,
    engineeringTerminal,
    refineryTerminal,
    deflectorTerminal,
    matrixTerminal,
    refinery,
    mining,
    pauseMenu,
    orbitalPhysics,
    gameplay,
    audioManager,
    warpCore: suppliedWarpCore,
    deflector: suppliedDeflector,
    readDeflectorInputs = () => ({}),
    onDeflectorCreated = () => {},
    getAlexiaFollowTarget = () => null,
    isAlexiaFollowPositionBlocked = () => false,
    isAlexiaFollowPositionValid = () => true,
    onAlexiaCrewReady = () => {},
    cameraRuntime = null,
    memoryManager = null,
    characterAIManager: suppliedCharacterAIManager = null,
    maxAIProvider = null,
    onRaycastCoreReady = () => {}
  } = dependencies;
  let alexiaCrewRuntime = null;
  let characterRuntimeManager = null;
  const warpCore = suppliedWarpCore || createWarpCorePowerSystem({ state, persist: saveState });
  const deflector = suppliedDeflector || createDeflectorRuntimeSystem({
    state, persist: saveState, powerBus: warpCore.powerBus, readInputs: readDeflectorInputs
  });
  onDeflectorCreated(deflector);

  if (audioManager) runtime.registerSystem('audio-microphone', createAudioMicrophoneRuntimeSystem(audioManager));
  runtime.registerSystem('entity-manager', createEntityRuntimeSystem({ manager: entityManager }));
  runtime.registerSystem('character', createCharacterRuntimeSystem(character));
  if (characterManager) runtime.registerSystem('character-roster', createCharacterRosterRuntimeSystem({
    manager: characterManager,
    onProfileChange: onCharacterProfileChange
  }));
  if (characterActors) {
    characterRuntimeManager = createCharacterRuntimeManager(characterActors);
    runtime.registerSystem('character-runtime-manager', characterRuntimeManager);
  }
  if (characterManager && characterActors?.resolveActor) {
    runtime.registerSystem('character-identity', createCharacterIdentityRuntimeSystem({
      entityManager,
      characterManager,
      getPreparedActor: profileId => characterRuntimeManager?.getPreparedActor(profileId) || null
    }));
  }
  // A cena fornece as fábricas dos atores; os bindings de entidades dependem
  // dos atores já preparados pelo Character Runtime Manager (prioridade 25).
  const worldRuntimeConfig = world ? { ...world, registerEntities: () => {} } : world;
  runtime.registerSystem('world', createWorldRuntimeSystem(worldRuntimeConfig));
  runtime.registerSystem('world-entity-bindings', {
    priority: 30,
    initialize(context = {}) {
      world?.registerEntities?.(context);
    }
  });
  const shipComputerRuntime = shipComputer && typeof shipComputer.registerSystems === 'function'
    ? { ...shipComputer, onboardAI: shipComputer.onboardAI || null, registerSystems: () => shipComputer.registerSystems(deflector) }
    : shipComputer;
  runtime.registerSystem('ship-computer', createShipComputerRuntimeSystem(shipComputerRuntime));
  if (shipComputerRuntime?.onboardAI || maxAIProvider) {
    const characterAIManager = suppliedCharacterAIManager || createCharacterAIManager();
    const alexiaAIProvider = shipComputerRuntime?.onboardAI
      ? createAlexiaAIProviderAdapter({
          getExistingAI: () => shipComputer?.onboardAI || null,
          getCrewController: () => alexiaCrewRuntime?.getController?.() || null
        })
      : null;
    runtime.registerSystem('character-ai-manager', createCharacterAIManagerRuntimeSystem({
      manager: characterAIManager,
      maxProvider: maxAIProvider,
      alexiaProvider: alexiaAIProvider
    }));
  }
  if (characterRuntimeManager) {
    alexiaCrewRuntime = createAlexiaCrewRuntimeSystem({
      characterRuntimeManager,
      isPlayerControlled: isAlexiaPlayerControlled,
      getFollowTarget: getAlexiaFollowTarget,
      isFollowPositionBlocked: isAlexiaFollowPositionBlocked,
      isFollowPositionValid: isAlexiaFollowPositionValid,
      onControllerReady: onAlexiaCrewReady
    });
    runtime.registerSystem('alexia-crew', alexiaCrewRuntime);
  }
  runtime.registerSystem('raycast-core', createRaycastRuntimeSystem({
    getCharacterRuntimeManager: () => characterRuntimeManager,
    onReady: onRaycastCoreReady
  }));
  if (shipManagementTerminal) {
    runtime.registerSystem('ship-management-terminal', createShipManagementTerminalRuntimeSystem(shipManagementTerminal));
  }
  if (engineeringTerminal) runtime.registerSystem('engineering-terminal', createEngineeringTerminalRuntimeSystem(engineeringTerminal));
  if (refineryTerminal) runtime.registerSystem('refinery-terminal', createRefineryTerminalRuntimeSystem(refineryTerminal));
  if (deflectorTerminal) runtime.registerSystem('deflector-terminal', createDeflectorTerminalRuntimeSystem(deflectorTerminal));
  if (matrixTerminal) runtime.registerSystem('dilithium-matrix-terminal', createDilithiumMatrixTerminalRuntimeSystem(matrixTerminal));
  if (mining) runtime.registerSystem('mining', mining);
  if (pauseMenu) runtime.registerSystem('pause-menu', createPauseMenuRuntimeSystem({ ...pauseMenu, runtime }));
  if (warpCore) runtime.registerSystem('warp-core-power', warpCore);
  if (memoryManager) runtime.registerSystem('memory-manager', memoryManager);
  if (cameraRuntime) runtime.registerSystem('camera-runtime', cameraRuntime);
  runtime.registerSystem('gameplay', createGameplayRuntimeSystem(gameplay));
  if (deflector) runtime.registerSystem('deflector-core', deflector);
  if (refinery) runtime.registerSystem('dilithium-refinery', createDilithiumRefineryRuntimeSystem(refinery));
  runtime.registerSystem('orbital-physics', createOrbitalPhysicsRuntimeSystem(orbitalPhysics));

  return runtime;
}

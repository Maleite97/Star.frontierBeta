import { createEarthReferenceFrames } from './earth/earthReferenceFrames.js';
import { createEarthCore } from './earth/earthCore.js';
import { createEarthTerrainReferenceCore } from './earth/earthTerrainReferenceCore.js';
import { createTerrestrialTransportBase, TERRESTRIAL_BASE_PROFILE } from './earth/terrestrialTransportBase.js';
import { createPlanetaryTransportCore } from '../ships/computer/planetaryTransportCore.js';
import { createMoonCore } from './moon/moonCore.js';
import { MOON_PLANETARY_PROFILE } from './moon/moonProfile.js';
import { createStation } from './station.js';
import { createShipLandingAutopilot } from '../ships/flight/landingAutopilot.js';
import { loadShipFlightKernel } from '../ships/flight/shipFlightKernel.js';
import { createOrbitSystem } from './orbits.js';
import { createAsteroidField } from './asteroids.js';
import { createSpaceLighting } from './lighting.js';
import { createStarshipInterior } from '../ships/interior.js';
import { createExternalElevator } from '../ships/externalElevator.js';
import { createExplorationShip } from '../ships/exploration.js';
import { createProceduralShip } from '../ships/procedural/shipGenerator.js';
import { createShipRuntimeLocator } from '../ships/runtime/shipRuntimeLocator.js';
import { createShipFleetRuntimeManager } from '../ships/runtime/shipFleetRuntimeManager.js';
import { createCharacterSystem } from '../character/index.js';
import { loadGravityKernel } from '../physics/gravityKernel.js';
import { loadPositronicKernel } from '../character/positronic/positronicKernel.js';
import { createPlanetaryGravitySystem } from '../physics/planetaryGravitySystem.js';
import { createSolarSystemDynamics } from '../physics/solarSystemDynamics.js';
import { createEarthTimeCore } from './earthTimeCore.js';
import { createSolarSystemPresentationAdapter } from './solarSystemPresentation.js';
import { createShipOrbitalTelemetrySource } from '../ships/flight/orbitalTelemetrySource.js';
import {
  EARTH_RENDER_RADIUS_UNITS,
  EARTH_WORLD_SCALE_FACTOR,
  EARTH_WORLD_CENTER,
  EARTH_ORBIT_RADIUS_UNITS,
  ASTEROID_FIELD_CENTER,
  ASTEROID_FIELD_SPREAD,
  STATION_WORLD_POSITION
} from './earth/worldScale.js';

export function createWorldActorResolver({ ship, getCharacterActor = () => null } = {}) {
  if (typeof getCharacterActor !== 'function') {
    throw new TypeError('O resolvedor do personagem do mundo precisa ser uma função.');
  }
  return () => ({
    ship,
    // Consulta tardia: o Character Runtime Manager continua sendo o único
    // responsável por preparar e ativar o corpo físico do personagem.
    character: getCharacterActor() ?? null
  });
}

export async function createGameWorld({
  THREE,
  state,
  gameRoot,
  viewport,
  loadingStep,
  characterCore,
  characterProfile = null,
  getCharacterActor = () => null,
  characterEquipment,
  characterYaw,
  shipLandingTelemetry
}) {
  if (!THREE || !state || !gameRoot || !viewport || !characterCore || !characterEquipment) {
    throw new TypeError('Dependências obrigatórias para criar o mundo não foram fornecidas.');
  }

  let scene = new THREE.Scene();
  scene.userData.activeCharacterProfile = characterProfile ? { ...characterProfile } : null;
  let renderer = null;
  let earthSystem = null;
  let earthTerrainReferenceCore = null;
  let terrestrialTransportBase = null;
  let planetaryTransportCore = null;
  let moonSystem = null;
  let shipFlightKernel = null;
  let gravityKernel = null;
  let solarSystemDynamics = null;
  let shipFleetManager = null;
  const earthTimeCore = createEarthTimeCore({ timeZone: 'America/Sao_Paulo' });

  try {
  scene.background = new THREE.Color(0x020817);
  // Preserve visibility across interplanetary distances; local haze remains negligible in vacuum.
  scene.fog = new THREE.FogExp2(0x020817, 0.00055 / (EARTH_WORLD_SCALE_FACTOR * 1000));

  earthSystem = createEarthCore({
    radius: EARTH_RENDER_RADIUS_UNITS,
    position: EARTH_WORLD_CENTER
  });
  scene.add(earthSystem.group);
  const earthReferenceFrames = createEarthReferenceFrames({
    globalFrame: scene,
    terrestrialFrame: earthSystem.getSurfaceFrame()
  });
  earthTerrainReferenceCore = createEarthTerrainReferenceCore({
    THREE, earthSystem, scene,
    onReferenceRegistered: reference => {
      // Apenas regiões declaradas como terreno (ou destinos explicitamente habilitados)
      // entram no catálogo de transporte; objetos de cenário continuam sendo overlays.
      if (!reference.destinationEnabled) return;
      planetaryTransportCore?.registerDestination({
        id: reference.id,
        name: reference.name,
        bodyId: 'earth',
        latitudeDeg: reference.latitudeDeg,
        longitudeDeg: reference.longitudeDeg,
        elevationMeters: reference.elevationMeters,
        sourceId: reference.id,
        tags: ['terrain-reference', reference.surfaceRole, reference.sourceFormat]
      });
    },
    onReferenceRemoved: reference => planetaryTransportCore?.unregisterDestination(reference.id)
  });
  // Primeira instalação permanente: construída no referencial fixo da Terra,
  // usando a amostra DEM real de Jaú para posicionar e orientar toda a estrutura.
  terrestrialTransportBase = createTerrestrialTransportBase({
    THREE, earthSystem, earthTerrainReferenceCore
  });

  // A Lua possui grupo e referencial próprios; sua posição nunca é parentada à Terra.
  // O runtime astronômico atualiza a transformação a partir do estado N-body em SI.
  moonSystem = createMoonCore({
    earthSystem,
    visualUnitsPerMeter: 1,
    visualRadiusUnits: MOON_PLANETARY_PROFILE.physical.meanRadiusMeters
  });
  scene.add(moonSystem.group);
  scene.userData.moonSystem = moonSystem;

  const camera = new THREE.PerspectiveCamera(
    70,
    viewport.width / viewport.height,
    0.1,
    1.02 * 149_597_870_700
  );

  renderer = new THREE.WebGLRenderer({
    antialias: state.settings.quality !== 'Baixa',
    powerPreference: 'high-performance',
    logarithmicDepthBuffer: true
  });

  renderer.setPixelRatio(
    Math.min(
      viewport.devicePixelRatio,
      state.settings.quality === 'Alta' ? 1.7 : 1.25
    )
  );

  renderer.setSize(viewport.width, viewport.height);
  gameRoot.appendChild(renderer.domElement);

  await loadingStep(24, 'Preparando o espaço e a iluminação...');

  const lightingSystem = createSpaceLighting(scene, {
    worldScaleFactor: EARTH_WORLD_SCALE_FACTOR
  });
  const stars = lightingSystem.stars;

  await loadingStep(42, 'Montando a nave exploradora de quatro decks...');

  const explorationShip = createExplorationShip();
  const ship = explorationShip.group;
  const shipRuntimeLocator = createShipRuntimeLocator();
  const runtimeOwnerId = String(state.shipOwnerId || state.user || 'local-player');
  shipFleetManager = createShipFleetRuntimeManager({
    scene,
    locator: shipRuntimeLocator,
    createShipObject: record => {
      const model = createProceduralShip({
        THREE,
        seed: record.seed,
        classId: record.classId,
        name: record.name,
        design: record.design
      });
      model.position.set(
        STATION_WORLD_POSITION[0] + 115,
        STATION_WORLD_POSITION[1] + 24,
        STATION_WORLD_POSITION[2] + 75
      );
      return model;
    }
  });
  shipFleetManager.initialize();
  shipFleetManager.registerExisting({ id: 'aurora-7', ownerId: runtimeOwnerId }, ship);
  const shipYaw = explorationShip.yaw;
  const shipPitch = explorationShip.pitch;
  const shipVisual = explorationShip.visual;
  const shipLandingGear = explorationShip.landingGear;
  const shipLandingGearContactPoints = explorationShip.landingGearContactPoints;
  const shieldVisual = explorationShip.shieldVisual;
  shipFlightKernel = await loadShipFlightKernel();
  gravityKernel = await loadGravityKernel();
  const positronicKernel = await loadPositronicKernel();
  solarSystemDynamics = createSolarSystemDynamics({ gravityKernel });
  const solarSystemPresentation = createSolarSystemPresentationAdapter(THREE, {
    visualUnitsPerMeter: EARTH_RENDER_RADIUS_UNITS / 6_371_008.8,
    anchorBodyId: 'earth',
    sunBodyId: 'sun'
  });
  // Publica a posição inicial da Lua antes de registrar seu campo gravitacional,
  // evitando um corpo temporariamente situado na origem da cena durante o boot.
  moonSystem.applyAstronomicalState(
    solarSystemPresentation.getFrame(solarSystemDynamics.getSnapshot())
  );
  const planetaryGravitySystem = createPlanetaryGravitySystem({
    getEarthCenter: () => earthSystem.group.getWorldPosition(new THREE.Vector3()).toArray(),
    getEarthSpinAxis: () => {
      const rotationState = earthSystem.getSurfaceRotationState();
      if (!rotationState?.localAxis) return [0, 1, 0];
      return rotationState.localAxis.clone()
        .applyQuaternion(earthSystem.group.getWorldQuaternion(new THREE.Quaternion()))
        .normalize().toArray();
    },
    gravityKernel,
    gravitationalParameter: earthSystem.getPlanetaryProfile().physical.gravitationalParameterM3S2,
    getAdditionalGravityBodies: () => {
      if (!moonSystem) return [];
      moonSystem.group.updateWorldMatrix(true, false);
      const moonCenter = moonSystem.group.getWorldPosition(new THREE.Vector3()).toArray();
      return [{
        position: moonCenter,
        mu: MOON_PLANETARY_PROFILE.physical.gravitationalParameterM3S2
      }];
    }
  });
  earthSystem.setPlanetaryGravitySystem(planetaryGravitySystem);
  const shipLandingAutopilot = createShipLandingAutopilot(shipFlightKernel);
  shipLandingTelemetry?.reset?.();
  const engineFlames = explorationShip.engineFlames;
  const engineLights = explorationShip.engineLights;
  const maneuveringFlames = explorationShip.maneuveringFlames;
  const maneuveringLights = explorationShip.maneuveringLights;
  scene.add(ship);
  planetaryTransportCore = createPlanetaryTransportCore({
    resolveDestination: (destination, { altitudeOffsetMeters }) => {
      if (destination.id === TERRESTRIAL_BASE_PROFILE.id) {
        terrestrialTransportBase.updatePlacement();
        if (!terrestrialTransportBase.isDemAnchored()) return null;
      }
      if (destination.id === TERRESTRIAL_BASE_PROFILE.id) {
        // A chegada usa o topo real do deck da BT-01, não uma segunda
        // resolução geográfica independente que possa divergir da estrutura.
        const placement = terrestrialTransportBase.getPlacement();
        const surfaceFrame = earthSystem.getSurfaceFrame();
        surfaceFrame.updateWorldMatrix(true, false);
        const normal = placement.sample.terrainNormal.clone()
          .transformDirection(surfaceFrame.matrixWorld).normalize();
        return {
          position: terrestrialTransportBase.getArrivalWorldPosition(),
          normal
        };
      }
      const placement = earthTerrainReferenceCore.resolveSurfacePosition({
        latitudeDeg: destination.latitudeDeg,
        longitudeDeg: destination.longitudeDeg,
        elevationMeters: destination.elevationMeters + altitudeOffsetMeters
      });
      return { position: placement.worldPosition, normal: placement.worldNormal };
    },
    // O mundo pode ser montado antes de o Character Runtime preparar o ator ativo.
    // A ausência temporária do personagem deve ser tratada como ator indisponível,
    // nunca como uma exceção durante a inicialização do Three.js.
    getActors: createWorldActorResolver({ ship, getCharacterActor }),
    moveActor: (actor, resolved, { actor: actorId, destination } = {}) => {
      if (actorId === 'character' && destination?.id === 'ship-deck-2') {
        shipVisual.updateWorldMatrix(true, false);
        shipVisual.attach(actor);
        actor.position.copy(shipVisual.worldToLocal(resolved.position?.isVector3 ? resolved.position.clone() : new THREE.Vector3(resolved.position.x, resolved.position.y, resolved.position.z)));
        actor.quaternion.identity();
      } else {
        if (actorId === 'character') scene.attach(actor);
        actor.position.copy(resolved.position);
        actor.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), resolved.normal);
      }
      actor.updateMatrixWorld(true);
      return true;
    },
    consumePower: amount => state.requestOperationsPower?.(amount, 1) ?? 0,
    getPowerStatus: () => ({
      available: Boolean(state.warpCorePowerBusConnected && state.warpCoreEnabled !== false &&
        state.warpCoreContainmentStable !== false && state.warpCoreMatrixEnabled !== false),
      bus: 'OPERATIONS EPS',
      energy: Math.max(0, Number(state.warpCoreOperationsBuffer) || 0)
    }),
    prepareDestinationRegion: (destination, { altitudeOffsetMeters = 0 } = {}) => {
      if (destination?.bodyId !== 'earth') return { ok: false, reason: 'unsupported-body' };
      return earthSystem.prepareTerrainRegion({
        latitudeDeg: destination.latitudeDeg,
        longitudeDeg: destination.longitudeDeg,
        altitudeMeters: altitudeOffsetMeters
      });
    },
    energyCost: 8,
    enabled: true
  });
  planetaryTransportCore.registerDestination({
    ...TERRESTRIAL_BASE_PROFILE,
    tags: ['base', 'transporter', 'brazil', 'jau', 'earth']
  });

  await loadingStep(70, 'Carregando campo de asteroides...');

  const asteroidSystem = createAsteroidField(scene, {
    count: 24,
    center: ASTEROID_FIELD_CENTER,
    spread: ASTEROID_FIELD_SPREAD,
    gravitySystem: planetaryGravitySystem
  });
  const asteroids = asteroidSystem.asteroids;

  await loadingStep(84, 'Carregando estação orbital e observatório...');

  // Exceção explícita da simulação: a estação permanece fixa e não recebe aceleração gravitacional.
  const stationSystem = createStation({ position: STATION_WORLD_POSITION });
  scene.add(stationSystem.group);

  // Uma nave procedural de demonstração fica estacionada junto à estação orbital.
  // Ela valida o gerador no mundo real sem substituir nem modificar a Aurora-7.
  const proceduralFleetPreview = createProceduralShip({
    THREE,
    seed: 8401,
    classId: 'scout',
    name: 'Fleet-Preview-Scout-8401'
  });
  proceduralFleetPreview.position.set(
    STATION_WORLD_POSITION[0] + 115,
    STATION_WORLD_POSITION[1] + 24,
    STATION_WORLD_POSITION[2] + 75
  );
  proceduralFleetPreview.rotation.y = Math.PI * 0.18;
  scene.add(proceduralFleetPreview);
  scene.userData.createProceduralShip = options => createProceduralShip({ THREE, ...options });

  // O Runtime localiza projetos da frota pelo ID persistente. Naves procedurais
  // são instanciadas sob demanda e permanecem separadas do veículo de voo atual.
  function locateFleetShip(shipRecord) {
    if (!shipRecord || String(shipRecord.ownerId || '') !== runtimeOwnerId) return null;
    return shipFleetManager.resolve(shipRecord);
  }

  await loadingStep(90, 'Integrando os quatro decks ao casco da nave...');
  const starshipInterior = createStarshipInterior({ position: [0, 0, 0] });
  shipVisual.add(starshipInterior.group);
  const externalElevator = createExternalElevator({
    deckY: starshipInterior.layout.decks[3].y
  });
  shipVisual.add(externalElevator.group);
  const activeDeckIndex = 0;
  const nearbyElevator = false;

  characterEquipment.initialize();
  // Max usa a mesma fachada de ator e ciclo de vida da Alexia, mas recebe
  // o núcleo lógico do jogador já criado pelo app para preservar integrações existentes.
  const createPlayerCharacterActor = () => createCharacterSystem({
    model: { clothingColor: 0x526879 },
    core: characterCore,
    physics: { gravityKernel },
    initialHeight: 8.91,
    audio: false
  });
  // Max e Alexia são construídos sob demanda pelo Character Runtime Manager.

  // O segundo ator é o corpo físico da Alexia. Seu core é independente do jogador;
  // a IA permanece única e será injetada pelo Runtime via Ship Computer.
  const createAlexiaCharacter = () => {
    const actor = createCharacterSystem({
      model: { gender: 'female', android: true, clothingColor: 0x2f7188, hairColor: 0x202b35 },
      physics: { gravityKernel },
      initialHeight: 8.91,
      audio: false
    });
    actor.group.userData.positronicKernel = positronicKernel;
    actor.group.name = 'alexia-character-root';
    return actor;
  };
  // A fábrica é invocada exclusivamente pelo Character Runtime Manager ao preparar o perfil.

  const orbitSystem = createOrbitSystem({
    center: EARTH_WORLD_CENTER,
    radius: EARTH_ORBIT_RADIUS_UNITS,
    gravitySystem: planetaryGravitySystem
  });
  scene.add(orbitSystem.group);

  await loadingStep(96, 'Finalizando cenário e sistemas de voo...');

  return {
    scene,
    camera,
    renderer,
    ship,
    stars,
    earthSystem,
    earthTerrainReferenceCore,
    terrestrialTransportBase,
    planetaryTransportCore,
    moonSystem,
    earthReferenceFrames,
    stationSystem,
    proceduralFleetPreview,
    shipRuntimeLocator,
    shipFleetManager,
    locateFleetShip,
    proceduralShipFactory: options => createProceduralShip({ THREE, ...options }),
    shipFlightKernel,
    gravityKernel,
    positronicKernel,
    planetaryGravitySystem,
    solarSystemDynamics,
    solarSystemPresentation,
    earthTimeCore,
    orbitalTelemetrySource: createShipOrbitalTelemetrySource({ THREE, earthSystem, ship, shipVisual }),
    shipLandingAutopilot,
    shipLandingGear,
    shipLandingGearContactPoints,
    shieldVisual,
    shipYaw,
    shipPitch,
    shipVisual,
    engineFlames,
    engineLights,
    maneuveringFlames,
    maneuveringLights,
    asteroidSystem,
    asteroids,
    lightingSystem,
    starshipInterior,
    externalElevator,
    nearbyElevator,
    activeDeckIndex,
    characterProfile,
    createPlayerCharacterActor,
    createAlexiaCharacter
  };
  } catch (error) {
    try { shipFleetManager?.dispose?.(); } catch (disposeError) {
      console.warn('Falha ao liberar o gerenciador da frota:', disposeError);
    }
    try { terrestrialTransportBase?.dispose?.(); } catch (disposeError) {
      console.warn('Falha ao liberar a Base Terrestre Brasil:', disposeError);
    }
    try { earthTerrainReferenceCore?.dispose?.(); } catch (disposeError) {
      console.warn('Falha ao liberar referências de terreno da Terra:', disposeError);
    }
    try { moonSystem?.dispose?.(); } catch (disposeError) {
      console.warn('Falha ao liberar os módulos da Lua:', disposeError);
    }
    try { earthSystem?.dispose?.(); } catch (disposeError) {
      console.warn('Falha ao liberar os módulos da Terra:', disposeError);
    }
    try { shipFlightKernel?.dispose?.(); } catch (disposeError) {
      console.warn('Falha ao liberar o kernel orbital da nave:', disposeError);
    }
    try { gravityKernel?.dispose?.(); } catch (disposeError) {
      console.warn('Falha ao liberar o kernel de gravidade:', disposeError);
    }
    scene?.traverse(object => {
      if (!object.isMesh && !object.isLine && !object.isPoints) return;
      object.geometry?.dispose?.();
      const materials = Array.isArray(object.material)
        ? object.material
        : object.material ? [object.material] : [];
      materials.forEach(material => material?.dispose?.());
    });
    renderer?.dispose?.();
    renderer?.forceContextLoss?.();
    renderer?.domElement?.remove?.();
    throw error;
  }
}

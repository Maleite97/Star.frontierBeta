const DEFAULT_PROFILES = Object.freeze({
  scout: Object.freeze({ length: 34, width: 19, height: 7, engines: 2, wingSpan: 1.12, armor: 0.72 }),
  escort: Object.freeze({ length: 48, width: 29, height: 10, engines: 3, wingSpan: 1.28, armor: 0.92 }),
  frigate: Object.freeze({ length: 66, width: 37, height: 13, engines: 4, wingSpan: 1.42, armor: 1.12 }),
  explorer: Object.freeze({ length: 58, width: 33, height: 12, engines: 2, wingSpan: 1.34, armor: 1.05 })
});

function seededRandom(seed) {
  let value = (Number(seed) >>> 0) || 1;
  return () => {
    value += 0x6D2B79F5;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function finiteDimension(value, fallback, minimum, maximum) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(maximum, Math.max(minimum, number)) : fallback;
}

/**
 * Creates a deterministic, lightweight Three.js ship.
 * The generator is deliberately independent from Aurora-7 and never mutates
 * the supplied scene. Callers decide where the returned group is displayed.
 */
export function createProceduralShip({
  THREE,
  seed = 1,
  classId = 'scout',
  name,
  palette = {},
  design = {}
} = {}) {
  if (!THREE?.Group || !THREE?.Mesh || !THREE?.MeshStandardMaterial) {
    throw new TypeError('A instância Three.js é obrigatória para gerar uma nave.');
  }

  const profile = DEFAULT_PROFILES[classId] || DEFAULT_PROFILES.scout;
  const random = seededRandom(seed);
  const dimensions = design?.dimensions && typeof design.dimensions === 'object' ? design.dimensions : {};
  const length = finiteDimension(dimensions.length, profile.length, 18, 100);
  const width = finiteDimension(dimensions.width, profile.width, 10, 60);
  const height = finiteDimension(dimensions.height, profile.height, 4, 22);
  const engineCount = Math.round(finiteDimension(profile.engines, 2, 1, 6));
  const hullProfile = ['standard', 'needle', 'broad'].includes(design?.hullProfile) ? design.hullProfile : 'standard';
  const bowBeam = hullProfile === 'needle' ? 0.22 : hullProfile === 'broad' ? 0.42 : 0.31;
  const centerBeam = hullProfile === 'needle' ? 0.39 : hullProfile === 'broad' ? 0.56 : 0.5;
  const aftBeam = hullProfile === 'needle' ? 0.25 : hullProfile === 'broad' ? 0.43 : 0.34;
  const armor = finiteDimension(profile.armor, 0.8, 0.5, 1.5);
  const group = new THREE.Group();
  group.name = String(name || `Procedural-${classId}-${Number(seed) >>> 0}`);
  group.userData.proceduralShip = Object.freeze({
    generator: 'star-frontier-procedural-v1',
    seed: Number(seed) >>> 0,
    classId: DEFAULT_PROFILES[classId] ? classId : 'scout',
    dimensions: { length, width, height },
    hullProfile,
    engineCount
  });

  const hullMaterial = new THREE.MeshStandardMaterial({
    color: palette.hull ?? 0x9aafc0,
    metalness: 0.72,
    roughness: 0.34
  });
  const armorMaterial = new THREE.MeshStandardMaterial({
    color: palette.armor ?? 0x344e63,
    metalness: 0.78,
    roughness: 0.38
  });
  const accentMaterial = new THREE.MeshStandardMaterial({
    color: palette.accent ?? 0x38bde8,
    emissive: palette.accent ?? 0x1689b5,
    emissiveIntensity: 0.75,
    metalness: 0.4,
    roughness: 0.26
  });
  const windowMaterial = new THREE.MeshStandardMaterial({
    color: palette.window ?? 0x6bc9ed,
    emissive: 0x0b3850,
    emissiveIntensity: 0.45,
    metalness: 0.22,
    roughness: 0.16
  });
  const sharedMaterials = [hullMaterial, armorMaterial, accentMaterial, windowMaterial];

  const addMesh = (geometry, material, position, rotation = null, objectName = '') => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(position[0], position[1], position[2]);
    if (rotation) mesh.rotation.set(rotation[0], rotation[1], rotation[2]);
    if (objectName) mesh.name = objectName;
    group.add(mesh);
    return mesh;
  };

  // Main hull: tapered bow, broad center and narrowed aft section.
  const hullShape = new THREE.Shape();
  hullShape.moveTo(0, -length * 0.5);
  hullShape.lineTo(width * bowBeam, -length * 0.22);
  hullShape.lineTo(width * centerBeam, length * 0.18);
  hullShape.lineTo(width * aftBeam, length * 0.5);
  hullShape.lineTo(-width * aftBeam, length * 0.5);
  hullShape.lineTo(-width * centerBeam, length * 0.18);
  hullShape.lineTo(-width * bowBeam, -length * 0.22);
  hullShape.closePath();
  const hullGeometry = new THREE.ExtrudeGeometry(hullShape, {
    depth: height * 0.54,
    bevelEnabled: true,
    bevelSegments: 1,
    steps: 1,
    bevelSize: Math.min(0.65, height * 0.07),
    bevelThickness: Math.min(0.65, height * 0.07)
  });
  hullGeometry.translate(0, 0, -height * 0.27);
  // O casco é longitudinal no eixo -Z, como os demais modelos da frota.
  hullGeometry.rotateX(Math.PI / 2);
  addMesh(hullGeometry, hullMaterial, [0, 0, 0], null, 'Procedural-Hull');

  // Raised command module and forward glazing.
  addMesh(
    new THREE.BoxGeometry(width * 0.27, height * 0.48, length * 0.19),
    armorMaterial,
    [0, height * 0.39, -length * 0.17],
    null,
    'Command-Module'
  );
  addMesh(
    new THREE.BoxGeometry(width * 0.2, height * 0.12, length * 0.105),
    windowMaterial,
    [0, height * 0.66, -length * 0.2],
    [-0.16, 0, 0],
    'Forward-Viewports'
  );

  // Paired or multi-arm stabilizers. Each arm is mirrored to keep the craft balanced.
  const wingPairs = Math.max(1, Math.min(3, Math.ceil(engineCount / 2)));
  for (let pair = 0; pair < wingPairs; pair += 1) {
    const z = length * (0.02 + pair * 0.13);
    const span = width * (0.34 + (random() * 0.08)) * profile.wingSpan;
    for (const side of [-1, 1]) {
      const wing = addMesh(
        new THREE.BoxGeometry(span, height * 0.095, length * 0.2),
        armorMaterial,
        [side * (width * 0.29 + span * 0.34), -height * 0.02, z],
        [0, 0, side * (0.035 + random() * 0.055)],
        side < 0 ? `Port-Stabilizer-${pair + 1}` : `Starboard-Stabilizer-${pair + 1}`
      );
      wing.userData.exteriorOnly = true;
    }
  }

  // Engines are instanced by shared geometry/material to keep draw-call count low.
  const engineGeometry = new THREE.CylinderGeometry(height * 0.12, height * 0.16, length * 0.12, 8);
  const engineGlowGeometry = new THREE.CylinderGeometry(height * 0.075, height * 0.1, length * 0.018, 8);
  for (let index = 0; index < engineCount; index += 1) {
    const x = engineCount === 1 ? 0 : ((index / (engineCount - 1)) - 0.5) * width * 0.56;
    addMesh(engineGeometry, armorMaterial, [x, -height * 0.08, length * 0.47], [Math.PI / 2, 0, 0], `Engine-Pod-${index + 1}`);
    addMesh(engineGlowGeometry, accentMaterial, [x, -height * 0.08, length * 0.535], [Math.PI / 2, 0, 0], `Engine-Emitter-${index + 1}`);
  }

  // Small dorsal/sensor details use a bounded count derived from the seed.
  const detailCount = 3 + Math.floor(random() * 4);
  for (let index = 0; index < detailCount; index += 1) {
    const x = (random() - 0.5) * width * 0.28;
    const z = (random() - 0.5) * length * 0.46;
    addMesh(
      new THREE.BoxGeometry(width * 0.035, height * 0.12, length * 0.035),
      index % 2 ? accentMaterial : armorMaterial,
      [x, height * 0.34, z],
      null,
      `Sensor-Detail-${index + 1}`
    );
  }

  group.userData.disposeProceduralShip = () => {
    group.traverse(object => {
      if (object.geometry) object.geometry.dispose();
    });
    sharedMaterials.forEach(material => material.dispose());
    return true;
  };

  return group;
}

export function getProceduralShipProfiles() {
  return Object.fromEntries(Object.entries(DEFAULT_PROFILES).map(([id, profile]) => [
    id,
    { ...profile }
  ]));
}

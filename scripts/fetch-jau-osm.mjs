import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const JAU_BT01 = Object.freeze({ latitude: -22.2964, longitude: -48.5570 });
export const DEFAULT_RADIUS_METERS = 700;

export function createJauBbox({ latitude = JAU_BT01.latitude, longitude = JAU_BT01.longitude, radiusMeters = DEFAULT_RADIUS_METERS } = {}) {
  const radius = Math.min(1200, Math.max(150, Number(radiusMeters) || DEFAULT_RADIUS_METERS));
  const latDelta = radius / 111_320;
  const lonScale = Math.max(0.2, Math.cos(latitude * Math.PI / 180));
  const lonDelta = radius / (111_320 * lonScale);
  return {
    south: latitude - latDelta,
    west: longitude - lonDelta,
    north: latitude + latDelta,
    east: longitude + lonDelta
  };
}

export function compactOsmResponse(osm, bbox, generatedAt = new Date().toISOString()) {
  if (!osm || !Array.isArray(osm.elements)) throw new TypeError('Resposta OSM sem lista de elementos.');
  const features = [];
  for (const element of osm.elements) {
    if (element.type !== 'way' || !Array.isArray(element.geometry) || element.geometry.length < 2) continue;
    const tags = element.tags || {};
    const isBuilding = typeof tags.building === 'string' && tags.building !== 'no';
    const isRoad = typeof tags.highway === 'string';
    if (!isBuilding && !isRoad) continue;
    const coordinates = element.geometry
      .filter(point => Number.isFinite(point.lat) && Number.isFinite(point.lon))
      .map(point => [Number(point.lon), Number(point.lat)]);
    if (coordinates.length < 2) continue;
    features.push({
      id: `way/${Number(element.id)}`,
      type: isBuilding ? 'building' : 'road',
      coordinates,
      properties: {
        ...(isBuilding ? { building: String(tags.building), height: parseHeight(tags.height), levels: parseLevels(tags['building:levels']) } : {}),
        ...(isRoad ? { highway: String(tags.highway), name: tags.name ? String(tags.name).slice(0, 100) : null, lanes: parseLevels(tags.lanes) } : {})
      }
    });
    if (features.length >= 5000) break;
  }
  return {
    schemaVersion: 1,
    source: 'OpenStreetMap',
    attribution: '© OpenStreetMap contributors',
    license: 'ODbL-1.0',
    generatedAt,
    center: JAU_BT01,
    bbox,
    featureCount: features.length,
    features
  };
}

function parseHeight(value) {
  if (typeof value !== 'string') return null;
  const match = value.match(/^\s*(\d+(?:\.\d+)?)\s*(?:m)?\s*$/i);
  return match ? Math.min(120, Math.max(2, Number(match[1]))) : null;
}

function parseLevels(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(40, Math.max(1, Math.round(number))) : null;
}

async function fetchOverpass(query, { fetchImpl = fetch, attempts = 3 } = {}) {
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetchImpl('https://overpass-api.de/api/interpreter', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8', 'user-agent': 'StarFrontier-OSM-AssetBuilder/1.0' },
        body: new URLSearchParams({ data: query }),
        signal: AbortSignal.timeout(45_000)
      });
      if (!response.ok) throw new Error(`Overpass respondeu HTTP ${response.status}`);
      return await response.json();
    } catch (error) {
      lastError = error;
      if (attempt + 1 < attempts) await new Promise(resolveDelay => setTimeout(resolveDelay, 1500 * (attempt + 1)));
    }
  }
  throw lastError || new Error('Não foi possível consultar Overpass.');
}

export async function buildJauOsmAsset({ outputPath = 'public/data/osm/jau-bt01.json', radiusMeters = DEFAULT_RADIUS_METERS, fetchImpl = fetch } = {}) {
  const bbox = createJauBbox({ radiusMeters });
  const query = `[out:json][timeout:40];(way["highway"](${bbox.south},${bbox.west},${bbox.north},${bbox.east});way["building"](${bbox.south},${bbox.west},${bbox.north},${bbox.east}););out tags geom;`;
  const osm = await fetchOverpass(query, { fetchImpl });
  const asset = compactOsmResponse(osm, bbox);
  const target = resolve(outputPath);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, JSON.stringify(asset));
  return { outputPath: target, featureCount: asset.featureCount, bbox: asset.bbox };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const radiusMeters = Number(process.env.OSM_RADIUS_METERS) || DEFAULT_RADIUS_METERS;
  buildJauOsmAsset({ radiusMeters }).then(result => {
    console.log(`OSM Jaú gerado: ${result.featureCount} elementos em ${result.outputPath}`);
  }).catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}

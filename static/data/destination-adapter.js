import { AU_KM } from "./solar-system.js";

export const NAVIGATION_FALLBACK_RADIUS_KM = 1000;
export const SNAPSHOT_ORIGIN_ID = "naif:10";
export const SNAPSHOT_REFERENCE_FRAME = "ICRF";
export const SNAPSHOT_TIME_SCALE = "TDB";

export const LEGACY_BODY_IDS = Object.freeze({
  "naif:10": "sun",
  "naif:199": "mercury",
  "naif:299": "venus",
  "naif:399": "earth",
  "naif:499": "mars",
  "naif:599": "jupiter",
  "naif:699": "saturn",
  "naif:799": "uranus",
  "naif:899": "neptune"
});

export function snapshotEpochTdbJD(snapshotDate) {
  if (typeof snapshotDate !== "string") return null;
  const explicitTdb = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?) TDB$/.exec(snapshotDate);
  if (explicitTdb) {
    const tdbMilliseconds = Date.parse(`${explicitTdb[1]}T${explicitTdb[2]}Z`);
    if (!Number.isFinite(tdbMilliseconds)) return null;
    return tdbMilliseconds / 86400000 + 2440587.5;
  }
  const utcMilliseconds = Date.parse(`${snapshotDate}T00:00:00Z`);
  if (!Number.isFinite(utcMilliseconds)) return null;
  return utcMilliseconds / 86400000 + 2440587.5 + 69.184 / 86400;
}

export function createDestinationAdapter({ bodies = new Map(), destinations = new Map(), epochTdbJD = null, Vector3 }) {
  if (typeof Vector3 !== "function") throw new TypeError("A THREE.Vector3 constructor is required");

  function fromRecord(record, { renderTier = null } = {}) {
    if (!record || typeof record.id !== "string") return null;
    const snapshot = validPositionSnapshot(record.positionSnapshot, epochTdbJD);
    if (!snapshot) return null;

    const legacyId = LEGACY_BODY_IDS[record.id] ?? null;
    const parentDestination = record.parentId && record.parentId !== "asteroidBelt"
      ? destinations.get(record.parentId) ?? bodies.get(LEGACY_BODY_IDS[record.parentId])
      : null;
    const [xKm, yKm, zKm] = snapshot.coordinatesKm;
    // Keep the right-handed ICRF orientation while mapping its north axis to scene-up.
    const position = new Vector3(xKm / AU_KM, zKm / AU_KM, -yKm / AU_KM);
    const radiusKm = Number.isFinite(record.radiusKm) && record.radiusKm > 0 ? record.radiusKm : null;
    const radiusIsFallback = radiusKm === null;
    const radiusAU = radiusKm === null ? null : radiusKm / AU_KM;
    const navigationRadiusAU = (radiusKm ?? NAVIGATION_FALLBACK_RADIUS_KM) / AU_KM;
    const parentDistanceKm = getSnapshotDistanceKm(position, snapshot.coordinatesKm, parentDestination);

    return {
      id: record.id,
      legacyId,
      name: record.name,
      catalogRecord: record,
      parentId: record.parentId ?? null,
      position,
      positionSnapshot: snapshot,
      radiusAU,
      navigationRadiusAU,
      radiusKm,
      radiusUncertaintyKm: Number.isFinite(record.radiusUncertaintyKm) ? record.radiusUncertaintyKm : null,
      radiusSource: record.radiusSource ?? null,
      radiusIsFallback,
      kind: record.kind ?? "catalog object",
      classification: record.classification ?? record.kind ?? "catalog object",
      orbitKm: parentDistanceKm,
      distanceReferenceName: getDistanceReferenceName(record, parentDestination, snapshot),
      positionQuality: "jpl-horizons-snapshot",
      sourceFrameMetadata: {
        source: snapshot.sourceUrl,
        dataEpoch: record.dataEpoch ?? null,
        referenceBodyId: snapshot.originId,
        originId: snapshot.originId,
        referenceFrame: snapshot.referenceFrame,
        orbitEpochTdbJD: null,
        snapshotEpochTdbJD: snapshot.epochTdbJD,
        timeScale: snapshot.timeScale,
        coordinateUnit: "km",
        approximation: null
      },
      source: record.source ?? null,
      renderTier: renderTier ?? (record.detailedRenderCandidate ? "detailed" : null)
    };
  }

  return { fromRecord };
}

export async function loadContextChildren(catalog, parentId, { limit = 1000, asteroidParentId = null } = {}) {
  if (!catalog || typeof catalog.getChildren !== "function") {
    throw new TypeError("A catalog with getChildren is required");
  }
  if (!parentId || parentId === asteroidParentId) return [];
  if (!Number.isInteger(limit) || limit < 0) throw new RangeError("limit must be a non-negative integer");
  return catalog.getChildren(parentId, { limit: Math.min(limit, 1000) });
}

export async function loadDetailedAsteroidCandidates(catalog, asteroidParentId, { limit = 1000 } = {}) {
  if (!catalog || typeof catalog.getChildren !== "function") {
    throw new TypeError("A catalog with getChildren is required");
  }
  if (!asteroidParentId) return [];
  if (!Number.isInteger(limit) || limit < 0) throw new RangeError("limit must be a non-negative integer");
  const records = await catalog.getChildren(asteroidParentId, { limit: Math.min(limit, 1000) });
  return records.filter((record) => record?.detailedRenderCandidate === true);
}

function validPositionSnapshot(snapshot, expectedEpochTdbJD) {
  if (
    !snapshot ||
    !Array.isArray(snapshot.coordinatesKm) ||
    snapshot.coordinatesKm.length !== 3 ||
    !snapshot.coordinatesKm.every(Number.isFinite) ||
    snapshot.originId !== SNAPSHOT_ORIGIN_ID ||
    snapshot.referenceFrame !== SNAPSHOT_REFERENCE_FRAME ||
    !Number.isFinite(snapshot.epochTdbJD) ||
    snapshot.timeScale !== SNAPSHOT_TIME_SCALE ||
    typeof snapshot.sourceUrl !== "string" ||
    snapshot.sourceUrl.length === 0 ||
    (Number.isFinite(expectedEpochTdbJD) && snapshot.epochTdbJD !== expectedEpochTdbJD)
  ) return null;

  return snapshot;
}

function getSnapshotDistanceKm(position, coordinatesKm, parentDestination) {
  if (parentDestination?.position?.isVector3) {
    return Math.hypot(
      position.x - parentDestination.position.x,
      position.y - parentDestination.position.y,
      position.z - parentDestination.position.z
    ) * AU_KM;
  }
  return Math.hypot(...coordinatesKm);
}

function getDistanceReferenceName(record, parentDestination, snapshot) {
  if (parentDestination?.name) return parentDestination.name;
  if (snapshot.originId === SNAPSHOT_ORIGIN_ID) return "Sun";
  return record.parentId ?? "Unknown reference";
}

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { AU_KM } from "../../static/data/solar-system.js";
import {
  createDestinationAdapter,
  loadContextChildren,
  loadDetailedAsteroidCandidates,
  NAVIGATION_FALLBACK_RADIUS_KM,
  snapshotEpochTdbJD
} from "../../static/data/destination-adapter.js";
import { createCatalog } from "../../static/data/body-catalog.js";

const dataset = JSON.parse(readFileSync(new URL("../../static/data/explorable-bodies.json", import.meta.url), "utf8"));
const EPOCH_TDB_JD = dataset.positionContract.epochTdbJD;

class Vector3 {
  constructor(x = 0, y = 0, z = 0) {
    this.x = x;
    this.y = y;
    this.z = z;
    this.isVector3 = true;
  }
}

function recordByName(name) {
  return dataset.bodies.find((record) => record.name === name);
}

function makeAdapter({ bodies = new Map(), destinations = new Map(), epochTdbJD = EPOCH_TDB_JD } = {}) {
  return createDestinationAdapter({ bodies, destinations, epochTdbJD, Vector3 });
}

test("adapter maps common ICRF kilometer snapshots to scene positions with explicit provenance", () => {
  const destinations = new Map();
  const adapter = makeAdapter({ destinations });
  const earth = adapter.fromRecord(recordByName("Earth"));
  destinations.set(earth.id, earth);
  const moon = adapter.fromRecord(recordByName("Moon"));
  const [moonX, moonY, moonZ] = recordByName("Moon").positionSnapshot.coordinatesKm;

  assert.equal(earth.id, "naif:399");
  assert.equal(earth.legacyId, "earth");
  assert.equal(earth.classification, "Terrestrial planet");
  assert.equal(moon.id, "jpl-sat:301");
  assert.equal(moon.classification, "Planetary natural satellite");
  assert.equal(moon.positionQuality, "jpl-horizons-snapshot");
  assert.ok(Math.abs(moon.position.x - moonX / AU_KM) < 1e-12);
  assert.ok(Math.abs(moon.position.y - moonZ / AU_KM) < 1e-12);
  assert.ok(Math.abs(moon.position.z + moonY / AU_KM) < 1e-12);
  assert.ok(moon.orbitKm > 390000 && moon.orbitKm < 410000);
  assert.equal(moon.distanceReferenceName, "Earth");
  assert.deepEqual(moon.sourceFrameMetadata, {
    source: recordByName("Moon").positionSnapshot.sourceUrl,
    dataEpoch: null,
    referenceBodyId: "naif:10",
    originId: "naif:10",
    referenceFrame: "ICRF",
    orbitEpochTdbJD: null,
    snapshotEpochTdbJD: EPOCH_TDB_JD,
    timeScale: "TDB",
    coordinateUnit: "km",
    approximation: null
  });
  assert.equal(moon.positionSnapshot.epochTdbJD, EPOCH_TDB_JD);
  assert.equal(moon.radiusKm, 1737.4);
  assert.equal(moon.radiusIsFallback, false);
});

test("catalog candidates retain stable IDs, radius provenance, and explicit unknown radii", () => {
  const adapter = makeAdapter();
  const ceresRecord = recordByName("Ceres");
  const ceres = adapter.fromRecord(ceresRecord, { renderTier: "detailed" });
  const comet = adapter.fromRecord(recordByName("67P/Churyumov-Gerasimenko"));

  assert.equal(ceres.id, "sbdb:20000001");
  assert.equal(ceres.renderTier, "detailed");
  assert.equal(ceres.radiusUncertaintyKm, 0.1);
  assert.equal(ceres.radiusSource, "https://ssd-api.jpl.nasa.gov/sbdb_query.api");
  assert.equal(ceres.distanceReferenceName, "Sun");
  assert.ok(ceres.orbitKm > 0);

  assert.equal(comet.id, "sbdb:1000012");
  assert.equal(comet.radiusKm, null);
  assert.equal(comet.radiusAU, null);
  assert.equal(comet.radiusIsFallback, true);
  assert.equal(comet.navigationRadiusAU, NAVIGATION_FALLBACK_RADIUS_KM / AU_KM);
  assert.equal(comet.positionQuality, "jpl-horizons-snapshot");
});

test("missing or inconsistent snapshot metadata never falls back to legacy or schematic positions", () => {
  const legacyPosition = new Vector3(1, 0, 0);
  const adapter = makeAdapter({
    bodies: new Map([["earth", { id: "earth", name: "Earth", position: legacyPosition }]])
  });
  const earth = recordByName("Earth");
  const incomplete = { ...earth, positionSnapshot: undefined };
  const wrongOrigin = { ...earth, positionSnapshot: { ...earth.positionSnapshot, originId: "naif:399" } };
  const wrongFrame = { ...earth, positionSnapshot: { ...earth.positionSnapshot, referenceFrame: "ECLIPTIC_J2000" } };
  const wrongTimeScale = { ...earth, positionSnapshot: { ...earth.positionSnapshot, timeScale: "UTC" } };
  const wrongEpoch = { ...earth, positionSnapshot: { ...earth.positionSnapshot, epochTdbJD: EPOCH_TDB_JD + 1 } };

  for (const record of [incomplete, wrongOrigin, wrongFrame, wrongTimeScale, wrongEpoch]) {
    assert.equal(adapter.fromRecord(record), null);
  }
});

test("explicit TDB snapshot date parses without UTC-to-TDB adjustment", () => {
  assert.equal(snapshotEpochTdbJD("2026-11-10T00:00:00 TDB"), EPOCH_TDB_JD);
  assert.ok(snapshotEpochTdbJD("2026-11-10") > EPOCH_TDB_JD);
  assert.equal(snapshotEpochTdbJD("not a date"), null);
});

test("catalog context helpers are capped and return only curated asteroid candidates", async () => {
  const calls = [];
  const stubCatalog = {
    async getChildren(parentId, options) {
      calls.push({ parentId, options });
      return [{ id: "sbdb:20000001", detailedRenderCandidate: true }];
    }
  };
  const records = await loadContextChildren(stubCatalog, "naif:599", { limit: 5000, asteroidParentId: "asteroidBelt" });
  assert.equal(records.length, 1);
  assert.deepEqual(calls, [{ parentId: "naif:599", options: { limit: 1000 } }]);
  assert.deepEqual(await loadContextChildren(stubCatalog, "asteroidBelt", { asteroidParentId: "asteroidBelt" }), []);

  const catalog = createCatalog({
    dataUrl: "https://catalog.test/explorable-bodies.json",
    fetchImpl: async () => ({ ok: true, json: async () => dataset })
  });
  const candidates = await loadDetailedAsteroidCandidates(catalog, "asteroidBelt", { limit: 5000 });
  assert.deepEqual(candidates.map((record) => record.id), ["sbdb:20000001", "sbdb:20000004"]);
});

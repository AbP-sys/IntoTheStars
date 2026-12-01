import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createCatalog } from "../../static/data/body-catalog.js";

const dataset = JSON.parse(readFileSync(new URL("../../static/data/explorable-bodies.json", import.meta.url), "utf8"));
const EXPECTED_NAMES = [
  "Sun", "Mercury", "Venus", "Earth", "Moon", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune",
  "Io", "Phobos", "Europa", "Ganymede", "Callisto", "Titan", "Enceladus", "Rhea", "Iapetus",
  "Dione", "Tethys", "Mimas", "Titania", "Oberon", "Ariel", "Umbriel", "Miranda", "Triton",
  "Deimos", "Pluto", "Charon", "Ceres", "Vesta", "67P/Churyumov-Gerasimenko"
];

function makeCatalog(source = dataset) {
  const requests = [];
  const catalog = createCatalog({
    dataUrl: "https://catalog.test/explorable-bodies.json",
    fetchImpl: async (url) => {
      requests.push(String(url));
      return { ok: true, json: async () => source };
    }
  });
  return { catalog, requests };
}

test("curated dataset contains only the approved stable body IDs", () => {
  const ids = dataset.bodies.map((record) => record.id);
  const names = dataset.bodies.map((record) => record.name);
  assert.equal(dataset.bodies.length, 34);
  assert.deepEqual(new Set(names), new Set(EXPECTED_NAMES));
  assert.equal(new Set(ids).size, ids.length);

  for (const record of dataset.bodies) {
    const snapshot = record.positionSnapshot;
    assert.deepEqual(Object.keys(snapshot).sort(), [
      "coordinatesKm", "epochTdbJD", "originId", "referenceFrame", "sourceUrl", "timeScale"
    ]);
    assert.equal(snapshot.originId, dataset.positionContract.originId);
    assert.equal(snapshot.referenceFrame, dataset.positionContract.referenceFrame);
    assert.equal(snapshot.epochTdbJD, dataset.positionContract.epochTdbJD);
    assert.equal(snapshot.timeScale, dataset.positionContract.timeScale);
    assert.equal(snapshot.coordinatesKm.length, 3);
    assert.ok(snapshot.coordinatesKm.every(Number.isFinite));
    assert.match(snapshot.sourceUrl, /^https:\/\/ssd\.jpl\.nasa\.gov\/api\/horizons\.api/);
    if (Number.isFinite(record.radiusKm)) {
      assert.ok(record.radiusKm > 0);
      assert.ok(record.radiusSource);
    }
  }

  assert.equal(dataset.positionContract.epochTdbJD, 2461354.5);
  assert.equal(dataset.positionContract.coordinateUnit, "km");
  assert.equal(dataset.positionContract.source, "JPL Horizons geometric vector ephemerides; DE441 planetary solution where provided");
  assert.equal(dataset.bodies.find((record) => record.name === "Io").id, "jpl-sat:501");
  assert.equal(dataset.bodies.find((record) => record.name === "Moon").id, "jpl-sat:301");
  assert.equal(dataset.bodies.find((record) => record.name === "Ceres").id, "sbdb:20000001");
  assert.equal(dataset.bodies.find((record) => record.name === "Vesta").id, "sbdb:20000004");
  assert.equal(dataset.bodies.find((record) => record.name.startsWith("67P/")).id, "sbdb:1000012");
  assert.equal(dataset.bodies.find((record) => record.name === "Ceres").radiusUncertaintyKm, 0.1);
  assert.equal(dataset.bodies.find((record) => record.name === "Vesta").radiusUncertaintyKm, 0.05);
  assert.equal(dataset.bodies.find((record) => record.name.startsWith("67P/")).radiusKm, null);
});

test("get, child retrieval, major bodies, and search are bounded to curated records", async () => {
  const { catalog, requests } = makeCatalog();

  assert.equal((await catalog.get("jpl-sat:501")).name, "Io");
  assert.equal((await catalog.get("sbdb:20000001")).name, "Ceres");
  assert.equal(await catalog.get("sbdb:20000002"), null);
  assert.deepEqual((await catalog.getChildren("naif:599")).map((record) => record.name), [
    "Callisto", "Europa", "Ganymede", "Io"
  ]);
  assert.deepEqual((await catalog.getChildren("asteroidBelt")).map((record) => record.id), [
    "sbdb:20000001", "sbdb:20000004"
  ]);
  assert.deepEqual((await catalog.getChildren("naif:699", { limit: 2, offset: 1 })).map((record) => record.name), [
    "Enceladus", "Iapetus"
  ]);
  assert.deepEqual((await catalog.getMajorBodies()).map((record) => record.id), dataset.majorBodyIds);
  assert.deepEqual((await catalog.search("  CER  ")).map((record) => record.name), ["Ceres"]);
  assert.deepEqual((await catalog.search("moon")).map((record) => record.name), ["Moon"]);
  assert.deepEqual((await catalog.search("not an approved body")), []);
  assert.deepEqual((await catalog.search("asteroid", { limit: 1, offset: 1 })).map((record) => record.name), ["Vesta"]);
  assert.equal((await catalog.search("gas giant")).length, 2);
  assert.deepEqual(requests, ["https://catalog.test/explorable-bodies.json"]);
});

test("catalog retries failed dataset loads and validates bounded paging options", async () => {
  let requests = 0;
  const catalog = createCatalog({
    dataUrl: "https://catalog.test/explorable-bodies.json",
    fetchImpl: async () => {
      requests += 1;
      if (requests === 1) throw new Error("temporary data error");
      return { ok: true, json: async () => dataset };
    }
  });

  await assert.rejects(catalog.get("naif:10"), /temporary data error/);
  assert.equal((await catalog.get("naif:10")).name, "Sun");
  assert.equal(requests, 2);
  await assert.rejects(catalog.search("Sun", { limit: 1001 }), RangeError);
  await assert.rejects(catalog.getChildren("naif:10", { offset: -1 }), RangeError);
});

test("loader rejects oversized or duplicate-ID datasets", async () => {
  const oversized = { schemaVersion: 1, bodies: Array.from({ length: 1001 }, (_, index) => ({ id: `id:${index}`, name: "Body" })) };
  const tooLargeCatalog = makeCatalog(oversized).catalog;
  await assert.rejects(tooLargeCatalog.get("id:0"), /exceeds the 1000-record limit/);

  const duplicated = { schemaVersion: 1, bodies: [{ id: "same", name: "A" }, { id: "same", name: "B" }] };
  const duplicateCatalog = makeCatalog(duplicated).catalog;
  await assert.rejects(duplicateCatalog.get("same"), /Duplicate curated body ID/);
});

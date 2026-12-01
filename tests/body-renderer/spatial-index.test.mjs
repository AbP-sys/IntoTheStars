import assert from "node:assert/strict";
import { test } from "node:test";
import { buildSpatialIndex, queryNearby } from "../../static/scene/spatial-index.js";

test("nearby query is exact, ordered, limited, and accepts vector or array positions", () => {
  const records = [
    { id: "far", position: { x: 2, y: 0, z: 0 } },
    { id: "second", position: [0.2, 0, 0] },
    { id: "first", position: new Float32Array([0.1, 0, 0]) },
    { id: "outside", position: [0.7, 0, 0] }
  ];
  const index = buildSpatialIndex(records, { cellSize: 0.25 });
  assert.deepEqual(queryNearby(index, [0, 0, 0], 0.5, 2).map((record) => record.id), ["first", "second"]);
  assert.deepEqual(queryNearby(index, { x: 0, y: 0, z: 0 }, 0.101).map((record) => record.id), ["first"]);
});

test("invalid positions are skipped and bad index/query configuration is rejected", () => {
  const index = buildSpatialIndex([
    { id: "valid", position: [0, 0, 0] },
    { id: "missing" },
    { id: "invalid", position: [0, NaN, 0] }
  ]);
  assert.equal(index.size, 1);
  assert.equal(index.skippedCount, 2);
  assert.throws(() => buildSpatialIndex([], { cellSize: 0 }), RangeError);
  assert.deepEqual(queryNearby(index, [0, 0, 0], -1), []);
});

test("870,000-record snapshot can find local neighbors and report approximate storage", { skip: !process.env.BODY_RENDERER_SCALE }, () => {
  const recordCount = 870_000;
  function* catalog() {
    for (let index = 0; index < recordCount; index += 1) {
      yield { id: index, position: [index * 0.02, 0, 0] };
    }
  }

  global.gc?.();
  const before = process.memoryUsage().heapUsed;
  const startedAt = performance.now();
  const index = buildSpatialIndex(catalog(), { cellSize: 0.01 });
  const buildMs = performance.now() - startedAt;
  const queryStartedAt = performance.now();
  const results = queryNearby(index, [10000, 0, 0], 0.015, 10);
  const queryMs = performance.now() - queryStartedAt;
  global.gc?.();
  const memory = process.memoryUsage();

  assert.equal(index.size, recordCount);
  assert.deepEqual(results.map((record) => record.id), [500_000]);
  console.log(JSON.stringify({
    records: index.size,
    cells: index.cellCount,
    buildMs: Math.round(buildMs),
    buildHeapDeltaMiB: Math.round((memory.heapUsed - before) / 1024 / 1024),
    totalHeapMiB: Math.round(memory.heapUsed / 1024 / 1024),
    arrayBuffersMiB: Math.round(memory.arrayBuffers / 1024 / 1024),
    rssMiB: Math.round(memory.rss / 1024 / 1024),
    queryMs: Math.round(queryMs * 100) / 100
  }));
});
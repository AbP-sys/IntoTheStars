import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  eclipticToScene,
  J2000_MEAN_OBLIQUITY_ARCSECONDS,
  sceneToEcliptic
} from "../../static/data/solar-system-coordinates.js";
import {
  ASTEROID_BELT_INNER_AU,
  ASTEROID_BELT_OUTER_AU,
  ASTEROID_BELT_THICKNESS_AU,
  AU_KM
} from "../../static/data/solar-system.js";

test("ecliptic coordinates map to the shared Y-up ICRF scene frame", () => {
  const obliquity = J2000_MEAN_OBLIQUITY_ARCSECONDS * Math.PI / (180 * 3600);
  const [x, y, z] = eclipticToScene(1, 0, 0);
  const [eclipticX, eclipticY, normalZ] = eclipticToScene(0, 1, 1);

  assert.deepEqual([x, y, z], [1, 0, 0]);
  assert.ok(Math.abs(eclipticX) < 1e-12);
  assert.ok(Math.abs(eclipticY - (Math.sin(obliquity) + Math.cos(obliquity))) < 1e-12);
  assert.ok(Math.abs(normalZ - (-Math.cos(obliquity) + Math.sin(obliquity))) < 1e-12);
});

test("scene-to-ecliptic conversion round-trips positions and heights", () => {
  const original = [2.4, -0.07, 0.13];
  const scene = eclipticToScene(...original);
  const restored = sceneToEcliptic(...scene);

  for (let index = 0; index < original.length; index += 1) {
    assert.ok(Math.abs(restored[index] - original[index]) < 1e-12);
  }
});

test("Ceres and Vesta snapshots fall within the schematic asteroid belt", async () => {
  const catalogUrl = new URL("../../static/data/explorable-bodies.json", import.meta.url);
  const catalog = JSON.parse(await readFile(catalogUrl, "utf8"));

  for (const id of ["sbdb:20000001", "sbdb:20000004"]) {
    const body = catalog.bodies.find((record) => record.id === id);
    assert.ok(body, `catalog record ${id} exists`);
    assert.equal(body.parentId, "asteroidBelt");

    const [x, y, z] = body.positionSnapshot.coordinatesKm.map((coordinate) => coordinate / AU_KM);
    const [eclipticX, eclipticY, height] = sceneToEcliptic(x, z, -y);
    const radius = Math.hypot(eclipticX, eclipticY);
    assert.ok(radius >= ASTEROID_BELT_INNER_AU && radius <= ASTEROID_BELT_OUTER_AU);
    assert.ok(Math.abs(height) <= ASTEROID_BELT_THICKNESS_AU / 2);
  }
});

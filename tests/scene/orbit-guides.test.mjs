import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

class Vector3 {
  constructor(x = 0, y = 0, z = 0) {
    this.x = x;
    this.y = y;
    this.z = z;
  }

  clone() { return new Vector3(this.x, this.y, this.z); }
  sub(other) { this.x -= other.x; this.y -= other.y; this.z -= other.z; return this; }
  length() { return Math.hypot(this.x, this.y, this.z); }
  multiplyScalar(value) { this.x *= value; this.y *= value; this.z *= value; return this; }
  cross(other) {
    const { x, y, z } = this;
    this.x = y * other.z - z * other.y;
    this.y = z * other.x - x * other.z;
    this.z = x * other.y - y * other.x;
    return this;
  }
  normalize() { return this.multiplyScalar(1 / this.length()); }
  addScaledVector(other, value) {
    this.x += other.x * value;
    this.y += other.y * value;
    this.z += other.z * value;
    return this;
  }
  distanceTo(other) { return Math.hypot(this.x - other.x, this.y - other.y, this.z - other.z); }
}

const source = await readFile(new URL("../../static/scene/celestial-bodies.js", import.meta.url), "utf8");
const sourceWithMocks = `
  const THREE = { Vector3: globalThis.__orbitTestVector3 };
  const AU_KM = 1;
  const BODY_DATA = [];
  const createDestinationAdapter = () => {};
  ${source.replace(/^import .*;\n/gm, "")}
`;
globalThis.__orbitTestVector3 = Vector3;
const { createOrbitGuidePoints } = await import(
  `data:text/javascript;base64,${Buffer.from(sourceWithMocks).toString("base64")}`
);
delete globalThis.__orbitTestVector3;

test("orbit guide passes through an inclined snapshot and its parent", () => {
  const center = new Vector3(1, -2, 0.5);
  const bodyPosition = new Vector3(4, 3, -1.5);
  const points = createOrbitGuidePoints(center, bodyPosition);
  const radius = center.distanceTo(bodyPosition);

  assert.equal(points.length, 256);
  assert.ok(points[0].distanceTo(bodyPosition) < 1e-12);
  assert.ok(points[128].distanceTo(center.clone().addScaledVector(
    bodyPosition.clone().sub(center), -1
  )) < 1e-12);
  for (const point of points) {
    assert.ok(Math.abs(center.distanceTo(point) - radius) < 1e-12);
  }
});

test("orbit guide handles a body aligned with the vertical axis", () => {
  const center = new Vector3(0, 0, 0);
  const bodyPosition = new Vector3(0, 2, 0);
  const points = createOrbitGuidePoints(center, bodyPosition);

  assert.ok(points[0].distanceTo(bodyPosition) < 1e-12);
  assert.ok(points.every((point) => Math.abs(center.distanceTo(point) - 2) < 1e-12));
});

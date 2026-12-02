import * as THREE from "three";
import { AU_KM, BODY_DATA } from "/data/solar-system.js";
import { createDestinationAdapter } from "/data/destination-adapter.js";

const MOON_MEAN_ORBIT_KM = 384_400;

export function addSolarSystemBodies(context) {
  const { scene, renderer, bodies, destinations, onTextureError } = context;
  const orbitGuides = new Map();
  for (const data of BODY_DATA) {
    const position = data.orbitKm === 0
      ? new THREE.Vector3()
      : new THREE.Vector3(Math.cos(data.phase), 0, Math.sin(data.phase)).multiplyScalar(data.orbitKm / AU_KM);
    const radiusAU = data.radiusKm / AU_KM;
    const texture = new THREE.TextureLoader().load(`/assets/${data.texture}`, undefined, undefined, onTextureError);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = renderer.capabilities.getMaxAnisotropy();

    const material = data.id === "sun"
      ? new THREE.MeshBasicMaterial({ map: texture, toneMapped: false })
      : new THREE.MeshStandardMaterial({ map: texture, roughness: 0.9, metalness: 0 });
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(radiusAU, 48, 32), material);
    mesh.position.copy(position);
    mesh.name = `${data.name} · true mean radius`;
    scene.add(mesh);

    const body = { ...data, classification: data.kind, position, radiusAU, mesh };
    bodies.set(body.id, body);
    destinations.set(body.id, body);
    if (data.orbitKm > 0) {
      orbitGuides.set(data.id, addOrbitLine(scene, position, new THREE.Vector3(), 0x9aafba, 0.2));
    }
    if (data.id === "earth") addEarthAtmosphere(scene, bodies, radiusAU);
    if (data.id === "saturn") addSaturnRings(scene, onTextureError, position, radiusAU);
  }

  addMoon(context, orbitGuides);

  return (id, position, center = new THREE.Vector3()) => {
    const guide = orbitGuides.get(id);
    if (!guide) return;
    guide.geometry.setFromPoints(createOrbitGuidePoints(center, position));
    guide.geometry.computeBoundingSphere();
  };
}

function addMoon(context, orbitGuides) {
  const { scene, bodies, destinations, onTextureError } = context;
  const earth = bodies.get("earth");
  const fallbackRadiusAU = 1737.4 / AU_KM;
  const moonTexture = new THREE.TextureLoader().load("/assets/moon-lroc-color.jpg", undefined, undefined, onTextureError);
  moonTexture.colorSpace = THREE.SRGBColorSpace;
  const moonMesh = new THREE.Mesh(
    new THREE.SphereGeometry(fallbackRadiusAU, 40, 28),
    new THREE.MeshStandardMaterial({ map: moonTexture, roughness: 1 })
  );
  moonMesh.position.copy(earth.position);
  moonMesh.visible = false;
  moonMesh.name = "Moon · awaiting fixed JPL Horizons snapshot";
  scene.add(moonMesh);
  const meanMoonPosition = earth.position.clone().add(new THREE.Vector3(MOON_MEAN_ORBIT_KM / AU_KM, 0, 0));
  orbitGuides.set("moon", addOrbitLine(scene, meanMoonPosition, earth.position, 0x9ca9aa, 0.28));
  const moonBody = {
    id: "moon",
    legacyId: "moon",
    name: "Moon",
    kind: "Natural satellite",
    position: earth.position.clone(),
    radiusAU: fallbackRadiusAU,
    navigationRadiusAU: fallbackRadiusAU,
    orbitKm: null,
    distanceReferenceName: "Earth",
    positionQuality: "snapshot-pending",
    source: null,
    sourceFrameMetadata: {
      source: null,
      dataEpoch: null,
      referenceBodyId: null,
      referenceFrame: null,
      orbitEpochTdbJD: null,
      snapshotEpochTdbJD: null,
      approximation: "Snapshot loading; no destination position is available yet."
    },
    mesh: moonMesh
  };
  bodies.set("moon", moonBody);
  destinations.set("moon", moonBody);
  loadMoonCatalogRecord(context, moonBody, context.moonRecord);
}

function loadMoonCatalogRecord(context, moonBody, record) {
  try {
    if (!record) {
      console.warn("Moon catalog record unavailable; the Moon surface remains hidden.");
      return;
    }
    const moon = createDestinationAdapter({
      bodies: context.bodies,
      destinations: context.destinations,
      epochTdbJD: 2461354.5,
      Vector3: THREE.Vector3
    }).fromRecord(record);
    if (!moon?.position?.isVector3) {
      console.warn("Moon catalog snapshot unavailable; the Moon surface remains hidden.");
      return;
    }

    const moonRadiusAU = moon.radiusAU ?? moonBody.radiusAU;
    if (moonRadiusAU !== moonBody.radiusAU) {
      moonBody.mesh.geometry.dispose();
      moonBody.mesh.geometry = new THREE.SphereGeometry(moonRadiusAU, 40, 28);
    }
    moonBody.mesh.position.copy(moon.position);
    moonBody.mesh.visible = true;
    moonBody.mesh.name = "Moon · fixed JPL Horizons snapshot · ICRF / TDB";
    Object.assign(moonBody, moon, {
      id: "moon",
      legacyId: "moon",
      catalogId: record.id,
      radiusAU: moonRadiusAU,
      position: moon.position,
      mesh: moonBody.mesh
    });
  } catch (error) {
    console.error("Unable to load the Moon's fixed catalog snapshot; the Moon surface remains hidden.", error);
  }
}

function addEarthAtmosphere(scene, bodies, radiusAU) {
  const atmosphere = new THREE.Mesh(
    new THREE.SphereGeometry(radiusAU * 1.035, 48, 32),
    new THREE.ShaderMaterial({
      vertexShader: `
        varying float vRim;
        void main() {
          vec3 normalView = normalize(normalMatrix * normal);
          vec3 positionView = (modelViewMatrix * vec4(position, 1.0)).xyz;
          vRim = pow(1.0 - max(dot(normalView, normalize(-positionView)), 0.0), 2.7);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying float vRim;
        void main() {
          gl_FragColor = vec4(0.27, 0.72, 0.91, vRim * 0.52);
        }
      `,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true
    })
  );
  atmosphere.position.copy(bodies.get("earth").position);
  atmosphere.name = "Illustrative atmospheric rim";
  scene.add(atmosphere);
}

function addOrbitLine(parent, position, center, color, opacity) {
  const line = new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints(createOrbitGuidePoints(center, position)),
    new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false, toneMapped: false })
  );
  line.name = "Schematic circular snapshot-distance guide; not an ephemeris";
  parent.add(line);
  return line;
}

export function createOrbitGuidePoints(center, position) {
  const radial = position.clone().sub(center);
  const radius = radial.length();
  if (radius === 0) return Array.from({ length: 256 }, () => center.clone());
  radial.multiplyScalar(1 / radius);

  const referenceAxis = Math.abs(radial.y) < 0.9
    ? new THREE.Vector3(0, 1, 0)
    : new THREE.Vector3(1, 0, 0);
  const tangent = radial.clone().cross(referenceAxis).normalize();
  return Array.from({ length: 256 }, (_, index) => {
    const angle = (index / 256) * Math.PI * 2;
    return center.clone()
      .addScaledVector(radial, Math.cos(angle) * radius)
      .addScaledVector(tangent, Math.sin(angle) * radius);
  });
}

function addSaturnRings(scene, onTextureError, position, radiusAU) {
  const ringTexture = new THREE.TextureLoader().load("/assets/2k_saturn_ring_alpha.png", undefined, undefined, onTextureError);
  const rings = new THREE.Mesh(
    new THREE.RingGeometry(radiusAU * 1.25, radiusAU * 2.25, 96),
    new THREE.MeshStandardMaterial({ map: ringTexture, alphaMap: ringTexture, color: 0xe7d5b6, side: THREE.DoubleSide, transparent: true, depthWrite: false, roughness: 1 })
  );
  rings.rotation.x = -Math.PI / 2;
  rings.position.copy(position);
  rings.name = "Saturn rings · dimensions illustrative";
  scene.add(rings);
}
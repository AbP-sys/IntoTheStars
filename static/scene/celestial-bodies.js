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
    const isSun = data.id === "sun";
    const texture = new THREE.TextureLoader().load(`/assets/${data.texture}`, undefined, undefined, onTextureError);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = renderer.capabilities.getMaxAnisotropy();

    const material = isSun
      ? new THREE.MeshBasicMaterial({ map: texture, toneMapped: false })
      : new THREE.MeshStandardMaterial({ map: texture, roughness: 0.9, metalness: 0 });
    if (isSun) material.color.setRGB(1.35, 1.35, 1.35);
    if (data.id === "mercury") material.color.setScalar(0.45);
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(radiusAU, 48, 32), material);
    mesh.position.copy(position);
    mesh.name = `${data.name} · true mean radius`;
    scene.add(mesh);
    if (isSun) addSunGlow(scene, position, radiusAU);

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

const RAY_FADE_START_AU = 0.8;
const RAY_FADE_END_AU = 1;

function addSunGlow(scene, position, radiusAU) {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 1024;
  const context = canvas.getContext("2d");
  const center = 512;
  const halo = context.createRadialGradient(center, center, 0, center, center, center);
  halo.addColorStop(0, "rgba(255, 255, 255, 1)");
  halo.addColorStop(0.018, "rgba(255, 255, 255, 0.95)");
  halo.addColorStop(0.055, "rgba(255, 250, 235, 0.42)");
  halo.addColorStop(0.16, "rgba(225, 235, 255, 0.12)");
  halo.addColorStop(0.55, "rgba(205, 220, 255, 0.012)");
  halo.addColorStop(1, "rgba(205, 220, 255, 0)");
  context.fillStyle = halo;
  context.fillRect(0, 0, canvas.width, canvas.height);

  const rayCanvas = document.createElement("canvas");
  rayCanvas.width = 512;
  rayCanvas.height = 32;
  const rayContext = rayCanvas.getContext("2d");
  const rayPixels = rayContext.createImageData(rayCanvas.width, rayCanvas.height);
  for (let x = 0; x < rayCanvas.width; x += 1) {
    const progress = x / (rayCanvas.width - 1);
    const width = 2.6 - progress * 1.8;
    const fade = (1 - progress) ** 1.25;
    for (let y = 0; y < rayCanvas.height; y += 1) {
      const offset = (y + 0.5 - rayCanvas.height / 2) / width;
      const pixel = (y * rayCanvas.width + x) * 4;
      rayPixels.data[pixel] = 255;
      rayPixels.data[pixel + 1] = 250;
      rayPixels.data[pixel + 2] = 240;
      rayPixels.data[pixel + 3] = 255 * fade * Math.exp(-0.5 * offset * offset);
    }
  }
  rayContext.putImageData(rayPixels, 0, 0);

  const starburstCanvas = document.createElement("canvas");
  starburstCanvas.width = canvas.width;
  starburstCanvas.height = canvas.height;
  const starburstContext = starburstCanvas.getContext("2d");
  const lengths = [1, 0.48, 0.83, 0.43, 0.92, 0.62, 0.51, 0.8, 0.86, 0.5, 0.88, 0.6];
  starburstContext.globalCompositeOperation = "lighter";
  for (let index = 0; index < lengths.length; index += 1) {
    starburstContext.save();
    starburstContext.translate(center, center);
    starburstContext.rotate(index * Math.PI * 2 / lengths.length + 0.08);
    starburstContext.globalAlpha = index % 3 === 0 ? 1 : 0.75;
    starburstContext.drawImage(rayCanvas, 0, -rayCanvas.height / 2, center * lengths[index] * 0.49, rayCanvas.height);
    starburstContext.restore();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: texture,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    toneMapped: false
  }));
  const starburstTexture = new THREE.CanvasTexture(starburstCanvas);
  starburstTexture.colorSpace = THREE.SRGBColorSpace;
  const starburst = new THREE.Sprite(glow.material.clone());
  starburst.material.map = starburstTexture;
  const baseSize = radiusAU * 160;
  const cameraOffset = new THREE.Vector3();
  const glareAxis = new THREE.Vector3(1, 1, 1).normalize();
  const projectedCenter = new THREE.Vector3();
  const projectedAxis = new THREE.Vector3();
  glow.name = "Illustrative camera-style solar glare";
  starburst.name = "Illustrative solar diffraction spikes";
  for (const sprite of [glow, starburst]) {
    sprite.position.copy(position);
    sprite.scale.set(baseSize, baseSize, 1);
    sprite.renderOrder = 10;
    sprite.onBeforeRender = (_renderer, _scene, camera) => {
      cameraOffset.subVectors(camera.position, position);
      const distance = cameraOffset.length();
      const size = Math.min(baseSize, distance * 0.8);
      // Ray length is bounded from 0.65 to 1.35 times its one-AU baseline.
      const rayScale = 0.65 + 0.7 * distance / (distance + 1);
      const spriteSize = sprite === starburst ? size * rayScale : size;
      sprite.scale.set(spriteSize, spriteSize, 1);
      sprite.material.opacity = THREE.MathUtils.smoothstep(distance / radiusAU, 1, 15);
      if (sprite === starburst) sprite.material.opacity *= THREE.MathUtils.smoothstep(distance, RAY_FADE_START_AU, RAY_FADE_END_AU);
      if (distance > radiusAU) {
        projectedCenter.copy(position).project(camera);
        projectedAxis.copy(position).addScaledVector(glareAxis, Math.min(radiusAU, distance * 0.001)).project(camera);
        const x = (projectedAxis.x - projectedCenter.x) * camera.aspect;
        const y = projectedAxis.y - projectedCenter.y;
        if (x * x + y * y > 1e-12) {
          // Follow a projected world direction with a gentle view-angle twist.
          sprite.material.rotation = Math.atan2(-x, y)
            + 0.5 * (Math.atan(projectedCenter.x * camera.aspect) + Math.atan(projectedCenter.y));
        }
      }
      // Put the glare just in front of the disc while retaining depth testing against other bodies.
      if (distance > 0) sprite.position.copy(position).addScaledVector(cameraOffset, Math.min(radiusAU * 1.01, distance * 0.5) / distance);
      sprite.updateMatrixWorld();
    };
    scene.add(sprite);
  }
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
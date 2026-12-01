import * as THREE from "three";
import { queryNearby } from "./spatial-index.js";

export const BODY_RENDERER_DEFAULTS = Object.freeze({
  maxDistanceAU: 100,
  maxVisiblePoints: 8192,
  maxDetailedBodies: 256,
  detailedEnterDistanceAU: 0.08,
  detailedExitDistanceAU: 0.1,
  detailedEnterPixelRadius: 1.5,
  detailedExitPixelRadius: 1.25,
  crossfadeDurationMs: 350,
  pointSizePixels: 3
});

const DEFAULT_POINT_COLOR = 0xc3dce6;
const SELECTED_COLOR = 0xffd18a;
const APPROACH_COLOR = 0x7de2f1;
const AU_KM = 149597870.7;
const ILLUSTRATIVE_MIN_RADIUS_KM = 200;
const ILLUSTRATIVE_TINT = 0x9a9892;
const HAZE_SCALE = 1.04;

export function createBodyRenderer({ scene, ...options } = {}) {
  if (!scene?.add || !scene?.remove) throw new TypeError("A THREE.Scene is required");

  const settings = { ...BODY_RENDERER_DEFAULTS, ...options };
  validateSettings(settings);

  const pointPositions = new Float32Array(settings.maxVisiblePoints * 3);
  const pointColors = new Float32Array(settings.maxVisiblePoints * 3);
  const pointOpacities = new Float32Array(settings.maxVisiblePoints);
  const pointGeometry = new THREE.BufferGeometry();
  pointGeometry.setAttribute("position", new THREE.BufferAttribute(pointPositions, 3).setUsage(THREE.DynamicDrawUsage));
  pointGeometry.setAttribute("pointColor", new THREE.BufferAttribute(pointColors, 3).setUsage(THREE.DynamicDrawUsage));
  pointGeometry.setAttribute("pointOpacity", new THREE.BufferAttribute(pointOpacities, 1).setUsage(THREE.DynamicDrawUsage));

  const pointMaterial = new THREE.ShaderMaterial({
    uniforms: { uPointSize: { value: settings.pointSizePixels } },
    vertexShader: `
      attribute vec3 pointColor;
      attribute float pointOpacity;
      uniform float uPointSize;
      varying vec3 vColor;
      varying float vOpacity;
      void main() {
        vColor = pointColor;
        vOpacity = pointOpacity;
        vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * viewPosition;
        gl_PointSize = uPointSize;
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vOpacity;
      void main() {
        vec2 point = gl_PointCoord * 2.0 - 1.0;
        if (dot(point, point) > 1.0) discard;
        gl_FragColor = vec4(vColor, vOpacity);
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    toneMapped: false
  });
  const points = new THREE.Points(pointGeometry, pointMaterial);
  points.name = "Catalog bodies · bounded point batch";
  points.frustumCulled = false;

  const detailedGeometry = new THREE.SphereGeometry(1, 12, 8);
  detailedGeometry.setAttribute(
    "instanceOpacity",
    new THREE.InstancedBufferAttribute(new Float32Array(settings.maxDetailedBodies), 1)
  );
  const detailedMaterial = new THREE.ShaderMaterial({
    vertexShader: `
      attribute vec3 instanceColor;
      attribute float instanceOpacity;
      varying vec3 vColor;
      varying float vOpacity;
      void main() {
        vColor = instanceColor;
        vOpacity = instanceOpacity;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vOpacity;
      void main() {
        gl_FragColor = vec4(vColor, vOpacity);
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    toneMapped: false
  });
  const detailed = new THREE.InstancedMesh(detailedGeometry, detailedMaterial, settings.maxDetailedBodies);
  detailed.name = "Major catalog bodies · bounded instanced spheres";
  detailed.count = 0;
  detailed.frustumCulled = false;

  scene.add(points, detailed);

  const transitions = new Map();
  // One shared high-detail geometry; only one close-up target (and so one map) exists at a time.
  const moonGeometry = new THREE.SphereGeometry(1, 96, 64);
  const textureLoader = settings.textureLoader ?? new THREE.TextureLoader();
  const getMoonTexture = settings.getMoonTexture ?? (() => null);
  const frustum = new THREE.Frustum();
  const viewProjection = new THREE.Matrix4();
  const temporaryObject = new THREE.Object3D();
  const temporaryColor = new THREE.Color();
  let disposed = false;
  let moonTarget = null;
  let textureLoadInFlight = false;
  let queuedTextureRequest = null;

  function clearMoonTarget() {
    queuedTextureRequest = null;
    if (!moonTarget) return;
    if (moonTarget.mesh) {
      scene.remove(moonTarget.mesh);
      moonTarget.mesh.material.map?.dispose();
      moonTarget.mesh.material.dispose();
      if (moonTarget.haze) moonTarget.haze.material.dispose();
    }
    moonTarget = null;
  }

  function closeUpState() {
    if (!moonTarget) return null;
    const { id, kind, label, hasHaze, mesh, failed } = moonTarget;
    return {
      id,
      kind,
      label,
      hasHaze,
      textureLoaded: kind === "textured" && Boolean(mesh),
      textureFailed: Boolean(failed),
      illustrativeSurface: kind === "illustrative" || Boolean(failed)
    };
  }

  function createCloseUpMesh(material, info) {
    const mesh = new THREE.Mesh(moonGeometry, material);
    mesh.visible = false;
    mesh.frustumCulled = false;
    if (Number.isFinite(info?.tiltDeg)) mesh.rotation.z = THREE.MathUtils.degToRad(info.tiltDeg);
    if (info?.haze) {
      const hazeMaterial = new THREE.MeshBasicMaterial({
        color: info.haze.color ?? 0xffffff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const haze = new THREE.Mesh(moonGeometry, hazeMaterial);
      haze.scale.setScalar(HAZE_SCALE);
      haze.frustumCulled = false;
      mesh.add(haze);
      return { mesh, haze };
    }
    return { mesh, haze: null };
  }

  function updateMoonTarget(records, observer) {
    let record = null;
    let textureInfo = null;
    for (const candidate of records) {
      const radius = candidate && !candidate.legacyId && !candidate.radiusIsFallback
        ? bodyRadius(candidate, settings.radiusToWorldScale ?? 1) : 0;
      if (!radius || toVector3(candidate.position).distanceTo(observer) > settings.detailedExitDistanceAU) continue;
      const catalogId = candidate.catalogId ?? candidate.catalogRecord?.id ?? candidate.id;
      const info = getMoonTexture(catalogId);
      if (info?.path && info.status !== "illustrative") {
        record = candidate;
        textureInfo = info;
        break;
      }
      if (!record && bodyRadiusKm(candidate) >= ILLUSTRATIVE_MIN_RADIUS_KM) record = candidate;
    }
    if (!record) {
      clearMoonTarget();
      return;
    }
    const kind = textureInfo ? "textured" : "illustrative";
    if (moonTarget?.id === record.id && moonTarget.kind === kind && moonTarget.path === (textureInfo?.path ?? null)) return;
    clearMoonTarget();
    const target = {
      id: record.id,
      kind,
      path: textureInfo?.path ?? null,
      label: textureInfo?.label ?? null,
      hasHaze: Boolean(textureInfo?.haze),
      hazeOpacity: THREE.MathUtils.clamp(textureInfo?.haze?.opacity ?? 0.25, 0, 1),
      mesh: null,
      haze: null,
      failed: false
    };
    moonTarget = target;
    if (kind === "illustrative") {
      // Smooth neutral sphere only; no surface detail is invented.
      const material = new THREE.MeshStandardMaterial({ color: ILLUSTRATIVE_TINT, roughness: 1, metalness: 0, transparent: true, opacity: 0, depthWrite: false });
      attachCloseUp(target, createCloseUpMesh(material, null));
      return;
    }
    requestTexture(target, textureInfo);
  }

  function requestTexture(target, textureInfo) {
    if (disposed || moonTarget !== target) return;
    if (textureLoadInFlight) {
      queuedTextureRequest = { target, textureInfo };
      return;
    }

    textureLoadInFlight = true;
    Promise.resolve().then(() => textureLoader.loadAsync(target.path)).then((texture) => {
      if (disposed || moonTarget !== target) {
        texture.dispose();
        return;
      }
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.generateMipmaps = true;
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.magFilter = THREE.LinearFilter;
      if (Number.isFinite(settings.textureAnisotropy)) texture.anisotropy = settings.textureAnisotropy;
      const material = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.9, metalness: 0, transparent: true, opacity: 0, depthWrite: false });
      attachCloseUp(target, createCloseUpMesh(material, textureInfo));
    }).catch(() => {
      if (moonTarget === target) target.failed = true;
    }).finally(() => {
      textureLoadInFlight = false;
      const next = queuedTextureRequest;
      queuedTextureRequest = null;
      if (next && moonTarget === next.target && !disposed) requestTexture(next.target, next.textureInfo);
    });
  }

  function attachCloseUp(target, { mesh, haze }) {
    target.mesh = mesh;
    target.haze = haze;
    scene.add(mesh);
  }

  function update({ index, observerPosition, camera = null, viewportHeight = null, selected = null, approaching = null, timeMs = 0 } = {}) {
    if (disposed) throw new Error("This body renderer has been disposed");
    if (!index || !observerPosition) throw new TypeError("index and observerPosition are required");

    const observer = toVector3(observerPosition);
    updateMoonTarget([approaching, selected], observer);
    const queryLimit = Math.min(index.size, Math.max(settings.maxVisiblePoints * 4, settings.maxDetailedBodies * 4));
    const candidates = queryNearby(index, observer, settings.maxDistanceAU, queryLimit)
      .filter((record) => !record.legacyId);
    const candidateIds = new Set(candidates.map((record) => record.id));
    for (const priorityRecord of [selected, approaching]) {
      if (priorityRecord && !priorityRecord.legacyId && !candidateIds.has(priorityRecord.id)) {
        candidates.push(priorityRecord);
        candidateIds.add(priorityRecord.id);
      }
    }

    if (camera) {
      camera.updateMatrixWorld();
      viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(viewProjection);
    }
    const projectionHeight = resolveViewportHeight(viewportHeight);

    const visible = [];
    for (const record of candidates) {
      const position = toVector3(record.position);
      const dx = position.x - observer.x;
      const dy = position.y - observer.y;
      const dz = position.z - observer.z;
      const distance = Math.hypot(dx, dy, dz);
      const isSelected = record.id === selected?.id;
      const isApproaching = record.id === approaching?.id;
      const radius = bodyRadius(record, settings.radiusToWorldScale ?? 1);
      const isDetailed = isDetailedRecord(record) || radius > 0;
      if (camera && !frustum.intersectsSphere(new THREE.Sphere(position, radius))
        && !isSelected && !isApproaching) continue;
      const apparentRadiusPixels = camera && isDetailed
        ? projectedRadiusPixels(radius, position, camera, projectionHeight)
        : Infinity;
      visible.push({ record, position, distance, radius, apparentRadiusPixels, isSelected, isApproaching, isDetailed });
    }

    visible.sort((first, second) => priorityRank(first) - priorityRank(second)
      || first.distance - second.distance);

    const activeTransitionIds = new Set();
    const pointAttribute = pointGeometry.getAttribute("position");
    const colorAttribute = pointGeometry.getAttribute("pointColor");
    const opacityAttribute = pointGeometry.getAttribute("pointOpacity");
    let pointCount = 0;
    let detailedCount = 0;

    for (const item of visible) {
      const { record, position, distance, radius, apparentRadiusPixels, isSelected, isApproaching, isDetailed } = item;
      const forceTrueSize = radius > 0 && (isSelected || isApproaching)
        && distance <= settings.detailedExitDistanceAU;
      const detailOpacity = isDetailed
        ? getDetailOpacity(record.id, distance, apparentRadiusPixels, timeMs, transitions, settings, forceTrueSize)
        : 0;
      if (isDetailed) activeTransitionIds.add(record.id);

      if (detailOpacity < 1 && pointCount < settings.maxVisiblePoints) {
        const offset = pointCount * 3;
        pointPositions[offset] = position.x;
        pointPositions[offset + 1] = position.y;
        pointPositions[offset + 2] = position.z;
        temporaryColor.set(isSelected ? SELECTED_COLOR : isApproaching ? APPROACH_COLOR : record.color ?? DEFAULT_POINT_COLOR);
        temporaryColor.toArray(pointColors, offset);
        pointOpacities[pointCount] = 1 - detailOpacity;
        pointCount += 1;
      }

      const moonMesh = moonTarget?.id === record.id ? moonTarget.mesh : null;
      if (moonMesh) {
        moonMesh.position.copy(position);
        moonMesh.scale.setScalar(radius);
        moonMesh.material.opacity = detailOpacity;
        moonMesh.material.depthWrite = detailOpacity >= 1;
        moonMesh.visible = detailOpacity > 0;
        if (moonTarget.haze) moonTarget.haze.material.opacity = moonTarget.hazeOpacity * detailOpacity;
      }

      if (!moonMesh && detailOpacity > 0 && detailedCount < settings.maxDetailedBodies) {
        temporaryObject.position.copy(position);
        temporaryObject.quaternion.identity();
        temporaryObject.scale.setScalar(radius);
        temporaryObject.updateMatrix();
        detailed.setMatrixAt(detailedCount, temporaryObject.matrix);
        temporaryColor.set(isSelected ? SELECTED_COLOR : isApproaching ? APPROACH_COLOR : record.color ?? DEFAULT_POINT_COLOR);
        detailed.setColorAt(detailedCount, temporaryColor);
        detailedGeometry.getAttribute("instanceOpacity").array[detailedCount] = detailOpacity;
        detailedCount += 1;
      }
    }

    for (const id of transitions.keys()) {
      if (!activeTransitionIds.has(id)) transitions.delete(id);
    }

    pointGeometry.setDrawRange(0, pointCount);
    pointAttribute.needsUpdate = true;
    colorAttribute.needsUpdate = true;
    opacityAttribute.needsUpdate = true;
    detailed.count = detailedCount;
    detailed.instanceMatrix.needsUpdate = true;
    if (detailed.instanceColor) detailed.instanceColor.needsUpdate = true;
    detailedGeometry.getAttribute("instanceOpacity").needsUpdate = true;

    return { candidateCount: candidates.length, pointCount, detailedCount, closeUp: closeUpState() };
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    clearMoonTarget();
    scene.remove(points, detailed);
    pointGeometry.dispose();
    pointMaterial.dispose();
    detailedGeometry.dispose();
    detailedMaterial.dispose();
    moonGeometry.dispose();
    transitions.clear();
  }

  return { update, dispose, points, detailed, getCloseUpState: closeUpState };
}

function validateSettings(settings) {
  for (const key of ["maxDistanceAU", "detailedEnterDistanceAU", "detailedExitDistanceAU", "detailedEnterPixelRadius", "detailedExitPixelRadius", "crossfadeDurationMs", "pointSizePixels"]) {
    if (!Number.isFinite(settings[key]) || settings[key] < 0) throw new RangeError(`${key} must be a non-negative finite number`);
  }
  for (const key of ["maxVisiblePoints", "maxDetailedBodies"]) {
    if (!Number.isInteger(settings[key]) || settings[key] < 1) throw new RangeError(`${key} must be a positive integer`);
  }
  if (settings.detailedExitDistanceAU <= settings.detailedEnterDistanceAU) {
    throw new RangeError("detailedExitDistanceAU must be greater than detailedEnterDistanceAU");
  }
  if (settings.detailedExitPixelRadius >= settings.detailedEnterPixelRadius) {
    throw new RangeError("detailedExitPixelRadius must be less than detailedEnterPixelRadius");
  }
}

function toVector3(position) {
  if (position?.isVector3) return position;
  if (Array.isArray(position) || ArrayBuffer.isView(position)) return new THREE.Vector3(position[0], position[1], position[2]);
  return new THREE.Vector3(position.x, position.y, position.z);
}

function bodyRadius(record, scale) {
  const radius = record.radiusAU ?? record.radius;
  return Number.isFinite(radius) && radius > 0 && Number.isFinite(scale) && scale > 0
    ? radius * scale
    : 0;
}

function bodyRadiusKm(record) {
  if (Number.isFinite(record.radiusKm) && record.radiusKm > 0) return record.radiusKm;
  const radiusAU = record.radiusAU ?? record.radius;
  return Number.isFinite(radiusAU) && radiusAU > 0 ? radiusAU * AU_KM : 0;
}

function isDetailedRecord(record) {
  return record.renderTier === "major" || record.renderTier === "detailed" || record.isMajor === true;
}

function priorityRank(item) {
  if (item.isSelected) return 0;
  if (item.isApproaching) return 1;
  return 2;
}

function getDetailOpacity(id, distance, apparentRadiusPixels, timeMs, transitions, settings, forceTrueSize) {
  let transition = transitions.get(id);
  if (!transition) {
    const detailed = forceTrueSize || (distance <= settings.detailedEnterDistanceAU
      && apparentRadiusPixels >= settings.detailedEnterPixelRadius);
    transition = { detailed, from: 0, to: Number(detailed), startedAt: timeMs };
    transitions.set(id, transition);
  } else {
    const shouldBeDetailed = forceTrueSize || (transition.detailed
      ? distance < settings.detailedExitDistanceAU
        && apparentRadiusPixels > settings.detailedExitPixelRadius
      : distance <= settings.detailedEnterDistanceAU
        && apparentRadiusPixels >= settings.detailedEnterPixelRadius);
    if (shouldBeDetailed !== transition.detailed) {
      const currentOpacity = transitionValue(transition, timeMs, settings.crossfadeDurationMs);
      transition.detailed = shouldBeDetailed;
      transition.from = currentOpacity;
      transition.to = Number(shouldBeDetailed);
      transition.startedAt = timeMs;
    }
  }
  return transitionValue(transition, timeMs, settings.crossfadeDurationMs);
}

function resolveViewportHeight(viewportHeight) {
  if (Number.isFinite(viewportHeight) && viewportHeight > 0) return viewportHeight;
  if (typeof window !== "undefined" && Number.isFinite(window.innerHeight) && window.innerHeight > 0) {
    return window.innerHeight * Math.min(window.devicePixelRatio || 1, 1.7);
  }
  return 1;
}

function projectedRadiusPixels(radius, position, camera, viewportHeight) {
  const matrix = camera.matrixWorldInverse.elements;
  const viewZ = position.x * matrix[2] + position.y * matrix[6] + position.z * matrix[10] + matrix[14];
  const depth = camera.isPerspectiveCamera ? Math.max(-viewZ, camera.near) : 1;
  return radius * Math.abs(camera.projectionMatrix.elements[5]) * viewportHeight / (2 * depth);
}

function transitionValue(transition, timeMs, durationMs) {
  if (durationMs === 0) return transition.to;
  const progress = THREE.MathUtils.clamp((timeMs - transition.startedAt) / durationMs, 0, 1);
  return transition.from + (transition.to - transition.from) * progress;
}
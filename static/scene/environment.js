import * as THREE from "three";
import { CAMERA_TRAIL_AU } from "/data/solar-system.js";
import {
  AMBIENT_LIGHT_COLOR,
  AMBIENT_LIGHT_INTENSITY,
  SUNLIGHT_COLOR,
  SUNLIGHT_DECAY,
  SUNLIGHT_INTENSITY
} from "./lighting.js";

const BASE_CAMERA_FOV = 60;
const CAMERA_SPRING_RATE = 32;
const CAMERA_EFFECT_DURATION_MS = 1000;

export function addEnvironment({ scene, onTextureError }) {
  addBackground(scene, onTextureError);
  addLighting(scene);
  addStars(scene);
}

export function createCameraMotion(camera, ship, reducedMotion) {
  const offset = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const targetPosition = new THREE.Vector3();
  const targetAim = new THREE.Vector3();
  const springPosition = new THREE.Vector3();
  const cameraAim = new THREE.Vector3();
  const displayedAim = new THREE.Vector3();
  const previousShipPosition = new THREE.Vector3();
  const shipMovement = new THREE.Vector3();
  const positionVelocity = new THREE.Vector3();
  const aimVelocity = new THREE.Vector3();
  const springError = new THREE.Vector3();
  const springChange = new THREE.Vector3();
  let previousTime = null;
  let cameraEffectStartedAt = null;
  let cameraCueLatched = false;
  let cameraEffectFovOffset = 0;
  let startingFovOffset = 0;

  function getTargets() {
    offset.set(0, CAMERA_TRAIL_AU * 0.22, CAMERA_TRAIL_AU).applyQuaternion(ship.quaternion);
    targetPosition.copy(ship.position).add(offset);
    forward.set(0, 0, -1).applyQuaternion(ship.quaternion);
    targetAim.copy(ship.position).addScaledVector(forward, CAMERA_TRAIL_AU * 0.8);
  }

  function snapToShip() {
    getTargets();
    camera.position.copy(targetPosition);
    springPosition.copy(targetPosition);
    cameraAim.copy(targetAim);
    displayedAim.copy(targetAim);
    previousShipPosition.copy(ship.position);
    camera.lookAt(targetAim);
    positionVelocity.set(0, 0, 0);
    aimVelocity.set(0, 0, 0);
    camera.fov = BASE_CAMERA_FOV;
    camera.updateProjectionMatrix();
  }

  function update({ acceleration = 0, braking = 0, motionReset = false } = {}, time = 0) {
    getTargets();
    if (motionReset || reducedMotion) {
      camera.position.copy(targetPosition);
      springPosition.copy(targetPosition);
      cameraAim.copy(targetAim);
      displayedAim.copy(targetAim);
      previousShipPosition.copy(ship.position);
      camera.lookAt(targetAim);
      positionVelocity.set(0, 0, 0);
      aimVelocity.set(0, 0, 0);
      camera.fov = BASE_CAMERA_FOV;
      camera.updateProjectionMatrix();
      cameraEffectStartedAt = null;
      cameraCueLatched = false;
      cameraEffectFovOffset = 0;
      startingFovOffset = 0;
      previousTime = time;
      return;
    }

    const hasMotionCue = acceleration > 0.02 || braking > 0.02;
    if (!hasMotionCue) cameraCueLatched = false;
    else if (!cameraCueLatched) {
      cameraCueLatched = true;
      cameraEffectStartedAt = time;
      cameraEffectFovOffset = acceleration * 3.2 - braking * 2.6;
      startingFovOffset = camera.fov - BASE_CAMERA_FOV;
      springPosition.copy(camera.position);
      cameraAim.copy(displayedAim);
      positionVelocity.set(0, 0, 0);
      aimVelocity.set(0, 0, 0);
    }

    const effectElapsed = cameraEffectStartedAt === null ? CAMERA_EFFECT_DURATION_MS : time - cameraEffectStartedAt;
    const effectActive = effectElapsed < CAMERA_EFFECT_DURATION_MS;
    const deltaSeconds = previousTime === null ? 0 : THREE.MathUtils.clamp((time - previousTime) / 1000, 0, 0.05);
    shipMovement.subVectors(ship.position, previousShipPosition);
    previousShipPosition.copy(ship.position);
    if (cameraEffectStartedAt !== null && !effectActive) {
      camera.position.copy(targetPosition);
      springPosition.copy(targetPosition);
      cameraAim.copy(targetAim);
      positionVelocity.set(0, 0, 0);
      aimVelocity.set(0, 0, 0);
      cameraEffectStartedAt = null;
      cameraEffectFovOffset = 0;
      startingFovOffset = 0;
    } else if (effectActive) {
      springPosition.add(shipMovement);
      cameraAim.add(shipMovement);
      if (deltaSeconds > 0) {
        applyCameraSpring(springPosition, targetPosition, positionVelocity, deltaSeconds);
        applyCameraSpring(cameraAim, targetAim, aimVelocity, deltaSeconds);
      }
      const progress = THREE.MathUtils.clamp(effectElapsed / CAMERA_EFFECT_DURATION_MS, 0, 1);
      const followBlend = THREE.MathUtils.smoothstep(progress, 0, 1);
      camera.position.copy(springPosition).lerp(targetPosition, followBlend);
      displayedAim.copy(cameraAim).lerp(targetAim, followBlend);
    } else {
      camera.position.copy(targetPosition);
      springPosition.copy(targetPosition);
      cameraAim.copy(targetAim);
      positionVelocity.set(0, 0, 0);
      aimVelocity.set(0, 0, 0);
    }

    previousTime = time;
    if (!effectActive) displayedAim.copy(targetAim);
    camera.lookAt(effectActive ? displayedAim : targetAim);
    const progress = THREE.MathUtils.clamp(effectElapsed / CAMERA_EFFECT_DURATION_MS, 0, 1);
    const envelope = effectActive ? Math.sin(Math.PI * progress) ** 2 : 0;
    const remaining = effectActive ? 1 - THREE.MathUtils.smoothstep(progress, 0, 1) : 0;
    camera.fov = BASE_CAMERA_FOV + startingFovOffset * remaining + cameraEffectFovOffset * envelope;
    camera.updateProjectionMatrix();
  }

  function applyCameraSpring(current, target, velocity, deltaSeconds) {
    springError.subVectors(current, target);
    springChange.copy(velocity).addScaledVector(springError, CAMERA_SPRING_RATE).multiplyScalar(deltaSeconds);
    const decay = Math.exp(-CAMERA_SPRING_RATE * deltaSeconds);
    current.copy(target).add(springError.add(springChange).multiplyScalar(decay));
    velocity.addScaledVector(springChange, -CAMERA_SPRING_RATE).multiplyScalar(decay);
  }

  snapToShip();
  return {
    update,
    reset: snapToShip,
    setReducedMotion(value) {
      reducedMotion = value;
      if (reducedMotion) snapToShip();
    }
  };
}

export function resizeScene({ root, renderer, camera }) {
  const width = root.clientWidth;
  const height = root.clientHeight;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height);
}

function addLighting(scene) {
  scene.add(new THREE.AmbientLight(AMBIENT_LIGHT_COLOR, AMBIENT_LIGHT_INTENSITY));
  const sunlight = new THREE.PointLight(SUNLIGHT_COLOR, SUNLIGHT_INTENSITY, 0, SUNLIGHT_DECAY);
  sunlight.position.set(0, 0, 0);
  sunlight.name = "Sunlight · point source at the heliocentric origin";
  scene.add(sunlight);
}

function addBackground(scene, onTextureError) {
  const textureLoader = new THREE.TextureLoader();
  const applySkyTexture = (skyTexture) => {
    skyTexture.colorSpace = THREE.SRGBColorSpace;
    skyTexture.mapping = THREE.EquirectangularReflectionMapping;
    scene.background = skyTexture;
  };
  textureLoader.load(
    "/assets/milky-way-panorama-1.jpg",
    applySkyTexture,
    undefined,
    () => textureLoader.load("/assets/2k_stars_milky_way.jpg", applySkyTexture, undefined, onTextureError)
  );
}

function addStars(scene) {
  let seed = 17361;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const positions = new Float32Array(1600 * 3);

  for (let index = 0; index < 1600; index += 1) {
    const radius = 95 + random() * 15;
    const vertical = random() * 2 - 1;
    const angle = random() * Math.PI * 2;
    const horizontal = Math.sqrt(1 - vertical * vertical);
    positions[index * 3] = radius * horizontal * Math.cos(angle);
    positions[index * 3 + 1] = radius * vertical;
    positions[index * 3 + 2] = radius * horizontal * Math.sin(angle);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const stars = new THREE.Points(
    geometry,
    new THREE.PointsMaterial({ size: 1, sizeAttenuation: false, color: 0xc5d5dc, transparent: true, opacity: 0.62, depthWrite: false })
  );
  stars.name = "Procedural supplemental stars; illustrative, not catalog positions";
  scene.add(stars);
}
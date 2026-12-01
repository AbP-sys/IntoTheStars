import * as THREE from "three";
import {
  AU_KM,
  DEFAULT_SPEED_PERCENT,
  DEFAULT_TIME_WARP,
  LIGHT_SPEED_KM_S,
  MAX_SPEED_PERCENT,
  MIN_SPEED_PERCENT,
  SHIP_LENGTH_AU
} from "/data/solar-system.js";

const APPROACH_REFRESH_MS = 120;
const MAX_FRAME_SECONDS = 0.05;
const TURN_RATE = 0.82;
const ACCELERATION_RATE_PERCENT_PER_SECOND = 180;
const DECELERATION_RATE_PERCENT_PER_SECOND = 240;
const AIM_MIN_MARGIN_PX = 24;
const AUTOPILOT_TIME_WARP_RESET_RANGE_AU = 2_000_000 / AU_KM;
const AUTOPILOT_TIME_WARP_RESET_TOLERANCE_AU = 1 / AU_KM;

// getAimView() -> { fovDegrees, viewportHeightPx } of the camera whose centre reticle follows ship forward.
export function createFlightController({ ship, startPosition, destinations, navigation, getAimView }) {
  const activeKeys = new Set();
  let selectedTarget = null;
  let autopilot = false;
  let hasArrived = false;
  let waypoints = [];
  let waypointIndex = 0;
  let previousTime = 0;
  let lastDisplayFrame = -1;
  let speedPercent = DEFAULT_SPEED_PERCENT;
  const actualVelocityPercent = new THREE.Vector2();
  let motionResetPending = false;
  let timeWarp = DEFAULT_TIME_WARP;
  let routeStartDistanceAU = 1;
  const startForward = new THREE.Vector3(0, 0, -1).applyQuaternion(ship.quaternion).normalize();
  let yaw = Math.atan2(-startForward.x, -startForward.z);
  let pitch = Math.asin(THREE.MathUtils.clamp(startForward.y, -1, 1));
  let approachingDestination = null;
  let lastAimedDestination = null;

  function applyHeading(direction) {
    const normalized = direction.clone().normalize();
    yaw = Math.atan2(-normalized.x, -normalized.z);
    pitch = Math.asin(THREE.MathUtils.clamp(normalized.y, -1, 1));
    ship.rotation.order = "YXZ";
    ship.rotation.set(pitch, yaw, 0, "YXZ");
  }

  function selectDestination(bodyId) {
    selectedTarget = destinations.get(bodyId) ?? null;
    if (!selectedTarget) return null;
    cancelAutopilot();
    hasArrived = false;
    routeStartDistanceAU = ship.position.distanceTo(navigation.destinationPosition(selectedTarget));
    return selectedTarget;
  }

  function toggleAutopilot() {
    if (!selectedTarget) return false;
    if (autopilot) {
      cancelAutopilot();
      return false;
    }
    hasArrived = false;
    actualVelocityPercent.set(0, actualVelocityPercent.length());
    autopilot = true;
    routeStartDistanceAU = ship.position.distanceTo(navigation.destinationPosition(selectedTarget));
    waypoints = navigation.buildAutopilotWaypoints(selectedTarget);
    waypointIndex = 0;
    return true;
  }

  function cancelAutopilot() {
    autopilot = false;
    waypoints = [];
    waypointIndex = 0;
  }

  function pressKey(key) {
    activeKeys.add(key);
    if (!autopilot) return false;
    cancelAutopilot();
    return true;
  }

  function look(deltaX, deltaY) {
    yaw -= deltaX * 0.004;
    pitch = THREE.MathUtils.clamp(pitch - deltaY * 0.004, -Math.PI / 2 + 0.02, Math.PI / 2 - 0.02);
    cancelAutopilot();
    hasArrived = false;
  }

  function setSpeed(percent) {
    speedPercent = THREE.MathUtils.clamp(Number(percent), MIN_SPEED_PERCENT, MAX_SPEED_PERCENT);
    return speedPercent;
  }

  function setTimeWarp(multiplier) {
    timeWarp = Number(multiplier);
    return timeWarp;
  }

  function reset() {
    ship.position.copy(startPosition);
    applyHeading(startForward);
    actualVelocityPercent.set(0, 0);
    motionResetPending = true;
    previousTime = 0;
    lastDisplayFrame = -1;
    cancelAutopilot();
    hasArrived = false;
    activeKeys.clear();
    approachingDestination = null;
    lastAimedDestination = null;
    routeStartDistanceAU = selectedTarget
      ? ship.position.distanceTo(navigation.destinationPosition(selectedTarget))
      : 0;
    return selectedTarget;
  }

  function update(time) {
    const deltaSeconds = previousTime === 0 ? 0 : Math.min((time - previousTime) / 1000, MAX_FRAME_SECONDS);
    previousTime = time;
    const previousSpeedPercent = actualVelocityPercent.length();
    const turnSpeed = TURN_RATE * deltaSeconds;
    if (activeKeys.has("arrowleft")) yaw += turnSpeed;
    if (activeKeys.has("arrowright")) yaw -= turnSpeed;
    if (activeKeys.has("arrowup")) pitch = Math.min(pitch + turnSpeed, Math.PI / 2 - 0.02);
    if (activeKeys.has("arrowdown")) pitch = Math.max(pitch - turnSpeed, -Math.PI / 2 + 0.02);
    ship.rotation.order = "YXZ";
    ship.rotation.set(pitch, yaw, 0, "YXZ");

    if (autopilot && selectedTarget) {
      updateAutopilot(deltaSeconds);
    } else {
      const movementIntent = new THREE.Vector2(
        (Number(activeKeys.has("d")) - Number(activeKeys.has("a"))) * 0.25,
        Number(activeKeys.has("w")) - Number(activeKeys.has("s"))
      );
      if (movementIntent.lengthSq() > 1) movementIntent.normalize();
      const targetVelocity = movementIntent.multiplyScalar(speedPercent);
      approachVelocity(actualVelocityPercent, targetVelocity, deltaSeconds);

      const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(ship.quaternion).normalize();
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(ship.quaternion).normalize();
      const movement = forward.multiplyScalar(actualVelocityPercent.y)
        .addScaledVector(right, actualVelocityPercent.x);
      if (movement.lengthSq() > 0) {
        const direction = movement.normalize();
        const speedPerSecondAU = LIGHT_SPEED_KM_S / 100 / AU_KM * timeWarp;
        const requestedDistance = actualVelocityPercent.length() * speedPerSecondAU * deltaSeconds;
        ship.position.addScaledVector(direction, navigation.avoidBodyCollision(direction, requestedDistance));
      }
    }

    const thrust = THREE.MathUtils.clamp(actualVelocityPercent.length() / MAX_SPEED_PERCENT, 0, 1);
    const currentSpeedPercent = actualVelocityPercent.length();
    const acceleration = deltaSeconds > 0
      ? THREE.MathUtils.clamp(
        (currentSpeedPercent - previousSpeedPercent) /
          (ACCELERATION_RATE_PERCENT_PER_SECOND * deltaSeconds),
        0,
        1
      )
      : 0;
    const braking = deltaSeconds > 0
      ? THREE.MathUtils.clamp(
        (previousSpeedPercent - currentSpeedPercent) /
          (DECELERATION_RATE_PERCENT_PER_SECOND * deltaSeconds),
        0,
        1
      )
      : 0;
    const motionReset = motionResetPending;
    motionResetPending = false;
    if (!selectedTarget) return { shouldRender: false, thrust, acceleration, braking, motionReset };

    const targetPosition = navigation.destinationPosition(selectedTarget);
    const rangeAU = ship.position.distanceTo(targetPosition);
    const rangeKm = rangeAU * AU_KM;
    const arrivalRange = navigation.arrivalRangeAU(selectedTarget);
    const progressDistanceAU = Math.max(routeStartDistanceAU - arrivalRange, 0);
    const progress = progressDistanceAU > 0
      ? THREE.MathUtils.clamp(((routeStartDistanceAU - rangeAU) / progressDistanceAU) * 100, 0, 100)
      : rangeAU <= arrivalRange ? 100 : 0;
    const frame = Math.floor(time / APPROACH_REFRESH_MS);
    const shouldRender = frame !== lastDisplayFrame;
    if (shouldRender) {
      lastDisplayFrame = frame;
      approachingDestination = findApproachingDestination();
    }
    return {
      shouldRender,
      selectedTarget,
      rangeAU,
      rangeKm,
      progress,
      statusText: getStatusText(progress),
      approachingDestination,
      timeWarp,
      thrust,
      acceleration,
      braking,
      motionReset
    };
  }

  function updateAutopilot(deltaSeconds) {
    const waypoint = waypoints[waypointIndex];
    if (!waypoint) {
      cancelAutopilot();
      approachVelocity(actualVelocityPercent, new THREE.Vector2(), deltaSeconds);
      return;
    }
    const offset = waypoint.clone().sub(ship.position);
    const distance = offset.length();
    const waypointTolerance = Math.max(1000 / AU_KM, SHIP_LENGTH_AU);
    if (distance <= waypointTolerance) {
      if (waypointIndex < waypoints.length - 1) {
        waypointIndex += 1;
      } else {
        cancelAutopilot();
        hasArrived = true;
        actualVelocityPercent.set(0, 0);
      }
      return;
    }
    applyHeading(offset);
    approachVelocity(actualVelocityPercent, new THREE.Vector2(0, speedPercent), deltaSeconds);
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(ship.quaternion).normalize();
    const movement = forward.multiplyScalar(actualVelocityPercent.y);
    if (movement.lengthSq() === 0) return;
    const direction = movement.normalize();
    const targetPosition = navigation.destinationPosition(selectedTarget);
    const targetOffset = targetPosition.clone().sub(ship.position);
    const targetRangeAU = targetOffset.length();
    if (targetRangeAU <= AUTOPILOT_TIME_WARP_RESET_RANGE_AU + AUTOPILOT_TIME_WARP_RESET_TOLERANCE_AU) {
      timeWarp = DEFAULT_TIME_WARP;
    }
    const speedPerSecondAU = LIGHT_SPEED_KM_S / 100 / AU_KM * timeWarp;
    const requestedDistance = actualVelocityPercent.length() * speedPerSecondAU * deltaSeconds;
    let distanceAlongRoute = direction.dot(offset) > 0 ? Math.min(requestedDistance, distance) : requestedDistance;
    if (targetRangeAU > AUTOPILOT_TIME_WARP_RESET_RANGE_AU + AUTOPILOT_TIME_WARP_RESET_TOLERANCE_AU) {
      const projectedDistance = targetOffset.dot(direction);
      const discriminant = projectedDistance ** 2 -
        (targetRangeAU ** 2 - AUTOPILOT_TIME_WARP_RESET_RANGE_AU ** 2);
      if (projectedDistance > 0 && discriminant >= 0) {
        const distanceToResetRange = projectedDistance - Math.sqrt(discriminant);
        if (distanceToResetRange <= distanceAlongRoute) {
          distanceAlongRoute = distanceToResetRange;
          timeWarp = DEFAULT_TIME_WARP;
        }
      }
    }
    ship.position.addScaledVector(direction, navigation.avoidBodyCollision(direction, distanceAlongRoute));
  }

  function findApproachingDestination() {
    let closestDestination = null;
    let closestRangeAU = Infinity;
    let aimedDestination = null;
    let aimedRangeAU = Infinity;
    let lastAimedStillAimed = false;
    let lastAimedInRange = false;
    const aim = getAimBasis();
    for (const destination of destinations.values()) {
      const position = navigation.destinationPosition(destination);
      const rangeAU = ship.position.distanceTo(position);
      if (rangeAU > getApproachRangeAU(destination)) continue;
      const isLastAimed = destination === lastAimedDestination;
      if (isLastAimed) lastAimedInRange = true;
      if (rangeAU < closestRangeAU) {
        closestDestination = destination;
        closestRangeAU = rangeAU;
      }
      if (!aim || !isReticleOn(aim, destination, position, rangeAU)) continue;
      if (isLastAimed) lastAimedStillAimed = true;
      if (rangeAU < aimedRangeAU) {
        aimedDestination = destination;
        aimedRangeAU = rangeAU;
      }
    }
    if (lastAimedStillAimed) return lastAimedDestination;
    if (aimedDestination) {
      lastAimedDestination = aimedDestination;
      return aimedDestination;
    }
    if (lastAimedInRange) return lastAimedDestination;
    lastAimedDestination = null;
    return closestDestination;
  }

  function getApproachRangeAU(destination) {
    return destination.isRegion
      ? destination.approachRangeAU
      : Math.max(100000 / AU_KM, destination.radiusAU * 30);
  }

  function getAimBasis() {
    const view = getAimView?.();
    if (!view || !(view.viewportHeightPx > 0) || !(view.fovDegrees > 0)) return null;
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(ship.quaternion).normalize();
    const pixelsPerRadian = view.viewportHeightPx / (2 * Math.tan(view.fovDegrees * Math.PI / 360));
    return { forward, pixelsPerRadian };
  }

  function isReticleOn(aim, destination, position, rangeAU) {
    if (rangeAU <= 0) return true;
    const offset = position.clone().sub(ship.position);
    const cosine = aim.forward.dot(offset) / rangeAU;
    if (cosine <= 0) return false;
    const angle = Math.acos(Math.min(cosine, 1));
    const radiusAU = destination.radiusAU > 0 ? destination.radiusAU : 0;
    const discAngle = rangeAU > radiusAU ? Math.asin(radiusAU / rangeAU) : Math.PI / 2;
    return angle <= Math.max(discAngle, AIM_MIN_MARGIN_PX / aim.pixelsPerRadian);
  }

  function getStatusText(progress) {
    if (autopilot) return `AUTOPILOT · ${timeWarp.toLocaleString("en-US")}× SIM TIME`;
    if (hasArrived) return `ARRIVED · ${selectedTarget.name.toUpperCase()}`;
    if (progress > 0 && progress < 100) return `IN FLIGHT · ${progress.toFixed(1)}% COMPLETE`;
    return null;
  }

  return {
    selectDestination,
    toggleAutopilot,
    cancelAutopilot,
    pressKey,
    releaseKey: (key) => activeKeys.delete(key),
    clearInput: () => activeKeys.clear(),
    look,
    setSpeed,
    setTimeWarp,
    reset,
    update,
    get timeWarp() { return timeWarp; },
    get speedPercent() { return speedPercent; },
    get actualSpeedPercent() { return actualVelocityPercent.length(); },
    get selectedTarget() { return selectedTarget; }
  };
}

function approachVelocity(current, target, deltaSeconds) {
  const difference = target.clone().sub(current);
  const remaining = difference.length();
  if (remaining === 0) return;

  const isDecelerating = target.length() < current.length();
  const rate = isDecelerating
    ? DECELERATION_RATE_PERCENT_PER_SECOND
    : ACCELERATION_RATE_PERCENT_PER_SECOND;
  const step = rate * deltaSeconds;
  if (remaining <= step) current.copy(target);
  else current.addScaledVector(difference, step / remaining);
}
import * as THREE from "three";
import { AU_KM, CAMERA_TRAIL_AU, MIN_ARRIVAL_RANGE_KM, SHIP_LENGTH_AU } from "/data/solar-system.js";
import { eclipticToScene, sceneToEcliptic } from "/data/solar-system-coordinates.js";

export function createFlightNavigation(bodies, ship) {
  function destinationPosition(destination, fromPosition = ship.position) {
    if (!destination.isRegion) return destination.position;
    return regionPosition(destination, fromPosition);
  }

  function arrivalRangeAU(body) {
    if (body.isRegion) return body.approachRangeAU / 2;
    if (body.kind === "natural satellite" && Number.isFinite(body.radiusKm) && body.radiusKm > 0) {
      const collisionRadius = Math.max(body.radiusKm / AU_KM, body.navigationRadiusAU ?? body.radiusAU ?? 0);
      const cameraOffset = Math.hypot(CAMERA_TRAIL_AU, CAMERA_TRAIL_AU * 0.22);
      const waypointTolerance = Math.max(1000 / AU_KM, SHIP_LENGTH_AU);
      return Math.max(body.radiusKm * 3 / AU_KM, collisionRadius + SHIP_LENGTH_AU * 0.6 + cameraOffset + waypointTolerance);
    }
    const navigationRadiusKm = body.radiusKm ?? (body.navigationRadiusAU ?? body.radiusAU) * AU_KM;
    return Math.max(MIN_ARRIVAL_RANGE_KM, navigationRadiusKm * 3) / AU_KM;
  }

  function buildAutopilotWaypoints(target) {
    const start = ship.position.clone();
    const targetPosition = destinationPosition(target, start);
    const destinationDirection = targetPosition.clone().sub(start).normalize();
    const tolerance = Math.max(1000 / AU_KM, SHIP_LENGTH_AU);
    if (!target.isRegion && destinationDirection.lengthSq() === 0) destinationDirection.set(1, 0, 0);
    const arrivalRange = target.isRegion
      ? arrivalRangeAU(target)
      : Math.max(arrivalRangeAU(target), (target.navigationRadiusAU ?? target.radiusAU ?? 0) + SHIP_LENGTH_AU * 0.6 + tolerance);
    let endpoint = targetPosition.clone().addScaledVector(destinationDirection, -arrivalRange);
    if (!target.isRegion) {
      const obstacles = [...bodies.values()].filter((body) => body.id !== target.id);
      const clearance = (body) => (body.navigationRadiusAU ?? body.radiusAU) + SHIP_LENGTH_AU * 0.6 + tolerance;
      const isClear = (point) => obstacles.every((body) => point.distanceTo(body.position) >= clearance(body));
      if (!isClear(endpoint)) {
        const directions = obstacles.map((body) => targetPosition.clone().sub(body.position).normalize())
          .filter((direction) => direction.lengthSq() > 0);
        const candidates = directions.map((direction) => targetPosition.clone().addScaledVector(direction, arrivalRange))
          .filter(isClear);
        if (candidates.length) {
          candidates.sort((first, second) => first.distanceToSquared(start) - second.distanceToSquared(start));
          endpoint = candidates[0];
        } else {
          const direction = directions[0] ?? new THREE.Vector3(1, 0, 0);
          let distance = arrivalRange;
          for (const body of obstacles) {
            const offset = targetPosition.clone().sub(body.position);
            const projection = offset.dot(direction);
            const discriminant = projection ** 2 - (offset.lengthSq() - clearance(body) ** 2);
            if (discriminant >= 0) distance = Math.max(distance, -projection + Math.sqrt(discriminant));
          }
          endpoint = targetPosition.clone().addScaledVector(direction, distance + 1e-12);
        }
      }
    }
    const route = endpoint.clone().sub(start);
    const routeDistance = route.length();
    if (routeDistance === 0) return [endpoint];
    const routeDirection = route.normalize();
    const obstacles = [];

    for (const body of bodies.values()) {
      if (body.id === target.id) continue;
      const offset = body.position.clone().sub(start);
      const alongRoute = offset.dot(routeDirection);
      if (alongRoute <= 0 || alongRoute >= routeDistance) continue;
      const closestPoint = start.clone().addScaledVector(routeDirection, alongRoute);
      const safeRadius = (body.navigationRadiusAU ?? body.radiusAU) + Math.max(SHIP_LENGTH_AU * 2, 20000 / AU_KM);
      if (closestPoint.distanceTo(body.position) >= safeRadius) continue;

      let detourDirection = new THREE.Vector3().crossVectors(routeDirection, new THREE.Vector3(0, 1, 0));
      if (detourDirection.lengthSq() < 0.000001) {
        detourDirection.crossVectors(routeDirection, new THREE.Vector3(0, 0, 1));
      }
      detourDirection.normalize();
      const detourRadius = safeRadius * 1.8;
      obstacles.push({
        alongRoute,
        entry: closestPoint.clone().addScaledVector(routeDirection, -safeRadius * 1.4).addScaledVector(detourDirection, detourRadius),
        exit: closestPoint.clone().addScaledVector(routeDirection, safeRadius * 1.4).addScaledVector(detourDirection, detourRadius)
      });
    }

    obstacles.sort((first, second) => first.alongRoute - second.alongRoute);
    return [...obstacles.flatMap((obstacle) => [obstacle.entry, obstacle.exit]), endpoint];
  }

  function avoidBodyCollision(direction, requestedDistance) {
    let allowedDistance = requestedDistance;
    for (const body of bodies.values()) {
      const safeRadius = (body.navigationRadiusAU ?? body.radiusAU) + SHIP_LENGTH_AU * 0.6;
      const offset = ship.position.clone().sub(body.position);
      const projected = offset.dot(direction);
      const constant = offset.lengthSq() - safeRadius ** 2;
      if (constant <= 0 && projected < 0) return 0;
      if (projected >= 0) continue;
      const discriminant = projected ** 2 - constant;
      if (discriminant < 0) continue;
      const intersection = -projected - Math.sqrt(discriminant);
      if (intersection >= 0 && intersection < allowedDistance) allowedDistance = intersection;
    }
    return allowedDistance;
  }

  return { destinationPosition, arrivalRangeAU, buildAutopilotWaypoints, avoidBodyCollision };
}

export function findVisibleDestinations(camera, ship, destinations, limit, viewport) {
  camera.updateMatrixWorld();
  const viewProjection = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(viewProjection);
  const visible = [];

  const uniqueDestinations = new Map();
  for (const destination of destinations.values()) {
    uniqueDestinations.set(destination.legacyId ?? destination.id, destination);
  }
  for (const destination of uniqueDestinations.values()) {
    let distance = Infinity;
    let inView = false;
    let anchor = destination.position;
    if (destination.isRegion) {
      const nearestRegionPoint = regionPosition(destination, ship.position);
      distance = ship.position.distanceTo(nearestRegionPoint);
      let nearestVisibleSampleDistance = Infinity;
      for (const sample of destination.samples) {
        if (!frustum.containsPoint(sample)) continue;
        const sampleDistance = ship.position.distanceTo(sample);
        if (sampleDistance >= nearestVisibleSampleDistance) continue;
        nearestVisibleSampleDistance = sampleDistance;
        anchor = sample;
        inView = true;
      }
    } else {
      const displayRadiusAU = destination.radiusAU ?? 0;
      inView = frustum.intersectsSphere(new THREE.Sphere(destination.position, Math.max(displayRadiusAU, SHIP_LENGTH_AU * 0.1)));
      distance = Math.max(0, ship.position.distanceTo(destination.position) - displayRadiusAU);
    }
    if (!inView) continue;
    const projected = anchor.clone().project(camera);
    if (projected.z < -1 || projected.z > 1) continue;
    const screenX = (projected.x * 0.5 + 0.5) * viewport.width;
    const screenY = (-projected.y * 0.5 + 0.5) * viewport.height;
    const depth = Math.max(camera.position.distanceTo(anchor), camera.near);
    const screenRadius = destination.isRegion
      ? 0
      : (destination.radiusAU ?? 0) * viewport.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * depth);
    visible.push({ destination, distance, screenX, screenY, screenRadius });
  }

  return visible.sort((first, second) => first.distance - second.distance).slice(0, limit);
}

export function cloneDestinationWorldAnchor(destination, fromPosition) {
  const anchor = destination.isRegion ? regionPosition(destination, fromPosition) : destination.position;
  return anchor.clone();
}

export function projectDestinationAnchor(camera, destination, shipPosition, viewport, worldAnchor = null) {
  if (!Number.isFinite(viewport.width) || viewport.width <= 0 || !Number.isFinite(viewport.height) || viewport.height <= 0) return null;

  camera.updateMatrixWorld();
  const anchor = worldAnchor ?? cloneDestinationWorldAnchor(destination, shipPosition);
  const cameraPosition = anchor.clone().applyMatrix4(camera.matrixWorldInverse);
  if (cameraPosition.z >= 0) return null;

  const projected = anchor.clone().project(camera);
  if (projected.z < -1 || projected.z > 1) return null;

  const screenX = (projected.x * 0.5 + 0.5) * viewport.width;
  const screenY = (-projected.y * 0.5 + 0.5) * viewport.height;
  const screenRadius = destination.isRegion
    ? 0
    : (destination.radiusAU ?? 0) * viewport.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.distanceTo(anchor));

  return { screenX, screenY, screenRadius, isSchematic: Boolean(destination.isRegion) };
}

function regionPosition(destination, fromPosition) {
  const [eclipticX, eclipticY, eclipticHeight] = sceneToEcliptic(
    fromPosition.x,
    fromPosition.y,
    fromPosition.z
  );
  const radialDistance = Math.hypot(eclipticX, eclipticY);
  const angle = radialDistance > 0 ? Math.atan2(eclipticY, eclipticX) : 0;
  const radius = THREE.MathUtils.clamp(radialDistance, destination.innerAU, destination.outerAU);
  const height = THREE.MathUtils.clamp(eclipticHeight, -destination.thicknessAU / 2, destination.thicknessAU / 2);
  return new THREE.Vector3(...eclipticToScene(Math.cos(angle) * radius, Math.sin(angle) * radius, height));
}
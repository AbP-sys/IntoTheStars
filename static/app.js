import * as THREE from "three";
import { createBodyFactsPanel } from "/ui/body-facts.js";
import { createExplorerInterface } from "/ui/explorer-interface.js";
import { createCatalog } from "/data/body-catalog.js";
import { createDestinationAdapter, LEGACY_BODY_IDS, loadContextChildren } from "/data/destination-adapter.js";
import { AU_KM } from "/data/solar-system.js";
import { createFlightNavigation } from "/flight/navigation.js";
import { createFlightController } from "/flight/flight-controller.js";
import { createSolarSystemScene } from "/scene/solar-system-scene.js";
import { createBackgroundMusic } from "/audio/background-music.js";

const sceneRoot = document.querySelector("#scene");
const loadingState = document.querySelector("#loading");
const errorState = document.querySelector("#error-state");
const sceneLabels = [...document.querySelectorAll("[data-scene-label]")];
const backgroundMusic = createBackgroundMusic();
window.addEventListener("pointerdown", backgroundMusic.unlock, { passive: true });
window.addEventListener("keydown", backgroundMusic.unlock);
const bodies = new Map();
const destinations = new Map();
const catalogDestinations = new Map();
const catalogRenderRecords = new Map();
const catalogDestinationAliases = new Map([
  ...Object.entries(LEGACY_BODY_IDS),
  ["jpl-sat:301", "moon"]
]);
const contextualDestinationIds = new Set();
const persistentCatalogIds = new Set();
const catalog = createCatalog();
const SNAPSHOT_EPOCH_TDB_JD = 2461354.5;
const ASTEROID_BELT_PARENT_ID = "asteroidBelt";
const EARTH_SPAWN_DISTANCE_KM = 30000;
const CORE_PLANET_IDS = ["mercury", "venus", "earth", "mars", "jupiter", "saturn", "uranus", "neptune"];
const CURATED_CONTEXT_IDS = new Set([
  "jpl-sat:301", "jpl-sat:501", "jpl-sat:401", "jpl-sat:502", "jpl-sat:503", "jpl-sat:504",
  "jpl-sat:606", "jpl-sat:602", "jpl-sat:605", "jpl-sat:608", "jpl-sat:604", "jpl-sat:603",
  "jpl-sat:601", "jpl-sat:703", "jpl-sat:704", "jpl-sat:701", "jpl-sat:702", "jpl-sat:705",
  "jpl-sat:801", "jpl-sat:402", "jpl-sat:901", "sbdb:20134340", "sbdb:20000001",
  "sbdb:20000004", "sbdb:1000012"
]);
let sceneRuntime;
let flightController;
let explorerInterface;
let bodyFactsPanel;
let destinationAdapter;
let activeContextParentId = null;
let contextRequestId = 0;
let contextRetryParentId = null;
let contextRetryAttempted = false;
let contextRetryTimer = null;
let nearbyContextParent = null;
let nearbyUpdateTime = 0;
let activeApproachDestinationId = null;
let activeApproachCatalogId = null;
let currentApproachingDestination = null;
let selectedCatalogId = null;
let selectedDestinationId = null;
let selectedDestination = null;

try {
  void initializeExplorer()
    .then(() => requestAnimationFrame(animate))
    .catch((error) => {
      console.error("Unable to initialize the 3D scene", error);
      errorState.hidden = false;
      loadingState.classList.add("is-gone");
    });
} catch (error) {
  console.error("Unable to initialize the 3D scene", error);
  errorState.hidden = false;
  loadingState.classList.add("is-gone");
}

async function initializeExplorer() {
  const [majorRecords, moonRecord] = await Promise.all([
    catalog.getMajorBodies(),
    catalog.get("jpl-sat:301")
  ]);
  if (!moonRecord) throw new Error("The catalog has no fixed snapshot for the Moon");

  sceneRuntime = createSolarSystemScene(sceneRoot, bodies, destinations, handleTextureError, moonRecord);
  destinationAdapter = createDestinationAdapter({
    bodies,
    destinations: catalogDestinations,
    epochTdbJD: SNAPSHOT_EPOCH_TDB_JD,
    Vector3: THREE.Vector3
  });
  for (const record of majorRecords) {
    registerCatalogRecord(record, { navigation: false, renderTier: "major" });
    persistentCatalogIds.add(record.id);
  }
  registerCatalogRecord(moonRecord);
  const earthPosition = bodies.get("earth").position;
  const earthOutward = earthPosition.clone().normalize();
  const spawnPosition = earthPosition.clone().addScaledVector(earthOutward, -EARTH_SPAWN_DISTANCE_KM / AU_KM);
  sceneRuntime.setStartPosition(spawnPosition, earthOutward);
  refreshCatalogRenderIndex();

  const navigation = createFlightNavigation(bodies, sceneRuntime.ship);
  bodyFactsPanel = createBodyFactsPanel();
  flightController = createFlightController({
    ship: sceneRuntime.ship,
    startPosition: sceneRuntime.startPosition,
    destinations,
    navigation,
    getAimView: () => ({
      fovDegrees: sceneRuntime.camera.fov,
      viewportHeightPx: sceneRoot.clientHeight
    })
  });
  explorerInterface = createExplorerInterface({
    root: sceneRoot,
    destinations,
    sceneLabels,
    flightController,
    bodyFacts: bodyFactsPanel,
    onSelectCatalogRecord: selectCatalogRecord,
    onRetryContext: () => void updateApproachContext(nearbyContextParent, true)
  });
  explorerInterface.updateSceneLabels(sceneRuntime.camera, sceneRuntime.ship);
  nearbyContextParent = findNearbyPlanet();
  void updateApproachContext(nearbyContextParent);
  window.addEventListener("resize", () => {
    explorerInterface.updateSceneLabels(sceneRuntime.camera, sceneRuntime.ship);
    explorerInterface.updateApproachPanel(sceneRuntime.camera, sceneRuntime.ship);
  });
}

function animate(time) {
  requestAnimationFrame(animate);
  const flightSnapshot = flightController.update(time);
  syncSelectedCatalogDestination(flightController.selectedTarget);
  sceneRuntime.updateThrusters(flightSnapshot, time);
  sceneRuntime.updateCamera(flightSnapshot, time);
  currentApproachingDestination = flightSnapshot.approachingDestination ?? null;
  if (currentApproachingDestination?.id !== activeApproachDestinationId) {
    activeApproachDestinationId = currentApproachingDestination?.id ?? null;
  }
  updateApproachCollisionCandidate(currentApproachingDestination);
  sceneRuntime.updateCatalogBodies({
    selected: getCatalogDestination(flightController.selectedTarget),
    approaching: getCatalogDestination(currentApproachingDestination),
    timeMs: time
  });
  const inCloseApproach = explorerInterface.renderFlightFrame(flightSnapshot);
  backgroundMusic.update(time, { inCloseApproach });
  if (time - nearbyUpdateTime >= 160) {
    nearbyUpdateTime = time;
    const activeRegion = flightSnapshot.selectedTarget?.isRegion
      && flightSnapshot.rangeAU <= flightSnapshot.selectedTarget.approachRangeAU
      ? flightSnapshot.selectedTarget
      : null;
    const approachingRegion = flightSnapshot.approachingDestination?.isRegion
      ? flightSnapshot.approachingDestination
      : null;
    nearbyContextParent = approachingRegion ?? activeRegion ?? findNearbyPlanet();
    void updateApproachContext(nearbyContextParent);
    explorerInterface.updateSceneLabels(sceneRuntime.camera, sceneRuntime.ship);
  }
  explorerInterface.updateApproachPanel(sceneRuntime.camera, sceneRuntime.ship);
  sceneRuntime.renderer.render(sceneRuntime.scene, sceneRuntime.camera);
}

function registerCatalogRecord(record, { navigation = true, contextual = false, renderTier = null } = {}) {
  if (!destinationAdapter) return null;
  let destination = destinationAdapter.fromRecord(record, { renderTier });
  if (!destination) return null;
  const aliasId = catalogDestinationAliases.get(record.id);
  const aliasDestination = aliasId ? destinations.get(aliasId) : null;
  const usesAlias = Boolean(aliasDestination && record.id !== aliasId);
  if (aliasDestination) {
    const mesh = aliasDestination.mesh;
    Object.assign(aliasDestination, destination, {
      id: aliasId,
      legacyId: aliasId,
      catalogId: record.id,
      mesh
    });
    if (mesh) {
      mesh.position.copy(aliasDestination.position);
      if (aliasDestination.positionQuality === "jpl-horizons-snapshot") mesh.visible = true;
    }
    sceneRuntime.updateOrbitGuide(aliasId, aliasDestination.position,
      aliasId === "moon" ? bodies.get("earth").position : undefined);
    if (aliasId === "earth") {
      const moon = destinations.get("moon");
      if (moon?.positionQuality === "jpl-horizons-snapshot") {
        sceneRuntime.updateOrbitGuide("moon", moon.position, aliasDestination.position);
      }
    }
    destination = aliasDestination;
  }
  catalogDestinations.set(destination.id, destination);
  if (record.id !== destination.id) catalogDestinations.set(record.id, destination);
  if (navigation) {
    destinations.set(destination.id, destination);
    if (!destination.legacyId) bodies.set(destination.id, destination);
  }
  if (usesAlias) {
    contextualDestinationIds.delete(record.id);
    catalogRenderRecords.delete(record.id);
  } else if (contextual) {
    contextualDestinationIds.add(record.id);
  }
  catalogRenderRecords.set(destination.id, destination);
  return destination;
}

function selectCatalogRecord(record) {
  const destination = registerCatalogRecord(record, {
    renderTier: isSmallBody(record) ? "detailed" : null
  });
  if (!destination) return;
  refreshCatalogRenderIndex();
  explorerInterface.selectCatalogDestination(destination);
  syncSelectedCatalogDestination(destination);
  renderCatalogDestinationDescription(destination);
}

function syncSelectedCatalogDestination(destination) {
  const nextCatalogId = destination?.catalogRecord
    ? destination.catalogRecord.id
    : destination
      ? Object.keys(LEGACY_BODY_IDS).find((id) => LEGACY_BODY_IDS[id] === destination.id) ?? null
      : null;
  const nextDestinationId = destination?.id ?? null;
  if (selectedCatalogId === nextCatalogId && selectedDestinationId === nextDestinationId) return;
  const previousCatalogId = selectedCatalogId;
  const previousDestinationId = selectedDestinationId;
  const previousDestination = selectedDestination;
  selectedCatalogId = nextCatalogId;
  selectedDestinationId = nextDestinationId;
  selectedDestination = destination ?? null;
  if (destination?.legacyId && destination.catalogRecord && previousCatalogId !== nextCatalogId) {
    document.querySelector("#target-name").textContent = destination.name;
    document.querySelector("#journey-end").textContent = destination.name.toUpperCase();
    document.querySelector(".progress-track").setAttribute("aria-label", `Distance traveled toward ${destination.name}`);
    renderCatalogDestinationDescription(destination);
  }
  const isLegacyDestination = previousDestination?.legacyId
    || Object.values(LEGACY_BODY_IDS).includes(previousDestinationId);
  if (previousDestinationId && !isLegacyDestination
    && !persistentCatalogIds.has(previousCatalogId)
    && !contextualDestinationIds.has(previousCatalogId)
    && !getRequiredCatalogIds().has(previousCatalogId)) {
    destinations.delete(previousDestinationId);
    catalogDestinations.delete(previousCatalogId ?? previousDestinationId);
    catalogRenderRecords.delete(previousCatalogId ?? previousDestinationId);
    bodies.delete(previousDestinationId);
  }
  pruneContextualDestinations();
  refreshCatalogRenderIndex();
}

function renderCatalogDestinationDescription(destination) {
  document.querySelector("#target-distance-label").textContent = destination.isRegion ? "SCHEMATIC EXTENT" : "DISTANCE";
  document.querySelector("#target-distance").textContent = Number.isFinite(destination.orbitKm)
    ? `${destination.orbitKm.toLocaleString("en-US", { maximumFractionDigits: 0 })} KM FROM ${destination.distanceReferenceName.toUpperCase()}`
    : "ORBITAL DISTANCE UNAVAILABLE";
}

function getCatalogDestination(destination) {
  if (!destination) return null;
  if (destination.catalogRecord) return catalogDestinations.get(destination.catalogRecord.id) ?? destination;
  const catalogId = Object.keys(LEGACY_BODY_IDS).find((id) => LEGACY_BODY_IDS[id] === destination.id);
  return catalogId ? catalogDestinations.get(catalogId) ?? null : null;
}

function findNearbyPlanet() {
  const nearbyParentIds = ["sun", ...CORE_PLANET_IDS, "sbdb:20134340"];
  let nearest = null;
  let nearestDistance = Infinity;
  let activePlanet = null;
  let activeDistance = Infinity;
  for (const id of nearbyParentIds) {
    const planet = destinations.get(id);
    if (!planet?.position) continue;
    const distance = sceneRuntime.ship.position.distanceTo(planet.position) * AU_KM;
    if (getCatalogParentId(planet) === activeContextParentId) {
      activePlanet = planet;
      activeDistance = distance;
    }
    if (distance <= 2000000 && distance < nearestDistance) {
      nearest = planet;
      nearestDistance = distance;
    }
  }
  if (activeDistance <= 2200000 && activeDistance <= nearestDistance) return activePlanet;
  return nearest;
}

async function updateApproachContext(destination, retry = false) {
  if (!destinationAdapter) return;
  const parentId = getCatalogParentId(destination);
  if (parentId !== contextRetryParentId) {
    clearTimeout(contextRetryTimer);
    contextRetryTimer = null;
    contextRetryParentId = parentId;
    contextRetryAttempted = false;
  }
  if (parentId === activeContextParentId && !retry) return;
  clearTimeout(contextRetryTimer);
  contextRetryTimer = null;
  activeContextParentId = parentId;
  const requestId = ++contextRequestId;
  pruneContextualDestinations(false);
  refreshCatalogRenderIndex();
  explorerInterface.setDestinationContext(null);
  if (!parentId) {
    explorerInterface.setContextStatus("");
    return;
  }
  explorerInterface.setContextStatus(`Loading nearby destinations of ${destination.name}...`);

  try {
    const records = await loadContextChildren(catalog, parentId, { limit: 1000 });
    if (requestId !== contextRequestId) return;
    clearTimeout(contextRetryTimer);
    contextRetryTimer = null;
    const selectableDestinations = [];
    for (const record of records) {
      if (!isContextRecord(record, parentId)) continue;
      const child = registerCatalogRecord(record, {
        contextual: true,
        renderTier: isSmallBody(record) ? "detailed" : null
      });
      if (child) selectableDestinations.push(child);
    }
    refreshCatalogRenderIndex();
    explorerInterface.setDestinationContext(
      selectableDestinations,
      destination?.name ?? parentId
    );
    explorerInterface.setContextStatus(selectableDestinations.length ? "" : `No curated destinations near ${destination.name}.`);
  } catch (error) {
    console.error(`Unable to load curated catalog children for ${parentId}`, error);
    if (requestId === contextRequestId) {
      const canRetryWithMoonControl = parentId !== "naif:10" && parentId !== ASTEROID_BELT_PARENT_ID;
      explorerInterface.setContextStatus(`Unable to load nearby destinations of ${destination.name}.`, canRetryWithMoonControl);
      if (canRetryWithMoonControl && !contextRetryAttempted && contextRetryTimer === null) {
        contextRetryTimer = setTimeout(() => {
          contextRetryTimer = null;
          if (requestId !== contextRequestId
            || contextRetryParentId !== parentId
            || getCatalogParentId(nearbyContextParent) !== parentId
            || activeContextParentId !== parentId) return;
          contextRetryAttempted = true;
          void updateApproachContext(nearbyContextParent, true);
        }, 1000);
      }
    }
  }
}

function isSmallBody(record) {
  return record?.kind === "asteroid"
    || record?.kind === "dwarf planet"
    || record?.kind === "comet";
}

function isContextRecord(record, parentId) {
  if (!CURATED_CONTEXT_IDS.has(record?.id)) return false;
  if (parentId === ASTEROID_BELT_PARENT_ID) {
    return record.kind === "asteroid" || record.kind === "dwarf planet";
  }
  if (parentId === "naif:10") return record.kind === "dwarf planet" || record.kind === "comet";
  return record.kind === "natural satellite";
}

function getCatalogParentId(destination) {
  if (!destination) return null;
  if (destination.catalogRecord) return destination.catalogRecord.id;
  return Object.keys(LEGACY_BODY_IDS).find((id) => LEGACY_BODY_IDS[id] === destination.id) ?? destination.id;
}

function updateApproachCollisionCandidate(destination) {
  const catalogDestination = getCatalogDestination(destination);
  const nextId = catalogDestination && !catalogDestination.legacyId ? catalogDestination.id : null;
  if (activeApproachCatalogId === nextId) return;
  if (activeApproachCatalogId && activeApproachCatalogId !== selectedCatalogId
    && !contextualDestinationIds.has(activeApproachCatalogId)) {
    bodies.delete(activeApproachCatalogId);
  }
  activeApproachCatalogId = nextId;
  if (nextId) bodies.set(nextId, catalogDestination);
  if (pruneContextualDestinations()) refreshCatalogRenderIndex();
}

function pruneContextualDestinations(preserveActiveContext = true) {
  const protectedIds = getRequiredCatalogIds();
  let changed = false;
  for (const id of contextualDestinationIds) {
    const destination = catalogDestinations.get(id);
    if (protectedIds.has(id) || persistentCatalogIds.has(id)
      || (preserveActiveContext && destination?.parentId === activeContextParentId)) continue;
    const destinationId = destination?.id ?? id;
    catalogDestinations.delete(id);
    contextualDestinationIds.delete(id);
    const destinationStillRequired = [...protectedIds, ...persistentCatalogIds, ...contextualDestinationIds]
      .some((catalogId) => catalogDestinations.get(catalogId)?.id === destinationId);
    if (destinationStillRequired) continue;
    if (!destination?.legacyId) {
      destinations.delete(destinationId);
      bodies.delete(destinationId);
      if (catalogDestinations.get(destinationId) === destination) catalogDestinations.delete(destinationId);
    }
    catalogRenderRecords.delete(destinationId);
    changed = true;
  }
  return changed;
}

function getRequiredCatalogIds() {
  const requiredIds = new Set();
  for (let destination of [flightController.selectedTarget, currentApproachingDestination]) {
    let record = destination?.catalogRecord ?? null;
    if (!record && destination) {
      const catalogId = Object.keys(LEGACY_BODY_IDS).find((id) => LEGACY_BODY_IDS[id] === destination.id);
      record = catalogDestinations.get(catalogId)?.catalogRecord ?? null;
    }
    while (record && !requiredIds.has(record.id)) {
      requiredIds.add(record.id);
      if (record.parentId) requiredIds.add(record.parentId);
      record = catalogDestinations.get(record.parentId)?.catalogRecord ?? null;
    }
  }
  return requiredIds;
}

function refreshCatalogRenderIndex() {
  sceneRuntime.setCatalogRecords([...catalogRenderRecords.values()]);
}

function handleTextureError(error) {
  console.error("A NASA texture could not be loaded", error);
  errorState.hidden = false;
}

function revealScene() {
  loadingState.classList.add("is-gone");
}

setTimeout(revealScene, 900);
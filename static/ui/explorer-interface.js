import * as THREE from "three";
import { LEGACY_BODY_IDS } from "/data/destination-adapter.js";
import { cloneDestinationWorldAnchor, findVisibleDestinations } from "/flight/navigation.js";
import { AU_KM, DEFAULT_SPEED_PERCENT, LIGHT_SPEED_KM_S, MAX_SPEED_PERCENT, MIN_SPEED_PERCENT } from "/data/solar-system.js";

export function createExplorerInterface({ root, destinations, sceneLabels, flightController, bodyFacts, onSelectCatalogRecord, onRetryContext }) {
  const elements = {
    distance: document.querySelector("#distance-value"),
    progress: document.querySelector("#progress-value"),
    progressFill: document.querySelector("#progress-fill"),
    progressBar: document.querySelector(".progress-track"),
    journeyState: document.querySelector("#journey-state"),
    journeyEnd: document.querySelector("#journey-end"),
    destinationSelect: document.querySelector("#destination-select"),
    contextStatus: document.querySelector("#destination-context-status"),
    contextRetry: document.querySelector("#destination-context-retry"),
    courseButton: document.querySelector("#course-button"),
    targetName: document.querySelector("#target-name"),
    targetDistanceLabel: document.querySelector("#target-distance-label"),
    targetDistance: document.querySelector("#target-distance"),
    bodyFacts: document.querySelector("#body-facts"),
    speedSlider: document.querySelector("#speed-slider"),
    speedValue: document.querySelector("#speed-value"),
    speedKmhValue: document.querySelector("#speed-kmh-value"),
    timeWarpButtons: [...document.querySelectorAll("[data-warp]")]
  };
  const rootDestinationOptions = [...elements.destinationSelect.options].map((option) => option.cloneNode(true));
  let contextRecords = new Map();

  let pointerPosition = null;
  let renderedCourseActive = null;
  let approachingDestination = null;
  let destinationWorldAnchor = null;
  let panelWorldAnchor = null;
  let panelPlacementValidated = false;
  let panelResizePending = false;
  let panelRelativeAnchor = null;
  let placementDirty = true;
  let nextPlacementAttempt = 0;
  let layoutCacheDirty = true;
  let viewport = null;
  let panelSize = { width: 0, height: 0 };
  let hudBounds = [];
  const panelResizeObserver = new ResizeObserver((entries) => {
    const entry = entries[entries.length - 1];
    if (!entry) return;
    const borderBox = entry.borderBoxSize?.[0];
    if (borderBox) {
      panelSize = { width: borderBox.inlineSize, height: borderBox.blockSize };
    } else {
      const rect = entry.target.getBoundingClientRect();
      panelSize = { width: rect.width, height: rect.height };
    }
  });
  panelResizeObserver.observe(elements.bodyFacts, { box: "border-box" });
  connectControls();
  renderSpeed();
  selectDestination(elements.destinationSelect.value);

  function connectControls() {
    elements.speedSlider.min = String(MIN_SPEED_PERCENT);
    elements.speedSlider.max = String(MAX_SPEED_PERCENT);
    elements.speedSlider.value = String(DEFAULT_SPEED_PERCENT);
    elements.destinationSelect.addEventListener("change", () => {
      const record = contextRecords.get(elements.destinationSelect.value);
      if (record && typeof onSelectCatalogRecord === "function") {
        onSelectCatalogRecord(record);
        return;
      }
      selectDestination(elements.destinationSelect.value);
    });
    elements.contextRetry.addEventListener("click", () => onRetryContext?.());
    elements.courseButton.addEventListener("click", () => {
      const active = flightController.toggleAutopilot();
      renderCourseButton(active);
    });

    for (const button of elements.timeWarpButtons) {
      button.addEventListener("click", () => {
        flightController.setTimeWarp(button.dataset.warp);
        renderTimeWarp(button.dataset.warp);
      });
    }

    for (const button of sceneLabels) {
      button.addEventListener("click", () => selectDestination(button.dataset.destinationId));
    }

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", (event) => flightController.releaseKey(event.key.toLowerCase()));
    window.addEventListener("blur", () => flightController.clearInput());
    window.addEventListener("resize", () => {
      if (panelPlacementValidated) panelResizePending = true;
      else placementDirty = true;
      layoutCacheDirty = true;
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) flightController.clearInput();
    });

    root.addEventListener("pointerdown", (event) => {
      pointerPosition = { x: event.clientX, y: event.clientY };
      root.setPointerCapture(event.pointerId);
    });
    root.addEventListener("pointermove", handlePointerMove);
    root.addEventListener("pointerup", () => { pointerPosition = null; });
    root.addEventListener("pointercancel", () => { pointerPosition = null; });

    document.querySelector("#reset-view").addEventListener("click", resetJourney);
    elements.speedSlider.addEventListener("input", () => {
      flightController.setSpeed(elements.speedSlider.value);
      renderSpeed();
    });
    connectCreditsPanel();
  }

  function selectDestination(bodyId) {
    const target = flightController.selectDestination(bodyId);
    if (!target) return null;
    for (const option of [...elements.destinationSelect.options]) {
      if (option.dataset.selectedTarget && option.value !== target.id) option.remove();
    }
    const hasSelectOption = [...elements.destinationSelect.options].some((option) => option.value === target.id);
    if (hasSelectOption) elements.destinationSelect.value = target.id;
    else elements.destinationSelect.selectedIndex = -1;
    renderCourseButton(false);
    setFadingText(elements.targetName, target.name);
    setFadingText(elements.targetDistanceLabel, target.isRegion
      ? "SCHEMATIC EXTENT"
      : target.positionQuality === "schematic-legacy-fallback"
        ? "SCHEMATIC POSITION"
        : target.catalogRecord ? "ORBITAL DISTANCE" : "MEAN ORBIT");
    setFadingText(elements.targetDistance, getDestinationDescription(target));
    setFadingText(elements.journeyEnd, target.name.toUpperCase());
    elements.progressBar.setAttribute("aria-label", `Distance traveled toward ${target.name}`);
    elements.journeyState.textContent = `READY · CRUISE ${flightController.speedPercent}% c`;
    return target;
  }

  function selectCatalogDestination(destination) {
    if (!destination || typeof destination.id !== "string") return null;
    if (![...elements.destinationSelect.options].some((option) => option.value === destination.id)) {
      const option = document.createElement("option");
      option.value = destination.id;
      option.textContent = destination.name;
      option.dataset.selectedTarget = "true";
      elements.destinationSelect.add(option);
    }
    return selectDestination(destination.id);
  }

  function setDestinationContext(destinationsInContext, parentName = "Nearby objects") {
    const selectedValue = elements.destinationSelect.value;
    const selectedOption = [...elements.destinationSelect.options]
      .find((option) => option.value === selectedValue);
    const rootIds = new Set(rootDestinationOptions.map((option) => option.value));
    const contextChildren = Array.isArray(destinationsInContext) ? destinationsInContext.slice(0, 1000) : [];
    contextRecords = new Map(contextChildren.filter((destination) => !rootIds.has(destination.id))
      .map((destination) => [destination.id, destination.catalogRecord]));
    elements.destinationSelect.replaceChildren(...rootDestinationOptions.map((option) => option.cloneNode(true)));

    if (contextRecords.size) {
      const group = document.createElement("optgroup");
      group.label = `Near ${parentName}`;
      for (const [id, record] of contextRecords) {
        const option = document.createElement("option");
        option.value = id;
        option.textContent = record.designation && record.designation !== record.name
          ? `${record.name} (${record.designation})`
          : record.name;
        group.append(option);
      }
      elements.destinationSelect.add(group);
    }

    const childIds = new Set(contextRecords.keys());
    const selectedIsRoot = rootDestinationOptions.some((option) => option.value === selectedValue);
    if (selectedValue && !selectedIsRoot && !childIds.has(selectedValue)) {
      const retained = document.createElement("option");
      retained.value = selectedValue;
      retained.textContent = selectedOption?.textContent ?? destinations.get(selectedValue)?.name ?? selectedValue;
      retained.dataset.selectedTarget = "true";
      elements.destinationSelect.add(retained);
    }
    elements.destinationSelect.value = selectedValue;
  }

  function setContextStatus(message, canRetry = false) {
    elements.contextStatus.textContent = message;
    elements.contextStatus.hidden = !message;
    elements.contextRetry.hidden = !canRetry;
  }

  function getDestinationDescription(target) {
    if (target.id === "sun") return "SYSTEM CENTER";
    if (target.isRegion) return `${target.innerAU.toFixed(2)}–${target.outerAU.toFixed(2)} AU FROM SUN · SCHEMATIC EXTENT`;
    if (target.positionQuality === "schematic-legacy-fallback" || !Number.isFinite(target.orbitKm)) {
      return "ORBITAL DISTANCE UNAVAILABLE";
    }
    if (target.catalogRecord) {
      const parentId = target.parentId ?? target.catalogRecord.parentId;
      const referenceName = target.distanceReferenceName ?? destinations.get(parentId)?.name ?? parentId;
      const distance = (target.orbitKm / 1000000).toLocaleString("en-US", { maximumFractionDigits: 1 });
      return `${distance} MILLION KM${referenceName ? ` FROM ${referenceName.toUpperCase()}` : " FROM PARENT"}`;
    }
    return `${(target.orbitKm / 1000000).toFixed(1)} MILLION KM FROM SUN`;
  }

  function handleKeyDown(event) {
    if (event.target instanceof HTMLElement && ["INPUT", "TEXTAREA", "SELECT"].includes(event.target.tagName)) return;
    const key = event.key.toLowerCase();
    if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(key)) {
      event.preventDefault();
      if (flightController.pressKey(key)) renderCourseButton(false);
    }
    if (key === "r" && !event.repeat) resetJourney();
  }

  function handlePointerMove(event) {
    if (!pointerPosition) return;
    const deltaX = event.clientX - pointerPosition.x;
    const deltaY = event.clientY - pointerPosition.y;
    pointerPosition = { x: event.clientX, y: event.clientY };
    flightController.look(deltaX, deltaY);
    renderCourseButton(false);
  }

  function resetJourney() {
    const target = flightController.reset();
    if (target) elements.journeyState.textContent = `READY · CRUISE ${flightController.speedPercent}% c`;
    renderCourseButton(false);
    approachingDestination = null;
    destinationWorldAnchor = null;
    panelWorldAnchor = null;
    panelPlacementValidated = false;
    panelResizePending = false;
    panelRelativeAnchor = null;
    placementDirty = true;
    layoutCacheDirty = true;
    hideApproachPanel();
  }

  function renderCourseButton(active) {
    if (renderedCourseActive === active) return;
    renderedCourseActive = active;
    elements.courseButton.innerHTML = active
      ? 'CANCEL AUTOPILOT <span aria-hidden="true">×</span>'
      : 'ENGAGE COURSE <span aria-hidden="true">↗</span>';
  }

  function renderSpeed() {
    const speedKmPerSecond = LIGHT_SPEED_KM_S * flightController.speedPercent / 100;
    elements.speedValue.textContent = `${flightController.speedPercent}% c`;
    elements.speedKmhValue.textContent = `${Math.round(speedKmPerSecond).toLocaleString("en-US")} km/s`;
  }

  function renderTimeWarp(multiplier) {
    for (const option of elements.timeWarpButtons) {
      option.setAttribute("aria-pressed", String(Number(option.dataset.warp) === Number(multiplier)));
    }
  }

  function renderFlightFrame(snapshot) {
    if (snapshot.selectedTarget) renderCourseButton(snapshot.statusText?.startsWith("AUTOPILOT ·") ?? false);
    renderTimeWarp(flightController.timeWarp);
    if (!snapshot.shouldRender || !snapshot.selectedTarget) return Boolean(approachingDestination);
    elements.distance.innerHTML = snapshot.rangeAU < 0.02
      ? `${Math.round(snapshot.rangeKm).toLocaleString("en-US")} <span>KM</span>`
      : `${snapshot.rangeAU.toFixed(2)} <span>AU</span>`;
    elements.progress.textContent = snapshot.progress.toFixed(1);
    elements.progressFill.style.width = `${snapshot.progress}%`;
    elements.progressBar.setAttribute("aria-valuenow", snapshot.progress.toFixed(1));
    if (snapshot.statusText) elements.journeyState.textContent = snapshot.statusText;
    const targetApproachRange = snapshot.selectedTarget.isRegion
      ? snapshot.selectedTarget.approachRangeAU
      : Math.max(100000 / AU_KM, (snapshot.selectedTarget.radiusAU ?? 0) * 30);
    const approach = snapshot.statusText?.startsWith("ARRIVED ·") && snapshot.rangeAU <= targetApproachRange
      ? snapshot.selectedTarget
      : snapshot.approachingDestination;
    if (approach) {
      const bodyId = approach.id;
      if (approachingDestination?.id !== bodyId) {
        destinationWorldAnchor = null;
        panelWorldAnchor = null;
        panelPlacementValidated = false;
        panelResizePending = false;
        panelRelativeAnchor = null;
        panelResizeObserver.observe(elements.bodyFacts, { box: "border-box" });
        placementDirty = true;
        layoutCacheDirty = true;
        elements.bodyFacts.classList.remove("is-projection-hidden");
      }
      approachingDestination = approach;
      if (bodyFacts.currentBodyId !== bodyId) {
        bodyFacts.show(approach);
        panelPlacementValidated = false;
        panelResizePending = false;
        panelRelativeAnchor = null;
        panelResizeObserver.observe(elements.bodyFacts, { box: "border-box" });
        placementDirty = true;
        layoutCacheDirty = true;
      }
      return true;
    }

    if (bodyFacts.currentBodyId) hideApproachPanel();
    approachingDestination = null;
    destinationWorldAnchor = null;
    panelWorldAnchor = null;
    panelPlacementValidated = false;
    panelResizePending = false;
    panelRelativeAnchor = null;
    placementDirty = true;
    layoutCacheDirty = true;
    elements.bodyFacts.classList.remove("is-projection-hidden");
    return false;
  }

  function updateApproachPanel(camera, ship) {
    const panel = elements.bodyFacts;
    if (!approachingDestination || panel.hidden || bodyFacts.currentBodyId !== approachingDestination.id) return;
    if (!destinationWorldAnchor) destinationWorldAnchor = cloneDestinationWorldAnchor(approachingDestination, ship.position);
    if (!panel.classList.contains("is-visible")) return;

    if (layoutCacheDirty) {
      updateSceneLabels(camera, ship);
      if (!refreshApproachLayout(panel, !panelPlacementValidated)) return;
    }
    if (!viewport || viewport.width <= 0 || viewport.height <= 0) return;
    if (panelResizePending && panelRelativeAnchor) {
      camera.updateMatrixWorld();
      const current = panelWorldAnchor.clone().project(camera);
      const resizedAnchor = clampPanelAnchorToViewport(panelRelativeAnchor, panelSize, viewport);
      panelWorldAnchor.set(
        resizedAnchor.x * 2 - 1,
        1 - resizedAnchor.y * 2,
        current.z
      ).unproject(camera);
      panelResizePending = false;
    }
    if (!panelWorldAnchor && !placementDirty) return;
    const subject = projectApproachSubject(camera, approachingDestination, destinationWorldAnchor, viewport);

    if (!panelWorldAnchor || placementDirty) {
      if (performance.now() < nextPlacementAttempt) return;
      nextPlacementAttempt = performance.now() + 250;
      const parentId = approachingDestination.parentId ?? approachingDestination.catalogRecord?.parentId;
      const parent = destinations.get(LEGACY_BODY_IDS[parentId] ?? parentId);
      const parentEntry = parent && parent.id !== approachingDestination.id
        ? findVisibleDestinations(camera, ship, new Map([[parent.id, parent]]), 1, viewport)[0]
        : null;
      const parentBounds = parentEntry ? [{
        left: parentEntry.screenX - parentEntry.screenRadius - 12,
        right: parentEntry.screenX + parentEntry.screenRadius + 12,
        top: parentEntry.screenY - parentEntry.screenRadius - 12,
        bottom: parentEntry.screenY + parentEntry.screenRadius + 12
      }] : [];
      const obstacles = [...hudBounds, ...parentBounds].map((bounds) => ({
        left: bounds.left - 2,
        right: bounds.right + 2,
        top: bounds.top - 2,
        bottom: bounds.bottom + 2
      }));
      const candidate = findOpenSpaceCandidate(subject, panelSize.width, panelSize.height, viewport, obstacles);
      if (!candidate) {
        panelWorldAnchor = null;
        placementDirty = true;
        panel.classList.add("is-projection-hidden");
        return;
      }
      panelWorldAnchor = unprojectPanelAnchor(camera, candidate, destinationWorldAnchor, viewport);
      placementDirty = false;
    }

    camera.updateMatrixWorld();
    const projectedPanelAnchor = panelWorldAnchor.clone().project(camera);
    const screenX = (projectedPanelAnchor.x * 0.5 + 0.5) * viewport.width;
    const screenY = (-projectedPanelAnchor.y * 0.5 + 0.5) * viewport.height;
    panel.style.translate = `${screenX}px ${screenY}px`;
    panelRelativeAnchor = { x: screenX / viewport.width, y: screenY / viewport.height };

    if (panelPlacementValidated) return;

    const currentBounds = {
      left: screenX - panelSize.width / 2,
      right: screenX + panelSize.width / 2,
      top: screenY - panelSize.height / 2,
      bottom: screenY + panelSize.height / 2
    };
    const anchorOnscreen = projectedPanelAnchor.z >= -1 && projectedPanelAnchor.z <= 1 &&
      screenX >= 0 && screenX <= viewport.width && screenY >= 0 && screenY <= viewport.height;
    const panelOnscreen = currentBounds.left >= 0 && currentBounds.top >= 0 &&
      currentBounds.right <= viewport.width && currentBounds.bottom <= viewport.height;
    const subjectClearance = subject.isSchematic ? 12 : subject.screenRadius + 12;
    const distanceToSubject = Math.hypot(
      subject.screenX - THREE.MathUtils.clamp(subject.screenX, currentBounds.left, currentBounds.right),
      subject.screenY - THREE.MathUtils.clamp(subject.screenY, currentBounds.top, currentBounds.bottom)
    );
    const overlapsSubject = distanceToSubject < subjectClearance;
    const overlapsHud = hudBounds.some((obstacle) =>
      currentBounds.left < obstacle.right && currentBounds.right > obstacle.left &&
      currentBounds.top < obstacle.bottom && currentBounds.bottom > obstacle.top
    );
    const hasOpenPlacement = anchorOnscreen && panelOnscreen && !overlapsSubject && !overlapsHud;
    panel.classList.toggle("is-projection-hidden", !hasOpenPlacement);
    if (hasOpenPlacement) {
      panelPlacementValidated = true;
      panelResizeObserver.disconnect();
    } else {
      panelWorldAnchor = null;
      placementDirty = true;
    }
  }

  function refreshApproachLayout(panel, includeHudBounds) {
    const rootRect = root.getBoundingClientRect();
    viewport = { width: root.clientWidth, height: root.clientHeight };
    if (viewport.width <= 0 || viewport.height <= 0) return false;
    const panelRect = panel.getBoundingClientRect();
    panelSize = { width: panelRect.width, height: panelRect.height };
    if (includeHudBounds) hudBounds = getVisibleHudBounds(rootRect, viewport, panel);
    layoutCacheDirty = false;
    return true;
  }

  function projectApproachSubject(camera, destination, worldAnchor, viewport) {
    camera.updateMatrixWorld();
    const cameraPosition = worldAnchor.clone().applyMatrix4(camera.matrixWorldInverse);
    const cameraDepth = -cameraPosition.z;
    const projected = worldAnchor.clone().project(camera);
    const screenX = (projected.x * 0.5 + 0.5) * viewport.width;
    const screenY = (-projected.y * 0.5 + 0.5) * viewport.height;
    const screenRadius = destination.isRegion || cameraDepth <= 0
      ? 0
      : (destination.radiusAU ?? 0) * viewport.height /
        (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * cameraDepth);
    return { screenX, screenY, screenRadius, isSchematic: Boolean(destination.isRegion) };
  }

  function findOpenSpaceCandidate(subject, panelWidth, panelHeight, viewport, obstacles) {
    const inset = viewport.width <= 760 ? 12 : 20;
    const gap = subject.screenRadius + 13;
    const horizontalOffset = gap + panelWidth / 2;
    const verticalOffset = gap + panelHeight / 2;
    const minX = inset + panelWidth / 2;
    const maxX = viewport.width - inset - panelWidth / 2;
    const minY = inset + panelHeight / 2;
    const maxY = viewport.height - inset - panelHeight / 2;
    if (minX > maxX || minY > maxY) return null;
    const leftRoom = Math.max(0, subject.screenX - subject.screenRadius - inset);
    const rightRoom = Math.max(0, viewport.width - subject.screenX - subject.screenRadius - inset);
    const clampCandidate = (candidate) => ({
      ...candidate,
      x: THREE.MathUtils.clamp(candidate.x, minX, maxX),
      y: THREE.MathUtils.clamp(candidate.y, minY, maxY)
    });
    const candidates = [
      { x: subject.screenX - horizontalOffset, y: subject.screenY, side: "left" },
      { x: subject.screenX + horizontalOffset, y: subject.screenY, side: "right" },
      { x: subject.screenX, y: subject.screenY - verticalOffset, side: "vertical" },
      { x: subject.screenX, y: subject.screenY + verticalOffset, side: "vertical" },
      { x: subject.screenX - horizontalOffset, y: subject.screenY - verticalOffset, side: "left" },
      { x: subject.screenX + horizontalOffset, y: subject.screenY - verticalOffset, side: "right" },
      { x: subject.screenX - horizontalOffset, y: subject.screenY + verticalOffset, side: "left" },
      { x: subject.screenX + horizontalOffset, y: subject.screenY + verticalOffset, side: "right" }
    ].map(clampCandidate);
    const isValid = (candidate) => {
      const bounds = {
        left: candidate.x - panelWidth / 2,
        right: candidate.x + panelWidth / 2,
        top: candidate.y - panelHeight / 2,
        bottom: candidate.y + panelHeight / 2
      };
      const subjectDistance = Math.hypot(
        subject.screenX - THREE.MathUtils.clamp(subject.screenX, bounds.left, bounds.right),
        subject.screenY - THREE.MathUtils.clamp(subject.screenY, bounds.top, bounds.bottom)
      );
      if (subjectDistance < subject.screenRadius + 12) return false;
      return !obstacles.some((obstacle) =>
        bounds.left < obstacle.right && bounds.right > obstacle.left &&
        bounds.top < obstacle.bottom && bounds.bottom > obstacle.top
      );
    };
    const valid = [...new Map(candidates
      .filter(isValid)
      .map((candidate) => [`${candidate.x},${candidate.y}`, candidate])).values()];
    const preferredSide = rightRoom >= leftRoom ? "right" : "left";
    valid.sort((first, second) => {
      const firstPenalty = first.side === "vertical" ? 1 : first.side === preferredSide ? 0 : 2;
      const secondPenalty = second.side === "vertical" ? 1 : second.side === preferredSide ? 0 : 2;
      return firstPenalty - secondPenalty ||
        Math.hypot(first.x - subject.screenX, first.y - subject.screenY) -
        Math.hypot(second.x - subject.screenX, second.y - subject.screenY);
    });
    if (valid.length) return valid[0];

    const axisCandidates = (min, max, subjectCoordinate, panelExtent, obstacleEdges) => {
      const positions = new Set([min, max, THREE.MathUtils.clamp(subjectCoordinate, min, max)]);
      const step = Math.max(12, Math.min(24, Math.floor(panelExtent / 6)));
      for (let position = min; position < max; position += step) positions.add(position);
      for (const edge of obstacleEdges) positions.add(THREE.MathUtils.clamp(edge, min, max));
      return [...positions];
    };
    const xPositions = axisCandidates(
      minX, maxX, subject.screenX, panelWidth,
      obstacles.flatMap((obstacle) => [obstacle.left - panelWidth / 2, obstacle.right + panelWidth / 2])
    );
    const yPositions = axisCandidates(
      minY, maxY, subject.screenY, panelHeight,
      obstacles.flatMap((obstacle) => [obstacle.top - panelHeight / 2, obstacle.bottom + panelHeight / 2])
    );
    const fallback = [];
    for (const x of xPositions) {
      for (const y of yPositions) fallback.push({ x, y, side: "fallback" });
    }
    fallback.sort((first, second) =>
      Math.hypot(first.x - subject.screenX, first.y - subject.screenY) -
      Math.hypot(second.x - subject.screenX, second.y - subject.screenY)
    );
    return fallback.find(isValid) ?? null;
  }

  function unprojectPanelAnchor(camera, candidate, subjectWorldAnchor, viewport) {
    const projectedSubject = subjectWorldAnchor.clone().project(camera);
    return new THREE.Vector3(
      candidate.x / viewport.width * 2 - 1,
      -(candidate.y / viewport.height * 2 - 1),
      THREE.MathUtils.clamp(projectedSubject.z, -0.99, 0.999999)
    ).unproject(camera);
  }

  function clampPanelAnchorToViewport(relative, size, viewport) {
    const halfWidth = Math.min(size.width / 2, viewport.width / 2);
    const halfHeight = Math.min(size.height / 2, viewport.height / 2);
    return {
      x: THREE.MathUtils.clamp(relative.x * viewport.width, halfWidth, viewport.width - halfWidth) / viewport.width,
      y: THREE.MathUtils.clamp(relative.y * viewport.height, halfHeight, viewport.height - halfHeight) / viewport.height
    };
  }

  function getVisibleHudBounds(rootRect, viewport, panel) {
    return [...document.querySelectorAll(".topbar, .target, .journey, .controls, .speed-control, .bottom-note, .credits-panel:not([hidden]), .scene-labels button:not([hidden])")]
      .filter((element) => element !== panel)
      .map((element) => {
        const rect = element.getBoundingClientRect();
        const style = window.getComputedStyle(element);
        return {
          left: THREE.MathUtils.clamp(rect.left - rootRect.left - 16, 0, viewport.width),
          right: THREE.MathUtils.clamp(rect.right - rootRect.left + 16, 0, viewport.width),
          top: THREE.MathUtils.clamp(rect.top - rootRect.top - 16, 0, viewport.height),
          bottom: THREE.MathUtils.clamp(rect.bottom - rootRect.top + 16, 0, viewport.height),
          visible: style.display !== "none" && style.visibility !== "hidden" && Number(style.opacity) > 0
        };
      })
      .filter((obstacle) => obstacle.visible && obstacle.right > obstacle.left && obstacle.bottom > obstacle.top);
  }

  function hideApproachPanel() {
    elements.bodyFacts.classList.remove("is-projection-hidden");
    bodyFacts.hide();
  }

  function updateSceneLabels(camera, ship) {
    const visible = elements.bodyFacts.hidden ? findVisibleDestinations(camera, ship, destinations, sceneLabels.length, {
      width: root.clientWidth,
      height: root.clientHeight
    }) : [];
    const placedLabels = [];
    for (let index = 0; index < sceneLabels.length; index += 1) {
      const button = sceneLabels[index];
      const entry = visible[index];
      const shouldHide = !entry;
      if (button.hidden !== shouldHide) button.hidden = shouldHide;
      if (!entry) continue;
      const { destination, screenX, screenY, screenRadius } = entry;

      const labelText = destination.name;
      if (button.dataset.destinationId !== destination.id || button.textContent !== labelText) {
        button.classList.add("is-changing");
        button.textContent = labelText;
        button.setAttribute("aria-label", `Select ${destination.name} destination`);
        button.dataset.destinationId = destination.id;
        requestAnimationFrame(() => button.classList.remove("is-changing"));
      }
      const labelWidth = button.offsetWidth;
      const labelHeight = button.offsetHeight;
      const left = screenX + screenRadius + 10;
      const unclampedTop = screenY - screenRadius - labelHeight - 4;
      const clampedLeft = THREE.MathUtils.clamp(left, 8, root.clientWidth - labelWidth - 8);
      const maxTop = Math.max(8, root.clientHeight - labelHeight - 8);
      const baseTop = THREE.MathUtils.clamp(unclampedTop, 8, maxTop);
      let top = baseTop;
      for (let attempt = 0; attempt < sceneLabels.length; attempt += 1) {
        const collides = placedLabels.some((placed) =>
          clampedLeft < placed.right && clampedLeft + labelWidth > placed.left &&
          top < placed.bottom && top + labelHeight > placed.top
        );
        if (!collides) break;
        top = baseTop + (attempt + 1) * (labelHeight + 4);
        if (top > maxTop) top = Math.max(8, baseTop - (attempt + 1) * (labelHeight + 4));
      }
      button.style.left = `${clampedLeft}px`;
      button.style.top = `${top}px`;
      placedLabels.push({ left: clampedLeft, top, right: clampedLeft + labelWidth, bottom: top + labelHeight });
    }
  }

  function connectCreditsPanel() {
    const creditsPanel = document.querySelector("#credits-panel");
    const creditsToggle = document.querySelector("#credits-toggle");
    const closeCredits = () => {
      creditsPanel.hidden = true;
      creditsToggle.setAttribute("aria-expanded", "false");
      creditsToggle.querySelector("span").textContent = "+";
      layoutCacheDirty = true;
    };
    creditsToggle.addEventListener("click", () => {
      creditsPanel.hidden = !creditsPanel.hidden;
      creditsToggle.setAttribute("aria-expanded", String(!creditsPanel.hidden));
      creditsToggle.querySelector("span").textContent = creditsPanel.hidden ? "+" : "−";
      layoutCacheDirty = true;
    });
    document.querySelector("#credits-close").addEventListener("click", closeCredits);
  }

  return { renderFlightFrame, updateSceneLabels, updateApproachPanel, selectCatalogDestination, setDestinationContext, setContextStatus };
}

function setFadingText(element, value) {
  if (element.textContent === value) return;
  element.classList.add("is-changing");
  element.textContent = value;
  requestAnimationFrame(() => element.classList.remove("is-changing"));
}
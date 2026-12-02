import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("nearby planet context follows flight and ignores stale catalog responses", async () => {
  const saved = new Map();
  const replaceGlobal = (name, value) => {
    saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  };
  const pending = new Map();
  const calls = [];
  const view = { context: [], parent: null, status: "", retry: false };
  const elements = new Map();
  const element = () => ({ textContent: "", hidden: false, classList: { add() {} }, setAttribute() {} });
  const document = {
    querySelector(selector) {
      if (!elements.has(selector)) elements.set(selector, element());
      return elements.get(selector);
    },
    querySelectorAll() { return []; }
  };
  class Vector3 {
    constructor(x = 0) { this.x = x; this.isVector3 = true; }
    distanceTo(other) { return Math.abs(this.x - other.x); }
    copy(other) { this.x = other.x; return this; }
    clone() { return new Vector3(this.x); }
    sub(other) { this.x -= other.x; return this; }
    dot(other) { return this.x * other.x; }
    lengthSq() { return this.x ** 2; }
    normalize() { this.x = Math.sign(this.x); return this; }
    multiplyScalar(value) { this.x *= value; return this; }
    addScaledVector(other, value) { this.x += other.x * value; return this; }
    applyQuaternion() { return this; }
  }
  class Vector2 {
    constructor(x = 0, y = 0) { this.x = x; this.y = y; }
    lengthSq() { return this.x ** 2 + this.y ** 2; }
    length() { return Math.sqrt(this.lengthSq()); }
    clone() { return new Vector2(this.x, this.y); }
    sub(other) { this.x -= other.x; this.y -= other.y; return this; }
    normalize() { const length = this.length(); if (length) this.multiplyScalar(1 / length); return this; }
    multiplyScalar(value) { this.x *= value; this.y *= value; return this; }
    addScaledVector(other, value) { this.x += other.x * value; this.y += other.y * value; return this; }
    copy(other) { this.x = other.x; this.y = other.y; return this; }
  }
  const ship = { position: new Vector3(0) };
  let spawnPosition;
  let spawnDirection;
  let flight;
  let interfaceOptions;
  let approaching = null;
  let frameRangeAU = Infinity;
  let sceneDestinations;
  let sceneBodies;
  const legacyIds = {
    "naif:10": "sun", "naif:199": "mercury", "naif:299": "venus", "naif:399": "earth",
    "naif:499": "mars", "naif:599": "jupiter", "naif:699": "saturn",
    "naif:799": "uranus", "naif:899": "neptune"
  };
  const majorRecords = Object.entries(legacyIds).map(([id, name]) => ({
    id,
    name: name[0].toUpperCase() + name.slice(1),
    kind: name === "sun" ? "star" : "planet",
    parentId: name === "sun" ? null : "naif:10",
    radiusKm: 1000,
    scenePosition: new Vector3({
      sun: -50000000, mercury: 25000000, venus: 20000000, earth: 1,
      mars: 5000000, jupiter: 15000000, saturn: 10000000, uranus: 30000000, neptune: 40000000
    }[name])
  }));
  const moonRecord = { id: "jpl-sat:301", name: "Moon", kind: "natural satellite", parentId: "naif:399", radiusKm: 1737.4 };
  const mocks = {
    THREE: { Vector3 },
    createBodyFactsPanel: () => ({ updateSurfaceStatus() {} }),
    createCatalog: () => ({
      getMajorBodies: async () => majorRecords,
      get: async (id) => id === moonRecord.id ? moonRecord : null,
      getChildren(parent) {
        calls.push(parent);
        return new Promise((resolve, reject) => pending.set(parent, { resolve, reject }));
      }
    }),
    LEGACY_BODY_IDS: legacyIds,
    loadContextChildren: (catalog, parent) => catalog.getChildren(parent),
    createDestinationAdapter: () => ({
      fromRecord(record) {
        const radiusKm = record.radiusKm ?? null;
        return {
          id: record.id,
          name: record.name,
          catalogRecord: record,
          position: record.scenePosition?.clone() ?? new Vector3(),
          parentId: record.parentId,
          radiusKm,
          radiusAU: radiusKm,
          navigationRadiusAU: radiusKm ?? 1000,
          positionQuality: "jpl-horizons-snapshot",
          orbitKm: 100000,
          distanceReferenceName: "Mars"
        };
      }
    }),
    AU_KM: 1,
    createFlightNavigation: () => ({}),
    createFlightController: ({ destinations }) => (flight = {
      selectedTarget: destinations.get("earth"),
      update: () => ({ approachingDestination: approaching, selectedTarget: flight.selectedTarget, rangeAU: frameRangeAU })
    }),
    createExplorerInterface(options) {
      interfaceOptions = options;
      return {
        updateSceneLabels() {}, updateApproachPanel() {}, renderFlightFrame() {},
        selectCatalogDestination(destination) { flight.selectedTarget = destination; },
        setDestinationContext(destinations, parent) { view.context = destinations ?? []; view.parent = parent; },
        setContextStatus(status, retry = false) { view.status = status; view.retry = retry; }
      };
    },
    createSolarSystemScene(root, bodies, destinations) {
      sceneDestinations = destinations;
      sceneBodies = bodies;
      for (const [id, name, x] of [
        ["sun", "Sun", -50000000], ["mercury", "Mercury", 25000000],
        ["venus", "Venus", 20000000], ["earth", "Earth", 1],
        ["mars", "Mars", 5000000], ["jupiter", "Jupiter", 15000000],
        ["saturn", "Saturn", 10000000], ["uranus", "Uranus", 30000000],
        ["neptune", "Neptune", 40000000]
      ]) {
        const body = { id, name, position: new Vector3(x) };
        bodies.set(id, body);
        destinations.set(id, body);
      }
      const moon = { id: "moon", name: "Moon", position: new Vector3() };
      bodies.set("moon", moon);
      destinations.set("moon", moon);
      return {
        ship, startPosition: ship.position, camera: {}, scene: {}, renderer: { render() {} },
        setStartPosition(position, direction) {
          spawnPosition = position.clone();
          spawnDirection = direction.clone();
          ship.position.copy(position);
        },
        updateThrusters() {}, updateCamera() {}, updateOrbitGuide() {},
        updateCatalogBodies: () => ({ closeUp: null }), setCatalogRecords() {}
      };
    },
    createBackgroundMusic: () => ({ unlock() {}, update() {} })
  };
  replaceGlobal("document", document);
  replaceGlobal("window", { addEventListener() {} });
  replaceGlobal("requestAnimationFrame", () => {});
  replaceGlobal("setTimeout", () => 1);
  replaceGlobal("clearTimeout", () => {});
  replaceGlobal("__contextTestMocks", mocks);
  const flush = async () => { for (let count = 0; count < 10; count += 1) await Promise.resolve(); };
  try {
    const source = (await readFile(new URL("../../static/app.js", import.meta.url), "utf8"))
      .replace(/^import .*;\n/gm, "")
      + "\nexport { animate, findNearbyPlanet, updateApproachContext };";
    const prefix = "const { THREE, createBodyFactsPanel, createExplorerInterface, createCatalog, createDestinationAdapter, LEGACY_BODY_IDS, loadContextChildren, AU_KM, createFlightNavigation, createFlightController, createSolarSystemScene, createBackgroundMusic } = globalThis.__contextTestMocks;\n";
    const app = await import(`data:text/javascript;base64,${Buffer.from(prefix + source).toString("base64")}`);
    await flush();
    assert.equal(spawnPosition.distanceTo(sceneBodies.get("earth").position), 30000);
    assert.equal(spawnDirection.x, 1);
    assert.deepEqual(calls, ["naif:399"]);
    assert.match(view.status, /Loading nearby destinations of Earth/);

    ship.position.x = 5000000;
    app.animate(200);
    assert.deepEqual(calls, ["naif:399", "naif:499"]);
    pending.get("naif:399").resolve([{ id: "jpl-sat:301", name: "Moon", kind: "natural satellite", parentId: "naif:399" }]);
    await flush();
    assert.equal(view.context.length, 0);
    pending.get("naif:499").resolve([
      { id: "jpl-sat:401", name: "Phobos", kind: "natural satellite", parentId: "naif:499" },
      { id: "jpl-sat:402", name: "Deimos", kind: "natural satellite", parentId: "naif:499", radiusKm: null },
      { id: "other", name: "Not a moon", kind: "planet", parentId: "naif:499" }
    ]);
    await flush();
    assert.equal(view.parent, "Mars");
    assert.equal(view.context.length, 2);
    assert.equal(view.context[0].name, "Phobos");
    const deimos = sceneDestinations.get("jpl-sat:402");
    assert.equal(sceneBodies.get("jpl-sat:402"), deimos);
    assert.equal(deimos.radiusKm, null);
    assert.equal(deimos.radiusAU, null);
    assert.equal(deimos.navigationRadiusAU, 1000);

    const navigationSource = (await readFile(new URL("../../static/flight/navigation.js", import.meta.url), "utf8"))
      .replace(/^import .*;\n/gm, "");
    const controllerSource = (await readFile(new URL("../../static/flight/flight-controller.js", import.meta.url), "utf8"))
      .replace(/^import[\s\S]*?;\n/gm, "");
    replaceGlobal("__flightTestMocks", { Vector2, Vector3 });
    const flightPrefix = "const { Vector2, Vector3 } = globalThis.__flightTestMocks; const THREE = { Vector2, Vector3, MathUtils: { clamp: (value, min, max) => Math.min(max, Math.max(min, value)) } }; const AU_KM = 1, CAMERA_TRAIL_AU = 1, MIN_ARRIVAL_RANGE_KM = 1, SHIP_LENGTH_AU = 1, DEFAULT_SPEED_PERCENT = 70, DEFAULT_TIME_WARP = 1, LIGHT_SPEED_KM_S = 1, MAX_SPEED_PERCENT = 99, MIN_SPEED_PERCENT = 1;\n";
    const { createFlightNavigation } = await import(`data:text/javascript;base64,${Buffer.from(flightPrefix + navigationSource).toString("base64")}`);
    const { createFlightController } = await import(`data:text/javascript;base64,${Buffer.from(flightPrefix + controllerSource).toString("base64")}`);
    deimos.position.x = 10000;
    const testShip = { position: new Vector3(8000), rotation: { set() {} }, quaternion: {} };
    const navigation = createFlightNavigation(sceneBodies, testShip);
    assert.ok(Math.abs(navigation.avoidBodyCollision(new Vector3(1), 3000) - 999.4) < 1e-9);
    testShip.position.x = 10000;
    const controller = createFlightController({ ship: testShip, startPosition: testShip.position, destinations: sceneDestinations, navigation });
    controller.selectDestination("earth");
    assert.equal(controller.update(200).approachingDestination, deimos);

    approaching = deimos;
    app.animate(201);
    approaching = null;
    app.animate(202);
    assert.equal(sceneBodies.get(deimos.id), deimos);
    interfaceOptions.onSelectCatalogRecord(view.context[0].catalogRecord);
    assert.equal(flight.selectedTarget.id, "jpl-sat:401");
    assert.equal(elements.get("#target-distance-label").textContent, "DISTANCE");

    approaching = deimos;
    ship.position.x = 7100000;
    sceneDestinations.get("saturn").position.x = 9150000;
    app.animate(400);
    assert.equal(view.parent, "Mars");
    assert.equal(calls.length, 2);
    sceneDestinations.get("saturn").position.x = 10000000;
    ship.position.x = 7200001;
    app.animate(600);
    assert.equal(view.context.length, 0);
    assert.equal(flight.selectedTarget.id, "jpl-sat:401");
    assert.equal(sceneDestinations.get(deimos.id), deimos);
    assert.equal(sceneBodies.get(deimos.id), deimos);
    assert.equal(sceneBodies.has("jpl-sat:401"), true);

    approaching = null;
    flight.selectedTarget = sceneDestinations.get("earth");
    app.animate(601);
    assert.equal(sceneDestinations.has(deimos.id), false);
    assert.equal(sceneBodies.has(deimos.id), false);
    assert.equal(sceneDestinations.has("jpl-sat:401"), false);
    assert.equal(sceneBodies.has("jpl-sat:401"), false);
    testShip.position.x = 8000;
    assert.equal(navigation.avoidBodyCollision(new Vector3(1), 3000), 3000);
    assert.notEqual(controller.update(400).approachingDestination, deimos);

    ship.position.x = 7000000;
    assert.equal(app.findNearbyPlanet().id, "mars");
    ship.position.x = 7000001;
    assert.equal(app.findNearbyPlanet(), null);
    ship.position.x = 10000000;
    app.animate(800);
    pending.get("naif:699").reject(new Error("offline"));
    await flush();
    assert.equal(view.retry, true);
    interfaceOptions.onRetryContext();
    assert.equal(calls.filter((id) => id === "naif:699").length, 2);
    pending.get("naif:699").resolve([]);
    await flush();
    assert.match(view.status, /No curated destinations near Saturn/);
    assert.equal(view.retry, false);

    const moon = sceneDestinations.get("moon");
    ship.position.x = 0;
    app.animate(1000);
    pending.get("naif:399").resolve([{ id: "jpl-sat:301", name: "Moon", kind: "natural satellite", parentId: "naif:399" }]);
    await flush();
    assert.equal(view.context[0], moon);
    assert.equal(sceneDestinations.get("moon"), moon);

    ship.position.x = 15000000;
    app.animate(1200);
    assert.equal(calls.at(-1), "naif:599");
    pending.get("naif:599").resolve([
      { id: "jpl-sat:501", name: "Io", kind: "natural satellite", parentId: "naif:599", radiusKm: 1821.5 },
      { id: "jpl-sat:502", name: "Europa", kind: "natural satellite", parentId: "naif:599", radiusKm: 1560.8 },
      { id: "jpl-sat:503", name: "Ganymede", kind: "natural satellite", parentId: "naif:599", radiusKm: 2631.2 },
      { id: "jpl-sat:504", name: "Callisto", kind: "natural satellite", parentId: "naif:599", radiusKm: 2410.3 },
      { id: "unapproved", name: "Uncurated satellite", kind: "natural satellite", parentId: "naif:599" }
    ]);
    await flush();
    assert.deepEqual(view.context.map((destination) => destination.catalogRecord.id), [
      "jpl-sat:501", "jpl-sat:502", "jpl-sat:503", "jpl-sat:504"
    ]);
    assert.equal(view.parent, "Jupiter");

    const belt = {
      id: "asteroidBelt",
      name: "Asteroid Belt",
      isRegion: true,
      approachRangeAU: 0.01,
      position: new Vector3(20000000)
    };
    sceneDestinations.set(belt.id, belt);
    flight.selectedTarget = belt;
    frameRangeAU = 0.005;
    approaching = belt;
    ship.position.x = 20000000;
    app.animate(1400);
    assert.equal(calls.at(-1), "asteroidBelt");
    pending.get("asteroidBelt").resolve([
      { id: "sbdb:20000001", name: "Ceres", kind: "dwarf planet", parentId: "asteroidBelt", radiusKm: 469.7 },
      { id: "sbdb:20000004", name: "Vesta", kind: "asteroid", parentId: "asteroidBelt", radiusKm: 261.4 },
      { id: "unapproved-asteroid", name: "Uncurated asteroid", kind: "asteroid", parentId: "asteroidBelt" }
    ]);
    await flush();
    assert.deepEqual(view.context.map((destination) => destination.catalogRecord.id), [
      "sbdb:20000001", "sbdb:20000004"
    ]);

    approaching = null;
    frameRangeAU = Infinity;
    flight.selectedTarget = sceneDestinations.get("sun");
    sceneDestinations.get("sun").position.x = -50000000;
    ship.position.x = -50000000;
    app.animate(1600);
    assert.equal(calls.at(-1), "naif:10");
    pending.get("naif:10").resolve([
      { id: "sbdb:20134340", name: "Pluto", kind: "dwarf planet", parentId: "naif:10", radiusKm: 1188 },
      { id: "sbdb:1000012", name: "67P/Churyumov-Gerasimenko", kind: "comet", parentId: "naif:10", radiusKm: null },
      { id: "naif:199", name: "Mercury", kind: "planet", parentId: "naif:10", radiusKm: 2439.4 }
    ]);
    await flush();
    assert.deepEqual(view.context.map((destination) => destination.catalogRecord.id), [
      "sbdb:20134340", "sbdb:1000012"
    ]);

    const pluto = sceneDestinations.get("sbdb:20134340");
    pluto.position.x = -50000000;
    sceneDestinations.get("sun").position.x = -80000000;
    flight.selectedTarget = pluto;
    ship.position.x = -50000000;
    app.animate(1800);
    assert.equal(calls.at(-1), "sbdb:20134340");
    pending.get("sbdb:20134340").resolve([
      { id: "jpl-sat:901", name: "Charon", kind: "natural satellite", parentId: "sbdb:20134340", radiusKm: 606 }
    ]);
    await flush();
    assert.equal(view.context[0].catalogRecord.id, "jpl-sat:901");
    assert.equal(view.parent, "Pluto");
    assert.equal(sceneBodies.get("moon"), moon);
    assert.equal(sceneDestinations.has("jpl-sat:301"), false);
  } finally {
    for (const [name, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  }
});

test("native select deduplicates aliases and retains a selected moon across contexts", async () => {
  const saved = new Map();
  const replaceGlobal = (name, value) => {
    saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  };
  class Element {
    constructor(tagName = "DIV") {
      this.tagName = tagName;
      this.children = [];
      this.listeners = new Map();
      this.dataset = {};
      this.classList = { add() {}, remove() {} };
      this.style = {};
      this.textContent = "";
      this.attributes = new Map();
      this.hidden = false;
      this._value = "";
    }
    addEventListener(type, handler) { this.listeners.set(type, handler); }
    dispatch(type, event = {}) { this.listeners.get(type)?.({ target: this, ...event }); }
    setAttribute(name, value) { this.attributes.set(name, value); }
    cloneNode() { const clone = new Element(this.tagName); clone.value = this.value; clone.textContent = this.textContent; return clone; }
    append(child) { child.parent = this; this.children.push(child); }
    add(child) { this.append(child); }
    replaceChildren(...children) { this.children = []; for (const child of children) this.append(child); }
    remove() { this.parent.children = this.parent.children.filter((child) => child !== this); }
    get options() { return this.children.flatMap((child) => child.tagName === "OPTGROUP" ? child.children : [child]); }
    get value() { return this._value; }
    set value(value) { this._value = value; }
  }
  const elements = new Map();
  const timeWarpButtons = [1, 100, 1000].map((warp) => {
    const button = new Element("BUTTON");
    button.dataset.warp = String(warp);
    button.setAttribute("aria-pressed", String(warp === 1));
    return button;
  });
  const document = {
    querySelector(selector) {
      if (!elements.has(selector)) elements.set(selector, new Element());
      return elements.get(selector);
    },
    querySelectorAll(selector) { return selector === "[data-warp]" ? timeWarpButtons : []; },
    createElement(tag) { return new Element(tag.toUpperCase()); },
    addEventListener() {}
  };
  const select = new Element("SELECT");
  for (const [id, name] of [["earth", "Earth"], ["moon", "Moon"], ["mars", "Mars"]]) {
    const option = new Element("OPTION");
    option.value = id;
    option.textContent = name;
    select.add(option);
  }
  select.value = "moon";
  elements.set("#destination-select", select);
  const earth = { id: "earth", name: "Earth", orbitKm: 0 };
  const moon = { id: "moon", name: "Moon", orbitKm: 0, catalogRecord: { id: "jpl-sat:301", name: "Moon" } };
  const phobos = { id: "jpl-sat:401", name: "Phobos", orbitKm: 0, catalogRecord: { id: "jpl-sat:401", name: "Phobos" } };
  const destinations = new Map([["earth", earth], ["moon", moon], [phobos.id, phobos]]);
  const flight = {
    speedPercent: 70,
    timeWarp: 100,
    setTimeWarp(multiplier) { this.timeWarp = Number(multiplier); },
    selectDestination: (id) => destinations.get(id),
    pressKey() { throw new Error("select key reached flight controls"); }
  };
  const windowListeners = new Map();
  let selectedRecord = null;
  let retries = 0;
  replaceGlobal("document", document);
  replaceGlobal("window", { addEventListener: (type, handler) => windowListeners.set(type, handler) });
  replaceGlobal("HTMLElement", Element);
  replaceGlobal("ResizeObserver", class { observe() {} });
  replaceGlobal("requestAnimationFrame", () => {});
  try {
    const source = (await readFile(new URL("../../static/ui/explorer-interface.js", import.meta.url), "utf8"))
      .replace(/^import .*;\n/gm, "");
    const prefix = "const THREE = {}; const LEGACY_BODY_IDS = {}; const cloneDestinationWorldAnchor = () => {}; const findVisibleDestinations = () => []; const AU_KM = 149597870.7, DEFAULT_SPEED_PERCENT = 70, LIGHT_SPEED_KM_S = 299792, MAX_SPEED_PERCENT = 99, MIN_SPEED_PERCENT = 1;\n";
    const { createExplorerInterface } = await import(`data:text/javascript;base64,${Buffer.from(prefix + source).toString("base64")}`);
    const facts = { currentBodyId: null, show(body) { this.currentBodyId = body.id; }, hide() { this.currentBodyId = null; } };
    const view = createExplorerInterface({
      root: new Element(), destinations, sceneLabels: [], flightController: flight, bodyFacts: facts,
      onSelectCatalogRecord: (record) => { selectedRecord = record; },
      onRetryContext: () => { retries += 1; }
    });
    assert.equal(timeWarpButtons[1].attributes.get("aria-pressed"), "false");
    timeWarpButtons[1].dispatch("click");
    assert.equal(timeWarpButtons[1].attributes.get("aria-pressed"), "true");
    flight.timeWarp = 1;
    view.renderFlightFrame({ shouldRender: false, selectedTarget: phobos, statusText: "AUTOPILOT · 1× SIM TIME" });
    assert.equal(timeWarpButtons[0].attributes.get("aria-pressed"), "true");
    assert.equal(timeWarpButtons[1].attributes.get("aria-pressed"), "false");
    view.setDestinationContext([moon, phobos], "Mars");
    assert.equal(select.options.filter((option) => option.value === "moon").length, 1);
    assert.equal(select.options.filter((option) => option.value === phobos.id).length, 1);
    select.value = phobos.id;
    select.dispatch("change");
    assert.equal(selectedRecord, phobos.catalogRecord);
    view.selectCatalogDestination(phobos);
    view.setDestinationContext([], "Earth");
    assert.equal(select.value, phobos.id);
    assert.equal(select.options.filter((option) => option.value === phobos.id).length, 1);
    select.value = "earth";
    select.dispatch("change");
    assert.equal(select.options.filter((option) => option.value === phobos.id).length, 0);
    view.setContextStatus("Could not load moons.", true);
    assert.equal(elements.get("#destination-context-status").textContent, "Could not load moons.");
    elements.get("#destination-context-retry").dispatch("click");
    assert.equal(retries, 1);
    const frame = { shouldRender: true, selectedTarget: phobos, approachingDestination: earth, rangeAU: 0.0001, rangeKm: 1, progress: 100 };
    view.renderFlightFrame({ ...frame, statusText: "AUTOPILOT · 1× SIM TIME" });
    assert.match(elements.get("#course-button").innerHTML, /CANCEL AUTOPILOT/);
    assert.equal(facts.currentBodyId, "earth");
    view.renderFlightFrame({ ...frame, statusText: "ARRIVED · PHOBOS" });
    assert.match(elements.get("#course-button").innerHTML, /ENGAGE COURSE/);
    assert.equal(facts.currentBodyId, phobos.id);
    view.renderFlightFrame({ ...frame, rangeAU: 1, statusText: "ARRIVED · PHOBOS" });
    assert.equal(facts.currentBodyId, earth.id);
    view.renderFlightFrame({ ...frame, shouldRender: false, statusText: "AUTOPILOT · 1× SIM TIME" });
    assert.match(elements.get("#course-button").innerHTML, /CANCEL AUTOPILOT/);
    view.renderFlightFrame({ ...frame, shouldRender: false, statusText: null });
    assert.match(elements.get("#course-button").innerHTML, /ENGAGE COURSE/);
    windowListeners.get("keydown")({ target: select, key: "ArrowDown", preventDefault() { throw new Error("native select key was cancelled"); } });
  } finally {
    for (const [name, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  }
});

test("panel anchors use a valid projection depth for off-screen subjects", async () => {
  const source = await readFile(new URL("../../static/ui/explorer-interface.js", import.meta.url), "utf8");
  const definition = source.match(/  function unprojectPanelAnchor\([\s\S]*?\n  }/)[0];
  const prefix = "const THREE = { MathUtils: { clamp: (value, min, max) => Math.min(max, Math.max(min, value)) }, Vector3: class { constructor(x, y, z) { Object.assign(this, { x, y, z }); } unproject() { return this; } } };\n";
  const { unprojectPanelAnchor } = await import(`data:text/javascript;base64,${Buffer.from(prefix + definition + "\nexport { unprojectPanelAnchor };").toString("base64")}`);
  const project = (depth) => ({ clone: () => ({ project: () => ({ z: depth }) }) });
  const candidate = { x: 400, y: 300 };
  const viewport = { width: 800, height: 600 };
  assert.equal(unprojectPanelAnchor({}, candidate, project(1.02), viewport).z, 0.999999);
  assert.equal(unprojectPanelAnchor({}, candidate, project(-1.1), viewport).z, -0.99);
  assert.equal(unprojectPanelAnchor({}, candidate, project(0.5), viewport).z, 0.5);
});

test("approach placement avoids obstacles and rejects blocked layouts", async () => {
  const source = await readFile(new URL("../../static/ui/explorer-interface.js", import.meta.url), "utf8");
  const definition = source.slice(source.indexOf("  function findOpenSpaceCandidate("), source.indexOf("  function unprojectPanelAnchor("));
  const prefix = "const THREE = { MathUtils: { clamp: (value, min, max) => Math.min(max, Math.max(min, value)) } };\n";
  const { findOpenSpaceCandidate } = await import(`data:text/javascript;base64,${Buffer.from(prefix + definition + "\nexport { findOpenSpaceCandidate };").toString("base64")}`);
  const viewport = { width: 800, height: 600 };
  const subject = { screenX: 400, screenY: 300, screenRadius: 40 };
  const obstacle = { left: 0, right: 350, top: 0, bottom: 600 };
  const candidate = findOpenSpaceCandidate(subject, 200, 150, viewport, [obstacle]);
  assert.ok(candidate);
  assert.ok(candidate.x - 100 >= obstacle.right);
  assert.equal(findOpenSpaceCandidate(subject, 200, 150, viewport, [{ left: 0, top: 0, right: 800, bottom: 600 }]), null);
});

test("panel resize recalibration remains inside the viewport", async () => {
  const source = await readFile(new URL("../../static/ui/explorer-interface.js", import.meta.url), "utf8");
  const definition = source.slice(source.indexOf("  function clampPanelAnchorToViewport("), source.indexOf("  function getVisibleHudBounds("));
  const prefix = "const THREE = { MathUtils: { clamp: (value, min, max) => Math.min(max, Math.max(min, value)) } };\n";
  const { clampPanelAnchorToViewport } = await import(`data:text/javascript;base64,${Buffer.from(prefix + definition + "\nexport { clampPanelAnchorToViewport };").toString("base64")}`);
  const result = clampPanelAnchorToViewport({ x: 0.3, y: 0.9 }, { width: 280, height: 200 }, { width: 390, height: 844 });
  assert.equal(result.x * 390, 140);
  assert.equal(result.y * 844, 744);
});
test("close-approach selection follows the body the reticle last pointed at", async () => {
  class V3 {
    constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
    clone() { return new V3(this.x, this.y, this.z); }
    copy(o) { this.x = o.x; this.y = o.y; this.z = o.z; return this; }
    sub(o) { this.x -= o.x; this.y -= o.y; this.z -= o.z; return this; }
    dot(o) { return this.x * o.x + this.y * o.y + this.z * o.z; }
    length() { return Math.sqrt(this.dot(this)); }
    distanceTo(o) { return this.clone().sub(o).length(); }
    normalize() { const l = this.length(); if (l) { this.x /= l; this.y /= l; this.z /= l; } return this; }
    applyQuaternion(q) { return this.copy(q.forward); }
    lengthSq() { return this.dot(this); }
    multiplyScalar(v) { this.x *= v; this.y *= v; this.z *= v; return this; }
    addScaledVector(o, v) { this.x += o.x * v; this.y += o.y * v; this.z += o.z * v; return this; }
  }
  const source = (await readFile(new URL("../../static/flight/flight-controller.js", import.meta.url), "utf8"))
    .replace(/^import[\s\S]*?;\n/gm, "");
  class V2 {
    constructor(x = 0, y = 0) { this.x = x; this.y = y; }
    set(x, y) { this.x = x; this.y = y; return this; }
    copy(o) { return this.set(o.x, o.y); }
    clone() { return new V2(this.x, this.y); }
    sub(o) { return this.set(this.x - o.x, this.y - o.y); }
    lengthSq() { return this.x ** 2 + this.y ** 2; }
    length() { return Math.sqrt(this.lengthSq()); }
    multiplyScalar(v) { return this.set(this.x * v, this.y * v); }
    normalize() { const l = this.length(); return l ? this.multiplyScalar(1 / l) : this; }
    addScaledVector(o, v) { return this.set(this.x + o.x * v, this.y + o.y * v); }
  }
  globalThis.__aimMocks = { V3, V2 };
  const prefix = "const { V3, V2 } = globalThis.__aimMocks; const THREE = { Vector3: V3, Vector2: V2, MathUtils: { clamp: (v, a, b) => Math.min(b, Math.max(a, v)) } }; const AU_KM = 1, SHIP_LENGTH_AU = 1, DEFAULT_SPEED_PERCENT = 70, DEFAULT_TIME_WARP = 1, LIGHT_SPEED_KM_S = 1, MAX_SPEED_PERCENT = 99, MIN_SPEED_PERCENT = 1;\n";
  const { createFlightController } = await import(`data:text/javascript;base64,${Buffer.from(prefix + source).toString("base64")}`);

  // Planet (radius 10000 km) and a tiny moon (radius 100 km) beside it; ship at origin looks down -Z.
  const planet = { id: "planet", position: new V3(0, 0, -50000), radiusAU: 10000 };
  const moon = { id: "moon", position: new V3(15000, 0, -50000), radiusAU: 100 };
  const destinations = new Map([["planet", planet], ["moon", moon]]);
  const ship = { position: new V3(), quaternion: { forward: new V3(0, 0, -1) }, rotation: { set() {}, order: "" } };
  const navigation = { destinationPosition: (d) => d.position, arrivalRangeAU: () => 1 };
  const controller = createFlightController({
    ship, startPosition: ship.position, destinations, navigation,
    getAimView: () => ({ fovDegrees: 60, viewportHeightPx: 1000 })
  });
  controller.selectDestination("planet");
  const aim = (x, z = -50000) => { ship.quaternion.forward = new V3(x, 0, z).normalize(); };
  let time = 1000;
  const pick = () => controller.update(time += 200).approachingDestination;

  aim(1500, 1000);
  assert.equal(pick(), planet, "nearest fallback when nothing was ever aimed at");
  aim(0);
  assert.equal(pick(), planet, "aimed at planet disc");
  aim(15000);
  assert.equal(pick(), moon, "switches to moon beside planet");
  aim(0, 1000);
  assert.equal(pick(), moon, "keeps last aimed when pointing at empty sky");
  aim(0);
  assert.equal(pick(), planet, "switches back to planet");
  aim(16500);
  assert.equal(pick(), moon, "within pixel margin of the tiny moon disc");
  aim(0, 1000);
  ship.position.z = 800000;
  assert.equal(pick(), null, "out of range");
  ship.position.z = 0;
  assert.equal(pick(), planet, "last aim was cleared on leaving range; nearest fallback");
});

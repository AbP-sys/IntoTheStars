import * as THREE from "three";
import { addSolarSystemBodies } from "/scene/celestial-bodies.js";
import { addAsteroidBelts } from "/scene/belts.js";
import { addSpacecraft } from "/scene/spacecraft.js";
import { addEnvironment, createCameraMotion, resizeScene } from "/scene/environment.js";
import { createBodyRenderer } from "/scene/body-renderer.js";
import { buildSpatialIndex } from "/scene/spatial-index.js";
import { getMoonTexture } from "/data/moon-textures.js";

export function createSolarSystemScene(root, bodies, destinations, onTextureError, moonRecord) {
  const width = root.clientWidth;
  const height = root.clientHeight;
  root.replaceChildren();

  const context = {
    root,
    bodies,
    destinations,
    onTextureError,
    moonRecord,
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(60, width / height, 0.00000001, 120),
    renderer: new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "high-performance" })
  };
  context.scene.background = new THREE.Color("#03060c");
  context.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.7));
  context.renderer.setSize(width, height);
  context.renderer.outputColorSpace = THREE.SRGBColorSpace;
  context.renderer.toneMapping = THREE.ACESFilmicToneMapping;
  context.renderer.toneMappingExposure = 1.18;
  root.append(context.renderer.domElement);

  addEnvironment(context);
  const updateOrbitGuide = addSolarSystemBodies(context);
  addAsteroidBelts(context);
  const catalogBodyRenderer = createBodyRenderer({
    scene: context.scene,
    getMoonTexture,
    textureAnisotropy: context.renderer.capabilities.getMaxAnisotropy()
  });
  let catalogBodyIndex = buildSpatialIndex([]);
  const spacecraft = addSpacecraft(context);
  context.ship = spacecraft.ship;
  context.startPosition = context.ship.position.clone();
  const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
  let reducedMotion = motionPreference.matches;
  const cameraMotion = createCameraMotion(context.camera, context.ship, reducedMotion);
  motionPreference.addEventListener("change", (event) => {
    reducedMotion = event.matches;
    cameraMotion.setReducedMotion(reducedMotion);
  });

  window.addEventListener("resize", () => resizeScene(context));
  return {
    scene: context.scene,
    camera: context.camera,
    renderer: context.renderer,
    ship: context.ship,
    startPosition: context.startPosition,
    setStartPosition(position, forwardDirection) {
      if (!position?.isVector3) throw new TypeError("A THREE.Vector3 start position is required");
      context.ship.position.copy(position);
      if (forwardDirection?.isVector3 && forwardDirection.lengthSq() > 0) {
        context.ship.quaternion.setFromUnitVectors(
          new THREE.Vector3(0, 0, -1),
          forwardDirection.clone().normalize()
        );
      }
      context.startPosition.copy(position);
      cameraMotion.reset();
    },
    updateThrusters: (snapshot, time) => spacecraft.updateThrusters(snapshot, time, reducedMotion),
    updateCamera: cameraMotion.update,
    updateOrbitGuide,
    setCatalogRecords(records) {
      catalogBodyIndex = buildSpatialIndex(records, { cellSize: 0.01 });
    },
    updateCatalogBodies({ selected = null, approaching = null, timeMs = 0 } = {}) {
      // Result includes `closeUp` ({ kind, label, illustrativeSurface, hasHaze, ... } | null) for the UI.
      return catalogBodyRenderer.update({
        index: catalogBodyIndex,
        observerPosition: context.ship.position,
        camera: context.camera,
        selected,
        approaching,
        timeMs
      });
    },
    dispose() {
      catalogBodyRenderer.dispose();
      context.renderer.dispose();
    }
  };
}
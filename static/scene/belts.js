import * as THREE from "three";
import { eclipticToScene } from "/data/solar-system-coordinates.js";
import {
  ASTEROID_BELT_INNER_AU,
  ASTEROID_BELT_OUTER_AU,
  ASTEROID_BELT_THICKNESS_AU
} from "/data/solar-system.js";
import {
  AMBIENT_LIGHT_COLOR,
  AMBIENT_LIGHT_INTENSITY,
  SUNLIGHT_COLOR,
  SUNLIGHT_DECAY
} from "./lighting.js";

// Keep schematic belts independent of the scene Sun intensity.
const BELT_SUN_INTENSITY = 3.2;
const BELT_LIGHTING_SCALE = 0.8;

export function addAsteroidBelts(context) {
  const asteroidBelt = addParticleBelt(
    context,
    ASTEROID_BELT_INNER_AU,
    ASTEROID_BELT_OUTER_AU,
    7000,
    ASTEROID_BELT_THICKNESS_AU,
    15821,
    "Asteroid belt",
    "asteroidBelt"
  );
  const kuiperBelt = addParticleBelt(context, 30, 50, 3400, 0.45, 27183, "Kuiper Belt", "kuiperBelt");
  context.destinations.set(asteroidBelt.id, asteroidBelt);
  context.destinations.set(kuiperBelt.id, kuiperBelt);
}

function addParticleBelt(context, innerAU, outerAU, count, thicknessAU, initialSeed, name, id) {
  let seed = initialSeed;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const palette = name === "Kuiper Belt"
    ? [new THREE.Color(0x567985), new THREE.Color(0x9bb9c2), new THREE.Color(0xc8d7dc)]
    : [new THREE.Color(0x746958), new THREE.Color(0xb8a184), new THREE.Color(0xd8c6a9)];
  for (let index = 0; index < count; index += 1) {
    const angle = random() * Math.PI * 2;
    const radius = innerAU + Math.sqrt(random()) * (outerAU - innerAU);
    const position = eclipticToScene(
      Math.cos(angle) * radius,
      Math.sin(angle) * radius,
      (random() - 0.5) * thicknessAU
    );
    positions.set(position, index * 3);
    palette[Math.floor(random() * palette.length)].toArray(colors, index * 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const particleTexture = createBeltParticleTexture(id === "kuiperBelt", initialSeed);
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: particleTexture },
      uAmbientColor: { value: new THREE.Color(AMBIENT_LIGHT_COLOR) },
      uAmbientIntensity: { value: AMBIENT_LIGHT_INTENSITY * BELT_LIGHTING_SCALE },
      uSunColor: { value: new THREE.Color(SUNLIGHT_COLOR) },
      uSunIntensity: { value: BELT_SUN_INTENSITY * BELT_LIGHTING_SCALE },
      uSunDecay: { value: SUNLIGHT_DECAY }
    },
    vertexShader: `
      varying vec3 vColor;
      varying vec3 vWorldPosition;
      varying vec3 vSunDirectionView;
      varying float vViewFade;

      void main() {
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        vec4 viewPosition = viewMatrix * worldPosition;
        float viewDepth = max(-viewPosition.z, 0.0);
        vColor = color;
        vWorldPosition = worldPosition.xyz;
        vSunDirectionView = normalize((viewMatrix * vec4(-worldPosition.xyz, 0.0)).xyz);
        vViewFade = clamp(inversesqrt(1.0 + viewDepth / 20.0), 0.45, 1.0);
        gl_Position = projectionMatrix * viewPosition;
        gl_PointSize = clamp(4.0 * inversesqrt(1.0 + viewDepth / 12.0), 1.0, 4.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform vec3 uAmbientColor;
      uniform float uAmbientIntensity;
      uniform vec3 uSunColor;
      uniform float uSunIntensity;
      uniform float uSunDecay;

      varying vec3 vColor;
      varying vec3 vWorldPosition;
      varying vec3 vSunDirectionView;
      varying float vViewFade;

      void main() {
        vec2 point = gl_PointCoord * 2.0 - 1.0;
        float radiusSquared = dot(point, point);
        if (radiusSquared > 1.0) discard;

        vec3 normalView = normalize(vec3(point, sqrt(max(1.0 - radiusSquared, 0.0))));
        float lambert = max(dot(normalView, normalize(vSunDirectionView)), 0.0);
        float distanceSquared = dot(vWorldPosition, vWorldPosition);
        float attenuation = 1.0 / pow(max(distanceSquared, 0.0001), uSunDecay * 0.5);
        vec3 lighting = uAmbientColor * uAmbientIntensity
          + uSunColor * (uSunIntensity * lambert * attenuation);
        vec4 albedo = texture2D(uMap, gl_PointCoord);
        albedo.rgb = sRGBTransferEOTF(albedo).rgb;
        float edgeAlpha = 1.0 - smoothstep(0.82, 1.0, radiusSquared);

        gl_FragColor = vec4(albedo.rgb * vColor * lighting, albedo.a * edgeAlpha * 0.78 * vViewFade);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    toneMapped: true
  });
  const particles = new THREE.Points(geometry, material);
  particles.name = `${name} · schematic particle distribution`;
  context.scene.add(particles);

  return {
    id,
    name,
    isRegion: true,
    innerAU,
    outerAU,
    thicknessAU,
    approachRangeAU: Math.max(0.005, Math.min(0.1, thicknessAU * 0.5, (outerAU - innerAU) * 0.02)),
    samples: createRegionSamples(innerAU, outerAU, thicknessAU),
    kind: "Schematic belt region"
  };
}

function createRegionSamples(innerAU, outerAU, thicknessAU) {
  const samples = [];
  for (const radius of [innerAU, (innerAU + outerAU) / 2, outerAU]) {
    for (let index = 0; index < 96; index += 1) {
      const angle = (index / 96) * Math.PI * 2;
      for (const height of [-thicknessAU / 2, 0, thicknessAU / 2]) {
        const position = eclipticToScene(
          Math.cos(angle) * radius,
          Math.sin(angle) * radius,
          height
        );
        samples.push(new THREE.Vector3(...position));
      }
    }
  }
  return samples;
}

function createBeltParticleTexture(icy, initialSeed) {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext("2d");
  if (!context) return null;

  let seed = initialSeed;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  context.fillStyle = icy ? "#a5b6b2" : "#aa9a82";
  context.fillRect(0, 0, 64, 64);

  for (let index = 0; index < 9; index += 1) {
    const x = 8 + random() * 48;
    const y = 8 + random() * 48;
    const radius = 3 + random() * 5;
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fillStyle = icy ? "rgba(39, 57, 59, 0.27)" : "rgba(52, 43, 33, 0.3)";
    context.fill();
    context.beginPath();
    context.arc(x - radius * 0.18, y - radius * 0.2, radius * 0.72, Math.PI, Math.PI * 1.85);
    context.strokeStyle = icy ? "rgba(227, 239, 232, 0.38)" : "rgba(233, 217, 187, 0.38)";
    context.lineWidth = 1.2;
    context.stroke();
  }

  for (let index = 0; index < 220; index += 1) {
    const radius = 0.35 + random() * 1.15;
    context.beginPath();
    context.arc(random() * 64, random() * 64, radius, 0, Math.PI * 2);
    context.fillStyle = icy ? "rgba(229, 239, 231, 0.2)" : "rgba(238, 221, 193, 0.18)";
    context.fill();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  return texture;
}
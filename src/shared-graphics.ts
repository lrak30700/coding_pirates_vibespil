import * as THREE from "three";
import { getSettings } from "./settings";
import { createNoise, normalMapFromHeight } from "./night-noise";
import {
  createSceneEffects,
  disposeSceneEffects,
  renderSceneEffects,
  type SceneEffects,
} from "./scene-effects";

type MaterialState = { normal: THREE.Texture | null; roughness: THREE.Texture | null };
type LitMaterial = THREE.MeshStandardMaterial | THREE.MeshLambertMaterial | THREE.MeshPhongMaterial;
type RendererState = {
  ratio: number;
  set?: number;
  applied: string;
  materials: Map<LitMaterial, MaterialState>;
  lastScan: number;
  effects?: SceneEffects | undefined;
};
const states = new WeakMap<THREE.WebGLRenderer, RendererState>();
/* Browsers silently drop contexts past about 16, so park the idle ones. Least recently used first. */
const MAX_LIVE_CONTEXTS = 8;
const live = new Map<THREE.WebGLRenderer, number>();
const parked = new WeakSet<THREE.WebGLRenderer>();

/** Returns false while a parked context is still being restored. */
function claimContext(renderer: THREE.WebGLRenderer): boolean {
  if (typeof renderer.forceContextLoss !== "function") return true;
  const now = performance.now();
  live.delete(renderer);
  live.set(renderer, now);
  if (parked.has(renderer)) {
    if (renderer.getContext().isContextLost()) {
      renderer.forceContextRestore();
      return false;
    }
    parked.delete(renderer);
  }
  for (const [other, used] of live) {
    if (live.size <= MAX_LIVE_CONTEXTS || now - used < 1000) break;
    const state = states.get(other);
    // Effect render targets would not survive the loss.
    if (state) releaseEffects(state);
    other.forceContextLoss();
    parked.add(other);
    live.delete(other);
  }
  return true;
}
let textures: { normal: THREE.DataTexture; roughness: THREE.DataTexture } | null = null;

function noiseTextures(): NonNullable<typeof textures> {
  if (textures) return textures;
  const size = 32;
  const noise = createNoise(947);
  const heights = new Float32Array(size * size);
  const roughness = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const index = y * size + x;
      const value = noise(x / 8, y / 8, 4);
      heights[index] = value;
      roughness.set([255, Math.round(200 + value * 55), 255, 255], index * 4);
    }
  }
  const normal = new THREE.DataTexture(normalMapFromHeight(heights, size, 0.2), size, size);
  const rough = new THREE.DataTexture(roughness, size, size);
  for (const texture of [normal, rough]) {
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.needsUpdate = true;
  }
  textures = { normal, roughness: rough };
  return textures;
}

function updateMaterials(state: RendererState, scene: THREE.Scene, high: boolean): void {
  const maps = noiseTextures();
  const seen = new Set<LitMaterial>();
  scene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry?.attributes.uv) return;
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      const lit =
        material instanceof THREE.MeshStandardMaterial ||
        material instanceof THREE.MeshLambertMaterial ||
        material instanceof THREE.MeshPhongMaterial;
      if (!lit) continue;
      seen.add(material);
      if (!state.materials.has(material)) {
        state.materials.set(material, {
          normal: material.normalMap,
          roughness: material instanceof THREE.MeshStandardMaterial ? material.roughnessMap : null,
        });
      }
      const original = state.materials.get(material)!;
      const normal = original.normal ?? maps.normal;
      if (material.normalMap !== normal) {
        material.normalMap = normal;
        material.needsUpdate = true;
      }
      if (!(material instanceof THREE.MeshStandardMaterial)) continue;
      const roughness = high ? (original.roughness ?? maps.roughness) : original.roughness;
      if (material.roughnessMap !== roughness) {
        material.roughnessMap = roughness;
        material.needsUpdate = true;
      }
    }
  });
  for (const [material, original] of state.materials) {
    if (seen.has(material)) continue;
    restoreMaterial(material, original, maps);
    state.materials.delete(material);
  }
}

function restoreMaterial(
  material: LitMaterial,
  original: MaterialState,
  maps: NonNullable<typeof textures>,
): void {
  if (material.normalMap === maps.normal) material.normalMap = original.normal;
  if (material instanceof THREE.MeshStandardMaterial && material.roughnessMap === maps.roughness) {
    material.roughnessMap = original.roughness;
  }
  material.needsUpdate = true;
}

function restoreMaterials(state: RendererState): void {
  if (!textures) return;
  for (const [material, original] of state.materials) {
    restoreMaterial(material, original, textures);
  }
  state.materials.clear();
}

/** Apply field-of-view adjustment just for the render, without disturbing game camera animation. */
export function renderWithFov(camera: THREE.Camera, render: () => void): void {
  if (!(camera instanceof THREE.PerspectiveCamera)) {
    render();
    return;
  }
  const original = camera.fov;
  camera.fov = THREE.MathUtils.clamp(original + getSettings().fov - 72, 20, 120);
  if (camera.fov !== original) camera.updateProjectionMatrix();
  try {
    render();
  } finally {
    if (camera.fov !== original) {
      camera.fov = original;
      camera.updateProjectionMatrix();
    }
  }
}

/** Apply shared renderer controls just before an active scene renders. */
export function renderWithSettings(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
): void {
  if (!claimContext(renderer)) return;
  let state = states.get(renderer);
  if (!state) {
    state = {
      ratio: renderer.getPixelRatio(),
      applied: "",
      materials: new Map(),
      lastScan: 0,
    };
    states.set(renderer, state);
  }
  const settings = getSettings();
  const key = `${settings.graphics}:${settings.resolution}`;
  // Games reset the pixel ratio when they resize or enter fullscreen.
  const resized = state.set !== undefined && renderer.getPixelRatio() !== state.set;
  if (resized) state.ratio = renderer.getPixelRatio();
  if (state.applied !== key || resized) {
    state.applied = key;
    const size = renderer.getSize(new THREE.Vector2());
    state.set =
      state.ratio *
      settings.resolution *
      (settings.graphics === "very-low" ? 0.65 : settings.graphics === "low" ? 0.8 : 1);
    renderer.setPixelRatio(state.set);
    renderer.setSize(size.x, size.y, false);
    const shadows = settings.graphics !== "very-low";
    if (renderer.shadowMap.enabled !== shadows && typeof scene.traverse === "function") {
      // Three only picks up a shadow toggle when materials recompile.
      scene.traverse((object) => {
        const { material } = object as THREE.Mesh;
        for (const item of material ? [material].flat() : []) item.needsUpdate = true;
      });
    }
    renderer.shadowMap.enabled = shadows;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.needsUpdate = true;
    if (settings.graphics === "very-low") {
      restoreMaterials(state);
      releaseEffects(state);
    }
    if (state.effects) state.effects.scanned = 0;
    state.lastScan = 0;
  }
  if (settings.graphics !== "very-low" && typeof scene.traverse === "function") {
    const now = performance.now();
    if (!state.lastScan || now - state.lastScan > 1000) {
      updateMaterials(state, scene, settings.graphics === "high");
      state.lastScan = now;
    }
  }
  renderWithFov(camera, () => {
    if (
      settings.graphics !== "very-low" &&
      renderer instanceof THREE.WebGLRenderer &&
      camera instanceof THREE.PerspectiveCamera
    ) {
      state.effects ??= createSceneEffects(renderer, scene, camera);
      renderSceneEffects(state.effects, renderer, scene, camera, settings);
    } else renderer.render(scene, camera);
  });
}

function releaseEffects(state: RendererState): void {
  if (state.effects) disposeSceneEffects(state.effects);
  state.effects = undefined;
}

/** Release material references before a game destroys its renderer. */
export function disposeSharedGraphics(renderer: THREE.WebGLRenderer): void {
  live.delete(renderer);
  const state = states.get(renderer);
  if (!state) return;
  restoreMaterials(state);
  releaseEffects(state);
  states.delete(renderer);
}

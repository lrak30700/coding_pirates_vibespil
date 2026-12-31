import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import { createNoise } from "./night-noise";
import type { Settings } from "./settings";

const finalShader = {
  uniforms: {
    tDiffuse: { value: null },
    blur: { value: 0 },
    shafts: { value: 0 },
    light: { value: new THREE.Vector2(0.5, 1) },
    grade: { value: 1 },
    time: { value: 0 },
  },
  vertexShader: `varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse;
    uniform float blur, shafts, grade, time;
    uniform vec2 light;
    varying vec2 vUv;
    void main() {
      vec3 color = texture2D(tDiffuse, vUv).rgb;
      if (blur > 0.0) {
        vec2 step = (vUv - 0.5) * blur / 8.0;
        for (int i = 1; i < 8; i++) color += texture2D(tDiffuse, vUv - step * float(i)).rgb;
        color /= 8.0;
      }
      if (shafts > 0.0) {
        vec2 ray = (light - vUv) / 20.0;
        vec3 scatter = vec3(0.0);
        float weight = 1.0;
        for (int i = 1; i <= 20; i++) {
          vec3 s = texture2D(tDiffuse, clamp(vUv + ray * float(i), 0.0, 1.0)).rgb;
          scatter += s * smoothstep(0.82, 1.0, dot(s, vec3(0.299, 0.587, 0.114))) * weight;
          weight *= 0.9;
        }
        color += scatter * shafts / 8.0;
      }
      if (grade > 0.0) {
        float lum = dot(color, vec3(0.299, 0.587, 0.114));
        color += mix(vec3(-0.012, 0.012, 0.03), vec3(0.028, 0.008, -0.018), smoothstep(0.1, 0.8, lum));
        color = mix(vec3(lum), color, 1.1);
        color = (color - 0.5) * 1.05 + 0.5;
        color *= 1.0 - 0.45 * pow(length(vUv - 0.5), 2.2);
        color += (fract(sin(dot(vUv + fract(time), vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.025;
      }
      gl_FragColor = vec4(color, 1.0);
    }`,
};

const reflectionShader = {
  name: "SoftReflection",
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
  },
  vertexShader: `uniform mat4 textureMatrix;
    varying vec4 vCoord;
    varying vec3 vView;
    void main() {
      vCoord = textureMatrix * vec4(position, 1.0);
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vView = -mv.xyz;
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `uniform sampler2D tDiffuse;
    varying vec4 vCoord;
    varying vec3 vView;
    void main() {
      vec4 reflected = texture2DProj(tDiffuse, vCoord);
      float grazing = 1.0 - clamp(normalize(vView).z, 0.0, 1.0);
      gl_FragColor = vec4(reflected.rgb, 0.08 + 0.2 * grazing);
    }`,
};

type MeshState = { cast: boolean; receive: boolean };
type LightState = {
  cast: boolean;
  radius: number;
  position: THREE.Vector3;
  target: THREE.Vector3;
};

export type SceneEffects = {
  composer: EffectComposer;
  render: RenderPass;
  ao: GTAOPass | null;
  final: ShaderPass;
  output: OutputPass;
  size: THREE.Vector2;
  sky: Map<string, { background: THREE.DataTexture; environment: THREE.WebGLRenderTarget }>;
  particles: THREE.Points;
  reflector: Reflector | null;
  floor: THREE.Mesh | null;
  meshes: Map<THREE.Mesh, MeshState>;
  subsurface: Map<
    THREE.Material,
    { compile: THREE.Material["onBeforeCompile"]; key: () => string }
  >;
  sun: THREE.DirectionalLight | null;
  sunState: LightState | null;
  lastPosition: THREE.Vector3;
  lastDirection: THREE.Vector3;
  blur: number;
  scanned: number;
  software: boolean;
};

function isSoftware(renderer: THREE.WebGLRenderer): boolean {
  const gl = renderer.getContext();
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  return /swiftshader|llvmpipe|software/i.test(name);
}

function createParticles(): THREE.Points {
  const positions = new Float32Array(300 * 3);
  const noise = createNoise(311);
  for (let i = 0; i < positions.length; i++)
    positions[i] = (noise(i * 1.7, i * 0.37, 2) - 0.5) * 60;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const points = new THREE.Points(
    geometry,
    new THREE.PointsMaterial({
      color: 0xfff1d0,
      size: 0.07,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  points.frustumCulled = false;
  return points;
}

export function createSceneEffects(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
): SceneEffects {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const software = isSoftware(renderer);
  const target = new THREE.WebGLRenderTarget(size.x, size.y, {
    type: THREE.HalfFloatType,
    samples: software ? 0 : 4,
  });
  const composer = new EffectComposer(renderer, target);
  composer.setPixelRatio(1);
  composer.setSize(size.x, size.y);
  const render = new RenderPass(scene, camera);
  const ao = software ? null : new GTAOPass(scene, camera, size.x, size.y);
  const output = new OutputPass();
  const final = new ShaderPass(finalShader);
  composer.addPass(render);
  if (ao) composer.addPass(ao);
  composer.addPass(output);
  composer.addPass(final);
  return {
    composer,
    render,
    ao,
    final,
    output,
    size,
    sky: new Map(),
    particles: createParticles(),
    reflector: null,
    floor: null,
    meshes: new Map(),
    subsurface: new Map(),
    sun: null,
    sunState: null,
    lastPosition: camera.position.clone(),
    lastDirection: camera.getWorldDirection(new THREE.Vector3()),
    blur: 0,
    scanned: 0,
    software,
  };
}

/** HDR gradient sky with noise clouds, tinted by the game's own background colour. */
function skyFor(effects: SceneEffects, renderer: THREE.WebGLRenderer, base: THREE.Color) {
  const key = base.getHexString();
  const cached = effects.sky.get(key);
  if (cached) return cached;
  const width = 256;
  const height = 128;
  const data = new Float32Array(width * height * 4);
  const noise = createNoise(71);
  // Night and space backgrounds stay dark; only bright skies get full haze and clouds.
  const daylight = THREE.MathUtils.clamp(
    (base.r * 0.2126 + base.g * 0.7152 + base.b * 0.0722) * 3,
    0.03,
    1,
  );
  const horizon = base.clone().lerp(new THREE.Color(0.75, 0.55, 0.65), 0.15 * daylight);
  const zenith = base.clone().multiplyScalar(0.6);
  const color = new THREE.Color();
  for (let y = 0; y < height; y++) {
    const elevation = Math.max(0, (y / height - 0.5) * 2);
    for (let x = 0; x < width; x++) {
      color.copy(horizon).lerp(zenith, Math.sqrt(elevation));
      const cloud = Math.max(0, noise(x / 24, y / 10, 4) - 0.52) * (1 - elevation) * daylight;
      const sun =
        Math.exp(-((x - width * 0.3) ** 2 + (y - height * 0.72) ** 2) / 14) * 4 * daylight;
      data.set(
        [color.r + cloud + sun, color.g + cloud + sun * 0.85, color.b + cloud + sun * 0.65, 1],
        (y * width + x) * 4,
      );
    }
  }
  const background = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.FloatType);
  background.mapping = THREE.EquirectangularReflectionMapping;
  background.magFilter = background.minFilter = THREE.LinearFilter;
  background.needsUpdate = true;
  const generator = new THREE.PMREMGenerator(renderer);
  const environment = generator.fromEquirectangular(background);
  generator.dispose();
  const sky = { background, environment };
  effects.sky.set(key, sky);
  return sky;
}

function isTranslucent(color: THREE.Color): boolean {
  const { h, s, l } = color.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
  const foliage = h > 0.2 && h < 0.45 && s > 0.25;
  const skin = h > 0.02 && h < 0.11 && s > 0.3 && s < 0.8 && l > 0.45 && l < 0.82;
  return foliage || skin;
}

function addSubsurface(effects: SceneEffects, material: THREE.Material): void {
  const lit =
    material instanceof THREE.MeshStandardMaterial || material instanceof THREE.MeshLambertMaterial;
  if (!lit || effects.subsurface.has(material) || !isTranslucent(material.color)) return;
  // eslint-disable-next-line @typescript-eslint/unbound-method
  const { onBeforeCompile: compile, customProgramCacheKey } = material;
  const key = customProgramCacheKey.bind(material);
  effects.subsurface.set(material, { compile, key: customProgramCacheKey });
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      `outgoingLight += diffuseColor.rgb *
        pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 2.0) * 0.4;
      #include <opaque_fragment>`,
    );
  };
  material.customProgramCacheKey = () => `${key()}-sss`;
  material.needsUpdate = true;
}

function clearSubsurface(effects: SceneEffects): void {
  for (const [material, original] of effects.subsurface) {
    material.onBeforeCompile = original.compile;
    material.customProgramCacheKey = original.key;
    material.needsUpdate = true;
  }
  effects.subsurface.clear();
}

function findFloor(scene: THREE.Scene): THREE.Mesh | null {
  const box = new THREE.Box3();
  const size = new THREE.Vector3();
  let best: THREE.Mesh | null = null;
  let area = 40;
  scene.updateMatrixWorld();
  scene.traverseVisible((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || (mesh as Partial<THREE.InstancedMesh>).isInstancedMesh) return;
    box.setFromObject(mesh).getSize(size);
    if (size.y < 0.5 && size.x * size.z > area) {
      area = size.x * size.z;
      best = mesh;
    }
  });
  return best;
}

function updateReflector(effects: SceneEffects, floor: THREE.Mesh | null): void {
  if (floor === effects.floor) return;
  effects.reflector?.geometry.dispose();
  effects.reflector?.dispose();
  effects.reflector = null;
  effects.floor = floor;
  if (!floor) return;
  const box = new THREE.Box3().setFromObject(floor);
  const size = box.getSize(new THREE.Vector3());
  const reflector = new Reflector(new THREE.PlaneGeometry(size.x, size.z), {
    textureWidth: 512,
    textureHeight: 512,
    shader: reflectionShader,
  });
  const material = reflector.material as THREE.ShaderMaterial;
  material.transparent = true;
  material.depthWrite = false;
  box.getCenter(reflector.position);
  reflector.position.y = box.max.y + 0.02;
  reflector.rotation.x = -Math.PI / 2;
  effects.reflector = reflector;
}

function scan(effects: SceneEffects, scene: THREE.Scene, high: boolean): void {
  let sun: THREE.DirectionalLight | null = null;
  scene.traverse((object) => {
    if (!sun && object instanceof THREE.DirectionalLight) sun = object;
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (materials.some((material) => material.transparent)) return;
    if (!effects.meshes.has(mesh)) {
      effects.meshes.set(mesh, { cast: mesh.castShadow, receive: mesh.receiveShadow });
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    }
    if (high) for (const material of materials) addSubsurface(effects, material);
  });
  if (!high) clearSubsurface(effects);
  if (effects.sun !== sun) restoreSun(effects);
  effects.sun = sun;
  updateReflector(effects, high && !effects.software ? findFloor(scene) : null);
}

/** Soften the key light's shadows and keep its shadow box around the player. */
function followSun(effects: SceneEffects, camera: THREE.PerspectiveCamera): void {
  const sun = effects.sun;
  if (!sun) return;
  if (!effects.sunState) {
    effects.sunState = {
      cast: sun.castShadow,
      radius: sun.shadow.radius,
      position: sun.position.clone(),
      target: sun.target.position.clone(),
    };
    sun.shadow.radius = 4;
    if (!sun.castShadow) {
      sun.castShadow = true;
      sun.shadow.mapSize.set(1024, 1024);
      const box = sun.shadow.camera;
      box.left = box.bottom = -35;
      box.right = box.top = 35;
      box.far = 160;
      box.updateProjectionMatrix();
      sun.shadow.bias = -0.0006;
    }
  }
  // Games that set up their own shadows keep their own light placement.
  if (effects.sunState.cast) return;
  const direction = effects.sunState.position.clone().sub(effects.sunState.target).normalize();
  sun.target.position.copy(camera.position);
  sun.position.copy(camera.position).addScaledVector(direction, 60);
  sun.target.updateMatrixWorld();
}

function restoreSun(effects: SceneEffects): void {
  const { sun, sunState } = effects;
  if (sun && sunState) {
    sun.castShadow = sunState.cast;
    sun.shadow.radius = sunState.radius;
    sun.position.copy(sunState.position);
    sun.target.position.copy(sunState.target);
    sun.target.updateMatrixWorld();
  }
  effects.sunState = null;
}

export function renderSceneEffects(
  effects: SceneEffects,
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  settings: Readonly<Settings>,
): void {
  const high = settings.graphics === "high";
  const now = performance.now();
  if (!effects.scanned || now - effects.scanned > 1000) {
    scan(effects, scene, high);
    effects.scanned = now;
  }
  followSun(effects, camera);

  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  if (!size.equals(effects.size)) {
    effects.size.copy(size);
    effects.composer.setSize(size.x, size.y);
  }

  const direction = camera.getWorldDirection(new THREE.Vector3());
  const movement =
    camera.position.distanceTo(effects.lastPosition) + direction.angleTo(effects.lastDirection) * 4;
  effects.lastPosition.copy(camera.position);
  effects.lastDirection.copy(direction);
  const blurAllowed = high && settings.motionBlur && !settings.reducedMotion;
  // Large jumps are camera cuts, not motion.
  const wanted = blurAllowed && movement < 6 ? Math.min(0.035, movement * 0.03) : 0;
  effects.blur += (wanted - effects.blur) * 0.25;

  const uniforms = effects.final.uniforms;
  uniforms.blur!.value = effects.blur < 0.002 ? 0 : effects.blur;
  uniforms.grade!.value = settings.colorGrade ? 1 : 0;
  uniforms.time!.value = settings.reducedMotion ? 0 : now / 1000;
  const light = new THREE.Vector3(0.4, 0.55, -1).normalize();
  if (effects.sun) {
    light.copy(effects.sun.position).sub(effects.sun.target.position).normalize();
  }
  const facing = light.dot(direction);
  const screen = light.multiplyScalar(500).add(camera.position).project(camera);
  (uniforms.light!.value as THREE.Vector2).set(
    facing > 0 ? screen.x * 0.5 + 0.5 : 0.5,
    facing > 0 ? screen.y * 0.5 + 0.5 : 1.05,
  );
  uniforms.shafts!.value = high ? (facing > 0 ? 0.3 : 0.12) : 0;

  if (effects.ao) effects.ao.enabled = high;
  effects.render.scene = scene;
  effects.render.camera = camera;
  if (effects.ao) {
    effects.ao.scene = scene;
    effects.ao.camera = camera;
  }

  const background = scene.background;
  const environment = scene.environment;
  const intensity = scene.environmentIntensity;
  const base = background instanceof THREE.Color ? background : new THREE.Color(0x18233d);
  const sky = skyFor(effects, renderer, base);
  if (background instanceof THREE.Color) scene.background = sky.background;
  if (!environment) {
    scene.environment = sky.environment.texture;
    scene.environmentIntensity = 0.18;
  }

  const added: THREE.Object3D[] = [];
  if (high && settings.particles) {
    effects.particles.position.copy(camera.position);
    if (!settings.reducedMotion) {
      effects.particles.position.y += Math.sin(now / 2600) * 1.5;
      effects.particles.rotation.y = now / 24000;
    }
    added.push(effects.particles);
  }
  if (effects.reflector && effects.floor?.visible) added.push(effects.reflector);
  if (added.length) scene.add(...added);
  try {
    effects.composer.render();
  } finally {
    if (added.length) scene.remove(...added);
    scene.background = background;
    scene.environment = environment;
    scene.environmentIntensity = intensity;
  }
}

export function disposeSceneEffects(effects: SceneEffects): void {
  restoreSun(effects);
  clearSubsurface(effects);
  updateReflector(effects, null);
  for (const [mesh, original] of effects.meshes) {
    mesh.castShadow = original.cast;
    mesh.receiveShadow = original.receive;
  }
  effects.meshes.clear();
  for (const sky of effects.sky.values()) {
    sky.background.dispose();
    sky.environment.dispose();
  }
  effects.particles.geometry.dispose();
  (effects.particles.material as THREE.Material).dispose();
  effects.ao?.dispose();
  effects.final.dispose();
  effects.output.dispose();
  effects.composer.dispose();
}

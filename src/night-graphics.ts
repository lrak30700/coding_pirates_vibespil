/** GPU side of Neon Coast Nights: textures, sky, shaders, particles and post-processing. */
import * as THREE from "three";
import { getSettings } from "./settings";
import { Reflector } from "three/addons/objects/Reflector.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import {
  createNoise,
  fbm,
  normalMapFromHeight,
  smoothstep,
  type NightQuality,
} from "./night-noise";

/** Where the moon appears in the sky. */
export const MOON_DIRECTION = new THREE.Vector3(0.3, 0.2, -0.93).normalize();
/** The moonlight comes from the same side, but higher, to keep shadows short. */
export const MOONLIGHT_DIRECTION = new THREE.Vector3(0.45, 0.72, -0.53).normalize();

export function dataTexture(data: Uint8Array<ArrayBuffer>, size: number, color = false) {
  const texture = new THREE.DataTexture(data, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  if (color) texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

type Texel = { color: [number, number, number]; rough: number; height: number; glow?: number[] };
export function surface(size: number, strength: number, texel: (u: number, v: number) => Texel) {
  const color = new Uint8Array(size * size * 4),
    rough = new Uint8Array(size * size * 4),
    glow = new Uint8Array(size * size * 4),
    height = new Float32Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const t = texel((x + 0.5) / size, (y + 0.5) / size),
        n = y * size + x;
      color.set([...t.color, 255], n * 4);
      rough.set([0, t.rough * 255, 0, 255], n * 4);
      glow.set([...(t.glow ?? [0, 0, 0]), 255], n * 4);
      height[n] = t.height;
    }
  return {
    map: dataTexture(color, size, true),
    normalMap: dataTexture(normalMapFromHeight(height, size, strength), size),
    roughnessMap: dataTexture(rough, size),
    emissiveMap: dataTexture(glow, size, true),
  };
}

/** Wet asphalt: aggregate grain, cracks, and smooth, dark, flat puddles. */
export function asphaltTextures() {
  const noise = createNoise(11);
  return surface(512, 1.1, (u, v) => {
    const grain = fbm(noise, u * 128, v * 128, 2, 128);
    const puddle = smoothstep(0.53, 0.62, fbm(noise, u * 5, v * 5, 4, 5));
    const crack = 1 - smoothstep(0, 0.012, Math.abs(fbm(noise, u * 9 + 31, v * 9, 4, 9) - 0.5));
    const shade = (34 + grain * 34) * (1 - puddle * 0.55) * (1 - crack * 0.4);
    return {
      color: [shade, shade * 1.04, shade * 1.22],
      rough: (0.62 + grain * 0.3) * (1 - puddle) + 0.03 * puddle,
      // Puddles sit level with the average grain so their edges are not cliffs.
      height: (grain * 0.9 - crack * 0.5) * (1 - puddle) + 0.4 * puddle,
    };
  });
}

/** Bevelled paving slabs. */
export function pavingTextures() {
  const noise = createNoise(23);
  return surface(256, 3, (u, v) => {
    const edge = Math.min((u * 4) % 1, 1 - ((u * 4) % 1), (v * 4) % 1, 1 - ((v * 4) % 1));
    const slab = smoothstep(0.01, 0.06, edge);
    const grain = fbm(noise, u * 48, v * 48, 3, 48);
    const tone = noise(Math.floor(u * 4) + 0.5, Math.floor(v * 4) + 0.5);
    const shade = (62 + grain * 46 + tone * 26) * (0.55 + slab * 0.45);
    return {
      color: [shade * 1.04, shade * 0.9, shade],
      rough: 0.45 + grain * 0.5,
      height: slab * 0.8 + grain * 0.35,
    };
  });
}

/** Facade with recessed glass, some rooms lit. The first texel is plain wall, used for roofs. */
export function facadeTextures() {
  const noise = createNoise(37);
  return surface(256, 2.5, (u, v) => {
    const fx = (u * 4) % 1,
      fy = (v * 4) % 1;
    const glass = fx > 0.2 && fx < 0.8 && fy > 0.22 && fy < 0.8;
    const room = noise(Math.floor(u * 4) * 7 + 0.5, Math.floor(v * 4) * 5 + 0.5);
    const grain = fbm(noise, u * 64, v * 64, 3, 64);
    const lit = glass && room > 0.52;
    const light = 0.55 + noise(u * 24, v * 24) * 0.45;
    const warm = room > 0.74 ? [255, 190, 120] : [120, 190, 255];
    const shade = glass ? 30 : 70 + grain * 55;
    return {
      color: [shade, shade * 0.92, shade * 1.2],
      rough: glass ? 0.08 : 0.7 + grain * 0.25,
      height: glass ? 0 : 0.8 + grain * 0.4,
      glow: lit ? warm.map((c) => c * light) : [0, 0, 0],
    };
  });
}

export function waterNormalTexture() {
  const noise = createNoise(51),
    size = 256,
    height = new Float32Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++)
      height[y * size + x] = fbm(noise, (x / size) * 12, (y / size) * 12, 4, 12);
  return dataTexture(normalMapFromHeight(height, size, 9), size);
}

/** Soft radial falloff, used for contact occlusion and light pools. */
export function radialTexture() {
  const size = 64,
    data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const r = Math.hypot((x + 0.5) / size - 0.5, (y + 0.5) / size - 0.5) * 2;
      data.set([255, 255, 255, 255 * (1 - smoothstep(0.15, 1, r))], (y * size + x) * 4);
    }
  const texture = new THREE.DataTexture(data, size, size);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** High-dynamic-range equirectangular night sky with moon, stars, clouds and city glow. */
export function skyTexture(width = 1024, height = 512) {
  const noise = createNoise(71),
    data = new Uint16Array(width * height * 4),
    half = (value: number) => THREE.DataUtils.toHalfFloat(value),
    direction = new THREE.Vector3();
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  for (let y = 0; y < height; y++) {
    const v = (y + 0.5) / height,
      elevation = (v - 0.5) * Math.PI,
      up = Math.sin(elevation);
    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width,
        azimuth = (u - 0.5) * Math.PI * 2;
      // Matches three's equirectangular lookup.
      direction.set(
        Math.cos(elevation) * Math.cos(azimuth),
        up,
        Math.cos(elevation) * Math.sin(azimuth),
      );
      const rise = Math.pow(Math.max(0, up), 0.45);
      let r = mix(0.1, 0.004, rise),
        g = mix(0.045, 0.008, rise),
        b = mix(0.16, 0.035, rise);
      const glow = Math.exp(-Math.abs(up) * 11) * (0.6 + fbm(noise, u * 14, 3, 3, 14) * 0.8);
      r += glow * 0.42;
      g += glow * 0.1;
      b += glow * 0.24;
      const moon = direction.angleTo(MOON_DIRECTION);
      if (up > 0.01 && noise(x * 0.9, y * 0.9) > 0.985) {
        const star = noise(x * 3.1, y * 2.7) * 1.4 * smoothstep(0.01, 0.2, up);
        r += star;
        g += star;
        b += star * 1.2;
      }
      const disc = 1 - smoothstep(0.034, 0.038, moon);
      if (disc > 0) {
        const crater = 0.65 + 0.35 * fbm(noise, x * 0.22, y * 0.22, 4);
        r = mix(r, 7 * crater, disc);
        g = mix(g, 6.2 * crater, disc);
        b = mix(b, 6.4 * crater, disc);
      }
      const halo = Math.exp(-moon * 9) * 0.5 + Math.exp(-moon * 2.5) * 0.07;
      r += halo * 0.7;
      g += halo * 0.6;
      b += halo;
      const cloud =
        smoothstep(0.48, 0.74, fbm(noise, u * 12, v * 30, 5, 12)) * smoothstep(0, 0.09, up);
      if (cloud > 0) {
        const lit = Math.exp(-moon * 3.5);
        const cover = cloud * (disc > 0 ? 0.6 : 0.85);
        r = mix(r, 0.075 + glow * 0.3 + lit * 0.9, cover);
        g = mix(g, 0.035 + lit * 0.6, cover);
        b = mix(b, 0.11 + lit * 0.95, cover);
      }
      if (up < 0) {
        const fade = smoothstep(0, 0.25, -up);
        r = mix(r, 0.03, fade);
        g = mix(g, 0.018, fade);
        b = mix(b, 0.045, fade);
      }
      data.set([half(r), half(g), half(b), half(1)], (y * width + x) * 4);
    }
  }
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export type ReflectionUniforms = {
  uReflectMap: { value: THREE.Texture | null };
  uReflectMatrix: { value: THREE.Matrix4 };
  uReflectStrength: { value: number };
};

/**
 * Samples a material's maps in world space, so scaled instances and overlapping
 * roads stay seamless. Optionally mixes in the planar reflection where smooth.
 */
export function worldSurface(
  material: THREE.MeshStandardMaterial,
  metres: number,
  options: {
    drift?: { value: THREE.Vector2 };
    reflection?: ReflectionUniforms;
    mirror?: number;
    /** Height over which ambient occlusion baked into the surface fades from the ground. */
    baseAO?: number | undefined;
  } = {},
): THREE.MeshStandardMaterial {
  const { drift, reflection, mirror = 1, baseAO } = options;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uDrift = drift ?? { value: new THREE.Vector2() };
    shader.vertexShader = `uniform vec2 uDrift;\nvarying vec3 vSurfaceWorld;\n${shader.vertexShader.replace(
      "#include <project_vertex>",
      `#include <project_vertex>
      vec4 surfaceWorld = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        surfaceWorld = instanceMatrix * surfaceWorld;
      #endif
      surfaceWorld = modelMatrix * surfaceWorld;
      vSurfaceWorld = surfaceWorld.xyz;
      vec3 face = abs(objectNormal);
      vec2 worldUv = face.y > 0.5 ? surfaceWorld.xz : face.x > 0.5 ? surfaceWorld.zy : surfaceWorld.xy;
      worldUv = worldUv / ${metres.toFixed(2)} + uDrift;
      #ifdef USE_EMISSIVEMAP
        if (face.y > 0.5) worldUv = vec2(0.001);
        vEmissiveMapUv = worldUv;
      #endif
      #ifdef USE_MAP
        vMapUv = worldUv;
      #endif
      #ifdef USE_NORMALMAP
        vNormalMapUv = worldUv;
      #endif
      #ifdef USE_ROUGHNESSMAP
        vRoughnessMapUv = worldUv;
      #endif`,
    )}`;
    if (baseAO !== undefined) {
      shader.fragmentShader = `varying vec3 vSurfaceWorld;\n${shader.fragmentShader.replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        diffuseColor.rgb *= mix(0.3, 1.0, smoothstep(0.0, ${baseAO.toFixed(2)}, vSurfaceWorld.y));`,
      )}`;
    }
    if (!reflection) return;
    Object.assign(shader.uniforms, reflection);
    shader.fragmentShader = `uniform sampler2D uReflectMap;
uniform mat4 uReflectMatrix;
uniform float uReflectStrength;
${baseAO === undefined ? "varying vec3 vSurfaceWorld;" : ""}
${shader.fragmentShader.replace(
  "#include <opaque_fragment>",
  `if (uReflectStrength > 0.0) {
    vec4 projected = uReflectMatrix * vec4(vSurfaceWorld, 1.0);
    vec3 flatNormal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
    vec2 ripple = (normal - flatNormal).xy;
    vec2 reflectUv = projected.xy / projected.w + ripple * 0.06;
    float spread = roughnessFactor * 0.014;
    vec3 mirrored = texture2D(uReflectMap, reflectUv).rgb * 0.4;
    for (int i = 0; i < 4; i++) {
      vec2 offset = vec2(i < 2 ? 0.25 : -0.25, i == 0 || i == 2 ? 1.0 : 2.4);
      mirrored += texture2D(uReflectMap, reflectUv + offset * spread).rgb * 0.15;
    }
    float fresnel = pow(1.0 - saturate(dot(flatNormal, normalize(vViewPosition))), 4.0);
    float wet = 1.0 - smoothstep(0.08, 0.95, roughnessFactor);
    float amount = uReflectStrength * ${mirror.toFixed(2)} * wet * clamp(0.3 + fresnel, 0.0, 0.92);
    outgoingLight = mix(outgoingLight, mirrored, amount);
  }
  #include <opaque_fragment>`,
)}`;
  };
  material.customProgramCacheKey = () =>
    `world-${metres}-${mirror}-${baseAO}-${reflection ? "mirror" : "plain"}`;
  return material;
}

/** Fake subsurface scattering: light bleeds through thin parts and wraps round soft ones. */
export function subsurface(
  material: THREE.MeshStandardMaterial,
  scatter: THREE.ColorRepresentation,
  strength: number,
  lightDirection: { value: THREE.Vector3 },
): THREE.MeshStandardMaterial {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uScatter = { value: new THREE.Color(scatter).multiplyScalar(strength) };
    shader.uniforms.uScatterLight = lightDirection;
    shader.fragmentShader = `uniform vec3 uScatter;
uniform vec3 uScatterLight;
${shader.fragmentShader.replace(
  "#include <lights_fragment_end>",
  `#include <lights_fragment_end>
  vec3 scatterView = normalize(vViewPosition);
  float through = pow(saturate(dot(scatterView, -normalize(uScatterLight + normal * 0.35))), 3.0);
  float wrap = saturate((dot(normal, uScatterLight) + 0.7) / 1.7);
  float rim = pow(1.0 - saturate(abs(dot(normal, scatterView))), 2.0);
  reflectedLight.directDiffuse += uScatter * (through * 1.6 + wrap * 0.25 + rim * 0.45);`,
)}`;
  };
  material.customProgramCacheKey = () => "subsurface";
  return material;
}

/** A curved, tapering palm frond that starts at the origin and reaches along +z. */
export function frondGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.PlaneGeometry(2.4, 6, 4, 12);
  const position = geometry.getAttribute("position");
  for (let i = 0; i < position.count; i++) {
    const t = (position.getY(i) + 3) / 6;
    const jag = Math.round(t * 12) % 2 ? 0.72 : 1;
    const x = position.getX(i) * Math.sin(Math.PI * Math.min(0.96, t * 0.85 + 0.1)) * jag;
    position.setXYZ(i, x, Math.sin(t * 2.2) * 1.8 - t * t * 1.6 - Math.abs(x) * 0.45, t * 6);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** Additive light shaft with drifting noise; fades at its silhouette, tip and base. */
export function shaftMaterial(color: THREE.ColorRepresentation, intensity: number) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uIntensity: { value: intensity },
      uTime: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `attribute float fade;
      varying float vFade;
      varying vec3 vNormalView;
      varying vec3 vView;
      varying vec3 vWorld;
      void main() {
        vec4 local = vec4(position, 1.0);
        vec3 n = normal;
        #ifdef USE_INSTANCING
          local = instanceMatrix * local;
          n = mat3(instanceMatrix) * n;
        #endif
        vec4 world = modelMatrix * local;
        vec4 view = viewMatrix * world;
        vWorld = world.xyz;
        vView = -view.xyz;
        vNormalView = normalize(normalMatrix * n);
        vFade = fade;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: `uniform vec3 uColor;
      uniform float uIntensity;
      uniform float uTime;
      varying float vFade;
      varying vec3 vNormalView;
      varying vec3 vView;
      varying vec3 vWorld;
      float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      float noise(vec3 p) {
        vec3 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
          f.z);
      }
      void main() {
        float facing = pow(abs(dot(normalize(vNormalView), normalize(vView))), 2.0);
        float haze = noise(vWorld * 0.55 + vec3(uTime * 0.35, -uTime * 0.9, 0.0));
        float distance = length(vView);
        float near = smoothstep(3.0, 16.0, distance) * (1.0 - smoothstep(160.0, 320.0, distance));
        float alpha = uIntensity * facing * vFade * vFade * (0.45 + haze * 1.1) * near;
        gl_FragColor = vec4(uColor, alpha);
      }`,
  });
}

/** An open cone from the origin along the given axis, carrying a `fade` of 1 at the source. */
export function shaftGeometry(top: number, bottom: number, length: number, forward = false) {
  const geometry = new THREE.CylinderGeometry(top, bottom, length, 20, 6, true);
  geometry.translate(0, -length / 2, 0);
  const position = geometry.getAttribute("position");
  const fade = new Float32Array(position.count);
  for (let i = 0; i < position.count; i++) fade[i] = 1 + position.getY(i) / length;
  geometry.setAttribute("fade", new THREE.BufferAttribute(fade, 1));
  if (forward) geometry.rotateX(Math.PI / 2);
  return geometry;
}

export type Particle = {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  life: number;
  size: number;
  grow?: number;
  gravity?: number;
  color: THREE.Color;
  alpha?: number;
};

/** A fixed-size pool of soft point sprites; the oldest is recycled first. */
export class ParticleSystem {
  readonly points: THREE.Points;
  private readonly items: (Particle & { age: number })[] = [];
  private readonly geometry = new THREE.BufferGeometry();
  private readonly material: THREE.ShaderMaterial;
  private next = 0;
  constructor(
    private readonly capacity: number,
    additive: boolean,
  ) {
    for (const [name, size] of [
      ["position", 3],
      ["tint", 4],
      ["size", 1],
    ] as const)
      this.geometry.setAttribute(
        name,
        new THREE.BufferAttribute(new Float32Array(capacity * size), size).setUsage(
          THREE.DynamicDrawUsage,
        ),
      );
    this.material = new THREE.ShaderMaterial({
      uniforms: { uHeight: { value: 720 } },
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: `attribute vec4 tint;
        attribute float size;
        uniform float uHeight;
        varying vec4 vTint;
        void main() {
          vec4 view = modelViewMatrix * vec4(position, 1.0);
          vTint = tint;
          vTint.a *= smoothstep(1.0, 6.0, -view.z);
          gl_PointSize = min(90.0, size * uHeight * 0.5 * projectionMatrix[1][1] / max(1.0, -view.z));
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: `varying vec4 vTint;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          float alpha = vTint.a * (1.0 - smoothstep(0.1, 1.0, r));
          if (alpha < 0.004) discard;
          gl_FragColor = vec4(vTint.rgb, alpha);
        }`,
    });
    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
  }
  emit(particle: Particle): void {
    this.items[this.next] = { ...particle, age: 0 };
    this.next = (this.next + 1) % this.capacity;
  }
  update(dt: number, viewportHeight: number): void {
    this.material.uniforms.uHeight!.value = viewportHeight;
    const position = this.geometry.getAttribute("position") as THREE.BufferAttribute,
      tint = this.geometry.getAttribute("tint") as THREE.BufferAttribute,
      size = this.geometry.getAttribute("size") as THREE.BufferAttribute;
    this.items.forEach((p, i) => {
      p.age += dt;
      const left = 1 - p.age / p.life;
      if (left <= 0) {
        size.setX(i, 0);
        tint.setW(i, 0);
        return;
      }
      p.velocity.y -= (p.gravity ?? 0) * dt;
      p.position.addScaledVector(p.velocity, dt);
      if (p.position.y < 0.1) {
        p.position.y = 0.1;
        p.velocity.y *= -0.4;
      }
      position.setXYZ(i, p.position.x, p.position.y, p.position.z);
      tint.setXYZW(i, p.color.r, p.color.g, p.color.b, (p.alpha ?? 1) * Math.min(1, left * 1.6));
      size.setX(i, p.size + (p.grow ?? 0) * p.age);
    });
    position.needsUpdate = tint.needsUpdate = size.needsUpdate = true;
  }
  clear(): void {
    for (const item of this.items) if (item) item.age = item.life;
    this.update(0, this.material.uniforms.uHeight!.value as number);
  }
}

/** Drizzle that falls in a box following the camera, animated entirely on the GPU. */
export function rainStreaks(count = 1400) {
  const noise = createNoise(91),
    positions = new Float32Array(count * 6),
    ends = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const x = noise(i + 0.5, 0.5) * 60,
      y = noise(i + 0.5, 7.5) * 24,
      z = noise(i + 0.5, 19.5) * 60;
    positions.set([x, y, z, x, y, z], i * 6);
    ends.set([0, 1], i * 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("end", new THREE.BufferAttribute(ends, 1));
  const material = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    transparent: true,
    depthWrite: false,
    vertexShader: `attribute float end;
      uniform float uTime;
      varying float vAlpha;
      void main() {
        vec3 p = position;
        p.y = mod(p.y - uTime * 22.0, 24.0) + end * 0.75;
        p.xz = mod(p.xz - cameraPosition.xz, 60.0) - 30.0 + cameraPosition.xz;
        p.x += end * 0.08;
        vec4 view = viewMatrix * vec4(p, 1.0);
        vAlpha = (0.08 + end * 0.22) * smoothstep(2.0, 9.0, -view.z);
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: `varying float vAlpha;
      void main() { gl_FragColor = vec4(0.62, 0.72, 0.95, vAlpha); }`,
  });
  const lines = new THREE.LineSegments(geometry, material);
  lines.frustumCulled = false;
  return lines;
}

const screenVertex = `varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const motionBlurShader = {
  uniforms: {
    tDiffuse: { value: null },
    uStrength: { value: 0 },
    uTurn: { value: 0 },
    uFocus: { value: new THREE.Vector2(0.5, 0.35) },
  },
  vertexShader: screenVertex,
  fragmentShader: `uniform sampler2D tDiffuse;
    uniform float uStrength;
    uniform float uTurn;
    uniform vec2 uFocus;
    varying vec2 vUv;
    void main() {
      // The player's car stays sharp; blur grows towards the edges of the view.
      float mask = smoothstep(0.1, 0.5, length((vUv - uFocus) * vec2(1.1, 1.0)));
      vec2 velocity = ((vUv - vec2(0.5, 0.56)) * uStrength + vec2(uTurn, 0.0)) * mask;
      vec4 sum = vec4(0.0);
      for (int i = 0; i < 12; i++)
        sum += texture2D(tDiffuse, vUv - velocity * (float(i) / 11.0 - 0.25));
      gl_FragColor = sum / 12.0;
    }`,
};
const gradeShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 } },
  vertexShader: screenVertex,
  fragmentShader: `uniform sampler2D tDiffuse;
    uniform float uTime;
    varying vec2 vUv;
    void main() {
      vec3 color = texture2D(tDiffuse, vUv).rgb;
      float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
      // Teal shadows, magenta-warm highlights.
      color += vec3(-0.018, 0.022, 0.038) * (1.0 - smoothstep(0.0, 0.55, luma));
      color *= mix(vec3(1.0), vec3(1.09, 0.97, 1.02), smoothstep(0.35, 0.95, luma));
      color = mix(vec3(luma), color, 1.12);
      color = (color - 0.45) * 1.08 + 0.452;
      color *= mix(0.62, 1.0, 1.0 - smoothstep(0.35, 0.95, length(vUv - 0.5)));
      float grain = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61.7, vec2(12.9898, 78.233))) * 43758.5453);
      gl_FragColor = vec4(color + (grain - 0.5) * 0.035, 1.0);
    }`,
};

export type FrameEffects = {
  time: number;
  blur: number;
  turn: number;
  focus: THREE.Vector2;
};

/** Planar reflection plus the post-processing chain for one quality level. */
export class NightPipeline {
  readonly reflection: ReflectionUniforms;
  private composer: EffectComposer | null = null;
  private reflector: Reflector | null = null;
  private blur: ShaderPass | null = null;
  private grade: ShaderPass | null = null;
  private quality: NightQuality = "high";
  private width = 1;
  private height = 1;
  private readonly inverse = new THREE.Matrix4();
  private readonly black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.PerspectiveCamera,
    /** Surfaces that sample the reflection and so must not be drawn into it. */
    private readonly mirrors: THREE.Object3D[],
  ) {
    this.black.needsUpdate = true;
    this.reflection = {
      uReflectMap: { value: this.black },
      uReflectMatrix: { value: new THREE.Matrix4() },
      uReflectStrength: { value: 0 },
    };
  }
  setQuality(quality: NightQuality): void {
    this.quality = quality;
    this.release();
  }
  setSize(width: number, height: number): void {
    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    this.release();
  }
  /** Frees every render target; they are rebuilt on the next frame. */
  release(): void {
    if (this.composer) {
      for (const pass of this.composer.passes) pass.dispose();
      this.composer.dispose();
    }
    this.reflector?.dispose();
    this.reflector?.geometry.dispose();
    this.composer = null;
    this.reflector = null;
    this.blur = null;
    this.grade = null;
    this.reflection.uReflectMap.value = this.black;
    this.reflection.uReflectStrength.value = 0;
  }
  private build(): EffectComposer {
    const high = this.quality === "high";
    const ratio = this.renderer.getPixelRatio();
    const target = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      samples: high ? 4 : 2,
    });
    const composer = new EffectComposer(this.renderer, target);
    composer.addPass(new RenderPass(this.scene, this.camera));
    if (high) {
      this.addOcclusion(composer);
      composer.addPass(
        new UnrealBloomPass(new THREE.Vector2(this.width, this.height), 0.55, 0.55, 0.9),
      );
      this.blur = new ShaderPass(motionBlurShader);
      composer.addPass(this.blur);
    }
    composer.addPass(new OutputPass());
    this.grade = new ShaderPass(gradeShader);
    composer.addPass(this.grade);
    composer.setPixelRatio(ratio);
    composer.setSize(this.width, this.height);
    if (high) this.addReflection(ratio);
    return composer;
  }
  private addOcclusion(composer: EffectComposer): void {
    const ao = new GTAOPass(this.scene, this.camera);
    ao.updateGtaoMaterial({ radius: 2.2, distanceExponent: 1.4, thickness: 2, samples: 12 });
    ao.updatePdMaterial({ radius: 6, samples: 8 });
    ao.blendIntensity = 1;
    // Half resolution keeps the extra geometry and sampling work affordable.
    const resize = ao.setSize.bind(ao);
    ao.setSize = (w, h) => resize(Math.ceil(w / 2), Math.ceil(h / 2));
    const render = ao.render.bind(ao);
    ao.render = (...args) => {
      // Glows, smoke and light shafts must not occlude anything.
      const hidden: THREE.Object3D[] = [];
      this.scene.traverseVisible((object) => {
        const material = (object as THREE.Mesh).material;
        if (material && !Array.isArray(material) && material.transparent) hidden.push(object);
      });
      for (const object of hidden) object.visible = false;
      render(...args);
      for (const object of hidden) object.visible = true;
    };
    composer.addPass(ao);
  }
  private addReflection(ratio: number): void {
    this.reflector = new Reflector(new THREE.PlaneGeometry(1600, 1600), {
      textureWidth: Math.max(1, Math.round(this.width * ratio * 0.4)),
      textureHeight: Math.max(1, Math.round(this.height * ratio * 0.4)),
      multisample: 0,
      clipBias: 0.003,
    });
    this.reflector.rotation.x = -Math.PI / 2;
    this.reflector.position.y = 0.06;
    this.reflector.updateMatrixWorld();
    this.reflection.uReflectMap.value = this.reflector.getRenderTarget().texture;
    this.reflection.uReflectStrength.value = 1;
  }
  private renderReflection(): void {
    const reflector = this.reflector;
    if (!reflector) return;
    for (const mirror of this.mirrors) mirror.visible = false;
    this.reflection.uReflectMap.value = this.black;
    this.camera.updateMatrixWorld();
    reflector.onBeforeRender(
      this.renderer,
      this.scene,
      this.camera,
      reflector.geometry,
      reflector.material as THREE.Material,
      null as unknown as THREE.Group,
    );
    for (const mirror of this.mirrors) mirror.visible = true;
    const material = reflector.material as THREE.ShaderMaterial;
    this.reflection.uReflectMatrix.value
      .copy(material.uniforms.textureMatrix!.value as THREE.Matrix4)
      .multiply(this.inverse.copy(reflector.matrixWorld).invert());
    this.reflection.uReflectMap.value = reflector.getRenderTarget().texture;
  }
  render(effects: FrameEffects): void {
    if (this.quality === "very-low") {
      this.renderer.render(this.scene, this.camera);
      return;
    }
    this.composer ??= this.build();
    this.renderReflection();
    if (this.blur) {
      this.blur.uniforms.uStrength!.value = effects.blur;
      this.blur.uniforms.uTurn!.value = effects.turn;
      (this.blur.uniforms.uFocus!.value as THREE.Vector2).copy(effects.focus);
    }
    if (this.grade) {
      this.grade.enabled = getSettings().colorGrade;
      this.grade.uniforms.uTime!.value = effects.time;
    }
    this.composer.render();
  }
}

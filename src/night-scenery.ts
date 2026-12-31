/** Map dressing for Neon Coast Nights: roofs, kerbs, planting, props, shore, bridge and horizon. */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
  ParticleSystem,
  shaftGeometry,
  shaftMaterial,
  subsurface,
  worldSurface,
  type ReflectionUniforms,
} from "./night-graphics";
import { createNoise } from "./night-noise";
import { maskTexture, type Surfaces } from "./night-surfaces";

export type NightBlock = { x: number; z: number; height: number };

type Placement = {
  at: [number, number, number];
  scale?: [number, number, number];
  turn?: number;
  color?: THREE.Color;
};

export function instanced(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  placements: readonly Placement[],
  shadows: { cast?: boolean; receive?: boolean } = { cast: true, receive: true },
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, placements.length);
  const dummy = new THREE.Object3D();
  placements.forEach((p, i) => {
    dummy.position.set(...p.at);
    dummy.scale.set(...(p.scale ?? [1, 1, 1]));
    dummy.rotation.set(0, p.turn ?? 0, 0);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    if (p.color) mesh.setColorAt(i, p.color);
  });
  mesh.castShadow = shadows.cast ?? false;
  mesh.receiveShadow = shadows.receive ?? false;
  return mesh;
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return merged;
}

const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) =>
  new THREE.BoxGeometry(w, h, d).translate(x, y, z);

/** Flat decal that darkens the ground, like occlusion baked into a lightmap. */
function decal(map: THREE.Texture, opacity: number) {
  return new THREE.MeshBasicMaterial({
    color: "#000000",
    map,
    transparent: true,
    opacity,
    depthWrite: false,
  });
}

/** A seeded sequence in [0, 1), so the city looks the same on every visit. */
function sequence(seed: number): () => number {
  const noise = createNoise(seed);
  let i = 0;
  return () => noise(i++ + 0.5, 0.5);
}

export type SceneryOptions = {
  blocks: readonly NightBlock[];
  signs: readonly { position: THREE.Vector3; color: string }[];
  surfaces: Surfaces;
  asphalt: Surfaces[keyof Surfaces];
  radial: THREE.Texture;
  reflection: ReflectionUniforms;
  scatterLight: { value: THREE.Vector3 };
  lampShaft: THREE.ShaderMaterial;
};

export class NightScenery {
  readonly group = new THREE.Group();
  /** Surfaces using the planar reflection, plus detail too small to be worth mirroring. */
  readonly unmirrored: THREE.Object3D[] = [];
  private readonly steam = new ParticleSystem(400, false);
  private readonly glints = new ParticleSystem(500, true);
  private readonly vents: THREE.Vector3[] = [];
  private readonly gardens: THREE.Vector3[] = [];
  private readonly shafts: THREE.ShaderMaterial[] = [];
  private readonly detail: THREE.Object3D[] = [];
  private readonly beaconMaterial = new THREE.MeshBasicMaterial({ color: "#ff3048" });
  private readonly foamTime = { value: 0 };
  private high = true;

  constructor(private readonly options: SceneryOptions) {
    this.roofs();
    this.kerbs();
    this.planting();
    this.props();
    this.shore();
    this.bridge();
    this.signGlow();
    this.mountains();
    this.group.add(this.steam.points, this.glints.points);
  }

  private standard(
    maps: Surfaces[keyof Surfaces],
    parameters: THREE.MeshStandardMaterialParameters,
    metres?: number,
    baseAO?: number,
  ): THREE.MeshStandardMaterial {
    const material = new THREE.MeshStandardMaterial({ roughness: 1, ...maps, ...parameters });
    return metres ? worldSurface(material, metres, { baseAO }) : material;
  }

  private roofs(): void {
    const { surfaces, blocks } = this.options,
      random = sequence(201);
    const gravel = this.standard(surfaces.gravel, { color: "#8a82a8" }, 9),
      concrete = this.standard(surfaces.concrete, { color: "#8f86b0" }, 6),
      metal = this.standard(surfaces.metal, { color: "#9aa0bd", metalness: 0.75 });
    const slabs: Placement[] = [],
      parapets: Placement[] = [],
      units: Placement[] = [],
      tanks: Placement[] = [],
      masts: Placement[] = [],
      beacons: Placement[] = [];
    blocks.forEach(({ x, z, height }, i) => {
      slabs.push({ at: [x, height + 0.15, z], scale: [35.2, 0.3, 35.2] });
      for (const side of [-17.4, 17.4]) {
        parapets.push({ at: [x + side, height + 0.75, z], scale: [0.8, 1.5, 35.6] });
        parapets.push({ at: [x, height + 0.75, z + side], scale: [34, 1.5, 0.8] });
      }
      for (let n = 0; n < 3; n++)
        units.push({
          at: [x - 10 + n * 9 + random() * 3, height + 1.3, z - 8 + random() * 16],
          scale: [2 + random() * 3, 2, 2 + random() * 2],
          turn: random() * 0.4,
        });
      if (i % 3 === 0) tanks.push({ at: [x + 10, height + 3, z + 10] });
      masts.push({ at: [x - 12, height + 4.5, z - 12] });
      beacons.push({ at: [x - 12, height + 9, z - 12] });
    });
    const unit = box(1, 1, 1);
    this.group.add(
      instanced(unit, gravel, slabs),
      instanced(unit, concrete, parapets),
      instanced(unit, metal, units),
      instanced(new THREE.CylinderGeometry(3, 3, 5, 20), metal, tanks),
      instanced(new THREE.CylinderGeometry(0.08, 0.14, 9, 6), metal, masts),
      instanced(new THREE.SphereGeometry(0.4, 8, 6), this.beaconMaterial, beacons, {}),
    );
  }

  private kerbs(): void {
    const { surfaces, blocks } = this.options;
    const painted = this.standard(surfaces.concrete, { color: "#c9b4cf" }, 3);
    const kerbs: Placement[] = [];
    for (const { x, z } of blocks)
      for (const side of [-21.15, 21.15]) {
        kerbs.push({ at: [x + side, 0.14, z], scale: [0.5, 0.3, 42.8] });
        kerbs.push({ at: [x, 0.14, z + side], scale: [41.8, 0.3, 0.5] });
      }
    this.group.add(instanced(box(1, 1, 1), painted, kerbs));
    // Occlusion baked where each facade meets its pavement.
    const occlusion = maskTexture(128, (u, v) => {
      // The facade occupies the middle 35 m of this 46 m square.
      const dx = Math.abs(u - 0.5) * 46 - 17.5,
        dz = Math.abs(v - 0.5) * 46 - 17.5;
      const distance = Math.hypot(Math.max(0, dx), Math.max(0, dz));
      return Math.max(0, 1 - distance / 4.5) ** 2;
    });
    const bases = instanced(
      new THREE.PlaneGeometry(46, 46).rotateX(-Math.PI / 2),
      decal(occlusion, 0.8),
      blocks.map(({ x, z }) => ({ at: [x, 0.11, z] })),
      {},
    );
    this.group.add(bases);
  }

  private planting(): void {
    const { surfaces, blocks, scatterLight, radial } = this.options,
      random = sequence(303);
    const lawn = this.standard(surfaces.grass, { color: "#9fb8a8" }, 7),
      blade = subsurface(
        new THREE.MeshStandardMaterial({
          color: "#2f8a5e",
          roughness: 0.7,
          side: THREE.DoubleSide,
        }),
        "#8dff70",
        0.18,
        scatterLight,
      ),
      leaves = subsurface(
        new THREE.MeshStandardMaterial({ ...surfaces.leaf, color: "#4f9c78", roughness: 0.9 }),
        "#7dff6a",
        0.12,
        scatterLight,
      );
    const beds: Placement[] = [],
      tufts: Placement[] = [],
      bushes: Placement[] = [],
      edges: Placement[] = [],
      shade: Placement[] = [];
    const bed = (x: number, z: number, w: number, d: number, y: number, count: number) => {
      beds.push({ at: [x, y, z], scale: [w, 0.1, d] });
      this.gardens.push(new THREE.Vector3(x, 0, z));
      for (let i = 0; i < count; i++) {
        const size = 0.6 + random() * 0.7;
        tufts.push({
          at: [x + (random() - 0.5) * (w - 0.5), y + 0.05, z + (random() - 0.5) * (d - 0.5)],
          scale: [size, size, size],
          turn: random() * Math.PI,
        });
      }
    };
    for (const { x, z } of blocks) {
      for (const side of [-19.6, 19.6]) bed(x, z + side, 28, 1.6, 0.13, 36);
      for (const dx of [-20, 20]) for (const dz of [-9, 11]) bed(x + dx, z + dz, 2, 3, 0.13, 8);
    }
    // Every grid cell without a tower becomes a small park.
    for (let i = -4; i <= 1; i++)
      for (let j = -4; j <= 1; j++) {
        if (i < 1 && j < 1) continue;
        const x = i * 60 + 30,
          z = j * 60 + 30;
        bed(x, z, 38, 38, 0, 170);
        for (const side of [-19.25, 19.25]) {
          edges.push({ at: [x + side, 0.14, z], scale: [0.5, 0.3, 39] });
          edges.push({ at: [x, 0.14, z + side], scale: [38, 0.3, 0.5] });
        }
        for (let n = 0; n < 7; n++) {
          const bx = x + (random() - 0.5) * 30,
            bz = z + (random() - 0.5) * 30,
            size = 0.9 + random() * 1.3;
          bushes.push({ at: [bx, size * 0.55, bz], scale: [size, size * 0.75, size] });
          shade.push({ at: [bx, 0.09, bz], scale: [size * 3.4, 1, size * 3.4] });
        }
      }
    const tuft = merge(
      [0, 1, 2].map((i) => {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute(
          "position",
          new THREE.Float32BufferAttribute([-0.12, 0, 0, 0.12, 0, 0, 0.08 * (i - 1), 0.75, 0.2], 3),
        );
        geometry.computeVertexNormals();
        return geometry.rotateY((i * Math.PI) / 3).translate((i - 1) * 0.18, 0, 0);
      }),
    );
    const bush = new THREE.IcosahedronGeometry(1, 3),
      position = bush.getAttribute("position"),
      noise = createNoise(311);
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i),
        y = position.getY(i),
        z = position.getZ(i);
      const lump = 0.75 + noise(x * 4 + z * 3, y * 4 - z * 2) * 0.55;
      position.setXYZ(i, x * lump, y * lump, z * lump);
    }
    bush.computeVertexNormals();
    const blades = instanced(tuft, blade, tufts, { receive: true });
    this.detail.push(blades);
    this.unmirrored.push(blades);
    this.group.add(
      instanced(box(1, 1, 1), lawn, beds, { receive: true }),
      instanced(box(1, 1, 1), this.standard(surfaces.concrete, { color: "#b6a6c4" }, 3), edges),
      blades,
      instanced(bush, leaves, bushes),
      instanced(
        new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
        decal(radial, 0.75),
        shade,
        {},
      ),
    );
  }

  private props(): void {
    const { surfaces, blocks, radial } = this.options;
    const wood = this.standard(surfaces.bark, { color: "#c99a80" }),
      metal = this.standard(surfaces.metal, { color: "#6f7696", metalness: 0.8 }),
      red = this.standard(surfaces.metal, { color: "#e0486a", metalness: 0.5, roughness: 0.7 }),
      iron = this.standard(surfaces.tread, { color: "#8a8aa0", metalness: 0.8, roughness: 0.6 });
    const benches: Placement[] = [],
      bins: Placement[] = [],
      hydrants: Placement[] = [],
      manholes: Placement[] = [],
      shade: Placement[] = [];
    const place = (list: Placement[], x: number, z: number, turn: number, size: number) => {
      list.push({ at: [x, 0.09, z], turn });
      shade.push({ at: [x, 0.115, z], scale: [size, 1, size] });
    };
    for (const { x, z } of blocks) {
      place(benches, x + 19.6, z - 15, -Math.PI / 2, 3.4);
      place(benches, x - 19.6, z + 16, Math.PI / 2, 3.4);
      place(bins, x + 19.8, z + 16, 0, 1.8);
      place(hydrants, x - 20.2, z - 16, 0, 1.4);
      manholes.push({ at: [x - 24, 0.075, z + 4] });
      this.vents.push(new THREE.Vector3(x - 24, 0.2, z + 4));
    }
    const bench = merge([
        box(2.6, 0.14, 0.8, 0, 0.6, 0),
        box(2.6, 0.55, 0.1, 0, 1.1, -0.42),
        ...[-1.1, 1.1].map((dx) => box(0.14, 0.6, 0.7, dx, 0.3, 0)),
      ]),
      bin = merge([
        new THREE.CylinderGeometry(0.45, 0.36, 1.2, 14).translate(0, 0.6, 0),
        new THREE.TorusGeometry(0.45, 0.07, 6, 18).rotateX(Math.PI / 2).translate(0, 1.2, 0),
      ]),
      hydrant = merge([
        new THREE.CylinderGeometry(0.22, 0.28, 0.85, 12).translate(0, 0.43, 0),
        new THREE.SphereGeometry(0.24, 12, 8).translate(0, 0.86, 0),
        new THREE.CylinderGeometry(0.1, 0.1, 0.72, 10).rotateZ(Math.PI / 2).translate(0, 0.55, 0),
      ]);
    this.group.add(
      instanced(bench, wood, benches),
      instanced(bin, metal, bins),
      instanced(hydrant, red, hydrants),
      instanced(new THREE.CylinderGeometry(1, 1, 0.03, 24), iron, manholes, { receive: true }),
      instanced(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), decal(radial, 0.7), shade, {}),
    );
  }

  private shore(): void {
    const { surfaces, reflection, radial } = this.options,
      random = sequence(404);
    const wet = new THREE.Mesh(
      new THREE.PlaneGeometry(9, 800).rotateX(-Math.PI / 2),
      worldSurface(
        new THREE.MeshStandardMaterial({ ...surfaces.sand, color: "#7d6470", roughness: 0.22 }),
        5,
        { reflection, mirror: 0.6 },
      ),
    );
    wet.position.set(188, 0.02, 0);
    wet.receiveShadow = true;
    this.unmirrored.push(wet);
    const foam = new THREE.Mesh(
      new THREE.PlaneGeometry(10, 800).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({
        uniforms: { uTime: this.foamTime },
        transparent: true,
        depthWrite: false,
        vertexShader: `varying vec3 vWorld;
          void main() {
            vec4 world = modelMatrix * vec4(position, 1.0);
            vWorld = world.xyz;
            gl_Position = projectionMatrix * viewMatrix * world;
          }`,
        fragmentShader: `uniform float uTime;
          varying vec3 vWorld;
          float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float noise(vec2 p) {
            vec2 i = floor(p), f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
          }
          void main() {
            float across = vWorld.x - 193.0 + sin(vWorld.z * 0.07 + uTime * 0.9) * 1.4;
            float wave = pow(0.5 + 0.5 * sin(across * 1.7 + uTime * 1.6), 4.0);
            float lace = noise(vWorld.xz * 1.3 + vec2(uTime * 0.6, 0.0)) * noise(vWorld.xz * 3.7);
            float alpha = (1.0 - smoothstep(0.5, 4.5, abs(across))) * (wave * 0.7 + lace);
            float far = 1.0 - smoothstep(120.0, 380.0, distance(vWorld, cameraPosition));
            gl_FragColor = vec4(0.85, 0.82, 1.0, alpha * 0.75 * far);
          }`,
      }),
    );
    foam.position.set(193, 0.08, 0);
    const rocks: Placement[] = [],
      shade: Placement[] = [];
    for (let z = -380; z <= 380; z += 11) {
      const x = 180 + random() * 7,
        size = 0.4 + random() ** 2 * 1.6;
      rocks.push({
        at: [x, size * 0.3, z + random() * 6],
        scale: [size, size * 0.65, size * 1.2],
        turn: random() * 6,
      });
      shade.push({ at: [x, 0.05, rocks.at(-1)!.at[2]], scale: [size * 3.6, 1, size * 3.6] });
    }
    this.group.add(
      wet,
      foam,
      instanced(
        new THREE.DodecahedronGeometry(1, 1),
        this.standard(surfaces.rock, { color: "#8d7490" }),
        rocks,
      ),
      instanced(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), decal(radial, 0.7), shade, {}),
    );
  }

  private lampMaterial(color: string, intensity: number): THREE.ShaderMaterial {
    const material = shaftMaterial(color, intensity);
    this.shafts.push(material);
    return material;
  }

  private bridge(): void {
    const { surfaces, radial, lampShaft } = this.options;
    const metal = this.standard(surfaces.metal, { color: "#8b88aa", metalness: 0.8 }),
      concrete = this.standard(surfaces.concrete, { color: "#77708f" }, 7);
    const deck = new THREE.Mesh(
      new THREE.PlaneGeometry(10.4, 650).rotateX(-Math.PI / 2),
      this.standard(this.options.asphalt, { metalness: 0.15 }, 20),
    );
    deck.position.set(145, 12.63, 0);
    deck.receiveShadow = true;
    const posts: Placement[] = [],
      rails: Placement[] = [],
      girders: Placement[] = [],
      lamps: Placement[] = [],
      bulbs: Placement[] = [],
      under: Placement[] = [],
      feet: Placement[] = [];
    for (const x of [139.3, 150.7]) {
      for (let z = -325; z <= 325; z += 5) posts.push({ at: [x, 13.2, z] });
      for (const y of [13.3, 13.85]) rails.push({ at: [x, y, 0], scale: [0.12, 0.12, 650] });
    }
    for (const x of [141.2, 148.8]) girders.push({ at: [x, 10.9, 0], scale: [0.7, 1.1, 650] });
    for (let z = -300; z <= 300; z += 60) {
      feet.push({ at: [145, 0.06, z], scale: [9, 1, 9] });
      lamps.push({ at: [139.3, 16, z + 15] });
      bulbs.push({ at: [139.3, 18.8, z + 15] });
      under.push({ at: [145, 11.2, z + 30] });
    }
    const unit = box(1, 1, 1);
    const strip = maskTexture(64, (u) => Math.max(0, 1 - Math.abs(u - 0.5) * 2) ** 0.8);
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 650).rotateX(-Math.PI / 2),
      decal(strip, 0.55),
    );
    shadow.position.set(145, 0.04, 0);
    const lampGlow = new THREE.MeshBasicMaterial({
      color: new THREE.Color("#bfe4ff").multiplyScalar(4),
    });
    this.group.add(
      deck,
      shadow,
      instanced(box(0.16, 1.3, 0.16), metal, posts),
      instanced(unit, metal, rails),
      instanced(unit, concrete, girders),
      instanced(new THREE.CylinderGeometry(0.12, 0.18, 6, 8), metal, lamps),
      instanced(new THREE.SphereGeometry(0.35, 10, 8), lampGlow, bulbs, {}),
      instanced(shaftGeometry(0.3, 3, 6), lampShaft, bulbs, {}),
      instanced(box(1.2, 0.2, 1.2), lampGlow, under, {}),
      instanced(shaftGeometry(0.6, 5, 11), this.lampMaterial("#9fd8ff", 0.2), under, {}),
      instanced(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), decal(radial, 0.85), feet, {}),
    );
  }

  private signGlow(): void {
    const { signs, radial, surfaces } = this.options;
    const frame = this.standard(surfaces.metal, { color: "#3c3655", metalness: 0.85 });
    const halo = new THREE.PlaneGeometry(27, 11),
      cone = shaftGeometry(0.6, 1.6, 8).scale(5.5, 1, 1),
      edge = merge([
        box(18.8, 0.3, 0.6, 0, 2.15, 0),
        box(18.8, 0.3, 0.6, 0, -2.15, 0),
        box(0.3, 4.6, 0.6, -9.25, 0, 0),
        box(0.3, 4.6, 0.6, 9.25, 0, 0),
      ]);
    const materials = new Map<string, [THREE.Material, THREE.ShaderMaterial]>();
    for (const { position, color } of signs) {
      let pair = materials.get(color);
      if (!pair) {
        pair = [
          new THREE.MeshBasicMaterial({
            color,
            map: radial,
            transparent: true,
            opacity: 0.35,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          }),
          this.lampMaterial(color, 0.22),
        ];
        materials.set(color, pair);
      }
      const glow = new THREE.Mesh(halo, pair[0]);
      glow.position.copy(position).z -= 0.25;
      const beam = new THREE.Mesh(cone, pair[1]);
      beam.position.copy(position);
      beam.position.y -= 2.2;
      beam.position.z += 0.8;
      const rim = new THREE.Mesh(edge, frame);
      rim.position.copy(position);
      rim.castShadow = rim.receiveShadow = true;
      this.group.add(glow, beam, rim);
    }
  }

  private mountains(): void {
    const { surfaces } = this.options,
      random = sequence(505),
      noise = createNoise(511);
    const geometry = new THREE.ConeGeometry(1, 1, 40, 12).translate(0, 0.5, 0);
    const position = geometry.getAttribute("position");
    const colors = new Float32Array(position.count * 3);
    const foot = new THREE.Color("#6a2c62"),
      peak = new THREE.Color("#241a46"),
      color = new THREE.Color();
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i),
        y = position.getY(i),
        z = position.getZ(i);
      const ridge = 1 + (noise(x * 5 + 9, z * 5 + y * 7) - 0.5) * 0.9 * (1 - y);
      position.setXYZ(i, x * ridge, y * (0.85 + noise(x * 7, z * 7) * 0.3), z * ridge);
      color.lerpColors(foot, peak, Math.min(1, y * 2.2));
      colors.set([color.r, color.g, color.b], i * 3);
    }
    geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    // Fog would swallow them at this range, so their haze is painted into the colours.
    const material = new THREE.MeshStandardMaterial({
      ...surfaces.rock,
      vertexColors: true,
      emissive: "#ffffff",
      emissiveIntensity: 0.25,
      roughness: 1,
      fog: false,
    });
    material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vColor.rgb;",
      );
    };
    const peaks: Placement[] = [];
    for (let i = 0; i < 48; i++) {
      const angle = (i / 48) * Math.PI * 2,
        radius = 450 + random() * 50;
      const x = Math.cos(angle) * radius - 60,
        z = Math.sin(angle) * radius;
      // The east is open ocean.
      if (x > 170) continue;
      const width = 45 + random() * 45;
      peaks.push({ at: [x, -2, z], scale: [width, 35 + random() * 75, width], turn: random() * 6 });
    }
    this.group.add(instanced(geometry, material, peaks, {}));
  }

  setQuality(high: boolean, particles = high): void {
    this.high = high && particles;
    for (const object of this.detail) object.visible = high;
    for (const material of this.shafts) material.visible = high;
    this.steam.points.visible = this.glints.points.visible = this.high;
    if (!this.high) this.clear();
  }

  clear(): void {
    this.steam.clear();
    this.glints.clear();
  }

  /** Steam, spray, fireflies and rain splashes around the player. */
  update(dt: number, time: number, viewportHeight: number, player: THREE.Vector3): void {
    this.foamTime.value = time;
    for (const material of this.shafts) material.uniforms.uTime!.value = time;
    this.beaconMaterial.color.set("#ff3048").multiplyScalar(time % 1.6 < 0.25 ? 6 : 0.6);
    if (!this.high) return;
    const chance = (rate: number) => Math.random() < rate * dt;
    const spread = (size: number) => (Math.random() - 0.5) * size;
    if (dt > 0) {
      for (const vent of this.vents)
        if (vent.distanceToSquared(player) < 8100 && chance(9))
          this.steam.emit({
            position: vent.clone().add(new THREE.Vector3(spread(0.8), 0, spread(0.8))),
            velocity: new THREE.Vector3(0.5 + spread(0.6), 1.6 + Math.random(), spread(0.6)),
            life: 2.6,
            size: 0.8,
            grow: 1.3,
            color: new THREE.Color(0.55, 0.45, 0.66),
            alpha: 0.2,
          });
      for (const garden of this.gardens)
        if (garden.distanceToSquared(player) < 3600 && chance(0.5))
          this.glints.emit({
            position: garden
              .clone()
              .add(new THREE.Vector3(spread(6), 0.6 + Math.random() * 2, spread(3))),
            velocity: new THREE.Vector3(spread(0.8), spread(0.5), spread(0.8)),
            life: 3,
            size: 0.16,
            color: new THREE.Color(2.4, 3.2, 0.8),
          });
      if (player.x > 100)
        for (let i = 0; i < 2; i++)
          if (chance(20))
            this.steam.emit({
              position: new THREE.Vector3(192 + spread(3), 0.3, player.z + spread(120)),
              velocity: new THREE.Vector3(-1 - Math.random() * 2, 1 + Math.random() * 2, spread(1)),
              life: 1.2,
              size: 0.5,
              grow: 1.6,
              gravity: 3,
              color: new THREE.Color(0.7, 0.68, 0.9),
              alpha: 0.35,
            });
      for (let i = 0; i < 4; i++)
        if (chance(30))
          this.glints.emit({
            position: new THREE.Vector3(player.x + spread(50), 0.2, player.z + spread(50)),
            velocity: new THREE.Vector3(spread(0.6), 0.5, spread(0.6)),
            life: 0.18,
            size: 0.13,
            color: new THREE.Color(0.55, 0.65, 0.95),
          });
    }
    this.steam.update(dt, viewportHeight);
    this.glints.update(dt, viewportHeight);
  }
}

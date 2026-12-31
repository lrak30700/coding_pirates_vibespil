/** Car models for Neon Coast Nights: player, rivals and traffic share these parts. */
import * as THREE from "three";
import { getSettings } from "./settings";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { shaftGeometry, subsurface } from "./night-graphics";
import { maskTexture, type Surfaces } from "./night-surfaces";

const WHEEL_RADIUS = 0.65;
/** Speed above which spokes turn into a blurred disc. */
const BLUR_SPEED = 12;

type Wheels = { spinners: THREE.Object3D[]; spokes: THREE.Object3D[]; blurs: THREE.Object3D[] };

/** Rolls the wheels and swaps sharp spokes for a motion-blurred disc at speed. */
export function animateWheels(car: THREE.Object3D, speed: number, dt: number): void {
  const wheels = car.userData.wheels as Wheels | undefined;
  if (!wheels) return;
  for (const wheel of wheels.spinners) wheel.rotation.x -= (speed / WHEEL_RADIUS) * dt;
  const blurred =
    Math.abs(speed) > BLUR_SPEED && getSettings().motionBlur && !getSettings().reducedMotion;
  for (const spoke of wheels.spokes) spoke.visible = !blurred;
  for (const blur of wheels.blurs) blur.visible = blurred;
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return merged;
}

/** Extrudes a side profile ([z, y] pairs, +z is the rear) across the width of the car. */
function extrude(shape: THREE.Shape, width: number): THREE.BufferGeometry {
  const bevel = 0.16;
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: width - bevel * 2,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: 3,
    curveSegments: 10,
  });
  geometry.translate(0, 0, -(width - bevel * 2) / 2);
  geometry.rotateY(-Math.PI / 2);
  return geometry;
}

function bodyProfile(length: number): THREE.Shape {
  const axle = 1.8 * length,
    half = 3 * length,
    arch = 0.78;
  const shape = new THREE.Shape();
  shape.moveTo(-half, 0.55);
  shape.lineTo(-axle - arch, 0.55);
  shape.absarc(-axle, 0.65, arch, Math.PI, 0, true);
  shape.lineTo(axle - arch, 0.55);
  shape.absarc(axle, 0.65, arch, Math.PI, 0, true);
  shape.lineTo(half, 0.6);
  shape.lineTo(half, 1.5);
  shape.quadraticCurveTo(half * 0.8, 1.66, half * 0.45, 1.58);
  shape.lineTo(-half * 0.3, 1.52);
  shape.quadraticCurveTo(-half * 0.85, 1.38, -half, 1.02);
  shape.closePath();
  return shape;
}

function polygon(points: [number, number][]): THREE.Shape {
  return new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
}

const rounded = (size: [number, number, number], at: [number, number, number], radius = 0.06) =>
  new RoundedBoxGeometry(...size, 2, radius).translate(...at);

export class CarFactory {
  private readonly geometries = new Map<string, THREE.BufferGeometry>();
  private readonly paints = new Map<string, THREE.Material>();
  private readonly glows = new Map<string, THREE.Material>();
  private readonly ground = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  private readonly tyre = new THREE.CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, 0.46, 32).rotateZ(
    Math.PI / 2,
  );
  private readonly hubDisc = new THREE.CylinderGeometry(0.44, 0.44, 0.48, 24).rotateZ(Math.PI / 2);
  private readonly spokes: THREE.BufferGeometry;
  private readonly blurDisc = new THREE.CircleGeometry(0.43, 32).rotateY(Math.PI / 2);
  private readonly rubber: THREE.Material;
  private readonly trim: THREE.Material;
  private readonly glass: THREE.Material;
  private readonly chrome: THREE.Material;
  private readonly dark: THREE.Material;
  private readonly blur: THREE.Material;
  private readonly headLamp: THREE.Material;
  private readonly tailLamp: THREE.Material;
  private readonly contact: THREE.Material;

  constructor(
    private readonly surfaces: Surfaces,
    private readonly radial: THREE.Texture,
    private readonly beamMaterial: THREE.Material,
    scatterLight: { value: THREE.Vector3 },
  ) {
    const { tread, metal, flake } = surfaces;
    this.rubber = new THREE.MeshStandardMaterial({ ...tread, roughness: 1 });
    this.trim = new THREE.MeshStandardMaterial({
      color: "#14151f",
      normalMap: tread.normalMap,
      normalScale: new THREE.Vector2(0.15, 0.15),
      roughness: 0.55,
      metalness: 0.3,
    });
    this.glass = new THREE.MeshPhysicalMaterial({
      color: "#1d3048",
      metalness: 0.9,
      roughness: 0.05,
      clearcoat: 1,
      clearcoatRoughness: 0.02,
      clearcoatNormalMap: flake.normalMap,
      clearcoatNormalScale: new THREE.Vector2(0.08, 0.08),
    });
    this.chrome = new THREE.MeshStandardMaterial({
      color: "#d7dcf0",
      normalMap: metal.normalMap,
      roughnessMap: metal.roughnessMap,
      roughness: 0.35,
      metalness: 1,
    });
    this.dark = new THREE.MeshStandardMaterial({
      color: "#3a3d52",
      roughnessMap: metal.roughnessMap,
      roughness: 0.6,
      metalness: 0.9,
    });
    this.blur = new THREE.MeshStandardMaterial({
      color: "#c8cde4",
      metalness: 1,
      roughness: 0.35,
      transparent: true,
      depthWrite: false,
      map: maskTexture(64, (u, v) => {
        const r = Math.hypot(u - 0.5, v - 0.5) * 2;
        return r > 1 ? 0 : 0.25 + 0.4 * Math.abs(Math.sin(r * 13)) * r;
      }),
    });
    // A ribbed lens that glows from inside; scattering lets moonlight bleed into its edges.
    const lens = maskTexture(64, () => 1);
    const data = lens.image.data as Uint8Array;
    for (let y = 0; y < 64; y++)
      for (let x = 0; x < 64; x++) {
        const rib = 0.72 + 0.28 * Math.abs(Math.sin((x / 64) * Math.PI * 9));
        const core = 1 - Math.hypot(x / 64 - 0.5, y / 64 - 0.5) * 0.8;
        data.fill(Math.round(255 * rib * core), (y * 64 + x) * 4, (y * 64 + x) * 4 + 3);
      }
    lens.needsUpdate = true;
    const lamp = (color: string, scatter: string, intensity: number) =>
      subsurface(
        new THREE.MeshStandardMaterial({
          color,
          emissive: color,
          emissiveMap: lens,
          emissiveIntensity: intensity,
          roughness: 0.12,
          metalness: 0.1,
        }),
        scatter,
        0.6,
        scatterLight,
      );
    this.headLamp = lamp("#fff0c8", "#ffe6b0", 2.6);
    this.tailLamp = lamp("#ff1c48", "#ff2a2a", 3.6);
    this.contact = new THREE.MeshBasicMaterial({
      color: "#000000",
      map: radial,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
    });
    const spokes: THREE.BufferGeometry[] = [new THREE.TorusGeometry(0.42, 0.05, 8, 28)];
    for (let i = 0; i < 5; i++)
      spokes.push(
        new THREE.BoxGeometry(0.11, 0.42, 0.05)
          .translate(0, 0.21, 0)
          .rotateZ((i * Math.PI * 2) / 5),
      );
    spokes.push(new THREE.CylinderGeometry(0.12, 0.12, 0.08, 16).rotateX(Math.PI / 2));
    this.spokes = merge(spokes).rotateY(Math.PI / 2);
  }

  private geometry(key: string, create: () => THREE.BufferGeometry): THREE.BufferGeometry {
    let geometry = this.geometries.get(key);
    if (!geometry) {
      geometry = create();
      this.geometries.set(key, geometry);
    }
    return geometry;
  }

  private paint(color: string): THREE.Material {
    let material = this.paints.get(color);
    if (!material) {
      const { flake } = this.surfaces;
      material = new THREE.MeshPhysicalMaterial({
        color,
        map: flake.map,
        normalMap: flake.normalMap,
        normalScale: new THREE.Vector2(0.22, 0.22),
        roughnessMap: flake.roughnessMap,
        metalness: 0.65,
        roughness: 0.45,
        clearcoat: 1,
        clearcoatRoughness: 0.05,
      });
      this.paints.set(color, material);
    }
    return material;
  }

  /** An additive patch of light on the road. */
  groundGlow(color: string, opacity: number, strength = 1): THREE.Mesh {
    const key = `${color}-${opacity}-${strength}`;
    let material = this.glows.get(key);
    if (!material) {
      material = new THREE.MeshBasicMaterial({
        color: new THREE.Color(color).multiplyScalar(strength),
        map: this.radial,
        transparent: true,
        opacity,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      this.glows.set(key, material);
    }
    return new THREE.Mesh(this.ground, material);
  }

  contactShadow(width: number, length: number, height = 0.12): THREE.Mesh {
    const shadow = new THREE.Mesh(this.ground, this.contact);
    shadow.position.y = height;
    shadow.scale.set(width, 1, length);
    return shadow;
  }

  build(color: string, length: number, player = false): THREE.Group {
    const group = new THREE.Group();
    const half = 3 * length,
      axle = 1.8 * length;
    const add = (
      key: string,
      material: THREE.Material,
      create: () => THREE.BufferGeometry,
      parent: THREE.Object3D = group,
    ) => {
      const mesh = new THREE.Mesh(this.geometry(key, create), material);
      // Small parts sit inside the body's shadow, so casting one would only cost draw calls.
      mesh.castShadow = key.startsWith("paint") || key.startsWith("glass");
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    add(`paint-${length}`, this.paint(color), () =>
      merge([
        extrude(bodyProfile(length), 3.2),
        // Roof panel, spoiler blade and its stands, mirrors.
        extrude(
          polygon([
            [-0.55 * length, 2.24],
            [1.05 * length, 2.24],
            [0.85 * length, 2.38],
            [-0.3 * length, 2.4],
          ]),
          2.36,
        ),
        extrude(
          polygon([
            [half - 0.55, 1.82],
            [half + 0.02, 1.86],
            [half - 0.02, 1.96],
            [half - 0.5, 1.9],
          ]),
          3.2,
        ),
        ...[-1, 1].flatMap((side) => [
          extrude(
            polygon([
              [half - 0.45, 1.5],
              [half - 0.2, 1.5],
              [half - 0.22, 1.86],
              [half - 0.38, 1.86],
            ]),
            0.34,
          ).translate(side * 1.1, 0, 0),
          extrude(
            polygon([
              [-0.95 * length, 1.62],
              [-0.6 * length, 1.62],
              [-0.66 * length, 1.86],
              [-0.9 * length, 1.84],
            ]),
            0.36,
          ).translate(side * 1.68, 0, 0),
        ]),
      ]),
    );
    add(`glass-${length}`, this.glass, () =>
      extrude(
        polygon([
          [-1.35 * length, 1.46],
          [1.95 * length, 1.5],
          [1.05 * length, 2.3],
          [-0.55 * length, 2.3],
        ]),
        2.5,
      ),
    );
    add(`trim-${length}`, this.trim, () =>
      merge([
        // Wheel wells, sills, splitter, diffuser and grille.
        ...[-axle, axle].map((z) => rounded([2.5, 0.75, 1.55], [0, 0.95, z])),
        ...[-1, 1].map((side) =>
          rounded([0.12, 0.2, (axle - 0.8) * 2], [side * 1.58, 0.56, 0], 0.05),
        ),
        rounded([3.05, 0.16, 0.45], [0, 0.56, -half + 0.12]),
        rounded([2.6, 0.34, 0.2], [0, 0.72, half - 0.02]),
        rounded([1.5, 0.22, 0.12], [0, 0.82, -half - 0.02], 0.04),
      ]),
    );
    add(`chrome-${length}`, this.chrome, () =>
      merge([
        ...[-0.85, -0.5, 0.5, 0.85].map((x) =>
          new THREE.CylinderGeometry(0.13, 0.13, 0.3, 14)
            .rotateX(Math.PI / 2)
            .translate(x, 0.72, half + 0.12)
            .toNonIndexed(),
        ),
        rounded([0.7, 0.24, 0.04], [0, 1.2, half + 0.02], 0.015),
      ]),
    );
    add(`head-${length}`, this.headLamp, () =>
      merge([-1, 1].map((x) => rounded([0.78, 0.2, 0.14], [x, 1.02, -half + 0.02], 0.07))),
    );
    add(`tail-${length}`, this.tailLamp, () =>
      merge([
        ...[-1, 1].map((x) => rounded([0.92, 0.2, 0.12], [x, 1.32, half + 0.02], 0.05)),
        rounded([0.9, 0.06, 0.08], [0, 1.4, half + 0.01], 0.02),
      ]),
    );
    const wheels: Wheels = { spinners: [], spokes: [], blurs: [] };
    for (const side of [-1, 1])
      for (const z of [-axle, axle]) {
        const wheel = new THREE.Group();
        wheel.position.set(side * 1.52, WHEEL_RADIUS, z);
        const spinner = new THREE.Group();
        const tyre = new THREE.Mesh(this.tyre, this.rubber);
        tyre.castShadow = tyre.receiveShadow = true;
        const hub = new THREE.Mesh(this.hubDisc, this.dark);
        const spokes = new THREE.Mesh(this.spokes, this.chrome);
        spokes.position.x = side * 0.25;
        spinner.add(tyre, hub, spokes);
        const blur = new THREE.Mesh(this.blurDisc, this.blur);
        blur.position.x = side * 0.26;
        blur.rotation.y = side < 0 ? Math.PI : 0;
        blur.visible = false;
        wheel.add(spinner, blur);
        group.add(wheel);
        wheels.spinners.push(spinner);
        wheels.spokes.push(spokes);
        wheels.blurs.push(blur);
      }
    group.userData.wheels = wheels;
    // Darker patches under all four tyres, drawn in one call.
    const occlusion = new THREE.Mesh(
      this.geometry(`wheel-ao-${length}`, () =>
        merge(
          [-1.52, 1.52].flatMap((x) =>
            [-axle, axle].map((z) => this.ground.clone().scale(1.3, 1, 1.9).translate(x, 0.13, z)),
          ),
        ),
      ),
      this.contact,
    );
    group.add(occlusion);
    const beams = new THREE.Mesh(
      this.geometry(`beams-${length}`, () =>
        merge(
          [-1, 1].map((x) =>
            shaftGeometry(0.18, 1.6, 13, true).rotateX(-0.06).translate(x, 1.02, -half),
          ),
        ),
      ),
      this.beamMaterial,
    );
    const tail = this.groundGlow("#ff1f4f", 0.4);
    tail.position.set(0, 0.15, half + 1);
    tail.scale.set(4.6, 1, 3.4);
    group.add(beams, tail, this.contactShadow(5.2, 8 * length));
    if (!player) {
      // The player has a real spotlight; everyone else gets its pool of light.
      const pool = this.groundGlow("#ffe2b0", 0.3);
      pool.position.set(0, 0.16, -half - 5);
      pool.scale.set(7, 1, 11);
      group.add(pool);
    }
    return group;
  }
}

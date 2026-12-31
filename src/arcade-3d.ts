import * as THREE from "three";
import { getSettings } from "./settings";
import { disposeSharedGraphics, renderWithFov, renderWithSettings } from "./shared-graphics";

/** A point on the game's logical 2D play field, matching the pixels of the flat fallback. */
export type PlayPoint = { x: number; y: number };

type Vec3 = [number, number, number];
type SurfaceOptions = {
  emissive?: number;
  glow?: number;
  metal?: number;
  rough?: number;
  opacity?: number;
};

const UP = new THREE.Vector3(0, 1, 0);

/** Reuses objects between frames so the scene never grows with spawned entities. */
class Pool {
  private readonly items = new Map<string, THREE.Object3D[]>();
  private readonly used = new Map<string, number>();

  constructor(private readonly parent: THREE.Object3D) {}

  begin(): void {
    this.used.clear();
  }

  take(key: string, create: () => THREE.Object3D): THREE.Object3D {
    let list = this.items.get(key);
    if (!list) {
      list = [];
      this.items.set(key, list);
    }
    const index = this.used.get(key) ?? 0;
    this.used.set(key, index + 1);
    let item = list[index];
    if (!item) {
      item = create();
      list.push(item);
      this.parent.add(item);
    }
    item.visible = true;
    return item;
  }

  end(): void {
    for (const [key, list] of this.items) {
      for (let index = this.used.get(key) ?? 0; index < list.length; index += 1) {
        list[index]!.visible = false;
      }
    }
  }
}

export abstract class ArcadeStage {
  protected readonly renderer: THREE.WebGLRenderer;
  protected readonly scene = new THREE.Scene();
  protected readonly camera: THREE.PerspectiveCamera;
  protected readonly pool = new Pool(this.scene);
  protected readonly sun = new THREE.DirectionalLight(0xfff1dd, 2.4);
  protected readonly raycaster = new THREE.Raycaster();
  private readonly geometries = new Map<string, THREE.BufferGeometry>();
  private readonly materials = new Map<string, THREE.MeshStandardMaterial>();
  private readonly labels = new Map<string, THREE.SpriteMaterial>();

  constructor(
    protected readonly canvas: HTMLCanvasElement,
    protected readonly width: number,
    protected readonly height: number,
    fov: number,
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.enabled = true;
    this.camera = new THREE.PerspectiveCamera(fov, width / height, 0.1, 200);
    this.scene.background = new THREE.Color(0x0a1322);
    this.sun.position.set(-7, 14, 9);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.bias = -0.0006;
    const box = this.sun.shadow.camera;
    box.left = box.bottom = -16;
    box.right = box.top = 16;
    box.far = 60;
    this.scene.add(new THREE.HemisphereLight(0xbfdcff, 0x1b1230, 1.3), this.sun);
  }

  protected geometry<T extends THREE.BufferGeometry>(key: string, create: () => T): T {
    let geometry = this.geometries.get(key);
    if (!geometry) {
      geometry = create();
      this.geometries.set(key, geometry);
    }
    return geometry as T;
  }

  protected box(x: number, y: number, z: number): THREE.BufferGeometry {
    return this.geometry(`box:${x}:${y}:${z}`, () => new THREE.BoxGeometry(x, y, z));
  }

  protected sphere(radius: number): THREE.BufferGeometry {
    return this.geometry(`sphere:${radius}`, () => new THREE.SphereGeometry(radius, 24, 16));
  }

  protected cylinder(
    top: number,
    bottom: number,
    height: number,
    sides = 20,
  ): THREE.BufferGeometry {
    return this.geometry(
      `cylinder:${top}:${bottom}:${height}:${sides}`,
      () => new THREE.CylinderGeometry(top, bottom, height, sides),
    );
  }

  protected torus(radius: number, tube: number): THREE.BufferGeometry {
    return this.geometry(
      `torus:${radius}:${tube}`,
      () => new THREE.TorusGeometry(radius, tube, 10, 48),
    );
  }

  protected crystal(radius: number): THREE.BufferGeometry {
    return this.geometry(`crystal:${radius}`, () => new THREE.OctahedronGeometry(radius));
  }

  protected material(color: number, options: SurfaceOptions = {}): THREE.MeshStandardMaterial {
    const key = `${color}:${JSON.stringify(options)}`;
    let material = this.materials.get(key);
    if (!material) {
      material = new THREE.MeshStandardMaterial({
        color,
        emissive: options.emissive ?? 0x000000,
        emissiveIntensity: options.glow ?? 1,
        metalness: options.metal ?? 0.25,
        roughness: options.rough ?? 0.45,
        transparent: options.opacity !== undefined,
        opacity: options.opacity ?? 1,
        depthWrite: options.opacity === undefined,
      });
      this.materials.set(key, material);
    }
    return material;
  }

  protected neon(color: number, glow = 0.8): THREE.MeshStandardMaterial {
    return this.material(color, { emissive: color, glow });
  }

  protected mesh(
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    position: Vec3 = [0, 0, 0],
    parent: THREE.Object3D = this.scene,
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...position);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  /** A camera-facing text label; `size` is its height in world units. */
  protected label(text: string, color: string, size: number): THREE.Sprite {
    const key = `${color}:${text}`;
    let material = this.labels.get(key);
    if (!material) {
      const surface = document.createElement("canvas");
      const context = surface.getContext("2d")!;
      const font = "900 64px system-ui, sans-serif";
      context.font = font;
      surface.width = Math.ceil(context.measureText(text).width) + 48;
      surface.height = 96;
      context.font = font;
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.lineWidth = 10;
      context.strokeStyle = "rgba(4, 10, 22, 0.85)";
      context.strokeText(text, surface.width / 2, 50);
      context.fillStyle = color;
      context.fillText(text, surface.width / 2, 50);
      const map = new THREE.CanvasTexture(surface);
      map.colorSpace = THREE.SRGBColorSpace;
      material = new THREE.SpriteMaterial({
        map,
        depthTest: false,
        transparent: true,
        toneMapped: false,
      });
      material.userData.aspect = surface.width / surface.height;
      this.labels.set(key, material);
    }
    const sprite = this.pool.take(`label:${key}:${size}`, () => {
      const created = new THREE.Sprite(material);
      created.scale.set(size * (material.userData.aspect as number), size, 1);
      created.renderOrder = 10;
      return created;
    });
    return sprite as THREE.Sprite;
  }

  /** Back the camera off along `direction` until every point is on screen. */
  protected frame(target: THREE.Vector3, direction: THREE.Vector3, points: Vec3[]): void {
    // Allow for the player's field-of-view setting, which is applied while rendering.
    const fov = THREE.MathUtils.clamp(this.camera.fov + getSettings().fov - 72, 20, 120);
    const probe = this.camera.clone();
    probe.fov = fov;
    probe.updateProjectionMatrix();
    const offset = direction.clone().normalize();
    const point = new THREE.Vector3();
    let near = 2;
    let far = 120;
    for (let step = 0; step < 24; step += 1) {
      const middle = (near + far) / 2;
      probe.position.copy(target).addScaledVector(offset, middle);
      probe.lookAt(target);
      probe.updateMatrixWorld();
      const fits = points.every((corner) => {
        point.set(...corner).project(probe);
        return Math.abs(point.x) <= 0.99 && Math.abs(point.y) <= 0.99;
      });
      if (fits) far = middle;
      else near = middle;
    }
    this.camera.position.copy(target).addScaledVector(offset, far);
    this.camera.lookAt(target);
  }

  protected aim(clientX: number, clientY: number): THREE.Raycaster {
    const bounds = this.canvas.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((clientX - bounds.left) / bounds.width) * 2 - 1,
      1 - ((clientY - bounds.top) / bounds.height) * 2,
    );
    this.camera.updateMatrixWorld();
    renderWithFov(this.camera, () => this.raycaster.setFromCamera(pointer, this.camera));
    return this.raycaster;
  }

  protected present(): void {
    renderWithSettings(this.renderer, this.scene, this.camera);
  }

  /** Map a pointer onto the play field, or null when it misses. */
  abstract pick(clientX: number, clientY: number): PlayPoint | null;

  dispose(): void {
    disposeSharedGraphics(this.renderer);
    this.scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh || object instanceof THREE.Points)) return;
      (object.geometry as THREE.BufferGeometry).dispose();
    });
    this.geometries.forEach((geometry) => geometry.dispose());
    this.materials.forEach((material) => material.dispose());
    this.labels.forEach((material) => {
      material.map?.dispose();
      material.dispose();
    });
    this.sun.shadow.dispose();
    this.renderer.dispose();
  }
}

/** Build a 3D stage, or return null so the caller can keep the flat canvas drawing. */
export function createArcadeStage<T extends ArcadeStage>(create: () => T): T | null {
  if (typeof WebGL2RenderingContext === "undefined") return null;
  try {
    return create();
  } catch {
    return null;
  }
}

function starField(scene: THREE.Scene, count: number): THREE.Points {
  const positions = new Float32Array(count * 3);
  for (let index = 0; index < count; index += 1) {
    positions.set(
      [((index * 37.7) % 70) - 35, ((index * 17.3) % 22) - 2, -22 - ((index * 7.9) % 16)],
      index * 3,
    );
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const points = new THREE.Points(
    geometry,
    new THREE.PointsMaterial({ color: 0xc7dcff, size: 0.12 }),
  );
  scene.add(points);
  return points;
}

const wrap = (value: number, span: number): number => ((value % span) + span) % span;

export type PrismFrame = {
  distance: number;
  jumpHeight: number;
  playerX: number;
  groundY: number;
  dead: boolean;
  banner: string;
  sky: string;
  ground: string;
  glow: string;
  obstacles: { position: number; kind: "spike" | "block" | "orb"; collected: boolean }[];
};

const PX = 1 / 50;

export class PrismStage extends ArcadeStage {
  private readonly groundMaterial = new THREE.MeshStandardMaterial({
    roughness: 0.6,
    metalness: 0.35,
  });
  private readonly glowMaterial = new THREE.MeshStandardMaterial({ emissiveIntensity: 1.3 });
  private readonly sceneryMaterial = new THREE.MeshStandardMaterial({
    roughness: 0.85,
    flatShading: true,
  });
  private readonly player = new THREE.Group();

  constructor(canvas: HTMLCanvasElement, width: number, height: number) {
    super(canvas, width, height, 40);
    this.mesh(this.box(46, 0.4, 7), this.groundMaterial, [0, -0.2, -1]);
    this.mesh(this.box(46, 2.6, 0.4), this.groundMaterial, [0, -1.7, 2.3]);
    this.mesh(this.box(46, 0.09, 0.09), this.glowMaterial, [0, 0.01, 2.5]);
    this.mesh(this.box(46, 0.06, 0.06), this.glowMaterial, [0, 0.02, -3]);
    const shell = this.material(0x55f0dd, { emissive: 0x17a596, glow: 0.7, metal: 0.5 });
    this.mesh(this.box(0.72, 0.72, 0.72), shell, [0, 0, 0], this.player);
    const core = this.neon(0xeafffb, 0.9);
    this.mesh(this.box(0.3, 0.3, 0.8), core, [0, 0, 0], this.player);
    this.mesh(this.box(0.8, 0.3, 0.3), core, [0, 0, 0], this.player);
    this.scene.add(this.player);
    starField(this.scene, 260);
  }

  pick(): PlayPoint | null {
    return null;
  }

  update(frame: PrismFrame): void {
    (this.scene.background as THREE.Color).set(frame.sky);
    this.groundMaterial.color.set(frame.ground).multiplyScalar(1.6);
    this.glowMaterial.color.set(frame.glow);
    this.glowMaterial.emissive.set(frame.glow);
    this.sceneryMaterial.color.set(frame.sky).lerp(new THREE.Color(frame.glow), 0.22);
    this.frame(new THREE.Vector3(0, 2.6, 0), new THREE.Vector3(0.06, 0.2, 1), [
      [-9.4, 0, 0],
      [9.4, 0, 0],
      [0, 6.6, 0],
      [0, -1.1, 2.5],
    ]);
    const worldX = (screenX: number): number => (screenX - this.width / 2) * PX;
    const travel = frame.distance * PX;

    this.pool.begin();
    for (let index = 0; index < 24; index += 1) {
      const tile = this.pool.take("tile", () =>
        this.mesh(this.box(0.55, 0.02, 4.4), this.glowMaterial),
      );
      tile.position.set(wrap(index * 1.9 - travel, 45.6) - 22.8, 0, -0.6);
      tile.scale.set(0.18, 1, 1);
    }
    for (let index = 0; index < 18; index += 1) {
      const peak = this.pool.take("peak", () =>
        this.mesh(
          this.geometry("peak", () => new THREE.ConeGeometry(1, 1, 5)),
          this.sceneryMaterial,
        ),
      );
      const size = 3 + ((index * 5) % 4);
      peak.scale.set(size * 0.8, size, size * 0.8);
      peak.position.set(wrap(index * 3.3 - travel * 0.12, 59.4) - 29.7, size / 2 - 0.6, -15);
    }
    for (let index = 0; index < 12; index += 1) {
      const pillar = this.pool.take("pillar", () => {
        const group = new THREE.Group();
        this.mesh(this.box(0.5, 1, 0.5), this.sceneryMaterial, [0, 0.5, 0], group);
        this.mesh(this.box(0.56, 0.05, 0.56), this.glowMaterial, [0, 1, 0], group);
        return group;
      });
      pillar.scale.y = 1.2 + ((index * 7) % 5) * 0.5;
      pillar.position.set(wrap(index * 3.9 - travel * 0.45, 46.8) - 23.4, 0, -5.5);
    }

    for (const obstacle of frame.obstacles) {
      const screenX = frame.playerX + obstacle.position - frame.distance;
      if (screenX < -200 || screenX > this.width + 200) continue;
      if (obstacle.kind === "orb") {
        if (obstacle.collected) continue;
        const orb = this.pool.take("orb", () => {
          const group = new THREE.Group();
          const gold = this.material(0xffdd6a, { emissive: 0xe0a21c, glow: 0.9, metal: 0.6 });
          this.mesh(this.crystal(0.24), gold, [0, 0, 0], group);
          this.mesh(this.torus(0.36, 0.025), gold, [0, 0, 0], group);
          return group;
        });
        orb.position.set(worldX(screenX), 112 * PX, 0);
        orb.rotation.y = travel * 1.6 + obstacle.position;
      } else if (obstacle.kind === "block") {
        const block = this.pool.take("block", () => {
          const group = new THREE.Group();
          this.mesh(
            this.box(0.96, 1.04, 1.1),
            this.material(0xf0506c, { emissive: 0x7a1630 }),
            [0, 0.52, 0],
            group,
          );
          this.mesh(this.box(1, 0.1, 1.14), this.neon(0xffb3cb, 0.6), [0, 0.93, 0], group);
          return group;
        });
        block.position.set(worldX(screenX + 24), 0, 0);
      } else {
        const spike = this.pool.take("spike", () => {
          const group = new THREE.Group();
          const cone = this.geometry("spike", () => new THREE.ConeGeometry(0.62, 0.86, 4));
          const pink = this.material(0xff5684, { emissive: 0x8c123f, metal: 0.5, rough: 0.3 });
          this.mesh(cone, pink, [0, 0.43, 0], group).rotation.y = Math.PI / 4;
          return group;
        });
        spike.position.set(worldX(screenX + 23), 0, 0);
      }
    }
    if (frame.banner) {
      this.label(frame.banner, "#fff0f8", 0.9).position.set(0, 4.1, 1);
    }
    this.pool.end();

    this.player.position.set(worldX(frame.playerX), 0.4 + frame.jumpHeight * PX, 0);
    this.player.rotation.z = frame.dead ? -0.8 : frame.jumpHeight > 0 ? -frame.distance * 0.008 : 0;
    this.present();
  }

  override dispose(): void {
    this.groundMaterial.dispose();
    this.glowMaterial.dispose();
    this.sceneryMaterial.dispose();
    super.dispose();
  }
}

export type DescentFrame = {
  distance: number;
  lateral: number;
  ended: boolean;
  shield: boolean;
  magnet: number;
  objects: {
    distance: number;
    lane: number;
    kind: "barrier" | "crystal" | "mine";
    collected: boolean;
  }[];
};

const RUN = 1 / 40;
const TRACK_HALF = 175 * RUN;
const SEGMENTS = 90;
const VIEW_DEPTH = 1800;
const BIOMES = [
  { sky: 0x0d2344, edge: 0x59e8ef, rock: 0x1f3a5c },
  { sky: 0x17362a, edge: 0xa6ef80, rock: 0x2e4c38 },
  { sky: 0x331c42, edge: 0xf0a2ff, rock: 0x49315f },
] as const;

function ribbon(material: THREE.Material): THREE.Mesh {
  const geometry = new THREE.BufferGeometry();
  const vertices = (SEGMENTS + 1) * 2;
  geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(vertices * 3), 3));
  const indices: number[] = [];
  for (let index = 0; index < SEGMENTS; index += 1) {
    const base = index * 2;
    indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }
  geometry.setIndex(indices);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

export class DescentStage extends ArcadeStage {
  private readonly edgeMaterial = new THREE.MeshStandardMaterial({ emissiveIntensity: 1.2 });
  private readonly rockMaterial = new THREE.MeshStandardMaterial({
    roughness: 0.9,
    flatShading: true,
  });
  private readonly road: THREE.Mesh;
  private readonly rails: THREE.Mesh[];
  private readonly ball = new THREE.Group();
  private readonly shield: THREE.Mesh;
  private readonly magnet: THREE.Mesh;

  constructor(canvas: HTMLCanvasElement, width: number, height: number) {
    super(canvas, width, height, 55);
    this.camera.position.set(0, 4.6, 7.2);
    this.camera.lookAt(0, -0.3, -6);
    this.scene.fog = new THREE.Fog(0x0d2344, 24, 62);
    this.road = ribbon(
      new THREE.MeshStandardMaterial({ color: 0x35475c, roughness: 0.55, metalness: 0.4 }),
    );
    this.rails = [ribbon(this.edgeMaterial), ribbon(this.edgeMaterial)];
    this.scene.add(this.road, ...this.rails);
    this.mesh(
      this.sphere(0.6),
      this.material(0x45e8cc, { emissive: 0x0a6a66, metal: 0.55, rough: 0.2 }),
      [0, 0, 0],
      this.ball,
    );
    const band = this.neon(0xe5fff9, 0.7);
    this.mesh(this.torus(0.59, 0.035), band, [0, 0, 0], this.ball);
    this.mesh(this.torus(0.59, 0.035), band, [0, 0, 0], this.ball).rotation.y = Math.PI / 2;
    this.ball.position.y = 0.62;
    this.shield = this.mesh(
      this.sphere(0.82),
      this.material(0x94b7ff, { emissive: 0x5f86ff, opacity: 0.28 }),
      [0, 0.62, 0],
    );
    this.shield.castShadow = false;
    this.magnet = this.mesh(this.torus(1, 0.03), this.neon(0x6effe0), [0, 0.62, 0]);
    this.magnet.rotation.x = Math.PI / 2;
    this.scene.add(this.ball);
    starField(this.scene, 240);
  }

  pick(clientX: number, clientY: number): PlayPoint | null {
    const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
    const hit = this.aim(clientX, clientY).ray.intersectPlane(plane, new THREE.Vector3());
    const bounds = this.canvas.getBoundingClientRect();
    const edge = this.aim(bounds.right, clientY).ray.intersectPlane(plane, new THREE.Vector3());
    if (!hit || !edge) return null;
    // The ball sits at the centre; the visible edge at its depth means full steering.
    return { x: this.width / 2 + (hit.x / edge.x) * (this.width / 2), y: this.height / 2 };
  }

  update(frame: DescentFrame): void {
    const biome = BIOMES[Math.floor(frame.distance / 4200) % BIOMES.length]!;
    (this.scene.background as THREE.Color).set(biome.sky);
    (this.scene.fog as THREE.Fog).color.set(biome.sky);
    this.edgeMaterial.color.set(biome.edge);
    this.edgeMaterial.emissive.set(biome.edge);
    this.rockMaterial.color.set(biome.rock);

    const curve = (depth: number): number =>
      Math.sin((frame.distance + depth) * 0.0018) * 92 +
      Math.sin((frame.distance + depth) * 0.0007) * 54;
    const trackX = (depth: number, lane = 0): number =>
      (curve(depth) - curve(0) + lane - frame.lateral) * RUN;
    const trackY = (depth: number): number => -depth * RUN * 0.09;

    this.shape(this.road, trackX, trackY, -TRACK_HALF, TRACK_HALF, 0);
    this.shape(this.rails[0]!, trackX, trackY, -TRACK_HALF - 0.14, -TRACK_HALF + 0.04, 0.03);
    this.shape(this.rails[1]!, trackX, trackY, TRACK_HALF - 0.04, TRACK_HALF + 0.14, 0.03);

    this.pool.begin();
    const stripeOffset = wrap(frame.distance, 150);
    for (let index = 0; index < 13; index += 1) {
      const depth = index * 150 - stripeOffset;
      const stripe = this.pool.take("stripe", () =>
        this.mesh(this.box(TRACK_HALF * 2, 0.02, 0.12), this.neon(0x5f7d99, 0.5)),
      );
      stripe.position.set(trackX(depth), trackY(depth) + 0.01, -depth * RUN);
      for (const side of [-1, 1]) {
        const pylon = this.pool.take("pylon", () => {
          const group = new THREE.Group();
          this.mesh(this.cylinder(0.12, 0.22, 2.2, 6), this.rockMaterial, [0, 1.1, 0], group);
          this.mesh(this.crystal(0.2), this.edgeMaterial, [0, 2.45, 0], group);
          return group;
        });
        pylon.position.set(
          trackX(depth) + side * (TRACK_HALF + 1.3),
          trackY(depth) - 0.8,
          -depth * RUN,
        );
      }
    }
    for (let index = 0; index < 28; index += 1) {
      const rock = this.pool.take("rock", () =>
        this.mesh(
          this.geometry("rock", () => new THREE.ConeGeometry(1, 1, 5)),
          this.rockMaterial,
        ),
      );
      const depth = wrap(index * 170 - frame.distance * 0.4, 14 * 170);
      const size = 3 + ((index * 7) % 6);
      rock.scale.set(size * 0.7, size, size * 0.7);
      rock.position.set(
        (index % 2 ? 1 : -1) * (11 + ((index * 3) % 8)) - frame.lateral * RUN * 0.4,
        -7 + size / 2 - depth * RUN * 0.09,
        -depth * RUN - 4,
      );
    }

    for (const object of frame.objects) {
      const depth = object.distance - frame.distance;
      if (depth < -40 || depth > VIEW_DEPTH || object.collected) continue;
      const x = trackX(depth, object.lane);
      const y = trackY(depth);
      const z = -depth * RUN;
      if (object.kind === "crystal") {
        const gem = this.pool.take("gem", () =>
          this.mesh(
            this.crystal(0.45),
            this.material(0x81ffe1, { emissive: 0x1fbf98, metal: 0.6, rough: 0.15 }),
          ),
        );
        gem.position.set(x, y + 0.75, z);
        gem.rotation.y = frame.distance * 0.012;
      } else if (object.kind === "mine") {
        const mine = this.pool.take("mine", () => {
          const group = new THREE.Group();
          this.mesh(
            this.sphere(0.45),
            this.material(0xff8c43, { emissive: 0x9a2c0c }),
            [0, 0, 0],
            group,
          );
          const spike = this.geometry("thorn", () => new THREE.ConeGeometry(0.1, 0.34, 8));
          for (const axis of [
            [1, 0, 0],
            [-1, 0, 0],
            [0, 1, 0],
            [0, 0, 1],
            [0, 0, -1],
            [0.7, 0.7, 0],
            [-0.7, 0.7, 0],
          ]) {
            const direction = new THREE.Vector3(...(axis as Vec3)).normalize();
            const thorn = this.mesh(spike, this.neon(0xffe3a3, 0.4), [0, 0, 0], group);
            thorn.position.copy(direction).multiplyScalar(0.55);
            thorn.quaternion.setFromUnitVectors(UP, direction);
          }
          return group;
        });
        mine.position.set(x, y + 0.65, z);
        mine.rotation.y = frame.distance * 0.004;
      } else {
        const barrier = this.pool.take("barrier", () => {
          const group = new THREE.Group();
          this.mesh(
            this.box(1.35, 1.1, 0.6),
            this.material(0xe9516b, { emissive: 0x6c1227 }),
            [0, 0.55, 0],
            group,
          );
          this.mesh(this.box(1.4, 0.12, 0.66), this.neon(0xff9aa7, 0.8), [0, 1.08, 0], group);
          this.mesh(this.box(1.37, 0.12, 0.62), this.neon(0xffd9de, 0.3), [0, 0.55, 0], group);
          return group;
        });
        barrier.position.set(x, y, z);
      }
    }
    if (frame.ended) this.label("DESCENT OVER", "#ecfcff", 0.85).position.set(0, 2.8, 0);
    this.pool.end();

    this.ball.rotation.x = -frame.distance * RUN * 1.4;
    this.shield.visible = frame.shield;
    this.magnet.visible = frame.magnet > 0;
    this.magnet.scale.setScalar(1 + frame.magnet * 0.16);
    this.present();
  }

  private shape(
    mesh: THREE.Mesh,
    trackX: (depth: number) => number,
    trackY: (depth: number) => number,
    left: number,
    right: number,
    lift: number,
  ): void {
    const positions = mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
    for (let index = 0; index <= SEGMENTS; index += 1) {
      const depth = -260 + (index / SEGMENTS) * (VIEW_DEPTH + 660);
      const x = trackX(depth);
      const y = trackY(depth) + lift;
      positions.setXYZ(index * 2, x + left, y, -depth * RUN);
      positions.setXYZ(index * 2 + 1, x + right, y, -depth * RUN);
    }
    positions.needsUpdate = true;
    mesh.geometry.computeVertexNormals();
  }

  override dispose(): void {
    (this.road.material as THREE.Material).dispose();
    this.edgeMaterial.dispose();
    this.rockMaterial.dispose();
    super.dispose();
  }
}

export type DefenseKind = "pulse" | "frost" | "cannon" | "tesla" | "beacon";
export type EnemyKind = "drone" | "skitter" | "brute" | "wraith" | "boss";

export type DefenseBoard = {
  columns: number;
  rows: number;
  cell: number;
  left: number;
  top: number;
  path: { x: number; y: number }[];
  isPath: (col: number, row: number) => boolean;
};

export type DefenseFrame = {
  time: number;
  breached: boolean;
  towers: {
    x: number;
    y: number;
    kind: DefenseKind;
    level: number;
    color: string;
    range: number;
    selected: boolean;
  }[];
  enemies: {
    x: number;
    y: number;
    kind: EnemyKind;
    slowed: boolean;
    armored: boolean;
    health: number;
    progress: number;
  }[];
  shots: { x: number; y: number; kind: DefenseKind; color: string }[];
};

const ENEMY_LOOK: Record<EnemyKind, { color: number; size: number; bar: number }> = {
  drone: { color: 0xff5878, size: 1, bar: 0.75 },
  skitter: { color: 0x7af0ac, size: 0.82, bar: 0.65 },
  brute: { color: 0xe59b52, size: 1.35, bar: 0.95 },
  wraith: { color: 0xc17cff, size: 1, bar: 0.75 },
  boss: { color: 0xff704f, size: 1.7, bar: 1.4 },
};

export class DefenseStage extends ArcadeStage {
  private readonly towerGroups: THREE.Object3D[] = [];
  private readonly coreCrystal: THREE.Mesh;

  constructor(
    canvas: HTMLCanvasElement,
    width: number,
    height: number,
    private readonly board: DefenseBoard,
  ) {
    super(canvas, width, height, 40);
    const tile = (board.cell - 3) * PX;
    for (let row = 0; row < board.rows; row += 1) {
      for (let col = 0; col < board.columns; col += 1) {
        const path = board.isPath(col, row);
        const thickness = path ? 0.12 : 0.26;
        const [x, , z] = this.world(
          board.left + (col + 0.5) * board.cell,
          board.top + (row + 0.5) * board.cell,
        );
        this.mesh(
          this.box(tile, thickness, tile),
          this.material(path ? 0x39475e : (row + col) % 2 ? 0x1b3c55 : 0x163249, {
            rough: 0.7,
          }),
          [x, thickness - 0.28 - thickness / 2, z],
        );
      }
    }
    this.mesh(
      this.box(board.columns * board.cell * PX + 0.6, 0.3, board.rows * board.cell * PX + 0.6),
      this.material(0x0c1a2b, { metal: 0.5 }),
      [...this.world(board.left + (board.columns * board.cell) / 2, this.boardMiddle(), -0.43)],
    );
    const lane = this.neon(0x45dded, 0.9);
    for (let index = 1; index < board.path.length; index += 1) {
      const from = new THREE.Vector3(
        ...this.world(board.path[index - 1]!.x, board.path[index - 1]!.y),
      );
      const to = new THREE.Vector3(...this.world(board.path[index]!.x, board.path[index]!.y));
      const strip = this.mesh(this.box(1, 0.04, 0.12), lane);
      strip.position.copy(from).lerp(to, 0.5).setY(-0.13);
      strip.scale.x = from.distanceTo(to) + 0.12;
      strip.rotation.y = from.x === to.x ? Math.PI / 2 : 0;
    }
    const start = this.world(board.path[0]!.x, board.path[0]!.y, 0.3);
    const portal = this.mesh(this.torus(0.45, 0.09), this.neon(0x71f0c8), start);
    portal.rotation.y = Math.PI / 2;
    const end = board.path.at(-1)!;
    this.mesh(
      this.cylinder(0.45, 0.55, 0.3, 8),
      this.material(0x8a6b45, { metal: 0.7 }),
      this.world(end.x, end.y, 0),
    );
    this.coreCrystal = this.mesh(
      this.crystal(0.45),
      this.material(0xffcc7c, { emissive: 0xc27a1e, metal: 0.5, rough: 0.2 }),
      this.world(end.x, end.y, 0.75),
    );
  }

  pick(clientX: number, clientY: number): PlayPoint | null {
    const ray = this.aim(clientX, clientY);
    this.scene.updateMatrixWorld();
    const towers = this.towerGroups.filter((group) => group.visible);
    const hit = ray.intersectObjects(towers, true)[0];
    if (hit) {
      let node = hit.object;
      while (node.parent && !towers.includes(node)) node = node.parent;
      return {
        x: node.position.x / PX + this.width / 2,
        y: node.position.z / PX + this.height / 2,
      };
    }
    const point = ray.ray.intersectPlane(new THREE.Plane(UP, 0), new THREE.Vector3());
    return point ? { x: point.x / PX + this.width / 2, y: point.z / PX + this.height / 2 } : null;
  }

  update(frame: DefenseFrame): void {
    const { board } = this;
    const [left, , top] = this.world(board.left, board.top);
    const [right, , bottom] = this.world(
      board.left + board.columns * board.cell,
      board.top + board.rows * board.cell,
    );
    const centre = new THREE.Vector3((left + right) / 2, 0, (top + bottom) / 2);
    this.frame(centre, new THREE.Vector3(0, 1.45, 1), [
      [left - 0.3, 0, top - 0.3],
      [right + 0.3, 0, top - 0.3],
      [left - 0.3, -0.5, bottom + 0.3],
      [right + 0.3, -0.5, bottom + 0.3],
      [left, 1.1, top],
    ]);
    this.coreCrystal.rotation.y = frame.time;
    this.pool.begin();

    for (const tower of frame.towers) {
      const color = new THREE.Color(tower.color).getHex();
      const model = this.pool.take(`tower:${tower.kind}`, () => {
        const group = this.towerModel(tower.kind, color);
        this.towerGroups.push(group);
        return group;
      });
      const [x, , z] = this.world(tower.x, tower.y);
      model.position.set(x, 0, z);
      model.scale.setScalar(1.25);
      const head = model.getObjectByName("head")!;
      const target = frame.enemies.reduce<DefenseFrame["enemies"][number] | null>(
        (best, enemy) =>
          Math.hypot(enemy.x - tower.x, enemy.y - tower.y) <= tower.range &&
          (!best || enemy.progress > best.progress)
            ? enemy
            : best,
        null,
      );
      if (tower.kind === "pulse" || tower.kind === "cannon") {
        head.rotation.y = target ? Math.atan2(target.x - tower.x, target.y - tower.y) : 0;
      } else {
        head.rotation.y = frame.time * 1.4;
      }
      for (let level = 0; level < tower.level; level += 1) {
        const pip = this.pool.take("pip", () =>
          this.mesh(this.sphere(0.07), this.neon(0xfff0b0, 1)),
        );
        pip.position.set(x + (level - (tower.level - 1) / 2) * 0.18, 0.2, z + 0.7);
      }
      if (tower.selected || tower.kind === "beacon") {
        const ringColor = tower.selected ? 0xffde82 : color;
        const ring = this.pool.take(`ring:${ringColor}`, () => {
          const created = this.mesh(
            this.geometry("range", () => new THREE.RingGeometry(0.975, 1, 72)),
            this.material(ringColor, { emissive: ringColor, opacity: 0.75 }),
          );
          created.rotation.x = -Math.PI / 2;
          created.castShadow = false;
          return created;
        });
        ring.position.set(x, 0.03, z);
        ring.scale.setScalar(tower.range * PX);
      }
    }

    for (const enemy of frame.enemies) {
      const look = ENEMY_LOOK[enemy.kind];
      const color = enemy.slowed ? 0xa8c0ff : look.color;
      const model = this.pool.take(`enemy:${enemy.kind}:${color}`, () =>
        this.enemyModel(enemy.kind, color),
      );
      const [x, , z] = this.world(enemy.x, enemy.y);
      const hover = enemy.kind === "wraith" ? 0.3 : 0;
      model.position.set(x, hover + Math.abs(Math.sin(enemy.progress * 0.12)) * 0.07, z);
      const next = this.pathDirection(enemy.progress);
      model.rotation.y = Math.atan2(next.x, next.y);
      model.scale.setScalar(1.2);
      const barY = 1.15 * look.size + hover;
      const back = this.pool.take("bar-back", () =>
        this.mesh(this.box(1, 0.09, 0.05), this.material(0x121721)),
      );
      back.position.set(x, barY, z);
      back.scale.x = look.bar;
      const health = Math.max(0.02, Math.min(1, enemy.health));
      const fill = this.pool.take("bar-fill", () =>
        this.mesh(this.box(1, 0.1, 0.07), this.neon(0x7af0ac, 0.9)),
      );
      fill.position.set(x - (look.bar * (1 - health)) / 2, barY, z + 0.01);
      fill.scale.x = look.bar * health;
      if (enemy.armored) {
        const shell = this.pool.take("armor", () => {
          const created = this.mesh(this.torus(0.42, 0.025), this.neon(0xe0f2ff, 0.4));
          created.rotation.x = Math.PI / 2;
          return created;
        });
        shell.position.set(x, 0.14 + hover, z);
        shell.scale.setScalar(look.size);
      }
    }

    for (const shot of frame.shots) {
      const color = new THREE.Color(shot.color).getHex();
      const radius = shot.kind === "cannon" ? 0.16 : shot.kind === "tesla" ? 0.13 : 0.1;
      const bolt = this.pool.take(`shot:${color}`, () =>
        this.mesh(this.sphere(radius), this.neon(color, 1.6)),
      );
      bolt.position.set(...this.world(shot.x, shot.y, 0.65));
    }

    const [entryX, , entryZ] = this.world(board.path[0]!.x, board.path[0]!.y);
    this.label("ENTRY", "#b8cada", 0.36).position.set(entryX + 0.25, 0.95, entryZ);
    const end = board.path.at(-1)!;
    this.label("CORE", "#ffe0ad", 0.36).position.set(...this.world(end.x, end.y, 1.5));
    if (frame.breached) this.label("CORE BREACHED", "#ffb5bd", 1).position.set(0, 1.8, 0);
    this.pool.end();
    this.present();
  }

  private boardMiddle(): number {
    return this.board.top + (this.board.rows * this.board.cell) / 2;
  }

  private world(x: number, y: number, height = 0): Vec3 {
    return [(x - this.width / 2) * PX, height, (y - this.height / 2) * PX];
  }

  private pathDirection(progress: number): { x: number; y: number } {
    let remaining = progress;
    let direction = { x: 1, y: 0 };
    for (let index = 1; index < this.board.path.length; index += 1) {
      const from = this.board.path[index - 1]!;
      const to = this.board.path[index]!;
      direction = { x: to.x - from.x, y: to.y - from.y };
      remaining -= Math.hypot(direction.x, direction.y);
      if (remaining <= 0) break;
    }
    return direction;
  }

  private towerModel(kind: DefenseKind, color: number): THREE.Group {
    const group = new THREE.Group();
    const steel = this.material(0x40597a, { metal: 0.7, rough: 0.35 });
    const accent = this.material(color, { emissive: color, glow: 0.45, metal: 0.5 });
    this.mesh(this.cylinder(0.42, 0.5, 0.2, 8), steel, [0, 0.1, 0], group);
    this.mesh(this.torus(0.4, 0.035), accent, [0, 0.21, 0], group).rotation.x = Math.PI / 2;
    const head = new THREE.Group();
    head.name = "head";
    group.add(head);
    if (kind === "pulse") {
      this.mesh(this.cylinder(0.18, 0.26, 0.4), steel, [0, 0.4, 0], head);
      this.mesh(this.sphere(0.25), accent, [0, 0.68, 0], head);
      this.mesh(this.box(0.11, 0.11, 0.5), this.neon(0xe7f8ff, 0.5), [0, 0.68, 0.3], head);
    } else if (kind === "frost") {
      this.mesh(this.cylinder(0.12, 0.24, 0.35, 6), steel, [0, 0.37, 0], head);
      this.mesh(this.crystal(0.32), accent, [0, 0.8, 0], head);
      for (const [x, z] of [
        [0.3, 0],
        [-0.3, 0],
        [0, 0.3],
        [0, -0.3],
      ] as const) {
        this.mesh(this.crystal(0.12), accent, [x, 0.5, z], head);
      }
    } else if (kind === "cannon") {
      this.mesh(this.box(0.55, 0.32, 0.55), steel, [0, 0.38, 0], head);
      const barrel = this.mesh(this.cylinder(0.15, 0.2, 0.75), accent, [0, 0.6, 0.25], head);
      barrel.rotation.x = Math.PI / 2 - 0.25;
      this.mesh(this.sphere(0.24), steel, [0, 0.56, -0.05], head);
    } else if (kind === "tesla") {
      this.mesh(this.cylinder(0.07, 0.13, 0.8, 10), steel, [0, 0.6, 0], head);
      for (let ring = 0; ring < 3; ring += 1) {
        const coil = this.mesh(
          this.torus(0.27 - ring * 0.05, 0.04),
          accent,
          [0, 0.42 + ring * 0.22, 0],
          head,
        );
        coil.rotation.x = Math.PI / 2;
      }
      this.mesh(this.sphere(0.15), this.neon(color, 1.3), [0, 1.08, 0], head);
    } else {
      this.mesh(this.cylinder(0.05, 0.22, 0.5, 4), steel, [0, 0.45, 0], head);
      this.mesh(this.crystal(0.24), this.neon(color, 0.9), [0, 0.95, 0], head);
      this.mesh(this.torus(0.34, 0.025), accent, [0, 0.95, 0], head).rotation.x = 1.2;
    }
    return group;
  }

  private enemyModel(kind: EnemyKind, color: number): THREE.Group {
    const group = new THREE.Group();
    const body = new THREE.Group();
    const skin = this.material(color, { emissive: color, glow: 0.28, rough: 0.35 });
    const dark = this.material(0x2a2233, { metal: 0.4 });
    const heavy = kind === "brute" || kind === "boss";
    this.mesh(this.sphere(0.27), skin, [0, 0.35, 0], body).scale.set(heavy ? 1.25 : 1, 0.95, 1);
    for (const side of [-1, 1]) {
      this.mesh(this.sphere(0.075), this.neon(0xfff4d8, 0.7), [side * 0.11, 0.42, 0.23], body);
      this.mesh(this.sphere(0.035), dark, [side * 0.11, 0.42, 0.3], body);
      if (kind === "wraith") {
        const wing = this.mesh(
          this.geometry("wing", () => new THREE.ConeGeometry(0.2, 0.55, 3)),
          skin,
          [side * 0.45, 0.45, -0.05],
          body,
        );
        wing.rotation.z = side * -1.3;
        wing.scale.z = 0.2;
      } else {
        const legs = kind === "skitter" ? 3 : kind === "boss" ? 4 : 2;
        for (let leg = 0; leg < legs; leg += 1) {
          const limb = this.mesh(
            this.box(0.3, 0.07, 0.07),
            dark,
            [side * 0.3, 0.17, -0.18 + (0.36 * leg) / (legs - 1)],
            body,
          );
          limb.rotation.z = side * -0.7;
        }
      }
      if (heavy) {
        const horn = this.mesh(
          this.geometry("horn", () => new THREE.ConeGeometry(0.07, 0.3, 8)),
          this.material(kind === "boss" ? 0xffd28c : 0x8d6748, { metal: 0.6 }),
          [side * 0.2, 0.65, 0.05],
          body,
        );
        horn.rotation.z = side * -0.5;
      }
    }
    body.scale.setScalar(ENEMY_LOOK[kind].size);
    group.add(body);
    return group;
  }
}

export type VaultFrame = {
  time: number;
  turn: string;
  pods: { state: "idle" | "player" | "ai" | "glitch"; text: string; open: boolean }[];
};

export type VaultLayout = {
  left: number;
  top: number;
  stepX: number;
  stepY: number;
  width: number;
  height: number;
};

const POD_COLORS = {
  idle: { body: 0x24415f, rim: 0x5c93b0, text: "#d4f0ff" },
  player: { body: 0x1b6a62, rim: 0x7af0c5, text: "#c6ffeb" },
  ai: { body: 0x1f6284, rim: 0x70d8ff, text: "#c3efff" },
  glitch: { body: 0x84385f, rim: 0xff91b8, text: "#ffd0e1" },
} as const;

export class VaultStage extends ArcadeStage {
  private readonly pods: THREE.Group[] = [];
  private readonly lids: THREE.Group[] = [];

  constructor(
    canvas: HTMLCanvasElement,
    width: number,
    height: number,
    private readonly layout: VaultLayout,
  ) {
    super(canvas, width, height, 40);
    (this.scene.background as THREE.Color).set(0x121a33);
    this.mesh(
      this.box(15, 0.3, 10),
      this.material(0x1a2744, { metal: 0.55, rough: 0.4 }),
      [0, -0.45, 0.3],
    );
    const steel = this.material(0x4a5f80, { metal: 0.75, rough: 0.3 });
    const door = new THREE.Group();
    door.position.set(0, 1.4, -6.2);
    door.scale.setScalar(0.55);
    this.scene.add(door);
    this.mesh(this.cylinder(4.2, 4.2, 0.6, 48), steel, [0, 0, -0.4], door).rotation.x = Math.PI / 2;
    for (const [radius, color] of [
      [4.2, 0x70d8ff],
      [3.1, 0x8a7bff],
      [1.6, 0x7af0c5],
    ] as const) {
      this.mesh(this.torus(radius, 0.09), this.neon(color, 0.7), [0, 0, 0], door);
    }
    for (let spoke = 0; spoke < 4; spoke += 1) {
      const bar = this.mesh(this.box(6, 0.18, 0.18), steel, [0, 0, 0], door);
      bar.rotation.z = (spoke * Math.PI) / 4;
    }

    for (let index = 0; index < 6; index += 1) {
      const pod = new THREE.Group();
      const centre = this.podCentre(index);
      pod.position.set((centre.x - width / 2) * PX, 0, (centre.y - height / 2) * PX);
      pod.userData.index = index;
      this.scene.add(pod);
      this.pods.push(pod);
      const lid = new THREE.Group();
      lid.position.set(0, 0.55, -layout.height * PX * 0.5);
      pod.add(lid);
      this.lids.push(lid);
    }
  }

  pick(clientX: number, clientY: number): PlayPoint | null {
    this.scene.updateMatrixWorld();
    const hit = this.aim(clientX, clientY).intersectObjects(this.pods, true)[0];
    let node = hit?.object ?? null;
    while (node && node.userData.index === undefined) node = node.parent;
    return node ? this.podCentre(node.userData.index as number) : null;
  }

  update(frame: VaultFrame): void {
    this.frame(new THREE.Vector3(0, 0, -0.3), new THREE.Vector3(0, 1.15, 1), [
      [-6.3, 0, -3.6],
      [6.3, 0, -3.6],
      [-6, -0.3, 4.6],
      [6, -0.3, 4.6],
      [0, 3.9, -6.2],
    ]);
    this.pool.begin();
    const w = this.layout.width * PX;
    const d = this.layout.height * PX;
    frame.pods.forEach((state, index) => {
      const pod = this.pods[index]!;
      const lid = this.lids[index]!;
      const look = POD_COLORS[state.state];
      let shell = pod.getObjectByName("shell") as THREE.Mesh | undefined;
      if (!shell) {
        shell = this.mesh(this.box(w, 0.5, d), this.material(look.body), [0, 0.05, 0], pod);
        shell.name = "shell";
        for (const [sx, sz, x, z] of [
          [w, 0.09, 0, d / 2],
          [w, 0.09, 0, -d / 2],
          [0.09, d, w / 2, 0],
          [0.09, d, -w / 2, 0],
        ] as const) {
          this.mesh(this.box(sx, 0.09, sz), this.neon(look.rim), [x, 0.31, z], pod).name = "rim";
        }
        this.mesh(
          this.box(w * 0.86, 0.16, d * 0.8),
          this.material(look.body, { metal: 0.6, rough: 0.25 }),
          [0, -0.12, d * 0.5],
          lid,
        ).name = "cap";
        this.mesh(this.torus(0.35, 0.07), this.neon(look.rim, 0.5), [0, 0, d * 0.5], lid).name =
          "handle";
        lid.getObjectByName("handle")!.rotation.x = Math.PI / 2;
      }
      pod.traverse((node) => {
        if (!(node instanceof THREE.Mesh)) return;
        if (node.name === "rim" || node.name === "handle") node.material = this.neon(look.rim, 0.7);
        if (node.name === "shell" || node.name === "cap") {
          node.material = this.material(look.body, { metal: 0.6, rough: 0.3 });
        }
      });
      lid.rotation.x = state.open ? -1.75 : 0;
      pod.position.x =
        (this.podCentre(index).x - this.width / 2) * PX +
        (state.state === "glitch" ? Math.sin(frame.time * 30) * 0.05 : 0);
      if (state.open) {
        const glitch = state.state === "glitch";
        const prize = this.pool.take(glitch ? "glitch" : "prize", () =>
          this.mesh(
            glitch
              ? this.geometry("glitch", () => new THREE.IcosahedronGeometry(0.55, 0))
              : this.crystal(0.5),
            glitch
              ? this.material(0xff4f8b, { emissive: 0xb0104c, metal: 0.4 })
              : this.material(0x9fffe0, { emissive: 0x17a57c, metal: 0.6, rough: 0.15 }),
          ),
        );
        prize.position.set(pod.position.x, 0.95 + Math.sin(frame.time * 3) * 0.08, pod.position.z);
        prize.rotation.y = frame.time * (glitch ? 4 : 1.5);
      }
      this.label(state.text, look.text, 0.55).position.set(
        pod.position.x,
        0.65,
        pod.position.z + d * 0.55,
      );
    });
    this.label("MYSTERY VAULT · PLAYER VS AI", "#e7f8ff", 0.75).position.set(0, 0.4, -3.4);
    this.label(frame.turn, "#c7fce9", 0.55).position.set(0, 0.3, 4.25);
    this.pool.end();
    this.present();
  }

  private podCentre(index: number): PlayPoint {
    return {
      x: this.layout.left + (index % 3) * this.layout.stepX + this.layout.width / 2,
      y: this.layout.top + Math.floor(index / 3) * this.layout.stepY + this.layout.height / 2,
    };
  }
}

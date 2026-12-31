import { renderWithFov } from "./shared-graphics";
import * as THREE from "three";
import { animateWheels, CarFactory } from "./night-car";
import { instanced, NightScenery, type NightBlock } from "./night-scenery";
import { createSurfaces } from "./night-surfaces";
import { node, type LibraryGame } from "./library-shared";
import {
  asphaltTextures,
  facadeTextures,
  frondGeometry,
  MOON_DIRECTION,
  MOONLIGHT_DIRECTION,
  NightPipeline,
  ParticleSystem,
  pavingTextures,
  radialTexture,
  rainStreaks,
  shaftGeometry,
  shaftMaterial,
  skyTexture,
  subsurface,
  waterNormalTexture,
  worldSurface,
} from "./night-graphics";
import { type NightQuality } from "./night-noise";
import { audioLevel, getSettings, onSettingsChange, updateSettings } from "./settings";

type Upgrade = "engine" | "turbo" | "tyres" | "brakes" | "armour";
type Car = {
  name: string;
  price: number;
  speed: number;
  acceleration: number;
  handling: number;
  shape: number;
  color: string;
};
type Event = {
  name: string;
  type: string;
  difficulty: string;
  reputation: number;
  prize: number;
  laps: number;
  opponents: number;
};
export const NIGHT_CARS: readonly Car[] = [
  {
    name: "Dusk GT",
    price: 0,
    speed: 42,
    acceleration: 19,
    handling: 1,
    shape: 1,
    color: "#fb458f",
  },
  {
    name: "Palm Coupe",
    price: 2500,
    speed: 49,
    acceleration: 23,
    handling: 1.12,
    shape: 0.88,
    color: "#49e6dc",
  },
  {
    name: "Tide Runner",
    price: 6500,
    speed: 56,
    acceleration: 26,
    handling: 1.2,
    shape: 1.12,
    color: "#e4b7ff",
  },
  {
    name: "Vesper XR",
    price: 12000,
    speed: 64,
    acceleration: 30,
    handling: 1.28,
    shape: 0.78,
    color: "#ffb84f",
  },
];
export const NIGHT_EVENTS: readonly Event[] = [
  {
    name: "Boulevard Sprint",
    type: "Sprint",
    difficulty: "Rookie",
    reputation: 0,
    prize: 10000,
    laps: 5,
    opponents: 2,
  },
  {
    name: "Afterglow Circuit",
    type: "Circuit",
    difficulty: "Street",
    reputation: 2,
    prize: 18000,
    laps: 6,
    opponents: 3,
  },
  {
    name: "Midnight Clock",
    type: "Time trial",
    difficulty: "Street",
    reputation: 4,
    prize: 20000,
    laps: 5,
    opponents: 0,
  },
  {
    name: "Sideways Social",
    type: "Drift challenge",
    difficulty: "Pro",
    reputation: 6,
    prize: 25000,
    laps: 5,
    opponents: 1,
  },
  {
    name: "Coastline Crown",
    type: "Boss duel",
    difficulty: "Elite",
    reputation: 10,
    prize: 36000,
    laps: 6,
    opponents: 1,
  },
];
export function nightUpgradeCost(level: number): number {
  if (!Number.isInteger(level) || level < 0 || level > 4) throw new Error("Invalid upgrade level");
  return 500 * (level + 1);
}
export function nightCarStats(car: Car, upgrades: Record<Upgrade, number>) {
  return {
    speed: car.speed + upgrades.engine * 3,
    acceleration: car.acceleration + upgrades.engine * 2,
    handling: car.handling + upgrades.tyres * 0.1,
    braking: 24 + upgrades.brakes * 5,
    nitro: 1 + upgrades.turbo * 0.2,
    armour: 1 + upgrades.armour * 0.2,
  };
}
export function nightRacePayout(prize: number, position: number): number {
  if (!Number.isFinite(prize) || prize < 0 || !Number.isInteger(position) || position < 1)
    throw new Error("Invalid race result");
  return Math.round(prize * (position === 1 ? 1 : position === 2 ? 0.6 : 0.35));
}
export function nightEventUnlocked(event: Event, reputation: number): boolean {
  return reputation >= event.reputation;
}

type Save = {
  money: number;
  reputation: number;
  owned: number[];
  car: number;
  upgrades: Record<Upgrade, number>;
  paint: string;
  glow: string;
};
const initialSave = (): Save => ({
  money: 1200,
  reputation: 0,
  owned: [0],
  car: 0,
  upgrades: { engine: 0, turbo: 0, tyres: 0, brakes: 0, armour: 0 },
  paint: "#fb458f",
  glow: "#ff58bf",
});
const SAVE_KEY = "neon-coast-nights-v1";
function loadSave(): Save {
  const fallback = initialSave();
  try {
    const data: unknown = JSON.parse(localStorage.getItem(SAVE_KEY) ?? "null");
    if (!data || typeof data !== "object") return fallback;
    const s = data as Partial<Save>;
    if (
      !Number.isSafeInteger(s.money) ||
      s.money! < 0 ||
      !Number.isSafeInteger(s.reputation) ||
      s.reputation! < 0 ||
      !Array.isArray(s.owned) ||
      !s.owned.includes(0) ||
      !s.owned.every((i) => Number.isInteger(i) && i >= 0 && i < NIGHT_CARS.length) ||
      !Number.isInteger(s.car) ||
      !s.owned.includes(s.car!) ||
      !s.upgrades ||
      !(["engine", "turbo", "tyres", "brakes", "armour"] as const).every(
        (key) =>
          Number.isInteger(s.upgrades![key]) && s.upgrades![key] >= 0 && s.upgrades![key] <= 5,
      ) ||
      !/^#[0-9a-f]{6}$/i.test(s.paint ?? "") ||
      !/^#[0-9a-f]{6}$/i.test(s.glow ?? "")
    )
      return fallback;
    return s as Save;
  } catch {
    return fallback;
  }
}
function button(label: string, action: () => void, className = "nr-button"): HTMLButtonElement {
  const b = node("button", className, label);
  b.type = "button";
  b.addEventListener("click", action);
  return b;
}
export type NightPoint = { x: number; z: number };
export const NIGHT_ROUTE: readonly NightPoint[] = [
  { x: 0, z: -120 },
  { x: -120, z: -120 },
  { x: -120, z: -240 },
  { x: 120, z: -240 },
  { x: 120, z: -60 },
  { x: -240, z: -60 },
  { x: -240, z: 120 },
  { x: 120, z: 120 },
  { x: 120, z: 0 },
  { x: 0, z: 0 },
];
export const NIGHT_TIME_LIMIT = 540;
const grid = [-240, -180, -120, -60, 0, 60, 120];
const nearestRoad = (value: number): number =>
  Math.max(-240, Math.min(120, Math.round(value / 60) * 60));
const distance = (a: NightPoint, b: NightPoint): number => Math.hypot(b.x - a.x, b.z - a.z);
function roadProjection(point: NightPoint): { point: NightPoint; vertical: boolean } {
  const x = nearestRoad(point.x),
    z = nearestRoad(point.z);
  return Math.abs(x - point.x) <= Math.abs(z - point.z)
    ? { point: { x, z: point.z }, vertical: true }
    : { point: { x: point.x, z }, vertical: false };
}
function simplifyRoute(points: NightPoint[]): NightPoint[] {
  const result: NightPoint[] = [];
  for (const point of points) {
    if (result.length && distance(result[result.length - 1]!, point) < 0.01) continue;
    while (result.length >= 2) {
      const a = result[result.length - 2]!,
        b = result[result.length - 1]!;
      const ux = b.x - a.x,
        uz = b.z - a.z,
        vx = point.x - b.x,
        vz = point.z - b.z;
      if (Math.abs(ux * vz - uz * vx) > 0.01 || ux * vx + uz * vz <= 0) break;
      result.pop();
    }
    result.push(point);
  }
  return result;
}
/** Finds a shortest path using the city streets, with short access segments to the road. */
export function nightRoadRoute(start: NightPoint, destination: NightPoint): NightPoint[] {
  const from = roadProjection(start),
    to = roadProjection(destination);
  const starts = grid.map((v) =>
    from.vertical ? { x: from.point.x, z: v } : { x: v, z: from.point.z },
  );
  const ends = grid.map((v) => (to.vertical ? { x: to.point.x, z: v } : { x: v, z: to.point.z }));
  const candidates: NightPoint[][] = [];
  if (
    (from.vertical && to.vertical && from.point.x === to.point.x) ||
    (!from.vertical && !to.vertical && from.point.z === to.point.z)
  )
    candidates.push([start, from.point, to.point, destination]);
  for (const a of starts)
    for (const b of ends) {
      candidates.push([start, from.point, a, { x: b.x, z: a.z }, b, to.point, destination]);
      candidates.push([start, from.point, a, { x: a.x, z: b.z }, b, to.point, destination]);
    }
  let best: NightPoint[] = [];
  let bestLength = Infinity;
  for (const candidate of candidates) {
    const path = simplifyRoute(candidate);
    const length = path.slice(1).reduce((sum, point, i) => sum + distance(path[i]!, point), 0);
    if (
      length < bestLength - 0.01 ||
      (Math.abs(length - bestLength) < 0.01 && path.length < best.length)
    ) {
      best = path;
      bestLength = length;
    }
  }
  return best;
}
export function nightRouteDistance(path: readonly NightPoint[]): number {
  return path.slice(1).reduce((sum, point, i) => sum + distance(path[i]!, point), 0);
}
export function nightTurnPrompt(path: readonly NightPoint[]): string {
  if (path.length < 2) return "You have arrived";
  for (let i = 1; i < path.length - 1; i++) {
    const a = path[i - 1]!,
      b = path[i]!,
      c = path[i + 1]!;
    const cross = (b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x);
    if (Math.abs(cross) > 0.01) {
      const metres = Math.round(nightRouteDistance(path.slice(0, i + 1)) / 10) * 10;
      return `Turn ${cross > 0 ? "right" : "left"} ${metres < 10 ? "now" : `in ${metres} m`}`;
    }
  }
  return "Continue straight";
}
const route = NIGHT_ROUTE.map((point) => new THREE.Vector3(point.x, 0, point.z));
type Rival = {
  mesh: THREE.Group;
  checkpoint: number;
  lap: number;
  progress: number;
  done: boolean;
  speed: number;
};
type Race = {
  event: Event;
  countdown: number;
  elapsed: number;
  checkpoint: number;
  lap: number;
  rivals: Rival[];
  drift: number;
};

class NightRacer implements LibraryGame {
  readonly element = node("section", "night-racer");
  private readonly canvas = node("canvas", "nr-canvas");
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(60, 1, 0.3, 900);
  private readonly renderer: THREE.WebGLRenderer;
  private readonly car = new THREE.Group();
  private readonly keys = new Set<string>();
  private readonly hud = node("div", "nr-hud");
  private readonly speedLabel = node("div", "nr-speed");
  private readonly objective = node("div", "nr-objective");
  private readonly navigation = node("div", "nr-navigation");
  private readonly navArrow = node("div", "nr-nav-arrow", "▲");
  private readonly navDistance = node("strong", "nr-nav-distance");
  private readonly navPrompt = node("span", "nr-nav-prompt");
  private readonly navWarning = node("span", "nr-nav-warning");
  private readonly routeLines: THREE.Mesh[] = [];
  private navPath: NightPoint[] = [];
  private guidancePath: NightPoint[] = [];
  private navRefresh = 0;
  private lastCheckpoint = new THREE.Vector3(0, 0, 12);
  private readonly map = node("canvas", "nr-map");
  private readonly panel = node("section", "nr-panel");
  private readonly marker = new THREE.Group();
  private readonly beacon = new THREE.Group();
  private readonly traffic: {
    mesh: THREE.Group;
    axis: "x" | "z";
    offset: number;
    speed: number;
  }[] = [];
  private readonly blocks: (NightBlock & { w: number; d: number })[] = [];
  private readonly surfaces = createSurfaces();
  private readonly cars: CarFactory;
  private scenery!: NightScenery;
  /** Camera angle of the turntable while the garage is open, otherwise null. */
  private showroom: number | null = null;
  private save = loadSave();
  private active = false;
  private frame = 0;
  private previous = 0;
  private time = 0;
  private speed = 0;
  private heading = 0;
  private travelHeading = 0;
  private nitro = 100;
  private race: Race | null = null;
  private sound: AudioContext | null = null;
  private oscillator: OscillatorNode | null = null;
  private gain: GainNode | null = null;
  private muted = true;
  private collisionCooldown = 0;
  private quality: NightQuality = getSettings().graphics;
  private resolution = getSettings().resolution;
  private readonly qualityButton = button("", () => this.toggleQuality(), "nr-button nr-quality");
  private readonly pipeline: NightPipeline;
  private sky: THREE.DataTexture | null = null;
  private environment: THREE.WebGLRenderTarget | null = null;
  private readonly moonlight = new THREE.DirectionalLight("#b9c4ff", 2.4);
  private readonly headlight = new THREE.SpotLight("#ffe9c4", 500, 70, 0.55, 0.7);
  private readonly mirrors: THREE.Object3D[] = [];
  private readonly waterDrift = { value: new THREE.Vector2() };
  private readonly scatterLight = { value: new THREE.Vector3() };
  private readonly smoke = new ParticleSystem(900, false);
  private readonly sparks = new ParticleSystem(500, true);
  private readonly rain = rainStreaks();
  private readonly streetShaft = shaftMaterial("#ffc98a", 0.17);
  private readonly headShaft = shaftMaterial("#cfe0ff", 0.11);
  private readonly contactMap = radialTexture();
  private readonly focus = new THREE.Vector2(0.5, 0.35);
  private blur = 0;
  private turn = 0;

  constructor(onBack: () => void) {
    this.element.setAttribute("aria-label", "Neon Coast Nights");
    this.canvas.setAttribute("aria-label", "Night city driving view");
    this.element.append(this.canvas);
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.25;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene.environmentIntensity = 1.8;
    this.scene.fog = new THREE.Fog(new THREE.Color().setRGB(0.14, 0.05, 0.18), 130, 430);
    this.scene.add(new THREE.HemisphereLight("#9db8ff", "#5a2a5c", 1.1));
    const shadow = this.moonlight.shadow;
    shadow.mapSize.set(2048, 2048);
    Object.assign(shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, far: 320 });
    shadow.radius = 4;
    shadow.bias = -0.0004;
    shadow.normalBias = 0.35;
    this.scene.add(this.moonlight, this.moonlight.target);
    this.headlight.position.set(0, 1.6, -2.6);
    this.headlight.target.position.set(0, 0, -22);
    this.pipeline = new NightPipeline(this.renderer, this.scene, this.camera, this.mirrors);
    this.cars = new CarFactory(this.surfaces, this.contactMap, this.headShaft, this.scatterLight);
    this.buildWorld();
    this.makeCar();
    this.scene.add(this.car, this.smoke.points, this.sparks.points, this.rain);
    this.car.position.set(0, 0, 12);
    this.camera.position.set(0, 7.5, 27);
    this.camera.lookAt(0, 3, 12);
    this.applyQuality(this.quality);
    onSettingsChange((settings) => {
      if (
        settings.graphics !== this.quality ||
        settings.resolution !== this.resolution ||
        this.rain.visible !==
          (settings.graphics === "high" && settings.particles && !settings.reducedMotion)
      ) {
        this.resolution = settings.resolution;
        this.applyQuality(settings.graphics);
      }
      if (this.gain) this.gain.gain.value = 0.025 * audioLevel("sfx");
    });
    const top = node("div", "nr-top");
    const brand = node("div", "nr-brand");
    brand.append(
      node("small", "", "WELCOME TO"),
      node("strong", "", "NEON COAST"),
      node("span", "", "NIGHTS / FREE ROAM"),
    );
    const actions = node("div", "nr-actions");
    actions.append(
      button("☎ ORGANISER", () => this.organiser()),
      button("GARAGE", () => this.garage()),
      button("SOUND OFF", () => this.toggleSound(), "nr-button nr-sound"),
      this.qualityButton,
      button("FULLSCREEN · F", () => this.fullscreen()),
      button("EXIT", onBack, "nr-button nr-exit"),
    );
    top.append(brand, actions);
    this.navigation.setAttribute("aria-label", "Navigation to destination");
    const navText = node("div", "nr-nav-text");
    navText.append(this.navDistance, this.navPrompt, this.navWarning);
    this.navigation.append(
      this.navArrow,
      navText,
      button("RESET · R", () => this.resetToCheckpoint(), "nr-button nr-reset"),
    );
    this.hud.append(top, this.objective, this.navigation);
    this.map.width = 160;
    this.map.height = 160;
    this.map.setAttribute("aria-label", "Heading-up minimap showing the route and destination");
    const bottom = node("div", "nr-bottom");
    const left = node("div", "nr-map-wrap");
    left.append(this.map, node("span", "", "COAST / LIVE"));
    bottom.append(left, this.speedLabel);
    this.hud.append(bottom);
    const hint = node(
      "div",
      "nr-hint",
      "WASD / ARROWS DRIVE  ·  SPACE DRIFT  ·  SHIFT NITRO  ·  E MEET  ·  R RESET  ·  F FULLSCREEN",
    );
    this.hud.append(hint);
    const touch = node("div", "nr-touch");
    for (const [label, key, name] of [
      ["◀", "a", "Steer left"],
      ["▶", "d", "Steer right"],
      ["DRIFT", " ", "Handbrake"],
      ["NITRO", "shift", "Nitro"],
      ["▼", "s", "Brake or reverse"],
      ["▲", "w", "Accelerate"],
    ] as const) {
      const b = button(label, () => {}, "nr-touch-button");
      b.setAttribute("aria-label", name);
      b.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        b.setPointerCapture(e.pointerId);
        this.keys.add(key);
      });
      for (const type of ["pointerup", "pointercancel", "lostpointercapture"])
        b.addEventListener(type, () => this.keys.delete(key));
      touch.append(b);
    }
    this.panel.hidden = true;
    this.panel.setAttribute("aria-label", "Game menu");
    this.element.append(this.hud, touch, this.panel);
  }
  private persist(): void {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(this.save));
    } catch {
      /* Storage can be unavailable. */
    }
  }
  private buildWorld(): void {
    const paving = pavingTextures(),
      asphalt = asphaltTextures(),
      reflection = this.pipeline.reflection;
    const surfaces = this.surfaces;
    const paved = (color: string, metres: number) =>
      worldSurface(
        new THREE.MeshStandardMaterial({
          color,
          map: paving.map,
          normalMap: paving.normalMap,
          roughnessMap: paving.roughnessMap,
          roughness: 1,
        }),
        metres,
        // Rain films the paving, so it mirrors a little too.
        { reflection, mirror: 0.3 },
      );
    const concrete = (color: string, baseAO?: number) =>
      worldSurface(
        new THREE.MeshStandardMaterial({ ...surfaces.concrete, color, roughness: 1 }),
        7,
        { baseAO },
      );
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(800, 800), paved("#6b6486", 12));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.07;
    ground.receiveShadow = true;
    this.mirrors.push(ground);
    this.scene.add(ground);
    const ocean = new THREE.Mesh(
      new THREE.PlaneGeometry(300, 800),
      worldSurface(
        new THREE.MeshStandardMaterial({
          color: "#0b3f4c",
          metalness: 0.5,
          roughness: 0.16,
          normalMap: waterNormalTexture(),
          normalScale: new THREE.Vector2(0.6, 0.6),
        }),
        44,
        { drift: this.waterDrift, reflection },
      ),
    );
    ocean.rotation.x = -Math.PI / 2;
    ocean.position.set(342, 0, 0);
    ocean.receiveShadow = true;
    this.mirrors.push(ocean);
    this.scene.add(ocean);
    const beach = new THREE.Mesh(
      new THREE.PlaneGeometry(55, 800),
      worldSurface(new THREE.MeshStandardMaterial({ ...surfaces.sand, roughness: 1 }), 6),
    );
    beach.rotation.x = -Math.PI / 2;
    beach.position.set(165, 0, 0);
    beach.receiveShadow = true;
    this.scene.add(beach);
    const roadMat = worldSurface(
      new THREE.MeshStandardMaterial({
        map: asphalt.map,
        normalMap: asphalt.normalMap,
        roughnessMap: asphalt.roughnessMap,
        roughness: 1,
        metalness: 0.15,
      }),
      34,
      { reflection, mirror: 0.85 },
    );
    // Worn road paint shares the asphalt's grain.
    const stripeMat = worldSurface(
      new THREE.MeshStandardMaterial({
        color: "#f6d8b8",
        emissive: "#5a4636",
        normalMap: asphalt.normalMap,
        roughnessMap: asphalt.roughnessMap,
        roughness: 0.55,
      }),
      34,
    );
    const roads = new THREE.InstancedMesh(new THREE.BoxGeometry(18, 0.12, 720), roadMat, 14);
    const lines = new THREE.InstancedMesh(new THREE.BoxGeometry(0.18, 0.03, 5), stripeMat, 14 * 60);
    const dummy = new THREE.Object3D();
    let ri = 0,
      li = 0;
    for (let i = -4; i <= 2; i++)
      for (const horizontal of [false, true]) {
        dummy.position.set(horizontal ? 0 : i * 60, 0, horizontal ? i * 60 : 0);
        dummy.rotation.set(0, horizontal ? Math.PI / 2 : 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        roads.setMatrixAt(ri++, dummy.matrix);
        for (let j = -30; j < 30; j++) {
          dummy.position.set(horizontal ? j * 12 : i * 60, 0.09, horizontal ? i * 60 : j * 12);
          dummy.updateMatrix();
          lines.setMatrixAt(li++, dummy.matrix);
        }
      }
    roads.receiveShadow = lines.receiveShadow = true;
    this.mirrors.push(roads);
    this.scene.add(roads, lines);
    const facade = facadeTextures();
    const buildings = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      worldSurface(
        new THREE.MeshStandardMaterial({
          ...facade,
          emissive: "#ffffff",
          emissiveIntensity: 1.5,
          roughness: 1,
          metalness: 0.25,
        }),
        14,
        { baseAO: 9 },
      ),
      25,
    );
    const sidewalks = new THREE.InstancedMesh(
      new THREE.BoxGeometry(42, 0.18, 42),
      paved("#a08aa6", 8),
      25,
    );
    buildings.castShadow = buildings.receiveShadow = sidewalks.receiveShadow = true;
    const tints = ["#ffffff", "#ffc9e2", "#bfe4ff", "#d9ccff"].map((c) => new THREE.Color(c));
    let index = 0;
    for (let x = -4; x < 1; x++)
      for (let z = -4; z < 1; z++) {
        const bx = x * 60 + 30,
          bz = z * 60 + 30,
          height = 15 + ((x * x * 7 + z * z * 13 + 80) % 55);
        dummy.position.set(bx, height / 2, bz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(35, height, 35);
        dummy.updateMatrix();
        buildings.setMatrixAt(index, dummy.matrix);
        buildings.setColorAt(index, tints[index % tints.length]!);
        dummy.position.y = 0;
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        sidewalks.setMatrixAt(index++, dummy.matrix);
        this.blocks.push({ x: bx, z: bz, w: 19, d: 19, height });
      }
    this.mirrors.push(sidewalks);
    this.scene.add(buildings, sidewalks);
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(12, 1.2, 650), concrete("#6d6786"));
    bridge.position.set(145, 12, 0);
    bridge.castShadow = bridge.receiveShadow = true;
    this.scene.add(bridge);
    const supportGeometry = new THREE.BoxGeometry(2, 12, 2),
      supportMaterial = concrete("#7a748e", 7);
    for (let z = -300; z <= 300; z += 60) {
      const support = new THREE.Mesh(supportGeometry, supportMaterial);
      support.position.set(145, 6, z);
      support.castShadow = support.receiveShadow = true;
      this.scene.add(support);
    }
    const neon = ["#ff47a6", "#50f9e4", "#b487ff", "#ffb45e"];
    const signCanvas = document.createElement("canvas");
    signCanvas.width = 256;
    signCanvas.height = 64;
    const signContext = signCanvas.getContext("2d")!;
    signContext.fillStyle = "#20112c";
    signContext.fillRect(0, 0, 256, 64);
    signContext.fillStyle = "#ff78c4";
    signContext.font = "bold 38px sans-serif";
    signContext.textAlign = "center";
    signContext.fillText("LUNA  •  CLUB", 128, 45);
    const signTexture = new THREE.CanvasTexture(signCanvas);
    signTexture.colorSpace = THREE.SRGBColorSpace;
    const signs: { position: THREE.Vector3; color: string }[] = [];
    for (let i = 0; i < 16; i++) {
      const x = -210 + (i % 4) * 60,
        z = -210 + Math.floor(i / 4) * 60;
      const sign = new THREE.Mesh(
        new THREE.BoxGeometry(18, 4, 0.35),
        new THREE.MeshBasicMaterial({
          map: signTexture,
          color: new THREE.Color(neon[i % neon.length]).multiplyScalar(2.6),
        }),
      );
      sign.position.set(x, 12 + (i % 3) * 6, z + 18);
      signs.push({ position: sign.position, color: neon[i % neon.length]! });
      this.scene.add(sign);
    }
    const poleGeo = new THREE.CylinderGeometry(0.13, 0.16, 8, 5),
      poleMat = new THREE.MeshStandardMaterial({
        ...surfaces.metal,
        color: "#8a849c",
        roughness: 0.8,
        metalness: 0.75,
      });
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, 66),
      bulbs = new THREE.InstancedMesh(
        new THREE.SphereGeometry(0.45, 6, 4),
        new THREE.MeshBasicMaterial({ color: new THREE.Color("#ffe2b7").multiplyScalar(5) }),
        66,
      );
    poles.castShadow = poles.receiveShadow = true;
    const shafts = new THREE.InstancedMesh(shaftGeometry(0.4, 4.6, 8), this.streetShaft, 66),
      pools = new THREE.InstancedMesh(
        new THREE.PlaneGeometry(16, 16).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({
          color: "#ffb56b",
          map: this.contactMap,
          transparent: true,
          opacity: 0.2,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
        66,
      );
    index = 0;
    dummy.scale.set(1, 1, 1);
    for (let z = -300; z <= 300; z += 60)
      for (let x = -240; x <= 60; x += 60) {
        dummy.position.set(x + 11, 4, z + 11);
        dummy.updateMatrix();
        poles.setMatrixAt(index, dummy.matrix);
        dummy.position.y = 8;
        dummy.updateMatrix();
        bulbs.setMatrixAt(index, dummy.matrix);
        shafts.setMatrixAt(index, dummy.matrix);
        dummy.position.y = 0.14;
        dummy.updateMatrix();
        pools.setMatrixAt(index++, dummy.matrix);
      }
    this.scene.add(poles, bulbs, shafts, pools);
    this.plantPalms();
    this.addPedestrians();
    this.scenery = new NightScenery({
      blocks: this.blocks,
      signs,
      surfaces,
      asphalt,
      radial: this.contactMap,
      reflection,
      scatterLight: this.scatterLight,
      lampShaft: this.streetShaft,
    });
    this.mirrors.push(...this.scenery.unmirrored);
    this.scene.add(this.scenery.group);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(2.4, 0.12, 8, 32),
      new THREE.MeshBasicMaterial({ color: "#ff4bb6" }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.25;
    this.marker.add(ring);
    const body = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.5, 1.2, 4, 12),
      new THREE.MeshStandardMaterial({ ...surfaces.fabric, color: "#ff79ad", roughness: 1 }),
    );
    body.position.y = 1.5;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.4), this.skin());
    head.position.y = 2.7;
    body.castShadow = body.receiveShadow = head.castShadow = head.receiveShadow = true;
    // A street lamp's pool of light picks the organiser out.
    const spot = new THREE.Mesh(shaftGeometry(0.3, 2.6, 8), this.streetShaft);
    spot.position.y = 8;
    const pool = this.cars.groundGlow("#ffb56b", 0.35);
    pool.position.y = 0.16;
    pool.scale.set(8, 1, 8);
    this.marker.add(body, head, spot, pool, this.cars.contactShadow(2.4, 2.4));
    this.marker.position.set(10, 0, -8);
    this.scene.add(this.marker);
    const archMat = new THREE.MeshBasicMaterial({
      color: "#60ffdf",
      transparent: true,
      opacity: 0.8,
    });
    const arch = new THREE.Mesh(new THREE.TorusGeometry(5, 0.2, 8, 32), archMat);
    arch.position.y = 5;
    this.beacon.add(arch);
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(2.2, 2.2, 55, 12, 1, true),
      new THREE.MeshBasicMaterial({
        color: "#60ffdf",
        transparent: true,
        opacity: 0.13,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    beam.position.y = 27.5;
    this.beacon.add(beam);
    const haze = new THREE.Mesh(shaftGeometry(0.6, 6, 22), this.streetShaft);
    haze.position.y = 22;
    const landing = this.cars.groundGlow("#60ffdf", 0.45);
    landing.position.y = 0.17;
    landing.scale.set(14, 1, 14);
    this.beacon.add(haze, landing);
    for (const x of [-5, 5]) {
      const pillar = new THREE.Mesh(
        new THREE.BoxGeometry(0.35, 18, 0.35),
        new THREE.MeshBasicMaterial({ color: "#60ffdf" }),
      );
      pillar.position.set(x, 9, 0);
      this.beacon.add(pillar);
    }
    this.beacon.position.copy(this.marker.position);
    this.scene.add(this.beacon);
    const routeGeometry = new THREE.BoxGeometry(1, 0.02, 1);
    const routeMaterial = new THREE.MeshBasicMaterial({
      color: "#4fffe3",
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
    });
    for (let i = 0; i < 8; i++) {
      const segment = new THREE.Mesh(routeGeometry, routeMaterial);
      segment.visible = false;
      const glow = new THREE.Mesh(
        routeGeometry,
        new THREE.MeshBasicMaterial({
          color: "#4fffe3",
          transparent: true,
          opacity: 0.16,
          depthWrite: false,
        }),
      );
      glow.scale.x = 4;
      glow.position.y = -0.01;
      segment.add(glow);
      this.scene.add(segment);
      this.routeLines.push(segment);
    }
    for (let i = 0; i < 8; i++) {
      const mesh = this.cars.build(neon[i % 4]!, 1);
      this.scene.add(mesh);
      this.traffic.push({ mesh, axis: i % 2 ? "x" : "z", offset: i * 75, speed: 10 + i });
    }
  }
  private plantPalms(): void {
    const spots: { x: number; z: number }[] = [];
    for (let z = -300; z <= 300; z += 30) spots.push({ x: 135, z });
    for (const block of this.blocks)
      for (const x of [-20, 20])
        for (const z of [-9, 11]) spots.push({ x: block.x + x, z: block.z + z });
    const trunks = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.28, 0.55, 10, 12),
      new THREE.MeshStandardMaterial({ ...this.surfaces.bark, roughness: 1 }),
      spots.length,
    );
    const fronds = new THREE.InstancedMesh(
      frondGeometry(),
      subsurface(
        new THREE.MeshStandardMaterial({
          ...this.surfaces.leaf,
          color: "#3a9a74",
          roughness: 0.9,
          side: THREE.DoubleSide,
        }),
        "#7dff6a",
        0.22,
        this.scatterLight,
      ),
      spots.length * 8,
    );
    const dummy = new THREE.Object3D();
    spots.forEach((spot, i) => {
      dummy.position.set(spot.x, 5, spot.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      dummy.position.y = 10;
      for (let leaf = 0; leaf < 8; leaf++) {
        dummy.rotation.set(0, (leaf * Math.PI) / 4 + i, 0);
        dummy.scale.setScalar(leaf % 2 ? 0.8 : 1);
        dummy.updateMatrix();
        fronds.setMatrixAt(i * 8 + leaf, dummy.matrix);
      }
    });
    trunks.castShadow = trunks.receiveShadow = true;
    fronds.castShadow = fronds.receiveShadow = true;
    this.scene.add(trunks, fronds);
  }
  private skin(): THREE.MeshStandardMaterial {
    return subsurface(
      new THREE.MeshStandardMaterial({
        color: "#b0755a",
        roughness: 0.55,
        normalMap: this.surfaces.concrete.normalMap,
        normalScale: new THREE.Vector2(0.15, 0.15),
      }),
      "#ff5a3c",
      0.2,
      this.scatterLight,
    );
  }
  private addPedestrians(): void {
    const bodies = new THREE.InstancedMesh(
      new THREE.CapsuleGeometry(0.42, 1.1, 4, 10),
      new THREE.MeshStandardMaterial({ ...this.surfaces.fabric, roughness: 1 }),
      this.blocks.length * 2,
    );
    const heads = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.33, 12, 10),
      this.skin(),
      this.blocks.length * 2,
    );
    const colors = ["#ff79ad", "#56d9d0", "#e8c16a", "#8c7bff"].map((c) => new THREE.Color(c));
    const dummy = new THREE.Object3D();
    let index = 0;
    for (const block of this.blocks)
      for (const [x, z] of [
        [-20, 1],
        [20, -4],
      ] as const) {
        const px = block.x + x,
          pz = block.z + z + (index % 5);
        dummy.position.set(px, 1.05, pz);
        dummy.updateMatrix();
        bodies.setMatrixAt(index, dummy.matrix);
        bodies.setColorAt(index, colors[index % colors.length]!);
        dummy.position.y = 2.4;
        dummy.updateMatrix();
        heads.setMatrixAt(index++, dummy.matrix);
      }
    bodies.castShadow = bodies.receiveShadow = true;
    heads.castShadow = heads.receiveShadow = true;
    const feet = instanced(
      new THREE.PlaneGeometry(1.8, 1.8).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: "#000000",
        map: this.contactMap,
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
      }),
      this.blocks.flatMap((block, i) =>
        [
          [-20, 1],
          [20, -4],
        ].map(([x, z], side) => ({
          at: [block.x + x!, 0.12, block.z + z! + ((i * 2 + side) % 5)] as [number, number, number],
        })),
      ),
      {},
    );
    this.scene.add(bodies, heads, feet);
  }
  private makeCar(): void {
    this.car.clear();
    const model = this.cars.build(this.save.paint, NIGHT_CARS[this.save.car]!.shape, true);
    const glow = this.cars.groundGlow(this.save.glow, 0.75, 1.6);
    glow.position.y = 0.14;
    glow.scale.set(7, 1, 10);
    this.car.add(model, glow, this.headlight, this.headlight.target);
  }
  private toggleQuality(): void {
    const quality = this.quality === "high" ? "low" : this.quality === "low" ? "very-low" : "high";
    updateSettings({ graphics: quality });
  }
  private applySky(enabled: boolean): void {
    if (!enabled) {
      this.scene.background = new THREE.Color("#090a1b");
      this.scene.environment = null;
      this.sky?.dispose();
      this.environment?.dispose();
      this.sky = null;
      this.environment = null;
    } else if (!this.sky) {
      this.sky = skyTexture();
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.environment = pmrem.fromEquirectangular(this.sky);
      pmrem.dispose();
      this.scene.background = this.sky;
      this.scene.environment = this.environment.texture;
    }
  }
  private applyQuality(quality: NightQuality): void {
    this.quality = quality;
    this.applySky(quality !== "very-low");
    const high = quality === "high";
    this.qualityButton.textContent = `GRAPHICS: ${quality.toUpperCase()}`;
    this.qualityButton.setAttribute("aria-label", `Graphics: ${quality}. Change graphics quality`);
    this.renderer.setPixelRatio(
      (high ? Math.min(window.devicePixelRatio || 1, 1.25) : quality === "low" ? 1 : 0.65) *
        getSettings().resolution,
    );
    this.renderer.shadowMap.enabled = quality !== "very-low";
    this.moonlight.castShadow = quality !== "very-low";
    this.headlight.visible = high;
    this.rain.visible = high && getSettings().particles && !getSettings().reducedMotion;
    this.smoke.points.visible = high && getSettings().particles && !getSettings().reducedMotion;
    this.sparks.points.visible = high && getSettings().particles && !getSettings().reducedMotion;
    this.streetShaft.visible = high;
    this.headShaft.visible = high;
    this.scenery.setQuality(high, getSettings().particles && !getSettings().reducedMotion);
    this.pipeline.setQuality(quality);
    this.resize();
  }
  activate(): void {
    if (this.active) return;
    this.active = true;
    this.previous = 0;
    window.addEventListener("keydown", this.keyDown);
    window.addEventListener("keyup", this.keyUp);
    window.addEventListener("resize", this.resize);
    window.addEventListener("blur", this.releaseKeys);
    document.addEventListener("fullscreenchange", this.resize);
    document.addEventListener("visibilitychange", this.visibility);
    this.resize();
    if (this.sound && !this.muted) void this.sound.resume().catch(() => {});
    this.frame = requestAnimationFrame(this.tick);
  }
  deactivate(): void {
    this.active = false;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.keys.clear();
    window.removeEventListener("keydown", this.keyDown);
    window.removeEventListener("keyup", this.keyUp);
    window.removeEventListener("resize", this.resize);
    window.removeEventListener("blur", this.releaseKeys);
    document.removeEventListener("fullscreenchange", this.resize);
    document.removeEventListener("visibilitychange", this.visibility);
    this.pipeline.release();
    if (document.fullscreenElement === this.element) void document.exitFullscreen().catch(() => {});
    if (this.sound) void this.sound.suspend();
  }
  private readonly releaseKeys = (): void => {
    this.keys.clear();
  };
  private readonly visibility = (): void => {
    this.keys.clear();
    this.previous = 0;
  };
  private readonly keyDown = (event: KeyboardEvent): void => {
    if (!this.active || event.repeat) return;
    const key = event.key.toLowerCase();
    if (
      [
        "w",
        "a",
        "s",
        "d",
        "arrowup",
        "arrowdown",
        "arrowleft",
        "arrowright",
        " ",
        "shift",
      ].includes(key)
    ) {
      event.preventDefault();
      if (this.panel.hidden) this.keys.add(key);
    }
    if (key === "e" && this.panel.hidden && this.car.position.distanceTo(this.marker.position) < 18)
      this.organiser();
    if (key === "r" && this.panel.hidden) this.resetToCheckpoint();
    if (key === "f") this.fullscreen();
    if (key === "escape" && !this.panel.hidden) this.closePanel();
  };
  private readonly keyUp = (event: KeyboardEvent): void => {
    this.keys.delete(event.key.toLowerCase());
  };
  private fullscreen(): void {
    if (document.fullscreenElement === this.element) void document.exitFullscreen().catch(() => {});
    else if (!document.fullscreenElement) void this.element.requestFullscreen().catch(() => {});
  }
  private toggleSound(): void {
    this.muted = !this.muted;
    const soundButton = this.element.querySelector<HTMLButtonElement>(".nr-sound");
    if (soundButton) soundButton.textContent = this.muted ? "SOUND OFF" : "SOUND ON";
    if (this.muted) {
      if (this.sound) void this.sound.suspend();
      return;
    }
    try {
      if (!this.sound) {
        this.sound = new AudioContext();
        this.oscillator = this.sound.createOscillator();
        this.gain = this.sound.createGain();
        this.oscillator.type = "sawtooth";
        this.gain.gain.value = 0.025 * audioLevel("sfx");
        this.oscillator.connect(this.gain).connect(this.sound.destination);
        this.oscillator.start();
      }
      void this.sound.resume().catch(() => {});
    } catch {
      this.muted = true;
      if (soundButton) soundButton.textContent = "SOUND OFF";
    }
  }
  private openPanel(title: string, subtitle: string): HTMLElement {
    this.keys.clear();
    this.leaveShowroom();
    this.panel.hidden = false;
    this.panel.replaceChildren();
    const header = node("div", "nr-panel-header");
    const text = node("div", "");
    text.append(node("p", "nr-kicker", subtitle), node("h2", "", title));
    header.append(
      text,
      button("✕", () => this.closePanel(), "nr-close"),
    );
    this.panel.append(header);
    const content = node("div", "nr-panel-content");
    this.panel.append(content);
    return content;
  }
  private leaveShowroom(): void {
    this.showroom = null;
    this.panel.classList.remove("nr-garage");
    this.camera.clearViewOffset();
  }
  private closePanel(): void {
    this.leaveShowroom();
    this.panel.hidden = true;
    this.keys.clear();
  }
  private organiser(): void {
    const content = this.openPanel("The race list", "INCOMING MESSAGE / MIKA");
    const intro = node("div", "nr-organiser");
    intro.append(
      node("div", "nr-portrait", "M"),
      node(
        "p",
        "",
        "Hey, driver. The city is ours after dark. Pick a race, hit every checkpoint, and build your reputation. See you at the finish line.",
      ),
    );
    content.append(intro);
    if (this.race)
      content.append(node("p", "nr-note", "Starting another event abandons your current race."));
    for (const event of NIGHT_EVENTS) {
      const unlocked = nightEventUnlocked(event, this.save.reputation);
      const row = node("div", "nr-event");
      const info = node("div", "");
      info.append(
        node("strong", "", event.name),
        node(
          "span",
          "",
          `${event.type} · ${event.difficulty} · ${event.laps} laps · ${((nightRouteDistance([...NIGHT_ROUTE, NIGHT_ROUTE[0]!]) * event.laps) / 1000).toFixed(1)} km${event.type === "Time trial" ? ` · ${NIGHT_TIME_LIMIT}s limit` : ""}`,
        ),
        node("small", "", unlocked ? "ENTRY FREE" : `UNLOCKS AT ${event.reputation} REP`),
      );
      const start = button(unlocked ? `$${event.prize} · RACE` : "LOCKED", () =>
        this.startRace(event),
      );
      start.disabled = !unlocked;
      row.append(info, start);
      content.append(row);
    }
  }
  private garage(): void {
    // Rebuilding the list after a purchase must not restart the turntable.
    const angle = this.showroom ?? this.heading + Math.PI * 0.3;
    const content = this.openPanel(
      "Your garage",
      `BALANCE $${this.save.money.toLocaleString()} / ${this.save.reputation} REP`,
    );
    this.showroom = angle;
    this.panel.classList.add("nr-garage");
    content.append(node("h3", "", "THE COLLECTION"));
    for (let i = 0; i < NIGHT_CARS.length; i++) {
      const car = NIGHT_CARS[i]!,
        owned = this.save.owned.includes(i);
      const row = node("div", "nr-event");
      const info = node("div", "");
      info.append(
        node("strong", "", car.name),
        node(
          "span",
          "",
          `TOP SPEED ${car.speed} · ACCEL ${car.acceleration} · HANDLING ${car.handling.toFixed(2)}`,
        ),
      );
      const b = button(
        this.save.car === i ? "SELECTED" : owned ? "SELECT" : `$${car.price} · BUY`,
        () => {
          if (!owned) {
            if (this.save.money < car.price) return;
            this.save.money -= car.price;
            this.save.owned.push(i);
          }
          this.save.car = i;
          this.save.paint = car.color;
          this.makeCar();
          this.persist();
          this.garage();
        },
      );
      b.disabled = this.save.car === i || (!owned && this.save.money < car.price);
      row.append(info, b);
      content.append(row);
    }
    content.append(node("h3", "", "UPGRADES / ALL CARS"));
    for (const key of ["engine", "turbo", "tyres", "brakes", "armour"] as const) {
      const level = this.save.upgrades[key];
      const row = node("div", "nr-event");
      const info = node("div", "");
      info.append(node("strong", "", key.toUpperCase()), node("span", "", `LEVEL ${level} / 5`));
      const cost = level < 5 ? nightUpgradeCost(level) : 0;
      const b = button(level === 5 ? "MAXED" : `$${cost} · UPGRADE`, () => {
        if (level >= 5 || this.save.money < cost) return;
        this.save.money -= cost;
        this.save.upgrades[key]++;
        this.persist();
        this.garage();
      });
      b.disabled = level === 5 || this.save.money < cost;
      row.append(info, b);
      content.append(row);
    }
    for (const [label, key, colors] of [
      ["PAINT", "paint", ["#fb458f", "#49e6dc", "#e4b7ff", "#ffb84f", "#f3f5ff"]],
      ["UNDERGLOW", "glow", ["#ff58bf", "#53ffdf", "#8f85ff", "#ffb84f", "#ffffff"]],
    ] as const) {
      const row = node("div", "nr-colors");
      row.append(node("strong", "", label));
      for (const color of colors) {
        const b = button(
          "",
          () => {
            this.save[key] = color;
            this.makeCar();
            this.persist();
            this.garage();
          },
          "nr-swatch",
        );
        b.style.backgroundColor = color;
        b.setAttribute("aria-label", `${label} ${color}`);
        b.setAttribute("aria-pressed", String(this.save[key] === color));
        row.append(b);
      }
      content.append(row);
    }
  }
  private startRace(event: Event): void {
    if (!nightEventUnlocked(event, this.save.reputation)) return;
    this.race?.rivals.forEach((r) => this.scene.remove(r.mesh));
    this.car.position.set(0, 0, 12);
    this.heading = 0;
    this.travelHeading = 0;
    this.speed = 0;
    this.lastCheckpoint.copy(this.car.position);
    this.navRefresh = 0;
    this.smoke.clear();
    this.sparks.clear();
    this.scenery.clear();
    const rivals: Rival[] = [];
    for (let i = 0; i < event.opponents; i++) {
      const mesh = this.cars.build(["#fda33e", "#60eadb", "#bd8cff"][i % 3]!, 1);
      mesh.position.set(i % 2 ? 3 : -3, 0, 17 + i * 5);
      this.scene.add(mesh);
      rivals.push({
        mesh,
        checkpoint: 0,
        lap: 1,
        progress: 0,
        done: false,
        speed: 25 + i * 2 + event.reputation * 0.6,
      });
    }
    this.race = { event, countdown: 3, elapsed: 0, checkpoint: 0, lap: 1, rivals, drift: 0 };
    this.beacon.visible = true;
    this.beacon.position.copy(route[0]!);
    this.closePanel();
  }
  private finishRace(position: number, success: boolean): void {
    const race = this.race;
    if (!race) return;
    const payout = success ? nightRacePayout(race.event.prize, position) : 0;
    this.save.money += payout;
    if (success) this.save.reputation += position === 1 ? 2 : 1;
    this.persist();
    race.rivals.forEach((r) => this.scene.remove(r.mesh));
    this.race = null;
    this.beacon.position.copy(this.marker.position);
    this.navRefresh = 0;
    this.speed = 0;
    const content = this.openPanel(
      success ? "Race complete" : "Challenge missed",
      "OFFICIAL RESULTS",
    );
    content.append(
      node(
        "p",
        "nr-result",
        success
          ? `${position}${position === 1 ? "ST" : position === 2 ? "ND" : "TH"} PLACE`
          : "TRY AGAIN",
      ),
      node(
        "p",
        "",
        `Time ${race.elapsed.toFixed(1)}s · Drift ${Math.round(race.drift)} · Payout $${payout.toLocaleString()} · Reputation ${this.save.reputation}`,
      ),
      button("BACK TO THE STREETS", () => this.closePanel()),
    );
  }
  private readonly resize = (): void => {
    const w = Math.max(1, this.element.clientWidth),
      h = Math.max(1, this.element.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.pipeline.setSize(w, h);
    this.camera.clearViewOffset();
  };
  private readonly tick = (now: number): void => {
    if (!this.active) return;
    const elapsed = this.previous ? Math.min((now - this.previous) / 1000, 1) : 0;
    const dt = Math.min(elapsed, 0.05);
    this.previous = now;
    if (this.panel.hidden) this.update(dt, elapsed);
    this.navRefresh -= elapsed;
    if (this.navRefresh <= 0) this.updateNavigation();
    this.renderHud();
    if (this.showroom !== null) this.turntable(dt);
    this.renderFrame(this.panel.hidden ? dt : 0);
    this.frame = requestAnimationFrame(this.tick);
  };
  /** Circles the player's car, shifted left of the garage list where there is room. */
  private turntable(dt: number): void {
    const angle = (this.showroom = this.showroom! + dt * 0.25);
    const { clientWidth: w, clientHeight: h } = this.element;
    this.camera.position
      .set(Math.sin(angle) * 10.5, 3.6, Math.cos(angle) * 10.5)
      .add(this.car.position);
    this.camera.lookAt(this.car.position.x, 1.1, this.car.position.z);
    this.camera.fov = 52;
    if (w > 900) this.camera.setViewOffset(w, h, Math.min(330, w * 0.27), 0, w, h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
  }
  private renderFrame(dt: number): void {
    const height = this.renderer.domElement.height;
    this.scenery.update(dt, this.time, height, this.car.position);
    this.smoke.update(dt, height);
    this.sparks.update(dt, height);
    this.rain.material.uniforms.uTime!.value = this.time;
    this.streetShaft.uniforms.uTime!.value = this.time;
    this.headShaft.uniforms.uTime!.value = this.time;
    this.waterDrift.value.set(this.time * 0.012, this.time * 0.02);
    // The shadow box follows the player, snapped to texels so edges do not crawl.
    const texel = 140 / 2048;
    this.moonlight.target.position.set(
      Math.round(this.car.position.x / texel) * texel,
      0,
      Math.round(this.car.position.z / texel) * texel,
    );
    this.moonlight.position
      .copy(MOONLIGHT_DIRECTION)
      .multiplyScalar(160)
      .add(this.moonlight.target.position);
    this.camera.updateMatrixWorld();
    this.scatterLight.value.copy(MOON_DIRECTION).transformDirection(this.camera.matrixWorldInverse);
    const car = this.car.position.clone().setY(1.2).project(this.camera);
    this.focus.set(car.x * 0.5 + 0.5, car.y * 0.5 + 0.5);
    const moving = this.panel.hidden ? 1 : 0;
    renderWithFov(this.camera, () =>
      this.pipeline.render({
        time: this.time,
        blur: getSettings().motionBlur && !getSettings().reducedMotion ? this.blur * moving : 0,
        turn: getSettings().motionBlur && !getSettings().reducedMotion ? this.turn * moving : 0,
        focus: this.focus,
      }),
    );
  }
  private emitEffects(accelerating: boolean, braking: boolean, drift: boolean, boost: boolean) {
    const up = new THREE.Vector3(0, 1, 0);
    if (Math.abs(this.speed) < 16) this.emitExhaust(this.car, NIGHT_CARS[this.save.car]!.shape);
    const shape = NIGHT_CARS[this.save.car]!.shape;
    const local = (x: number, y: number, z: number) =>
      new THREE.Vector3(x, y, z).applyAxisAngle(up, this.heading).add(this.car.position);
    const forward = new THREE.Vector3(-Math.sin(this.heading), 0, -Math.cos(this.heading));
    const spread = () => Math.random() - 0.5;
    const speed = Math.abs(this.speed);
    const burnout =
      (drift && speed > 10) || (braking && this.speed > 14) || (accelerating && speed < 16);
    for (const x of [-1.6, 1.6]) {
      if (burnout && speed > 1)
        this.smoke.emit({
          position: local(x + spread() * 0.5, 0.4, 2.2 * shape),
          velocity: new THREE.Vector3(spread() * 3, 1 + Math.random(), spread() * 3),
          life: 1.1,
          size: 0.9,
          grow: 3.2,
          color: new THREE.Color(0.45, 0.4, 0.52),
          alpha: 0.3,
        });
      else if (speed > 22 && Math.random() < speed / 70)
        this.smoke.emit({
          position: local(x + spread(), 0.3, 3.2 * shape),
          velocity: forward
            .clone()
            .multiplyScalar(this.speed * 0.35)
            .setY(1.2),
          life: 0.7,
          size: 0.8,
          grow: 4,
          color: new THREE.Color(0.35, 0.45, 0.65),
          alpha: 0.13,
        });
    }
    if (!boost) return;
    for (const x of [-0.8, 0.8])
      for (let i = 0; i < 3; i++)
        this.sparks.emit({
          position: local(x + spread() * 0.2, 0.85, 3.15 * shape + i * 0.3),
          velocity: forward.clone().multiplyScalar(this.speed - 12 - i * 3),
          life: 0.09 + Math.random() * 0.08,
          size: 0.95 - i * 0.18,
          color: i ? new THREE.Color(5, 1.2, 0.35) : new THREE.Color(0.8, 2, 6),
        });
  }
  private emitExhaust(car: THREE.Object3D, length: number): void {
    if (Math.random() > 0.25) return;
    const back = new THREE.Vector3(Math.sin(car.rotation.y), 0, Math.cos(car.rotation.y));
    this.smoke.emit({
      position: car.position
        .clone()
        .addScaledVector(back, 3.3 * length)
        .add(new THREE.Vector3((Math.random() - 0.5) * 1.6, 0.7, 0)),
      velocity: back.multiplyScalar(1.5).setY(0.7),
      life: 0.9,
      size: 0.3,
      grow: 1.4,
      color: new THREE.Color(0.5, 0.46, 0.6),
      alpha: 0.22,
    });
  }
  /** Wheel spin, exhaust and road spray for rivals and traffic. */
  private driveEffects(car: THREE.Object3D, speed: number, dt: number): void {
    animateWheels(car, speed, dt);
    if (this.quality !== "high" || car.position.distanceToSquared(this.car.position) > 8100) return;
    if (speed < 16) {
      this.emitExhaust(car, 1);
      return;
    }
    if (Math.random() > speed / 90) return;
    const back = new THREE.Vector3(Math.sin(car.rotation.y), 0, Math.cos(car.rotation.y));
    this.smoke.emit({
      position: car.position.clone().addScaledVector(back, 3.2).setY(0.3),
      velocity: back.multiplyScalar(-speed * 0.3).setY(1.2),
      life: 0.7,
      size: 0.8,
      grow: 4,
      color: new THREE.Color(0.35, 0.45, 0.65),
      alpha: 0.13,
    });
  }
  private emitSparks(position: THREE.Vector3, impact: number): void {
    if (Math.abs(impact) < 4) return;
    for (let i = 0; i < 60; i++)
      this.sparks.emit({
        position: position.clone().setY(1),
        velocity: new THREE.Vector3(
          (Math.random() - 0.5) * 24,
          Math.random() * 12,
          (Math.random() - 0.5) * 24,
        ),
        life: 0.35 + Math.random() * 0.6,
        size: 0.3,
        gravity: 26,
        color: new THREE.Color(8, 3.5, 0.8),
      });
  }
  private update(dt: number, elapsed: number): void {
    this.time += dt;
    this.collisionCooldown = Math.max(0, this.collisionCooldown - dt);
    const race = this.race;
    if (race && race.countdown > 0) race.countdown -= elapsed;
    else if (race) race.elapsed += elapsed;
    const stats = nightCarStats(NIGHT_CARS[this.save.car]!, this.save.upgrades);
    const accelerating = this.keys.has("w") || this.keys.has("arrowup"),
      braking = this.keys.has("s") || this.keys.has("arrowdown"),
      drift = this.keys.has(" "),
      boosting = this.keys.has("shift") && this.nitro > 0 && this.speed > 5;
    if (!race || race.countdown <= 0) {
      this.speed +=
        (accelerating
          ? stats.acceleration
          : braking
            ? -stats.braking
            : -Math.sign(this.speed) * 7) * dt;
      if (!accelerating && !braking && Math.abs(this.speed) < 1) this.speed = 0;
    }
    this.speed = THREE.MathUtils.clamp(
      this.speed,
      -12,
      stats.speed + (boosting ? 15 * stats.nitro : 0),
    );
    if (boosting) {
      this.speed += 16 * dt;
      this.nitro = Math.max(0, this.nitro - 18 * dt);
    } else this.nitro = Math.min(100, this.nitro + 4 * dt);
    const steer =
      (this.keys.has("a") || this.keys.has("arrowleft") ? 1 : 0) -
      (this.keys.has("d") || this.keys.has("arrowright") ? 1 : 0);
    this.heading +=
      steer *
      stats.handling *
      (drift ? 1.8 : 0.9) *
      Math.min(1, Math.abs(this.speed) / 10) *
      Math.sign(this.speed || 1) *
      dt;
    if (drift && steer && Math.abs(this.speed) > 10 && race)
      race.drift += Math.abs(this.speed) * dt;
    const angleDifference = Math.atan2(
      Math.sin(this.heading - this.travelHeading),
      Math.cos(this.heading - this.travelHeading),
    );
    this.travelHeading += angleDifference * (1 - Math.exp(-(drift ? 2 : 10) * dt));
    const old = this.car.position.clone();
    this.car.position.x -= Math.sin(this.travelHeading) * this.speed * dt;
    this.car.position.z -= Math.cos(this.travelHeading) * this.speed * dt;
    this.car.position.x = THREE.MathUtils.clamp(this.car.position.x, -320, 200);
    this.car.position.z = THREE.MathUtils.clamp(this.car.position.z, -320, 320);
    if (
      this.blocks.some(
        (b) =>
          Math.abs(this.car.position.x - b.x) < b.w && Math.abs(this.car.position.z - b.z) < b.d,
      )
    ) {
      this.emitSparks(this.car.position, this.speed);
      this.car.position.copy(old);
      this.speed *= -0.15 / stats.armour;
    }
    this.car.rotation.y = this.heading;
    animateWheels(this.car, this.speed, dt);
    this.emitEffects(accelerating, braking, drift, boosting);
    for (const t of this.traffic) {
      const p = ((this.time * t.speed + t.offset) % 600) - 300;
      t.mesh.position.set(
        t.axis === "x" ? p : -60 + (t.offset % 3) * 60 + 3,
        0,
        t.axis === "z" ? p : -120 + (t.offset % 3) * 60 + 3,
      );
      t.mesh.rotation.y = t.axis === "x" ? -Math.PI / 2 : Math.PI;
      this.driveEffects(t.mesh, t.speed, dt);
      if (this.collisionCooldown === 0 && t.mesh.position.distanceTo(this.car.position) < 4) {
        this.emitSparks(t.mesh.position.clone().lerp(this.car.position, 0.5), this.speed);
        this.car.position.copy(old);
        this.speed *= -0.2 / stats.armour;
        this.collisionCooldown = 1;
      }
    }
    if (race) {
      for (const r of race.rivals)
        this.driveEffects(r.mesh, race.countdown > 0 || r.done ? 0 : r.speed, dt);
    }
    if (race && race.countdown <= 0) {
      for (const r of race.rivals) {
        if (r.done) continue;
        const target = route[r.checkpoint]!;
        const dir = target.clone().sub(r.mesh.position);
        dir.y = 0;
        const distance = dir.length();
        if (distance < r.speed * dt + 1) {
          r.mesh.position.copy(target);
          r.checkpoint++;
          r.progress++;
          if (r.checkpoint === route.length) {
            r.checkpoint = 0;
            r.lap++;
            if (r.lap > race.event.laps) r.done = true;
          }
        } else {
          dir.normalize();
          r.mesh.position.addScaledVector(dir, r.speed * dt);
          r.mesh.rotation.y = Math.atan2(-dir.x, -dir.z);
        }
      }
      if (this.car.position.distanceTo(route[race.checkpoint]!) < 7) {
        this.lastCheckpoint.copy(route[race.checkpoint]!);
        this.navRefresh = 0;
        race.checkpoint++;
        if (race.checkpoint === route.length) {
          race.checkpoint = 0;
          race.lap++;
          if (race.lap > race.event.laps) {
            const position = 1 + race.rivals.filter((r) => r.done).length;
            const success =
              race.event.type === "Time trial"
                ? race.elapsed <= NIGHT_TIME_LIMIT
                : race.event.type === "Drift challenge"
                  ? race.drift >= 100
                  : true;
            this.finishRace(position, success);
          }
        }
        if (this.race) this.beacon.position.copy(route[race.checkpoint]!);
      }
    }
    const behind = new THREE.Vector3(
      Math.sin(this.heading) * 15,
      7.5,
      Math.cos(this.heading) * 15,
    ).add(this.car.position);
    this.blur =
      THREE.MathUtils.clamp((Math.abs(this.speed) - 14) / 50, 0, 1) * 0.06 + (boosting ? 0.025 : 0);
    this.turn = THREE.MathUtils.clamp(
      steer * Math.max(0, Math.abs(this.speed) - 10) * (drift ? 0.0003 : 0.00012),
      -0.012,
      0.012,
    );
    const shake =
      getSettings().cameraShake && !getSettings().reducedMotion ? Math.abs(this.speed) / 300 : 0;
    behind.x += Math.sin(this.time * 17) * shake;
    behind.y += Math.sin(this.time * 21) * shake;
    const cameraTarget = this.car.position.clone().add(new THREE.Vector3(0, 1.5, 0));
    for (let step = 1; step <= 10; step++) {
      const sample = cameraTarget.clone().lerp(behind, step / 10);
      if (
        this.blocks.some((b) => Math.abs(sample.x - b.x) < b.w && Math.abs(sample.z - b.z) < b.d)
      ) {
        behind.lerpVectors(cameraTarget, behind, Math.max(0.1, (step - 1) / 10));
        break;
      }
    }
    this.camera.position.lerp(behind, 1 - Math.exp(-4 * dt));
    this.camera.lookAt(this.car.position.x, 3, this.car.position.z);
    this.camera.fov = THREE.MathUtils.lerp(
      this.camera.fov,
      60 + Math.abs(this.speed) * 0.3 + (boosting ? 6 : 0),
      1 - Math.exp(-3 * dt),
    );
    this.camera.updateProjectionMatrix();
    if (this.oscillator && this.sound && !this.muted)
      this.oscillator.frequency.setTargetAtTime(
        45 + Math.abs(this.speed) * 3,
        this.sound.currentTime,
        0.1,
      );
  }
  private resetToCheckpoint(): void {
    this.car.position.copy(this.lastCheckpoint);
    const target = this.race ? route[this.race.checkpoint]! : this.marker.position;
    this.heading = Math.atan2(-(target.x - this.car.position.x), -(target.z - this.car.position.z));
    this.travelHeading = this.heading;
    this.speed = 0;
    this.keys.clear();
    this.camera.position.set(
      this.car.position.x + Math.sin(this.heading) * 15,
      7.5,
      this.car.position.z + Math.cos(this.heading) * 15,
    );
    this.navRefresh = 0;
  }
  private updateNavigation(): void {
    this.navRefresh = 0.25;
    const destination = this.race ? route[this.race.checkpoint]! : this.marker.position;
    this.beacon.position.copy(destination);
    this.navPath = nightRoadRoute(this.car.position, destination);
    const race = this.race;
    const finalCheckpoint =
      race && race.lap === race.event.laps && race.checkpoint === route.length - 1;
    const upcoming =
      race && !finalCheckpoint ? route[(race.checkpoint + 1) % route.length] : undefined;
    this.guidancePath = upcoming ? [...this.navPath, upcoming] : this.navPath;
    for (let i = 0; i < this.routeLines.length; i++) {
      const line = this.routeLines[i]!,
        a = this.guidancePath[i],
        b = this.guidancePath[i + 1];
      line.visible = Boolean(a && b && distance(a, b) > 0.1);
      if (!a || !b || !line.visible) continue;
      line.position.set((a.x + b.x) / 2, 0.14, (a.z + b.z) / 2);
      line.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
      line.scale.set(0.8, 1, distance(a, b));
    }
  }
  private renderHud(): void {
    const race = this.race;
    const position = race
      ? 1 +
        race.rivals.filter(
          (r) => r.done || r.progress > (race.lap - 1) * route.length + race.checkpoint,
        ).length
      : 1;
    this.speedLabel.replaceChildren(
      node("span", "", "SPEED / MPH"),
      node("strong", "", String(Math.round(Math.abs(this.speed) * 2.2)).padStart(3, "0")),
      node("span", "", `NITRO ${Math.round(this.nitro)}%`),
    );
    this.objective.replaceChildren(
      node(
        "span",
        "nr-kicker",
        race
          ? `${race.event.type.toUpperCase()} / ${race.event.name.toUpperCase()}`
          : "THE NIGHT IS YOURS",
      ),
      node(
        "strong",
        "",
        race
          ? race.countdown > 0
            ? `${Math.ceil(race.countdown)}...`
            : `${position}/${race.rivals.length + 1}  ·  LAP ${Math.min(race.lap, race.event.laps)}/${race.event.laps}  ·  ${race.elapsed.toFixed(1)}s`
          : "Explore the coast",
      ),
      node(
        "span",
        "",
        race
          ? `CHECKPOINT ${race.checkpoint + 1}/${route.length}${race.event.type === "Drift challenge" ? ` · DRIFT ${Math.round(race.drift)}/100` : race.event.type === "Time trial" ? ` · UNDER ${NIGHT_TIME_LIMIT}s` : ""}`
          : ` $${this.save.money.toLocaleString()}  ·  ${this.save.reputation} REP  ·  E MEET MIKA`,
      ),
    );
    const next = this.navPath.find(
      (point, index) => index > 0 && distance(point, this.car.position) > 3,
    );
    const metres = Math.round(nightRouteDistance(this.navPath));
    this.navDistance.textContent = `${metres} m · ${race ? "NEXT CHECKPOINT" : "MIKA / RACE MEET"}`;
    this.navPrompt.textContent = nightTurnPrompt(this.guidancePath);
    if (next) {
      const desired = Math.atan2(-(next.x - this.car.position.x), -(next.z - this.car.position.z));
      const relative = Math.atan2(
        Math.sin(desired - this.heading),
        Math.cos(desired - this.heading),
      );
      this.navArrow.style.transform = `rotate(${-relative}rad)`;
      this.navWarning.textContent =
        Math.abs(this.speed) > 5 && Math.cos(relative) * Math.sign(this.speed) < -0.3
          ? "WRONG WAY"
          : "";
    } else {
      this.navArrow.style.transform = "rotate(0rad)";
      this.navWarning.textContent = "";
    }
    const ctx = this.map.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#11192a";
    ctx.fillRect(0, 0, 160, 160);
    ctx.save();
    ctx.translate(80, 80);
    ctx.rotate(this.heading);
    ctx.scale(0.4, 0.4);
    ctx.translate(-this.car.position.x, -this.car.position.z);
    ctx.strokeStyle = "#526071";
    ctx.lineWidth = 14;
    for (const road of grid) {
      ctx.beginPath();
      ctx.moveTo(road, -360);
      ctx.lineTo(road, 360);
      ctx.moveTo(-360, road);
      ctx.lineTo(360, road);
      ctx.stroke();
    }
    if (this.guidancePath.length > 1) {
      ctx.strokeStyle = "#64ffe4";
      ctx.lineWidth = 7;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(this.guidancePath[0]!.x, this.guidancePath[0]!.z);
      for (const point of this.guidancePath.slice(1)) ctx.lineTo(point.x, point.z);
      ctx.stroke();
    }
    ctx.restore();
    const destination = this.race ? route[this.race.checkpoint]! : this.marker.position;
    const dx = destination.x - this.car.position.x,
      dz = destination.z - this.car.position.z;
    let x = (dx * Math.cos(this.heading) - dz * Math.sin(this.heading)) * 0.4;
    let y = (dx * Math.sin(this.heading) + dz * Math.cos(this.heading)) * 0.4;
    const radius = Math.hypot(x, y);
    if (radius > 67) {
      x *= 67 / radius;
      y *= 67 / radius;
    }
    ctx.fillStyle = "#ff78c4";
    ctx.beginPath();
    ctx.arc(80 + x, 80 + y, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.moveTo(80, 71);
    ctx.lineTo(75, 86);
    ctx.lineTo(85, 86);
    ctx.closePath();
    ctx.fill();
  }
}
export function createNightRacerGame(onBack: () => void): LibraryGame {
  return new NightRacer(onBack);
}

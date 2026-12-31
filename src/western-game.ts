import { renderWithSettings } from "./shared-graphics";
import * as THREE from "three";
import { node, setupGame, type LibraryGame } from "./library-shared";

type Point = { x: number; z: number };
type Town = Point & { name: string };
type Weapon = { name: string; damage: number; range: number; capacity: number; cooldown: number };
type Box = Point & { hx: number; hz: number };
type Circle = Point & { r: number };

export type WesternStoreKind = "general" | "saloon" | "bank" | "gunsmith";
export type WesternLotKind = WesternStoreKind | "house" | "sheriff";
export type WesternLot = Point & { kind: WesternLotKind; facing: 1 | -1 };

export const WESTERN_WORLD_RADIUS = 1200;
export const WESTERN_TOWNS: readonly Town[] = [
  { name: "Dustfall", x: 0, z: 0 },
  { name: "Red Mesa", x: -720, z: -640 },
  { name: "Copper Creek", x: 720, z: -600 },
  { name: "Sage Junction", x: 640, z: 720 },
  { name: "Coyote Crossing", x: -700, z: 700 },
  { name: "Silver Gulch", x: 0, z: -950 },
];
export const WESTERN_WEAPONS: readonly Weapon[] = [
  { name: "Revolver", damage: 34, range: 75, capacity: 6, cooldown: 0.4 },
  { name: "Repeater", damage: 27, range: 120, capacity: 12, cooldown: 0.25 },
  { name: "Shotgun", damage: 70, range: 36, capacity: 2, cooldown: 0.75 },
  { name: "Rifle", damage: 55, range: 170, capacity: 5, cooldown: 0.8 },
];
const STORE_PAYOUT: Record<WesternStoreKind, number> = {
  general: 45,
  saloon: 60,
  gunsmith: 85,
  bank: 220,
};
const STORE_NAMES: Record<WesternLotKind, string> = {
  general: "GENERAL STORE",
  saloon: "SALOON",
  bank: "BANK",
  gunsmith: "GUNSMITH",
  house: "HOMESTEAD",
  sheriff: "SHERIFF",
};
const ROAD_HALF_WIDTH = 7;
const MAX_WANTED = 5;

function buildRoad(from: Point, to: Point, bend: number, phase: number): Point[] {
  const length = Math.hypot(to.x - from.x, to.z - from.z);
  const perpX = -(to.z - from.z) / length;
  const perpZ = (to.x - from.x) / length;
  const points: Point[] = [];
  for (let step = 0; step <= 12; step += 1) {
    const t = step / 12;
    const envelope = Math.sin(t * Math.PI);
    const offset = envelope * bend + envelope * Math.sin(t * Math.PI * 3 + phase) * bend * 0.25;
    points.push({
      x: from.x + (to.x - from.x) * t + perpX * offset,
      z: from.z + (to.z - from.z) * t + perpZ * offset,
    });
  }
  return points;
}

function townAt(name: string): Town {
  const town = WESTERN_TOWNS.find((candidate) => candidate.name === name);
  if (!town) throw new Error(`Unknown frontier town ${name}`);
  return town;
}

export const WESTERN_ROADS: readonly (readonly Point[])[] = [
  buildRoad(townAt("Dustfall"), townAt("Red Mesa"), 70, 0.5),
  buildRoad(townAt("Dustfall"), townAt("Copper Creek"), -60, 1.4),
  buildRoad(townAt("Dustfall"), townAt("Sage Junction"), 55, 2.2),
  buildRoad(townAt("Dustfall"), townAt("Coyote Crossing"), -65, 0.9),
  buildRoad(townAt("Dustfall"), townAt("Silver Gulch"), 40, 1.9),
  buildRoad(townAt("Red Mesa"), townAt("Silver Gulch"), -50, 0.2),
  buildRoad(townAt("Silver Gulch"), townAt("Copper Creek"), 50, 2.8),
  buildRoad(townAt("Sage Junction"), townAt("Coyote Crossing"), 60, 1.1),
];

function segmentDistance(x: number, z: number, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const lengthSquared = dx * dx + dz * dz;
  const t = lengthSquared === 0 ? 0 : ((x - a.x) * dx + (z - a.z) * dz) / lengthSquared;
  const clamped = Math.max(0, Math.min(1, t));
  return Math.hypot(x - (a.x + dx * clamped), z - (a.z + dz * clamped));
}

export function westernRoadDistance(x: number, z: number): number {
  let nearest = Infinity;
  for (const road of WESTERN_ROADS) {
    for (let index = 1; index < road.length; index += 1) {
      nearest = Math.min(nearest, segmentDistance(x, z, road[index - 1]!, road[index]!));
    }
  }
  return nearest;
}

export function westernTerrainHeight(x: number, z: number): number {
  const hills =
    14 * Math.sin(x * 0.0062 + 1) * Math.cos(z * 0.0051) +
    8 * Math.sin(x * 0.015) * Math.cos(z * 0.012) +
    5 * Math.sin((x + z) * 0.025) +
    2 * Math.cos((x - z) * 0.043);
  let nearest = Infinity;
  for (const town of WESTERN_TOWNS) nearest = Math.min(nearest, Math.hypot(x - town.x, z - town.z));
  const townBlend = THREE.MathUtils.smoothstep(nearest, 45, 130);
  const roadBlend = THREE.MathUtils.smoothstep(westernRoadDistance(x, z), ROAD_HALF_WIDTH, 34);
  return hills * townBlend * roadBlend;
}

export function westernTargetDistance(
  origin: Point,
  heading: number,
  target: Point,
  range: number,
): number | null {
  const dx = target.x - origin.x;
  const dz = target.z - origin.z;
  const forward = dx * Math.sin(heading) - dz * Math.cos(heading);
  const side = Math.abs(dx * Math.cos(heading) + dz * Math.sin(heading));
  return forward > 0 && forward <= range && side <= 2.5 + forward * 0.035 ? forward : null;
}

export function reloadWesternAmmo(
  loaded: number,
  reserve: number,
  capacity: number,
): { loaded: number; reserve: number } {
  const rounds = Math.min(capacity - loaded, reserve);
  return { loaded: loaded + rounds, reserve: reserve - rounds };
}

export function westernRobberyReward(kind: WesternStoreKind, wanted: number): number {
  return Math.round(STORE_PAYOUT[kind] * (1 + 0.15 * wanted));
}

export function westernRaiseWanted(wanted: number, kind: WesternStoreKind): number {
  return Math.min(MAX_WANTED, wanted + (kind === "bank" ? 2 : 1));
}

export function westernTownLots(town: Point): WesternLot[] {
  const north: WesternLotKind[] = ["general", "house", "saloon", "house", "bank"];
  const south: WesternLotKind[] = ["house", "gunsmith", "house", "sheriff", "house"];
  return [
    ...north.map((kind, index) => ({
      x: town.x + (index - 2) * 18,
      z: town.z - 20,
      kind,
      facing: 1 as const,
    })),
    ...south.map((kind, index) => ({
      x: town.x + (index - 2) * 18,
      z: town.z + 20,
      kind,
      facing: -1 as const,
    })),
  ];
}

export function isWesternStore(kind: WesternLotKind): kind is WesternStoreKind {
  return kind === "general" || kind === "saloon" || kind === "bank" || kind === "gunsmith";
}

const boxGeometries = new Map<string, THREE.BoxGeometry>();
const materials = new Map<string, THREE.MeshStandardMaterial>();

function boxGeometry(w: number, h: number, d: number): THREE.BoxGeometry {
  const key = `${w},${h},${d}`;
  let geometry = boxGeometries.get(key);
  if (!geometry) {
    geometry = new THREE.BoxGeometry(w, h, d);
    boxGeometries.set(key, geometry);
  }
  return geometry;
}

function material(
  color: string,
  roughness = 0.88,
  emissive = "#000000",
): THREE.MeshStandardMaterial {
  const key = `${color}|${roughness}|${emissive}`;
  let result = materials.get(key);
  if (!result) {
    result = new THREE.MeshStandardMaterial({ color, roughness, emissive });
    materials.set(key, result);
  }
  return result;
}

function addBox(
  parent: THREE.Object3D,
  size: [number, number, number],
  color: string,
  position: [number, number, number] = [0, 0, 0],
  shadows = true,
): THREE.Mesh {
  const mesh = new THREE.Mesh(boxGeometry(...size), material(color));
  mesh.position.set(...position);
  mesh.castShadow = shadows;
  mesh.receiveShadow = shadows;
  parent.add(mesh);
  return mesh;
}

function addCylinder(
  parent: THREE.Object3D,
  radii: [number, number],
  height: number,
  color: string,
  position: [number, number, number],
  segments = 12,
): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radii[0], radii[1], height, segments),
    material(color),
  );
  mesh.position.set(...position);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

type Person = {
  group: THREE.Group;
  legs: [THREE.Group, THREE.Group];
  arms: [THREE.Group, THREE.Group];
};

function createPerson(shirt: string, pants: string, hat: string, poncho = false): Person {
  const group = new THREE.Group();
  const body = new THREE.Group();
  body.scale.setScalar(0.62);
  group.add(body);
  const limb = (
    x: number,
    y: number,
    size: [number, number, number],
    color: string,
  ): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, 0);
    addBox(pivot, size, color, [0, -size[1] / 2, 0]);
    body.add(pivot);
    return pivot;
  };
  const legs: [THREE.Group, THREE.Group] = [
    limb(-0.4, 2.2, [0.7, 2.2, 0.8], pants),
    limb(0.4, 2.2, [0.7, 2.2, 0.8], pants),
  ];
  const arms: [THREE.Group, THREE.Group] = [
    limb(-1.05, 4.2, [0.55, 1.9, 0.6], shirt),
    limb(1.05, 4.2, [0.55, 1.9, 0.6], shirt),
  ];
  addBox(body, [1.6, 2.1, 1], shirt, [0, 3.25, 0]);
  addBox(body, [1.7, 0.3, 1.1], "#3c2a20", [0, 2.3, 0]);
  addBox(body, [1, 1, 1], "#d9ab83", [0, 4.9, 0]);
  addCylinder(body, [1.5, 1.5], 0.16, hat, [0, 5.45, 0], 14);
  addCylinder(body, [0.7, 0.85], 0.8, hat, [0, 5.9, 0], 12);
  if (poncho) {
    addBox(body, [2.5, 1.2, 1.5], "#b0643a", [0, 4, 0]);
    addBox(body, [2.5, 0.25, 1.55], "#e6c27a", [0, 3.5, 0]);
  }
  addBox(arms[1], [0.3, 0.4, 1.1], "#222222", [0, -1.7, 0.5]);
  return { group, legs, arms };
}

type Horse = {
  group: THREE.Group;
  legs: THREE.Group[];
  position: THREE.Vector3;
  heading: number;
  phase: number;
};

function createHorse(coat: string, mane: string): THREE.Group {
  const group = new THREE.Group();
  addBox(group, [2.2, 2.2, 5.4], coat, [0, 4.1, 0]);
  addBox(group, [2.3, 2.1, 1.6], coat, [0, 4.2, 2.2]);
  addBox(group, [1.1, 3, 1.2], coat, [0, 5.7, 3.3]).rotation.x = 0.55;
  addBox(group, [0.9, 1, 2.1], coat, [0, 6.8, 4.5]);
  addBox(group, [0.3, 2.2, 0.8], mane, [0, 6.2, 3.1]).rotation.x = 0.55;
  addBox(group, [0.4, 0.5, 0.4], mane, [-0.4, 7.6, 3.8]);
  addBox(group, [0.4, 0.5, 0.4], mane, [0.4, 7.6, 3.8]);
  addBox(group, [0.3, 2.4, 0.4], mane, [0, 3.7, -3.2]).rotation.x = -0.35;
  addBox(group, [1.9, 0.35, 2.2], "#7b2f27", [0, 5.35, 0.2]);
  addBox(group, [0.4, 0.5, 0.4], "#222222", [0, 7.0, 5.5]);
  return group;
}

function createLegPivot(group: THREE.Group, x: number, z: number, coat: string): THREE.Group {
  const pivot = new THREE.Group();
  pivot.position.set(x, 3.2, z);
  addBox(pivot, [0.55, 3.2, 0.55], coat, [0, -1.6, 0]);
  addBox(pivot, [0.6, 0.35, 0.6], "#222222", [0, -3.1, 0]);
  group.add(pivot);
  return pivot;
}

const signTextures = new Map<string, THREE.CanvasTexture>();

function signTexture(text: string): THREE.CanvasTexture {
  let texture = signTextures.get(text);
  if (!texture) {
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 128;
    const context = canvas.getContext("2d");
    if (context) {
      context.fillStyle = "#4a2d1c";
      context.fillRect(0, 0, 512, 128);
      context.strokeStyle = "#e6c27a";
      context.lineWidth = 8;
      context.strokeRect(6, 6, 500, 116);
      context.fillStyle = "#f4dca0";
      context.font = "bold 58px Georgia, serif";
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillText(text, 256, 68, 470);
    }
    texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    signTextures.set(text, texture);
  }
  return texture;
}

type Actor = {
  position: THREE.Vector3;
  home: Point;
  person: Person;
  health: number;
  cooldown: number;
  defeated: boolean;
  active: boolean;
  law: boolean;
};

type Store = { key: string; town: string; kind: WesternStoreKind; door: Point };
type Interior = {
  kind: WesternStoreKind;
  origin: THREE.Vector3;
  clerk: Person;
  boxes: Box[];
  circles: Circle[];
};

const INTERIOR_ORIGIN_X = 4000;
const INTERIOR_ORIGIN_Z = 4000;
const INTERIOR_HALF_WIDTH = 10.5;
const INTERIOR_BACK = -8;
const INTERIOR_FRONT = 8.4;
const TOWN_RADIUS = 45;

class WesternGame implements LibraryGame {
  readonly element: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly status: HTMLElement;
  private readonly toast: HTMLElement;
  private readonly prompt: HTMLElement;
  private readonly hud: HTMLElement;
  private readonly healthBar: HTMLElement;
  private readonly staminaBar: HTMLElement;
  private readonly miniMap: HTMLCanvasElement;
  private readonly miniContext: CanvasRenderingContext2D;
  private readonly bigMap: HTMLCanvasElement;
  private readonly bigMapWrap: HTMLElement;
  private readonly bigContext: CanvasRenderingContext2D;
  private readonly fullscreenButton: HTMLButtonElement;
  private readonly mapBase: HTMLCanvasElement;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(58, 1, 0.5, 2600);
  private readonly renderer: THREE.WebGLRenderer;
  private readonly sky = new THREE.Mesh();
  private readonly clouds = new THREE.Group();
  private readonly hemisphere = new THREE.HemisphereLight("#fff1d2", "#78573b", 2.2);
  private readonly sun = new THREE.DirectionalLight("#ffe0a6", 2.6);
  private readonly lamp = new THREE.PointLight("#ffc98a", 0, 70, 1.6);
  private readonly fog = new THREE.Fog("#ecc89a", 280, 1150);
  private readonly rider = createPerson("#4f7288", "#3a3f55", "#4b3023", true);
  private readonly keys = new Set<string>();
  private readonly actors: Actor[] = [];
  private readonly horses: Horse[] = [];
  private readonly boxes: Box[] = [];
  private readonly circles: Circle[] = [];
  private readonly stores: Store[] = [];
  private readonly interiors = new Map<WesternStoreKind, Interior>();
  private readonly robbedUntil = new Map<string, number>();
  private readonly visited = new Set<string>();
  private readonly position = new THREE.Vector3(-8, 0, 4);
  private readonly ammo = WESTERN_WEAPONS.map((weapon) => weapon.capacity);
  private readonly reserve = WESTERN_WEAPONS.map((weapon) => weapon.capacity * 3);
  private readonly shotLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
    new THREE.LineBasicMaterial({ color: "#ffe68d" }),
  );
  private shotLineTime = 0;
  private active = false;
  private frame = 0;
  private previousTime = 0;
  private clock = 0;
  private heading = Math.PI / 2;
  private weaponIndex = 0;
  private shotCooldown = 0;
  private health = 100;
  private stamina = 100;
  private dollars = 30;
  private bounties = 0;
  private wanted = 0;
  private wantedTimer = 0;
  private gunLevel = 0;
  private walkPhase = 0;
  private lawSpawns = 0;
  private mountedHorse: Horse | null = null;
  private interior: Interior | null = null;
  private interiorStore: Store | null = null;
  private outdoorPosition = new THREE.Vector3();
  private outdoorHeading = 0;
  private nearestTown: Town = WESTERN_TOWNS[0]!;
  private lastTown: Town = WESTERN_TOWNS[0]!;

  constructor(onBack: () => void) {
    const ui = setupGame(
      {
        mode: "western",
        title: "Dustland Frontier",
        eyebrow: "3D WILD WEST · OPEN WORLD",
        instructions:
          "Ride between six towns along the roads. W/S move, A/D turn, Shift sprint, Space fire, 1–4 weapon, R reload, E enter/use, H mount horse, X rob a store at gunpoint, M big map, F fullscreen.",
      },
      onBack,
    );
    this.element = ui.element;
    this.canvas = ui.canvas;
    this.status = ui.status;
    this.status.before(node("p", "library-game-status", ui.status.textContent ?? ""));
    const viewport = node("div", "western-viewport");
    const crosshair = node("span", "western-crosshair", "+");
    crosshair.setAttribute("aria-hidden", "true");
    this.canvas.replaceWith(viewport);
    viewport.append(this.canvas, crosshair);

    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.25;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene.background = new THREE.Color("#1a110b");
    this.scene.fog = this.fog;
    this.scene.add(this.hemisphere, this.sun, this.sun.target, this.lamp);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const shadowCamera = this.sun.shadow.camera;
    shadowCamera.left = -120;
    shadowCamera.right = 120;
    shadowCamera.top = 120;
    shadowCamera.bottom = -120;
    shadowCamera.near = 10;
    shadowCamera.far = 500;
    this.sun.shadow.bias = -0.0006;

    this.mapBase = this.createGroundCanvas();
    this.buildSky();
    this.buildTerrain();
    this.buildScenery();
    this.buildTowns();
    this.buildOutlawCamps();
    this.buildLawmen();
    this.buildHorses();
    (["general", "saloon", "bank", "gunsmith"] as const).forEach((kind, index) => {
      this.interiors.set(
        kind,
        this.buildInterior(
          kind,
          new THREE.Vector3(INTERIOR_ORIGIN_X + index * 80, 0, INTERIOR_ORIGIN_Z),
        ),
      );
    });
    this.rider.group.traverse((object) => {
      object.castShadow = true;
    });
    this.shotLine.visible = false;
    this.shotLine.frustumCulled = false;
    this.scene.add(this.rider.group, this.shotLine);

    this.hud = node("div", "western-hud-text");
    this.healthBar = node("span", "western-bar-fill western-bar-health");
    this.staminaBar = node("span", "western-bar-fill western-bar-stamina");
    const hudPanel = node("div", "western-hud");
    for (const [label, fill] of [
      ["HEALTH", this.healthBar],
      ["STAMINA", this.staminaBar],
    ] as const) {
      const row = node("div", "western-bar");
      const track = node("span", "western-bar-track");
      track.append(fill);
      row.append(node("span", "western-bar-label", label), track);
      hudPanel.append(row);
    }
    hudPanel.append(this.hud);
    this.miniMap = node("canvas", "western-minimap");
    this.miniMap.width = 240;
    this.miniMap.height = 240;
    this.miniMap.setAttribute(
      "aria-label",
      "Minimap: towns, roads, outlaws, lawmen, horses and your position",
    );
    const miniContext = this.miniMap.getContext("2d");
    this.bigMap = node("canvas", "western-bigmap");
    this.bigMap.width = 720;
    this.bigMap.height = 720;
    this.bigMap.setAttribute("aria-label", "Frontier map of the whole territory");
    const bigContext = this.bigMap.getContext("2d");
    if (!miniContext || !bigContext)
      throw new Error("The browser could not create the frontier map.");
    this.miniContext = miniContext;
    this.bigContext = bigContext;
    this.bigMapWrap = node("div", "western-bigmap-wrap");
    this.bigMapWrap.hidden = true;
    this.bigMapWrap.append(this.bigMap);
    const mapButton = node("button", "western-overlay-button", "MAP (M)");
    mapButton.type = "button";
    mapButton.addEventListener("click", () => this.toggleMap());
    this.fullscreenButton = node("button", "western-overlay-button", "FULLSCREEN (F)");
    this.fullscreenButton.type = "button";
    this.fullscreenButton.addEventListener("click", () => this.toggleFullscreen());
    const overlayButtons = node("div", "western-overlay-buttons");
    overlayButtons.append(mapButton, this.fullscreenButton);
    this.prompt = node("p", "western-prompt");
    this.toast = node("p", "western-toast");
    viewport.append(
      hudPanel,
      this.miniMap,
      overlayButtons,
      this.prompt,
      this.toast,
      this.bigMapWrap,
    );

    const controls: [string, string][] = [
      ["FORWARD", "w"],
      ["BACK", "s"],
      ["TURN LEFT", "a"],
      ["TURN RIGHT", "d"],
      ["SPRINT", "shift"],
    ];
    for (const [label, key] of controls) {
      const button = node("button", "library-game-key", label);
      button.type = "button";
      button.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        button.setPointerCapture(event.pointerId);
        this.keys.add(key);
      });
      const release = (): void => {
        this.keys.delete(key);
      };
      button.addEventListener("pointerup", release);
      button.addEventListener("pointercancel", release);
      button.addEventListener("lostpointercapture", release);
      button.addEventListener("click", (event) => {
        if (event.detail !== 0) return;
        this.keys.add(key);
        window.setTimeout(release, 180);
      });
      ui.controls.append(button);
    }
    for (const [label, action] of [
      ["FIRE", () => this.fire()],
      ["NEXT WEAPON", () => this.selectWeapon((this.weaponIndex + 1) % WESTERN_WEAPONS.length)],
      ["RELOAD", () => this.reload()],
      ["USE / ENTER (E)", () => this.use()],
      ["HORSE (H)", () => this.toggleHorse()],
      ["ROB STORE (X)", () => this.rob()],
    ] as const) {
      const button = node("button", "race-action-button", label);
      button.type = "button";
      button.addEventListener("click", action);
      ui.controls.append(button);
    }
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.clearKeys);
    window.addEventListener("resize", this.resize);
    document.addEventListener("fullscreenchange", this.onFullscreenChange);
    this.discoverTown();
    this.updateHud();
  }

  activate(): void {
    this.active = true;
    this.previousTime = 0;
    this.resize();
    this.syncActors(0);
    this.placeCamera(true);
    renderWithSettings(this.renderer, this.scene, this.camera);
    this.canvas.focus();
    if (!this.frame) this.frame = requestAnimationFrame(this.tick);
  }

  deactivate(): void {
    this.active = false;
    this.keys.clear();
    if (document.fullscreenElement === this.element) void document.exitFullscreen();
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  private setStatus(text: string): void {
    this.status.textContent = text;
    this.toast.textContent = text;
  }

  private createGroundCanvas(): HTMLCanvasElement {
    const size = 2048;
    const scale = size / (WESTERN_WORLD_RADIUS * 2);
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");
    if (!context) return canvas;
    const px = (value: number): number => (value + WESTERN_WORLD_RADIUS) * scale;
    context.fillStyle = "#d6ad74";
    context.fillRect(0, 0, size, size);
    const random = createRandom(7);
    for (let index = 0; index < 14000; index += 1) {
      context.fillStyle = random() < 0.5 ? "rgba(122, 84, 44, 0.07)" : "rgba(255, 232, 186, 0.08)";
      context.fillRect(random() * size, random() * size, 3 + random() * 14, 2 + random() * 9);
    }
    for (let index = 0; index < 900; index += 1) {
      context.fillStyle = "rgba(112, 128, 62, 0.16)";
      context.beginPath();
      context.ellipse(
        random() * size,
        random() * size,
        4 + random() * 9,
        2 + random() * 5,
        0,
        0,
        7,
      );
      context.fill();
    }
    context.lineCap = "round";
    context.lineJoin = "round";
    const strokeRoads = (width: number, color: string): void => {
      context.strokeStyle = color;
      context.lineWidth = width * scale;
      for (const road of WESTERN_ROADS) {
        context.beginPath();
        road.forEach((point, index) => {
          if (index === 0) context.moveTo(px(point.x), px(point.z));
          else context.lineTo(px(point.x), px(point.z));
        });
        context.stroke();
      }
    };
    strokeRoads(ROAD_HALF_WIDTH * 2 + 6, "rgba(143, 100, 58, 0.55)");
    strokeRoads(ROAD_HALF_WIDTH * 2, "#b98a56");
    strokeRoads(ROAD_HALF_WIDTH * 1.1, "#c9a06b");
    for (const town of WESTERN_TOWNS) {
      context.fillStyle = "#bd9159";
      context.beginPath();
      context.arc(px(town.x), px(town.z), 52 * scale, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = "#c9a06b";
      context.fillRect(px(town.x - 62), px(town.z - 8), 124 * scale, 16 * scale);
    }
    return canvas;
  }

  private buildSky(): void {
    const geometry = new THREE.SphereGeometry(2000, 32, 18);
    const position = geometry.getAttribute("position");
    const colors: number[] = [];
    const horizon = new THREE.Color("#ecc89a");
    const middle = new THREE.Color("#8fc4ea");
    const top = new THREE.Color("#2f6fb3");
    const color = new THREE.Color();
    for (let index = 0; index < position.count; index += 1) {
      const height = Math.max(0, position.getY(index) / 2000);
      if (height < 0.3) color.copy(horizon).lerp(middle, height / 0.3);
      else color.copy(middle).lerp(top, Math.min(1, (height - 0.3) / 0.7));
      colors.push(color.r, color.g, color.b);
    }
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    this.sky.geometry = geometry;
    this.sky.material = new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    });
    this.sky.renderOrder = -2;
    const sunDisc = new THREE.Mesh(
      new THREE.SphereGeometry(60, 16, 12),
      new THREE.MeshBasicMaterial({ color: "#fff4c8", fog: false }),
    );
    sunDisc.position.set(-700, 1100, 800).setLength(1850);
    this.sky.add(sunDisc);
    this.scene.add(this.sky);
    const cloudMaterial = new THREE.MeshBasicMaterial({
      color: "#ffffff",
      transparent: true,
      opacity: 0.88,
      fog: false,
    });
    const puff = new THREE.SphereGeometry(1, 10, 8);
    const random = createRandom(31);
    for (let index = 0; index < 34; index += 1) {
      const cloud = new THREE.Group();
      const parts = 3 + Math.floor(random() * 3);
      for (let part = 0; part < parts; part += 1) {
        const mesh = new THREE.Mesh(puff, cloudMaterial);
        mesh.position.set(part * 34 - parts * 17, random() * 8, random() * 20);
        mesh.scale.set(30 + random() * 22, 9 + random() * 5, 18 + random() * 10);
        cloud.add(mesh);
      }
      cloud.position.set((random() - 0.5) * 3000, 330 + random() * 120, (random() - 0.5) * 3000);
      this.clouds.add(cloud);
    }
    this.scene.add(this.clouds);
  }

  private buildTerrain(): void {
    const segments = 300;
    const geometry = new THREE.PlaneGeometry(
      WESTERN_WORLD_RADIUS * 2,
      WESTERN_WORLD_RADIUS * 2,
      segments,
      segments,
    );
    geometry.rotateX(-Math.PI / 2);
    const vertices = geometry.getAttribute("position");
    const colors: number[] = [];
    for (let index = 0; index < vertices.count; index += 1) {
      const height = westernTerrainHeight(vertices.getX(index), vertices.getZ(index));
      vertices.setY(index, height);
      const tint = THREE.MathUtils.clamp(0.93 + height / 70, 0.72, 1.12);
      const rocky = THREE.MathUtils.smoothstep(height, 9, 20);
      colors.push(
        tint * (1 + rocky * 0.06),
        tint * (0.98 - rocky * 0.04),
        tint * (0.94 - rocky * 0.12),
      );
    }
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    const texture = new THREE.CanvasTexture(this.mapBase);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    const terrain = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({ map: texture, vertexColors: true, roughness: 1 }),
    );
    terrain.receiveShadow = true;
    this.scene.add(terrain);
  }

  private buildScenery(): void {
    const random = createRandom(2026);
    const dummy = new THREE.Object3D();
    const pick = (
      count: number,
      roadClearance: number,
      townClearance: number,
    ): { x: number; z: number; y: number }[] => {
      const result: { x: number; z: number; y: number }[] = [];
      let guard = 0;
      while (result.length < count && guard < count * 25) {
        guard += 1;
        const x = (random() * 2 - 1) * (WESTERN_WORLD_RADIUS - 20);
        const z = (random() * 2 - 1) * (WESTERN_WORLD_RADIUS - 20);
        if (WESTERN_TOWNS.some((town) => Math.hypot(x - town.x, z - town.z) < townClearance))
          continue;
        if (westernRoadDistance(x, z) < roadClearance) continue;
        result.push({ x, z, y: westernTerrainHeight(x, z) });
      }
      return result;
    };

    const cactusPoints = pick(340, 14, 90);
    const trunks = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.75, 0.95, 7, 8),
      material("#4f7a3a", 0.9),
      cactusPoints.length,
    );
    const arms = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.4, 0.45, 3.2, 6),
      material("#4f7a3a", 0.9),
      cactusPoints.length * 2,
    );
    cactusPoints.forEach((point, index) => {
      const scale = 0.7 + random() * 0.9;
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(scale);
      dummy.position.set(point.x, point.y + 3.5 * scale, point.z);
      dummy.updateMatrix();
      trunks.setMatrixAt(index, dummy.matrix);
      for (const side of [-1, 1]) {
        dummy.rotation.set(0, 0, side * 0.9);
        dummy.position.set(
          point.x + side * 1.5 * scale,
          point.y + (3.7 + side * 0.6) * scale,
          point.z,
        );
        dummy.updateMatrix();
        arms.setMatrixAt(index * 2 + (side > 0 ? 1 : 0), dummy.matrix);
      }
    });
    trunks.castShadow = true;
    arms.castShadow = true;
    this.scene.add(trunks, arms);

    const rockPoints = pick(300, 10, 70);
    const rocks = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 0),
      material("#9b7656", 1),
      rockPoints.length,
    );
    const rockColor = new THREE.Color();
    rockPoints.forEach((point, index) => {
      const scale = 1.2 + random() * 3.8;
      dummy.rotation.set(random() * 3, random() * 3, random() * 3);
      dummy.scale.set(scale * 1.3, scale * 0.8, scale);
      dummy.position.set(point.x, point.y + scale * 0.3, point.z);
      dummy.updateMatrix();
      rocks.setMatrixAt(index, dummy.matrix);
      rockColor.setHSL(0.07 + random() * 0.03, 0.3 + random() * 0.15, 0.36 + random() * 0.16);
      rocks.setColorAt(index, rockColor);
    });
    rocks.castShadow = true;
    rocks.receiveShadow = true;
    this.scene.add(rocks);

    const scrubPoints = pick(520, 8, 60);
    const scrub = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 0),
      material("#7f8a4a", 1),
      scrubPoints.length,
    );
    scrubPoints.forEach((point, index) => {
      const scale = 0.8 + random() * 1.6;
      dummy.rotation.set(0, random() * 3, 0);
      dummy.scale.set(scale * 1.6, scale * 0.8, scale * 1.6);
      dummy.position.set(point.x, point.y + 0.4, point.z);
      dummy.updateMatrix();
      scrub.setMatrixAt(index, dummy.matrix);
      rockColor.setHSL(0.19 + random() * 0.05, 0.3, 0.3 + random() * 0.14);
      scrub.setColorAt(index, rockColor);
    });
    this.scene.add(scrub);

    const treePoints = pick(130, 16, 90);
    const trunkMesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.5, 0.8, 6, 6),
      material("#5b4030", 1),
      treePoints.length,
    );
    const crownMesh = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(3.4, 0),
      material("#5f7a3c", 1),
      treePoints.length,
    );
    treePoints.forEach((point, index) => {
      const scale = 0.8 + random() * 0.9;
      dummy.rotation.set(0, random() * 3, 0);
      dummy.scale.setScalar(scale);
      dummy.position.set(point.x, point.y + 3 * scale, point.z);
      dummy.updateMatrix();
      trunkMesh.setMatrixAt(index, dummy.matrix);
      dummy.scale.set(scale * 1.2, scale * 0.9, scale * 1.2);
      dummy.position.set(point.x, point.y + 7.2 * scale, point.z);
      dummy.updateMatrix();
      crownMesh.setMatrixAt(index, dummy.matrix);
    });
    trunkMesh.castShadow = true;
    crownMesh.castShadow = true;
    this.scene.add(trunkMesh, crownMesh);

    const layers = ["#a85a3a", "#c27a4a", "#9b4f35", "#d09560"];
    for (const point of pick(16, 80, 170)) {
      const radius = 34 + random() * 36;
      const mesa = new THREE.Group();
      let height = 0;
      layers.forEach((layer, index) => {
        const layerHeight = 9 + random() * 9;
        const taper = index === 0 ? 1 : 0.94 - index * 0.04;
        addCylinder(
          mesa,
          [radius * taper * 0.96, radius * taper],
          layerHeight,
          layer,
          [0, height + layerHeight / 2 - 4, 0],
          10,
        );
        height += layerHeight;
      });
      mesa.position.set(point.x, point.y, point.z);
      mesa.rotation.y = random() * 3;
      this.scene.add(mesa);
      this.circles.push({ x: point.x, z: point.z, r: radius * 0.92 });
    }
  }

  private buildTowns(): void {
    for (const town of WESTERN_TOWNS) {
      for (const lot of westernTownLots(town)) this.buildBuilding(town, lot);
      this.buildTownProps(town);
    }
  }

  private buildBuilding(town: Town, lot: WesternLot): void {
    const palette: Record<WesternLotKind, string> = {
      general: "#a7784f",
      saloon: "#8d4b3a",
      bank: "#b8a58a",
      gunsmith: "#7c5a3e",
      house: "#9d7a58",
      sheriff: "#8f7656",
    };
    const group = new THREE.Group();
    group.position.set(lot.x, 0, lot.z);
    const front = lot.facing * 5.5;
    addBox(group, [14, 8, 11], palette[lot.kind], [0, 4, 0]);
    addBox(group, [14.6, 0.7, 11.6], "#5a3d2d", [0, 8.2, 0]);
    addBox(group, [14.6, 3.6, 0.7], palette[lot.kind], [0, 10, front * 1.02]);
    addBox(group, [2.6, 4.8, 0.4], "#43291d", [0, 2.4, front + lot.facing * 0.05]);
    for (const side of [-1, 1]) {
      const glass = addBox(group, [2.4, 2.4, 0.3], "#a9ccdc", [
        side * 4.6,
        3.6,
        front + lot.facing * 0.05,
      ]);
      glass.material = material("#a9ccdc", 0.2, "#1a2a36");
      addBox(group, [2.8, 0.3, 0.5], "#43291d", [side * 4.6, 2.3, front + lot.facing * 0.2]);
      addBox(group, [0.3, 5.4, 0.3], "#6a4a33", [side * 6.8, 2.7, front + lot.facing * 2.8]);
    }
    addBox(group, [14.6, 0.35, 3.8], "#6a4a33", [0, 0.2, front + lot.facing * 2]);
    const porchRoof = addBox(group, [14.8, 0.3, 4.2], "#5a3d2d", [
      0,
      5.6,
      front + lot.facing * 2.2,
    ]);
    porchRoof.rotation.x = lot.facing * -0.06;
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(10.6, 2.6),
      new THREE.MeshStandardMaterial({ map: signTexture(STORE_NAMES[lot.kind]), roughness: 0.8 }),
    );
    sign.position.set(0, 10.1, front * 1.02 + lot.facing * 0.42);
    sign.rotation.y = lot.facing > 0 ? 0 : Math.PI;
    group.add(sign);
    const lantern = new THREE.Mesh(
      new THREE.SphereGeometry(0.35, 8, 6),
      new THREE.MeshBasicMaterial({ color: "#ffd27a" }),
    );
    lantern.position.set(-3, 4.9, front + lot.facing * 3.6);
    group.add(lantern);
    this.scene.add(group);
    this.boxes.push({ x: lot.x, z: lot.z, hx: 7.2, hz: 5.8 });
    if (isWesternStore(lot.kind)) {
      this.stores.push({
        key: `${town.name}:${lot.kind}`,
        town: town.name,
        kind: lot.kind,
        door: { x: lot.x, z: lot.z + lot.facing * 7.2 },
      });
    }
  }

  private buildTownProps(town: Town): void {
    const well = new THREE.Group();
    addCylinder(well, [2.2, 2.4], 1.8, "#8a7a68", [0, 0.9, 0], 12);
    addBox(well, [0.3, 3.4, 0.3], "#5a3d2d", [-1.8, 3, 0]);
    addBox(well, [0.3, 3.4, 0.3], "#5a3d2d", [1.8, 3, 0]);
    addBox(well, [4.6, 0.4, 3], "#6a3c2d", [0, 4.8, 0]).rotation.z = 0.12;
    well.position.set(town.x, 0, town.z - 2);
    this.scene.add(well);
    this.circles.push({ x: town.x, z: town.z - 2, r: 3 });

    const tower = new THREE.Group();
    for (const x of [-2, 2]) {
      for (const z of [-2, 2]) addBox(tower, [0.5, 11, 0.5], "#5a3d2d", [x, 5.5, z]);
    }
    addCylinder(tower, [3.2, 3.2], 5, "#7a5a40", [0, 13.5, 0], 14);
    addCylinder(tower, [0.2, 3.6], 2, "#4b3023", [0, 17, 0], 14);
    const towerX = town.x + 56;
    const towerZ = town.z + 6;
    tower.position.set(towerX, westernTerrainHeight(towerX, towerZ), towerZ);
    this.scene.add(tower);
    this.circles.push({ x: towerX, z: towerZ, r: 4 });

    const props = createRandom(town.x * 31 + town.z * 17 + 5);
    for (let index = 0; index < 12; index += 1) {
      const side = index % 2 ? 1 : -1;
      const x = town.x + (props() - 0.5) * 80;
      const z = town.z + side * (11 + props() * 3);
      const crate = new THREE.Group();
      if (index % 3 === 0) addCylinder(crate, [1, 1], 2.2, "#6d4a30", [0, 1.1, 0], 10);
      else addBox(crate, [1.8, 1.8, 1.8], "#a37a4a", [0, 0.9, 0]);
      crate.position.set(x, 0, z);
      crate.rotation.y = props() * 3;
      this.scene.add(crate);
    }
    for (let index = 0; index < 5; index += 1) {
      const x = town.x - 40 + index * 20;
      addBox(this.scene, [0.4, 2.2, 0.4], "#5a3d2d", [x, 1.1, town.z - 8]);
      addBox(this.scene, [3, 0.3, 0.3], "#5a3d2d", [x, 1.6, town.z - 8]);
    }
  }

  private buildOutlawCamps(): void {
    const camps: Point[] = [
      { x: -330, z: -240 },
      { x: 340, z: -330 },
      { x: 360, z: 370 },
      { x: -350, z: 380 },
      { x: -200, z: -820 },
      { x: 260, z: -860 },
      { x: 0, z: 880 },
      { x: -940, z: 0 },
      { x: 940, z: 60 },
      { x: -980, z: -300 },
      { x: 950, z: -340 },
      { x: 220, z: 560 },
    ];
    for (const [campIndex, camp] of camps.entries()) {
      const y = westernTerrainHeight(camp.x, camp.z);
      const fire = new THREE.Group();
      addCylinder(fire, [1.3, 1.6], 0.5, "#4a3a30", [0, 0.25, 0], 8);
      const flame = new THREE.Mesh(
        new THREE.ConeGeometry(0.8, 2, 6),
        new THREE.MeshBasicMaterial({ color: "#ff8a2b" }),
      );
      flame.position.y = 1.4;
      fire.add(flame);
      for (const [dx, dz] of [
        [-8, -4],
        [8, -4],
      ] as const) {
        const tent = new THREE.Mesh(
          new THREE.ConeGeometry(4, 5, 4),
          material(campIndex % 2 ? "#8d7a5a" : "#7b6a4c"),
        );
        tent.position.set(dx, 2.5, dz);
        tent.rotation.y = Math.PI / 4;
        tent.castShadow = true;
        fire.add(tent);
      }
      fire.position.set(camp.x, y, camp.z);
      this.scene.add(fire);
      for (let index = 0; index < 3; index += 1) {
        const x = camp.x + (index - 1) * 9;
        const z = camp.z + 12;
        this.addActor(x, z, false, createPerson("#a14238", "#352a28", "#241a16"));
      }
    }
  }

  private buildLawmen(): void {
    for (let index = 0; index < MAX_WANTED; index += 1) {
      const actor = this.addActor(0, 0, true, createPerson("#3d5f8c", "#2c3347", "#1d1a18"));
      actor.active = false;
      actor.person.group.visible = false;
    }
  }

  private addActor(x: number, z: number, law: boolean, person: Person): Actor {
    const position = new THREE.Vector3(x, westernTerrainHeight(x, z), z);
    person.group.position.copy(position);
    person.group.traverse((object) => {
      object.castShadow = true;
    });
    this.scene.add(person.group);
    const actor: Actor = {
      position,
      home: { x, z },
      person,
      health: 100,
      cooldown: 1,
      defeated: false,
      active: true,
      law,
    };
    this.actors.push(actor);
    return actor;
  }

  private buildHorses(): void {
    const coats: [string, string][] = [
      ["#6b4128", "#241812"],
      ["#9a6a3c", "#3a2616"],
      ["#2e2622", "#111111"],
      ["#d8d0c0", "#8a8478"],
      ["#8b5a35", "#e0d6c0"],
    ];
    const spawn = (x: number, z: number, index: number): void => {
      const [coat, mane] = coats[index % coats.length]!;
      const group = createHorse(coat, mane);
      const legs = [
        createLegPivot(group, -0.75, 2.1, coat),
        createLegPivot(group, 0.75, 2.1, coat),
        createLegPivot(group, -0.75, -2.1, coat),
        createLegPivot(group, 0.75, -2.1, coat),
      ];
      group.traverse((object) => {
        object.castShadow = true;
      });
      const horse: Horse = {
        group,
        legs,
        position: new THREE.Vector3(x, westernTerrainHeight(x, z), z),
        heading: (index * 1.7) % 6.28,
        phase: 0,
      };
      group.position.copy(horse.position);
      group.rotation.y = Math.PI - horse.heading;
      this.scene.add(group);
      this.horses.push(horse);
    };
    let index = 0;
    for (const town of WESTERN_TOWNS) {
      spawn(town.x - 14, town.z - 9, index);
      spawn(town.x + 10, town.z - 9, index + 1);
      index += 2;
    }
    const random = createRandom(77);
    for (let wild = 0; wild < 14; wild += 1) {
      const x = (random() * 2 - 1) * 1000;
      const z = (random() * 2 - 1) * 1000;
      if (WESTERN_TOWNS.some((town) => Math.hypot(x - town.x, z - town.z) < 80)) continue;
      spawn(x, z, index);
      index += 1;
    }
  }

  private buildInterior(kind: WesternStoreKind, origin: THREE.Vector3): Interior {
    const room = new THREE.Group();
    room.position.copy(origin);
    const wall: Record<WesternStoreKind, string> = {
      general: "#9a7a58",
      saloon: "#7d4538",
      bank: "#b9ac92",
      gunsmith: "#6f5238",
    };
    addBox(room, [24, 0.4, 18], kind === "bank" ? "#8a8a80" : "#7a5638", [0, -0.2, 0]);
    for (let board = -4; board <= 4; board += 1) {
      addBox(room, [0.05, 0.02, 18], "#4a3322", [board * 2.6, 0.02, 0], false);
    }
    addBox(room, [24, 8, 0.6], wall[kind], [0, 4, -9]);
    addBox(room, [0.6, 8, 18], wall[kind], [-12, 4, 0]);
    addBox(room, [0.6, 8, 18], wall[kind], [12, 4, 0]);
    addBox(room, [24, 0.3, 0.7], "#3c2a20", [0, 1.2, -8.8]);
    addBox(room, [0.4, 5.5, 0.5], "#5a3d2d", [-2.4, 2.75, 9]);
    addBox(room, [0.4, 5.5, 0.5], "#5a3d2d", [2.4, 2.75, 9]);
    addBox(room, [5.2, 0.6, 0.6], "#5a3d2d", [0, 5.7, 9]);
    addBox(room, [4, 0.05, 2], "#8a2f2a", [0, 0.03, 7.5], false);
    const boxes: Box[] = [{ x: origin.x, z: origin.z - 2, hx: 5.8, hz: 1.1 }];
    const circles: Circle[] = [];
    addBox(room, [11.6, 1.5, 1.8], "#5a3d2d", [0, 0.75, -2]);
    addBox(room, [12, 0.2, 2.2], "#c79a62", [0, 1.55, -2]);

    const random = createRandom(kind.length * 97 + 3);
    const goods = ["#c0453a", "#d9a43a", "#4f7aa8", "#6a9a4f", "#e8e0c8"];
    if (kind === "general" || kind === "gunsmith") {
      for (let row = 0; row < 2; row += 1) {
        addBox(room, [22, 0.25, 1.2], "#4a3322", [0, 2.6 + row * 2.4, -8.3]);
        for (let item = 0; item < 14; item += 1) {
          addBox(
            room,
            [0.9, 0.9 + random(), 0.8],
            kind === "gunsmith" ? "#2f2a28" : goods[item % goods.length]!,
            [-10 + item * 1.55, 3.2 + row * 2.4, -8.3],
          );
        }
      }
    }
    if (kind === "general") {
      for (const x of [-9.5, 9.5]) {
        addCylinder(room, [1, 1], 2.4, "#6d4a30", [x, 1.2, 5], 10);
        addBox(room, [2, 1.6, 2], "#a37a4a", [x, 0.8, 2]);
      }
    }
    if (kind === "gunsmith") {
      for (let rack = 0; rack < 6; rack += 1) {
        addBox(room, [0.25, 0.25, 3.4], "#3a2a20", [-9 + rack * 3.6, 5.4, -8.5]).rotation.x = 0.1;
      }
      addBox(room, [2.6, 1.4, 1.4], "#33302e", [-8.5, 0.7, 3]);
      circles.push({ x: origin.x - 8.5, z: origin.z + 3, r: 2 });
    }
    if (kind === "saloon") {
      for (let bottle = 0; bottle < 18; bottle += 1) {
        addCylinder(
          room,
          [0.22, 0.28],
          1.2,
          goods[bottle % goods.length]!,
          [-10 + bottle * 1.2, 3.8, -8.4],
          6,
        );
      }
      addBox(room, [22, 0.25, 1], "#4a3322", [0, 3.1, -8.4]);
      for (const [x, z] of [
        [-7, 3],
        [7, 3],
        [-7, -5],
        [7, -5.5],
      ] as const) {
        addCylinder(room, [1.5, 1.5], 0.2, "#6d4a30", [x, 1.8, z], 12);
        addCylinder(room, [0.2, 0.2], 1.8, "#3c2a20", [x, 0.9, z], 6);
        for (const dx of [-2, 2])
          addCylinder(room, [0.45, 0.45], 1.1, "#8a2f2a", [x + dx, 0.55, z], 8);
        circles.push({ x: origin.x + x, z: origin.z + z, r: 1.7 });
      }
      addBox(room, [3.4, 2.6, 1.6], "#2c211c", [9.2, 1.3, -6]);
      addBox(room, [3.6, 0.3, 1.8], "#e8e0c8", [9.2, 2.7, -6]);
      circles.push({ x: origin.x + 9.2, z: origin.z - 6, r: 2.4 });
    }
    if (kind === "bank") {
      for (let bar = -6; bar <= 6; bar += 1) {
        addBox(room, [0.14, 4.4, 0.14], "#d4b04a", [bar * 0.9, 3.8, -2.6], false);
      }
      addBox(room, [12, 0.2, 0.3], "#d4b04a", [0, 6, -2.6], false);
      const vault = new THREE.Mesh(
        new THREE.CylinderGeometry(2.8, 2.8, 0.9, 20),
        material("#8d9298", 0.35),
      );
      vault.rotation.x = Math.PI / 2;
      vault.position.set(7, 3.4, -8.4);
      room.add(vault);
      addCylinder(room, [0.7, 0.7], 0.5, "#d4b04a", [7, 3.4, -7.8], 12).rotation.x = Math.PI / 2;
      for (let stack = 0; stack < 6; stack += 1) {
        const bar = addBox(room, [1.4, 0.45, 0.7], "#e8c040", [
          -8 + (stack % 3) * 1.6,
          0.25 + Math.floor(stack / 3) * 0.45,
          -6.6,
        ]);
        bar.material = material("#e8c040", 0.3, "#3a2a00");
      }
      boxes.push({ x: origin.x - 6.4, z: origin.z - 6.6, hx: 3, hz: 1 });
    }
    const clerk = createPerson(
      kind === "bank" ? "#e8e0c8" : "#b8b0a0",
      "#2f2a28",
      kind === "saloon" ? "#2a1f1a" : "#4b3a2a",
    );
    clerk.group.position.set(0, 0, -4.4);
    clerk.group.traverse((object) => {
      object.castShadow = true;
    });
    room.add(clerk.group);
    this.scene.add(room);
    return { kind, origin, clerk, boxes, circles };
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (!this.active) return;
    const key = event.key.toLowerCase();
    if ([" ", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(key))
      event.preventDefault();
    this.keys.add(key);
    if (event.repeat) return;
    if (key === " ") this.fire();
    if (key === "r") this.reload();
    if (key === "e") this.use();
    if (key === "h") this.toggleHorse();
    if (key === "x") this.rob();
    if (key === "m") this.toggleMap();
    if (key === "f") this.toggleFullscreen();
    if (["1", "2", "3", "4"].includes(key)) this.selectWeapon(Number(key) - 1);
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    this.keys.delete(event.key.toLowerCase());
  };

  private readonly clearKeys = (): void => {
    this.keys.clear();
  };

  private readonly onFullscreenChange = (): void => {
    const full = document.fullscreenElement === this.element;
    this.fullscreenButton.textContent = full ? "EXIT FULLSCREEN (F)" : "FULLSCREEN (F)";
    this.resize();
    if (this.active) this.canvas.focus();
  };

  private toggleFullscreen(): void {
    if (!this.active) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen();
      return;
    }
    if (!this.element.requestFullscreen) {
      this.setStatus("Fullscreen is not available in this browser.");
      return;
    }
    this.element.requestFullscreen().catch(() => {
      this.setStatus("The browser blocked fullscreen. Try the button again.");
    });
  }

  private toggleMap(): void {
    this.bigMapWrap.hidden = !this.bigMapWrap.hidden;
  }

  private readonly resize = (): void => {
    const full = document.fullscreenElement === this.element;
    const width = full ? window.innerWidth : Math.max(1, this.canvas.clientWidth || 900);
    const height = full
      ? window.innerHeight
      : Math.max(1, Math.min(window.innerHeight * 0.7, width * 0.62));
    this.renderer.setSize(width, height, false);
    this.canvas.style.height = `${height}px`;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  };

  private readonly tick = (time: number): void => {
    this.frame = 0;
    if (!this.active) return;
    let remaining = this.previousTime ? Math.min((time - this.previousTime) / 1000, 1) : 0;
    this.previousTime = time;
    while (remaining > 0) {
      const dt = Math.min(remaining, 0.05);
      this.update(dt);
      remaining -= dt;
    }
    this.updateHud();
    renderWithSettings(this.renderer, this.scene, this.camera);
    this.frame = requestAnimationFrame(this.tick);
  };

  private isBlocked(x: number, z: number, radius = 1.4): boolean {
    const boxes = this.interior ? this.interior.boxes : this.boxes;
    const circles = this.interior ? this.interior.circles : this.circles;
    return (
      boxes.some(
        (box) => Math.abs(x - box.x) < box.hx + radius && Math.abs(z - box.z) < box.hz + radius,
      ) || circles.some((circle) => Math.hypot(x - circle.x, z - circle.z) < circle.r + radius)
    );
  }

  private update(dt: number): void {
    this.clock += dt;
    this.shotCooldown = Math.max(0, this.shotCooldown - dt);
    this.shotLineTime = Math.max(0, this.shotLineTime - dt);
    this.shotLine.visible = this.shotLineTime > 0;
    const turn =
      Number(this.keys.has("d") || this.keys.has("arrowright")) -
      Number(this.keys.has("a") || this.keys.has("arrowleft"));
    const movement =
      Number(this.keys.has("w") || this.keys.has("arrowup")) -
      Number(this.keys.has("s") || this.keys.has("arrowdown"));
    this.heading += turn * dt * (this.mountedHorse ? 1.5 : 1.8);
    const sprinting = this.keys.has("shift") && movement > 0 && this.stamina > 0;
    this.stamina = THREE.MathUtils.clamp(this.stamina + (sprinting ? -16 : 12) * dt, 0, 100);
    let speed = this.mountedHorse ? (sprinting ? 96 : 56) : sprinting ? 48 : 25;
    if (this.interior) speed = sprinting ? 20 : 12;
    else {
      const ahead = westernTerrainHeight(
        this.position.x + Math.sin(this.heading) * 3,
        this.position.z - Math.cos(this.heading) * 3,
      );
      speed *= THREE.MathUtils.clamp(1 - ((ahead - this.position.y) / 3) * 1.1, 0.55, 1.3);
    }
    const step = movement * speed * dt;
    const limit = this.interior ? Infinity : WESTERN_WORLD_RADIUS - 5;
    const nextX = THREE.MathUtils.clamp(
      this.position.x + Math.sin(this.heading) * step,
      -limit,
      limit,
    );
    const nextZ = THREE.MathUtils.clamp(
      this.position.z - Math.cos(this.heading) * step,
      -limit,
      limit,
    );
    if (!this.isBlocked(nextX, nextZ)) {
      this.position.x = nextX;
      this.position.z = nextZ;
    } else if (!this.isBlocked(nextX, this.position.z)) this.position.x = nextX;
    else if (!this.isBlocked(this.position.x, nextZ)) this.position.z = nextZ;
    this.walkPhase += Math.abs(step) * 0.35;

    if (this.interior) {
      this.updateInterior();
    } else {
      this.position.y = westernTerrainHeight(this.position.x, this.position.z);
      this.updateWorld(dt);
    }
    this.syncActors(movement !== 0 ? 1 : 0);
    this.placeCamera(false, dt);
  }

  private updateInterior(): void {
    const interior = this.interior;
    if (!interior) return;
    this.position.y = 0;
    this.position.x = THREE.MathUtils.clamp(
      this.position.x,
      interior.origin.x - INTERIOR_HALF_WIDTH,
      interior.origin.x + INTERIOR_HALF_WIDTH,
    );
    this.position.z = Math.max(this.position.z, interior.origin.z + INTERIOR_BACK);
    const doorway = Math.abs(this.position.x - interior.origin.x) < 2.2;
    if (this.position.z > interior.origin.z + INTERIOR_FRONT) {
      if (doorway) this.leaveStore();
      else this.position.z = interior.origin.z + INTERIOR_FRONT;
    }
  }

  private updateWorld(dt: number): void {
    this.sun.position.set(this.position.x - 90, 150, this.position.z + 60);
    this.sun.target.position.copy(this.position);
    for (const cloud of this.clouds.children) {
      cloud.position.x += dt * 3;
      if (cloud.position.x > 1600) cloud.position.x = -1600;
    }
    this.discoverTown();
    if (this.wanted > 0) {
      this.wantedTimer += dt;
      if (this.wantedTimer > 25) {
        this.wanted -= 1;
        this.wantedTimer = 0;
        if (this.wanted === 0)
          this.setStatus("The posse gave up the chase. You are no longer wanted.");
      }
    }
    this.manageLawmen();
    for (const actor of this.actors) {
      if (actor.defeated || !actor.active) continue;
      const dx = this.position.x - actor.position.x;
      const dz = this.position.z - actor.position.z;
      const distance = Math.hypot(dx, dz);
      const chaseSpeed = actor.law ? 16 : 8;
      if (distance < (actor.law ? 260 : 70) && distance > 18) {
        const nextX = actor.position.x + (dx / distance) * chaseSpeed * dt;
        const nextZ = actor.position.z + (dz / distance) * chaseSpeed * dt;
        const blocked = this.boxes.some(
          (box) => Math.abs(nextX - box.x) < box.hx + 1.2 && Math.abs(nextZ - box.z) < box.hz + 1.2,
        );
        if (!blocked) {
          actor.position.x = nextX;
          actor.position.z = nextZ;
        }
      } else if (!actor.law && distance > 100) {
        const homeDistance = Math.hypot(
          actor.home.x - actor.position.x,
          actor.home.z - actor.position.z,
        );
        if (homeDistance > 1) {
          actor.position.x += ((actor.home.x - actor.position.x) / homeDistance) * 6 * dt;
          actor.position.z += ((actor.home.z - actor.position.z) / homeDistance) * 6 * dt;
        }
      }
      actor.position.y = westernTerrainHeight(actor.position.x, actor.position.z);
      actor.person.group.position.copy(actor.position);
      actor.person.group.rotation.y = Math.atan2(dx, dz);
      const moving = distance < 70 && distance > 18;
      const swing = Math.sin(this.clock * 8 + actor.home.x) * (moving ? 0.7 : 0);
      actor.person.legs[0].rotation.x = swing;
      actor.person.legs[1].rotation.x = -swing;
      actor.person.arms[1].rotation.x = distance < 55 ? -1.4 : 0;
      actor.cooldown -= dt;
      if (distance < (actor.law ? 60 : 50) && actor.cooldown <= 0) {
        this.health -= actor.law ? 6 : 8;
        actor.cooldown = actor.law ? 1.6 : 2;
        this.setStatus(
          `${actor.law ? "The law is shooting" : "Under attack"}! Health ${Math.max(0, this.health)}.`,
        );
        if (this.health <= 0) {
          this.respawn();
          break;
        }
      }
    }
    for (const horse of this.horses) {
      if (horse === this.mountedHorse) continue;
      for (const leg of horse.legs) leg.rotation.x *= 0.85;
    }
  }

  private manageLawmen(): void {
    const laws = this.actors.filter((actor) => actor.law);
    if (this.wanted === 0) {
      for (const law of laws) {
        law.active = false;
        law.defeated = false;
        law.health = 100;
        law.person.group.visible = false;
      }
      return;
    }
    const wanted = laws.filter((law) => law.active && !law.defeated).length;
    if (wanted >= Math.min(MAX_WANTED, this.wanted + 1)) return;
    const idle = laws.find((law) => !law.active || law.defeated);
    if (!idle) return;
    this.lawSpawns += 1;
    const angle = this.lawSpawns * 2.4;
    this.placeLawman(
      idle,
      this.position.x + Math.cos(angle) * 90,
      this.position.z + Math.sin(angle) * 90,
    );
  }

  private placeLawman(law: Actor, x: number, z: number): void {
    const limit = WESTERN_WORLD_RADIUS - 8;
    law.position.set(
      THREE.MathUtils.clamp(x, -limit, limit),
      0,
      THREE.MathUtils.clamp(z, -limit, limit),
    );
    law.position.y = westernTerrainHeight(law.position.x, law.position.z);
    law.person.group.position.copy(law.position);
    law.person.group.visible = true;
    law.active = true;
    law.defeated = false;
    law.health = 100;
    law.cooldown = 1.5;
  }

  private syncActors(moving: number): void {
    const mounted = this.mountedHorse;
    const person = this.rider;
    person.group.position.copy(this.position);
    person.group.rotation.y = Math.PI - this.heading;
    person.group.visible = true;
    const swing = Math.sin(this.walkPhase) * 0.8 * moving;
    if (mounted) {
      person.group.position.y += 3.45;
      person.legs[0].rotation.x = 1.2;
      person.legs[1].rotation.x = 1.2;
      person.arms[0].rotation.x = -0.9;
      person.arms[1].rotation.x = -0.9;
      mounted.position.copy(this.position);
      mounted.heading = this.heading;
      mounted.group.position.copy(this.position);
      mounted.group.rotation.y = Math.PI - this.heading;
      const gallop = Math.sin(this.walkPhase * 0.6) * 0.7 * moving;
      mounted.legs.forEach((leg, index) => {
        leg.rotation.x = index % 3 === 0 ? gallop : -gallop;
      });
    } else {
      person.legs[0].rotation.x = swing;
      person.legs[1].rotation.x = -swing;
      person.arms[0].rotation.x = -swing * 0.8;
      person.arms[1].rotation.x = this.shotLineTime > 0 ? -1.5 : swing * 0.8;
    }
    if (this.interior) {
      const holdup = (this.robbedUntil.get(this.interiorStore?.key ?? "") ?? 0) > this.clock;
      this.interior.clerk.arms[0].rotation.x = holdup ? -3 : 0;
      this.interior.clerk.arms[1].rotation.x = holdup ? -3 : 0;
    }
  }

  private placeCamera(snap: boolean, dt = 0.016): void {
    const mounted = Boolean(this.mountedHorse);
    const distance = this.interior ? 15 : mounted ? 30 : 23;
    const height = this.interior ? 13 : mounted ? 21 : 16;
    const target = new THREE.Vector3(
      this.position.x - Math.sin(this.heading) * distance,
      this.position.y + height,
      this.position.z + Math.cos(this.heading) * distance,
    );
    if (this.interior) {
      const origin = this.interior.origin;
      target.x = THREE.MathUtils.clamp(target.x, origin.x - 9, origin.x + 9);
      target.z = THREE.MathUtils.clamp(target.z, origin.z - 4, origin.z + 17);
    } else {
      const ground = westernTerrainHeight(target.x, target.z);
      target.y = Math.max(target.y, ground + 6);
      if (
        this.boxes.some(
          (box) =>
            Math.abs(target.x - box.x) < box.hx + 4 && Math.abs(target.z - box.z) < box.hz + 4,
        )
      )
        target.y = Math.max(target.y, 16);
    }
    if (snap) this.camera.position.copy(target);
    else this.camera.position.lerp(target, Math.min(1, dt * 6));
    this.camera.lookAt(
      this.position.x + Math.sin(this.heading) * 14,
      this.position.y + (this.interior ? 2.5 : 4),
      this.position.z - Math.cos(this.heading) * 14,
    );
    this.sky.position.copy(this.camera.position);
  }

  private setIndoor(indoor: boolean): void {
    this.hemisphere.intensity = indoor ? 1.5 : 2.2;
    this.sun.intensity = indoor ? 0 : 2.6;
    this.lamp.intensity = indoor ? 900 : 0;
    this.sky.visible = !indoor;
    this.clouds.visible = !indoor;
    this.fog.near = indoor ? 3000 : 280;
    this.fog.far = indoor ? 9000 : 1150;
    if (this.interior) {
      const origin = this.interior.origin;
      this.lamp.position.set(origin.x, 9, origin.z + 1);
    }
  }

  private nearestStore(): { store: Store; distance: number } | null {
    let result: { store: Store; distance: number } | null = null;
    for (const store of this.stores) {
      const distance = Math.hypot(store.door.x - this.position.x, store.door.z - this.position.z);
      if (!result || distance < result.distance) result = { store, distance };
    }
    return result;
  }

  private nearestHorse(): { horse: Horse; distance: number } | null {
    let result: { horse: Horse; distance: number } | null = null;
    for (const horse of this.horses) {
      if (horse === this.mountedHorse) continue;
      const distance = Math.hypot(
        horse.position.x - this.position.x,
        horse.position.z - this.position.z,
      );
      if (!result || distance < result.distance) result = { horse, distance };
    }
    return result;
  }

  private use(): void {
    if (!this.active) return;
    if (this.interior) {
      this.buyInStore();
      return;
    }
    const near = this.nearestStore();
    if (near && near.distance < 7) {
      this.enterStore(near.store);
      return;
    }
    this.resupply();
  }

  private enterStore(store: Store): void {
    const interior = this.interiors.get(store.kind);
    if (!interior) return;
    if (this.mountedHorse) this.dismount();
    this.outdoorPosition.copy(this.position);
    this.outdoorHeading = this.heading;
    this.interior = interior;
    this.interiorStore = store;
    this.position.set(interior.origin.x, 0, interior.origin.z + INTERIOR_FRONT - 0.6);
    this.heading = 0;
    this.keys.delete("w");
    this.setIndoor(true);
    this.placeCamera(true);
    const robbed = (this.robbedUntil.get(store.key) ?? 0) > this.clock;
    this.setStatus(
      robbed
        ? `${store.town} ${STORE_NAMES[store.kind].toLowerCase()}: closed after the robbery. Walk to the door to leave.`
        : `Welcome to the ${STORE_NAMES[store.kind].toLowerCase()} in ${store.town}. E: shop · X: hold up the clerk · walk out the door to leave.`,
    );
  }

  private leaveStore(): void {
    this.interior = null;
    this.interiorStore = null;
    this.setIndoor(false);
    this.position.copy(this.outdoorPosition);
    this.heading = this.outdoorHeading;
    this.syncActors(0);
    this.placeCamera(true);
    if (this.wanted > 0) {
      const laws = this.actors.filter((actor) => actor.law);
      laws.slice(0, Math.min(MAX_WANTED, this.wanted + 1)).forEach((law, index) => {
        this.placeLawman(
          law,
          this.position.x + (index - 1.5) * 16,
          this.position.z + 40 + index * 6,
        );
      });
      this.setStatus("The sheriff's posse is waiting outside! Ride out or fight.");
    } else {
      this.setStatus("Back on the street.");
    }
  }

  private buyInStore(): void {
    const store = this.interiorStore;
    if (!store) return;
    if ((this.robbedUntil.get(store.key) ?? 0) > this.clock) {
      this.setStatus("The clerk will not serve you after that robbery.");
      return;
    }
    if (store.kind === "general") {
      if (this.dollars < 15) this.setStatus("Ammunition costs $15.");
      else {
        this.dollars -= 15;
        WESTERN_WEAPONS.forEach((weapon, index) => {
          this.ammo[index] = weapon.capacity;
          this.reserve[index] = weapon.capacity * 3;
        });
        this.setStatus("Bought a full load of ammunition for $15.");
      }
    } else if (store.kind === "saloon") {
      if (this.dollars < 10) this.setStatus("A drink and a bath costs $10.");
      else {
        this.dollars -= 10;
        this.health = 100;
        this.stamina = 100;
        this.setStatus("A whiskey and a rest: health and stamina restored for $10.");
      }
    } else if (store.kind === "gunsmith") {
      if (this.gunLevel >= 3) this.setStatus("Your guns are already fully tuned.");
      else if (this.dollars < 60) this.setStatus("A gun upgrade costs $60.");
      else {
        this.dollars -= 60;
        this.gunLevel += 1;
        this.setStatus(`Guns tuned for $60: +${this.gunLevel * 15}% damage.`);
      }
    } else {
      this.setStatus("The teller eyes your holster. Press X to hold up the bank.");
    }
    this.updateHud();
  }

  private rob(): void {
    if (!this.active) return;
    const store = this.interiorStore;
    const interior = this.interior;
    if (!store || !interior) {
      this.setStatus("Walk into a store (E at the door), then press X to hold up the clerk.");
      return;
    }
    if ((this.robbedUntil.get(store.key) ?? 0) > this.clock) {
      this.setStatus("The till is already empty.");
      return;
    }
    if ((this.ammo[this.weaponIndex] ?? 0) <= 0) {
      this.setStatus("Your gun is empty. The clerk laughs at you. Press R to reload.");
      return;
    }
    const reach = Math.hypot(
      this.position.x - interior.origin.x,
      this.position.z - (interior.origin.z - 4.4),
    );
    if (reach > 12) {
      this.setStatus("Get closer to the counter to hold up the clerk.");
      return;
    }
    const reward = westernRobberyReward(store.kind, this.wanted);
    this.dollars += reward;
    this.wanted = westernRaiseWanted(this.wanted, store.kind);
    this.wantedTimer = 0;
    this.robbedUntil.set(store.key, this.clock + 150);
    this.setStatus(
      `Hands up! You took $${reward} from the ${STORE_NAMES[store.kind].toLowerCase()}. Wanted ${this.wanted}★. Run!`,
    );
    this.updateHud();
  }

  private toggleHorse(): void {
    if (!this.active) return;
    if (this.interior) {
      this.setStatus("You cannot ride indoors.");
      return;
    }
    if (this.mountedHorse) {
      this.dismount();
      return;
    }
    const near = this.nearestHorse();
    if (!near || near.distance > 10) {
      this.setStatus("No horse nearby. Walk up to a horse and press H.");
      return;
    }
    this.mountedHorse = near.horse;
    this.position.copy(near.horse.position);
    this.setStatus("Mounted! Hold Shift to gallop. Horses are fast on the roads.");
  }

  private dismount(): void {
    const horse = this.mountedHorse;
    if (!horse) return;
    this.mountedHorse = null;
    this.position.x = horse.position.x + Math.cos(this.heading) * 4;
    this.position.z = horse.position.z + Math.sin(this.heading) * 4;
    this.position.y = westernTerrainHeight(this.position.x, this.position.z);
    this.setStatus("Dismounted. Press H next to a horse to ride again.");
  }

  private discoverTown(): void {
    this.nearestTown = WESTERN_TOWNS.reduce((closest, town) =>
      Math.hypot(town.x - this.position.x, town.z - this.position.z) <
      Math.hypot(closest.x - this.position.x, closest.z - this.position.z)
        ? town
        : closest,
    );
    if (
      Math.hypot(this.nearestTown.x - this.position.x, this.nearestTown.z - this.position.z) <
      TOWN_RADIUS
    ) {
      this.lastTown = this.nearestTown;
      if (!this.visited.has(this.nearestTown.name)) {
        this.visited.add(this.nearestTown.name);
        this.dollars += 20;
        this.setStatus(
          `Discovered ${this.nearestTown.name}! Earned $20. Step into the stores with E.`,
        );
      }
    }
  }

  private selectWeapon(index: number): void {
    this.weaponIndex = index;
    this.setStatus(`Equipped ${WESTERN_WEAPONS[index]!.name}.`);
    this.updateHud();
  }

  private fire(): void {
    if (!this.active || this.shotCooldown > 0) return;
    if (this.interior) {
      this.setStatus("Holster your gun indoors — press X to hold up the clerk instead.");
      return;
    }
    const weapon = WESTERN_WEAPONS[this.weaponIndex]!;
    if ((this.ammo[this.weaponIndex] ?? 0) <= 0) {
      this.setStatus("Empty weapon. Press R to reload.");
      return;
    }
    this.ammo[this.weaponIndex]! -= 1;
    this.shotCooldown = weapon.cooldown;
    let target: Actor | undefined;
    let nearest = Infinity;
    for (const actor of this.actors) {
      if (actor.defeated || !actor.active) continue;
      const distance = westernTargetDistance(
        this.position,
        this.heading,
        actor.position,
        weapon.range,
      );
      if (distance !== null && distance < nearest) {
        nearest = distance;
        target = actor;
      }
    }
    const position = this.shotLine.geometry.getAttribute("position");
    const distance = target ? nearest : weapon.range;
    const muzzle = this.position.y + (this.mountedHorse ? 6.5 : 3);
    position.setXYZ(0, this.position.x, muzzle, this.position.z);
    position.setXYZ(
      1,
      target?.position.x ?? this.position.x + Math.sin(this.heading) * distance,
      target ? target.position.y + 3 : muzzle,
      target?.position.z ?? this.position.z - Math.cos(this.heading) * distance,
    );
    position.needsUpdate = true;
    this.shotLine.geometry.computeBoundingSphere();
    this.shotLineTime = 0.2;
    this.shotLine.visible = true;
    if (target) {
      target.health -= weapon.damage * (1 + this.gunLevel * 0.15);
      if (target.health <= 0) {
        target.defeated = true;
        target.person.group.visible = false;
        if (target.law) {
          this.wanted = Math.min(MAX_WANTED, this.wanted + 1);
          this.wantedTimer = 0;
          this.setStatus(`Lawman down! Wanted ${this.wanted}★.`);
        } else {
          this.bounties += 1;
          this.dollars += 15;
          this.setStatus("Outlaw defeated · bounty $15.");
        }
      } else {
        this.setStatus(
          `Hit! ${target.law ? "Lawman" : "Outlaw"} health ${Math.ceil(target.health)}.`,
        );
      }
    } else {
      this.setStatus(`No target in ${weapon.name} range. Face a nearby outlaw to aim.`);
    }
    this.updateHud();
  }

  private reload(): void {
    const weapon = WESTERN_WEAPONS[this.weaponIndex]!;
    const result = reloadWesternAmmo(
      this.ammo[this.weaponIndex]!,
      this.reserve[this.weaponIndex]!,
      weapon.capacity,
    );
    this.ammo[this.weaponIndex] = result.loaded;
    this.reserve[this.weaponIndex] = result.reserve;
    this.setStatus(
      result.loaded === 0 ? "Out of ammunition. Resupply in a town." : `${weapon.name} reloaded.`,
    );
    this.updateHud();
  }

  private resupply(): void {
    const distance = Math.hypot(
      this.position.x - this.nearestTown.x,
      this.position.z - this.nearestTown.z,
    );
    if (distance >= TOWN_RADIUS) {
      this.setStatus("Visit a town to resupply, or walk to a store door and press E to go inside.");
    } else if (this.dollars < 20) {
      this.setStatus("Resupply costs $20. Earn bounties, discover towns or rob a store.");
    } else {
      this.dollars -= 20;
      this.health = 100;
      WESTERN_WEAPONS.forEach((weapon, index) => {
        this.ammo[index] = weapon.capacity;
        this.reserve[index] = weapon.capacity * 3;
      });
      this.setStatus(`${this.nearestTown.name}: health and ammunition restored for $20.`);
    }
    this.updateHud();
  }

  private respawn(): void {
    if (this.mountedHorse) this.dismount();
    this.position.set(this.lastTown.x - 8, 0, this.lastTown.z + 4);
    this.heading = Math.PI / 2;
    this.health = 100;
    this.wanted = 0;
    this.dollars = Math.max(0, this.dollars - 15);
    this.setStatus(
      `Returned to ${this.lastTown.name} after defeat · lost up to $15 and your wanted level.`,
    );
  }

  private updateHud(): void {
    const weapon = WESTERN_WEAPONS[this.weaponIndex]!;
    const distance = Math.round(
      Math.hypot(this.nearestTown.x - this.position.x, this.nearestTown.z - this.position.z),
    );
    this.healthBar.style.width = `${THREE.MathUtils.clamp(this.health, 0, 100)}%`;
    this.staminaBar.style.width = `${THREE.MathUtils.clamp(this.stamina, 0, 100)}%`;
    const stars = "★".repeat(this.wanted) + "☆".repeat(MAX_WANTED - this.wanted);
    this.hud.textContent = `$${this.dollars} · ${weapon.name.toUpperCase()} ${this.ammo[this.weaponIndex]}/${this.reserve[this.weaponIndex]} · WANTED ${stars} · BOUNTIES ${this.bounties}/36 · TOWNS ${this.visited.size}/${WESTERN_TOWNS.length} · ${this.interior ? "INDOORS" : `${this.nearestTown.name.toUpperCase()} ${distance}m`}${this.mountedHorse ? " · ON HORSEBACK" : ""}`;
    this.updatePrompt();
    this.drawMiniMap();
    if (!this.bigMapWrap.hidden) this.drawBigMap();
  }

  private updatePrompt(): void {
    let text: string;
    if (this.interior && this.interiorStore) {
      const kind = this.interiorStore.kind;
      const buy = {
        general: "buy ammo $15",
        saloon: "rest $10",
        gunsmith: "tune guns $60",
        bank: "",
      }[kind];
      text = `${buy ? `E — ${buy} · ` : ""}X — hold up the clerk · walk out the front to leave`;
    } else {
      const store = this.nearestStore();
      const horse = this.nearestHorse();
      const parts: string[] = [];
      if (store && store.distance < 7)
        parts.push(`E — enter ${STORE_NAMES[store.store.kind].toLowerCase()}`);
      if (this.mountedHorse) parts.push("H — dismount");
      else if (horse && horse.distance < 10) parts.push("H — mount horse");
      text = parts.join(" · ");
    }
    this.prompt.textContent = text;
    this.prompt.hidden = text === "";
  }

  private drawMiniMap(): void {
    const ctx = this.miniContext;
    const size = this.miniMap.width;
    const half = size / 2;
    const view = 330;
    const scale = half / view;
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, half - 3, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = "#3b2e22";
    ctx.fillRect(0, 0, size, size);
    const cameraPosition = this.interior ? this.outdoorPosition : this.position;
    const rotation = this.interior ? this.outdoorHeading : this.heading;
    ctx.save();
    ctx.translate(half, half);
    ctx.rotate(-rotation);
    ctx.scale(scale, scale);
    ctx.translate(-cameraPosition.x, -cameraPosition.z);
    ctx.drawImage(
      this.mapBase,
      -WESTERN_WORLD_RADIUS,
      -WESTERN_WORLD_RADIUS,
      WESTERN_WORLD_RADIUS * 2,
      WESTERN_WORLD_RADIUS * 2,
    );
    ctx.restore();
    const project = (x: number, z: number): [number, number] => {
      const dx = x - cameraPosition.x;
      const dz = z - cameraPosition.z;
      return [
        half + (dx * Math.cos(rotation) + dz * Math.sin(rotation)) * scale,
        half + (-dx * Math.sin(rotation) + dz * Math.cos(rotation)) * scale,
      ];
    };
    const dot = (x: number, z: number, radius: number, color: string): void => {
      const [mx, mz] = project(x, z);
      if (Math.hypot(mx - half, mz - half) > half - 6) return;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(mx, mz, radius, 0, Math.PI * 2);
      ctx.fill();
    };
    for (const horse of this.horses) dot(horse.position.x, horse.position.z, 2.5, "#e0b074");
    for (const actor of this.actors) {
      if (actor.active && !actor.defeated)
        dot(actor.position.x, actor.position.z, 3, actor.law ? "#5b9bff" : "#ff6b57");
    }
    ctx.font = "bold 13px system-ui, sans-serif";
    ctx.textAlign = "center";
    for (const town of WESTERN_TOWNS) {
      const [mx, mz] = project(town.x, town.z);
      const offset = Math.hypot(mx - half, mz - half);
      const color = this.visited.has(town.name) ? "#ffe28a" : "#ffffff";
      ctx.fillStyle = color;
      if (offset < half - 16) {
        ctx.fillRect(mx - 5, mz - 5, 10, 10);
        ctx.strokeStyle = "#1a110b";
        ctx.lineWidth = 3;
        ctx.strokeText(town.name, mx, mz - 10);
        ctx.fillText(town.name, mx, mz - 10);
      } else {
        const angle = Math.atan2(mz - half, mx - half);
        ctx.beginPath();
        ctx.arc(
          half + Math.cos(angle) * (half - 12),
          half + Math.sin(angle) * (half - 12),
          4,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
    }
    ctx.restore();
    ctx.strokeStyle = "#d5aa6e";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(half, half, half - 2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 15px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(
      "N",
      half - Math.sin(rotation) * (half - 14),
      half - Math.cos(rotation) * (half - 14),
    );
    ctx.fillStyle = "#77f4dd";
    ctx.strokeStyle = "#0b1e1b";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(half, half - 9);
    ctx.lineTo(half + 7, half + 8);
    ctx.lineTo(half, half + 4);
    ctx.lineTo(half - 7, half + 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  private drawBigMap(): void {
    const ctx = this.bigContext;
    const size = this.bigMap.width;
    const toMap = (value: number): number =>
      ((value + WESTERN_WORLD_RADIUS) / (WESTERN_WORLD_RADIUS * 2)) * size;
    ctx.drawImage(this.mapBase, 0, 0, size, size);
    ctx.strokeStyle = "#3b2e22";
    ctx.lineWidth = 6;
    ctx.strokeRect(0, 0, size, size);
    ctx.textAlign = "center";
    ctx.font = "bold 18px Georgia, serif";
    for (const town of WESTERN_TOWNS) {
      ctx.fillStyle = this.visited.has(town.name) ? "#ffe28a" : "#ffffff";
      ctx.strokeStyle = "#1a110b";
      ctx.lineWidth = 4;
      ctx.fillRect(toMap(town.x) - 6, toMap(town.z) - 6, 12, 12);
      ctx.strokeText(town.name, toMap(town.x), toMap(town.z) - 12);
      ctx.fillText(town.name, toMap(town.x), toMap(town.z) - 12);
    }
    for (const actor of this.actors) {
      if (!actor.active || actor.defeated) continue;
      ctx.fillStyle = actor.law ? "#5b9bff" : "#ff6b57";
      ctx.fillRect(toMap(actor.position.x) - 2, toMap(actor.position.z) - 2, 5, 5);
    }
    ctx.fillStyle = "#e0b074";
    for (const horse of this.horses)
      ctx.fillRect(toMap(horse.position.x) - 2, toMap(horse.position.z) - 2, 4, 4);
    const here = this.interior ? this.outdoorPosition : this.position;
    const facing = this.interior ? this.outdoorHeading : this.heading;
    ctx.save();
    ctx.translate(toMap(here.x), toMap(here.z));
    ctx.rotate(facing);
    ctx.fillStyle = "#77f4dd";
    ctx.strokeStyle = "#0b1e1b";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -11);
    ctx.lineTo(8, 9);
    ctx.lineTo(0, 5);
    ctx.lineTo(-8, 9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = "rgba(26, 17, 11, 0.8)";
    ctx.fillRect(8, size - 30, 330, 24);
    ctx.fillStyle = "#ffffff";
    ctx.font = "13px system-ui, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(
      "You · gold towns visited · red outlaws · blue lawmen · tan horses",
      14,
      size - 13,
    );
  }
}

export function createWesternGame(onBack: () => void): LibraryGame {
  return new WesternGame(onBack);
}

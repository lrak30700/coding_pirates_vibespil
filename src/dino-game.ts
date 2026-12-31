import { audioLevel, getSettings } from "./settings";
import { renderWithSettings } from "./shared-graphics";
import * as THREE from "three";
import {
  node,
  readLibraryBest,
  saveLibraryBest,
  setupGame,
  type LibraryGame,
} from "./library-shared";
import "./dino-game.css";

export const BUILDING_TYPES = ["house", "shop", "office", "tower", "fuel", "stadium"] as const;
export type BuildingType = (typeof BUILDING_TYPES)[number];
export type CityLot = {
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  type: BuildingType;
};
export const DINO_LEVELS = [
  { name: "REX", score: 0, scale: 1, damage: 1, health: 100 },
  { name: "ALPHA", score: 2500, scale: 1.18, damage: 1.3, health: 125 },
  { name: "TITAN", score: 8000, scale: 1.4, damage: 1.65, health: 155 },
  { name: "APEX", score: 16000, scale: 1.65, damage: 2, health: 190 },
] as const;
const values: Record<BuildingType, number> = {
  house: 100,
  shop: 160,
  office: 240,
  tower: 350,
  fuel: 220,
  stadium: 600,
};
export function buildingValue(type: BuildingType, height: number): number {
  return Math.round(values[type] + Math.max(0, height) * 12);
}
export function dinoLevelForScore(score: number): number {
  let level = 0;
  for (let i = 1; i < DINO_LEVELS.length; i += 1) if (score >= DINO_LEVELS[i]!.score) level = i;
  return level;
}
export function comboMultiplier(chain: number, secondsSinceLast: number): number {
  return secondsSinceLast > 6 || chain <= 0 ? 1 : Math.min(5, 1 + Math.floor(chain / 3) * 0.5);
}
export function alertLevel(destructionRatio: number): number {
  return Math.min(5, Math.max(0, Math.floor(Math.max(0, destructionRatio) * 5)));
}
export function damageAfterArmor(damage: number, armor: number): number {
  return Math.max(0, damage) * (1 - Math.min(0.9, Math.max(0, armor)));
}
export function applyBuildingDamage(hp: number, dmg: number): { hp: number; destroyed: boolean } {
  const remaining = Math.max(0, hp - Math.max(0, dmg));
  return { hp: remaining, destroyed: hp > 0 && remaining === 0 };
}
export function generateCityLayout(seed: number): CityLot[] {
  let state = seed >>> 0;
  const random = (): number => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const lots: CityLot[] = [];
  for (let x = 0; x < 10; x += 1)
    for (let z = 0; z < 10; z += 1) {
      const roll = random();
      const type: BuildingType =
        x === 1 && z === 1
          ? "stadium"
          : roll < 0.12
            ? "fuel"
            : roll < 0.34
              ? "house"
              : roll < 0.53
                ? "shop"
                : roll < 0.8
                  ? "office"
                  : "tower";
      const height =
        type === "stadium"
          ? 5
          : type === "fuel"
            ? 4
            : type === "house"
              ? 5 + random() * 3
              : type === "shop"
                ? 6 + random() * 4
                : type === "office"
                  ? 10 + random() * 10
                  : 21 + random() * 18;
      lots.push({
        x: (x - 4.5) * 24,
        z: (z - 4.5) * 24,
        width: 10 + random() * 4,
        depth: 10 + random() * 4,
        height,
        type,
      });
    }
  return lots;
}
export function ratingFor(
  score: number,
  timeSeconds: number,
  healthLeft: number,
): "S" | "A" | "B" | "C" {
  const points = score + Math.max(0, 300 - timeSeconds) * 25 + Math.max(0, healthLeft) * 80;
  return points >= 65000 ? "S" : points >= 48000 ? "A" : points >= 30000 ? "B" : "C";
}

const geometry = {
  box: new THREE.BoxGeometry(1, 1, 1),
  sphere: new THREE.SphereGeometry(1, 12, 8),
  cone: new THREE.ConeGeometry(1, 1, 6),
  cylinder: new THREE.CylinderGeometry(1, 1, 1, 10),
};
const crackGeometry = new THREE.BufferGeometry().setFromPoints([
  new THREE.Vector3(-0.2, 0.95, 0),
  new THREE.Vector3(0, 0.65, 0),
  new THREE.Vector3(0, 0.65, 0),
  new THREE.Vector3(-0.1, 0.4, 0),
  new THREE.Vector3(-0.1, 0.4, 0),
  new THREE.Vector3(0.18, 0.08, 0),
  new THREE.Vector3(0, 0.65, 0),
  new THREE.Vector3(0.22, 0.48, 0),
]);
const crackMaterial = new THREE.LineBasicMaterial({ color: "#242b29" });
const materials = new Map<string, THREE.MeshStandardMaterial>();
function mat(color: string, emissive = "#000000"): THREE.MeshStandardMaterial {
  const key = `${color}/${emissive}`;
  let value = materials.get(key);
  if (!value) {
    value = new THREE.MeshStandardMaterial({ color, emissive, roughness: 0.8 });
    materials.set(key, value);
  }
  return value;
}
function part(
  parent: THREE.Object3D,
  shape: keyof typeof geometry,
  color: string,
  scale: [number, number, number],
  pos: [number, number, number],
  emissive = "#000000",
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry[shape], mat(color, emissive));
  mesh.scale.set(...scale);
  mesh.position.set(...pos);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}
function makeDino(): {
  group: THREE.Group;
  legs: THREE.Group[];
  tail: THREE.Group[];
  jaw: THREE.Group;
} {
  const group = new THREE.Group();
  part(group, "sphere", "#437d4e", [3.1, 2.7, 4], [0, 5, 0]);
  part(group, "sphere", "#cf9251", [2.4, 1.5, 3.2], [0, 3.9, -0.5]);
  part(group, "sphere", "#508f59", [2, 1.8, 2.3], [0, 7.2, -2.8]);
  part(group, "box", "#5c9d61", [2.7, 1.4, 3.5], [0, 7, -4.4]);
  const jaw = new THREE.Group();
  jaw.position.set(0, 6.5, -3.2);
  group.add(jaw);
  part(jaw, "box", "#cc9857", [2.5, 0.55, 3.1], [0, 0, -1.3]);
  for (const side of [-1, 1]) {
    part(group, "sphere", "#f8e77d", [0.35, 0.35, 0.25], [side * 1.7, 7.9, -3.55], "#b87317");
    part(group, "sphere", "#141f17", [0.13, 0.2, 0.12], [side * 1.83, 7.9, -3.75]);
    for (let i = 0; i < 4; i += 1)
      part(jaw, "cone", "#fff0c8", [0.2, 0.45, 0.2], [side * 1.05, 0.43, -0.3 - i * 0.65]);
    const arm = part(group, "sphere", "#508f59", [0.5, 1.2, 0.5], [side * 2.8, 5.2, -1.8]);
    arm.rotation.z = side * 0.7;
  }
  const legs: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const leg = new THREE.Group();
    leg.position.set(side * 1.8, 3.8, 0.5);
    group.add(leg);
    part(leg, "sphere", "#366b43", [1.1, 2.2, 1.25], [0, -1.5, 0]);
    part(leg, "box", "#467a48", [1.6, 0.75, 2.3], [0, -3.2, -0.6]);
    for (let n = -1; n <= 1; n += 1)
      part(leg, "cone", "#ebd7aa", [0.22, 0.7, 0.22], [n * 0.5, -3, -1.7]).rotation.x =
        -Math.PI / 2;
    legs.push(leg);
  }
  const tail: THREE.Group[] = [];
  let parent: THREE.Object3D = group;
  for (let i = 0; i < 5; i += 1) {
    const joint = new THREE.Group();
    joint.position.set(0, i === 0 ? 5 : 0, i === 0 ? 3 : 2);
    parent.add(joint);
    const r = 1.8 - i * 0.3;
    part(joint, "sphere", "#417e4c", [r, r * 0.8, 2], [0, 0, 1]);
    tail.push(joint);
    parent = joint;
  }
  for (let i = 0; i < 6; i += 1)
    part(group, "cone", "#9abd78", [0.6, 1.5, 0.6], [0, 7.3 - i * 0.2, -1 + i * 1.1]);
  return { group, legs, tail, jaw };
}

type Building = CityLot & {
  group: THREE.Group;
  mesh: THREE.Mesh;
  cracks: THREE.LineSegments;
  hp: number;
  maxHp: number;
  value: number;
  burn: number;
  collapse: number;
  gone: boolean;
};
type EnemyKind = "soldier" | "tank" | "heli" | "boss";
type Enemy = {
  kind: EnemyKind;
  group: THREE.Group;
  hp: number;
  maxHp: number;
  cooldown: number;
  stun: number;
  phase: number;
};
type Particle = {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  life: number;
  kind: "debris" | "flame" | "smoke";
  damage: boolean;
};
type Projectile = { mesh: THREE.Mesh; velocity: THREE.Vector3; life: number; damage: number };
const BEST_KEY = "starfall-dino-best";
const clamp = THREE.MathUtils.clamp;

class DinoGame implements LibraryGame {
  readonly element: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly status: HTMLElement;
  private readonly viewport: HTMLElement;
  private readonly hud: HTMLElement;
  private readonly bossHud: HTMLElement;
  private readonly overlay: HTMLElement;
  private readonly fullButton: HTMLButtonElement;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(54, 1, 0.5, 800);
  private readonly renderer: THREE.WebGLRenderer;
  private readonly dino = makeDino();
  private readonly buildings: Building[] = [];
  private readonly enemies: Enemy[] = [];
  private readonly particles: Particle[] = [];
  private readonly projectiles: Projectile[] = [];
  private readonly keys = new Set<string>();
  private readonly civilians: THREE.InstancedMesh;
  private readonly cars: THREE.InstancedMesh;
  private readonly peoplePositions: THREE.Vector3[] = [];
  private readonly carPositions: THREE.Vector3[] = [];
  private readonly dummy = new THREE.Object3D();
  private readonly laser = part(
    this.scene,
    "cylinder",
    "#ff7764",
    [0.35, 1, 0.35],
    [0, 0, 0],
    "#ff2211",
  );
  private hudTimer = 0;
  private active = false;
  private frame = 0;
  private previous = 0;
  private time = 0;
  private heading = 0;
  private score = 0;
  private best = 0;
  private health = 100;
  private stamina = 100;
  private energy = 100;
  private rage = 0;
  private mega = 0;
  private chain = 0;
  private lastDestroy = -100;
  private destroyedValue = 0;
  private totalValue = 0;
  private cooldowns = { bite: 0, tail: 0, roar: 0 };
  private level = 0;
  private shake = 0;
  private walk = 0;
  private spawnTimer = 4;
  private ended = false;
  private bossSpawned = false;
  private fireSound = 0;
  private audio: AudioContext | null = null;

  constructor(onBack: () => void) {
    const ui = setupGame(
      {
        mode: "dino",
        title: "Rex Rampage",
        eyebrow: "3D DESTRUCTION · RAMPAGE",
        instructions:
          "W/S move · A/D turn · Shift sprint · Space bite · Q tail · E fire (Alpha) · R roar · F fullscreen. Destroy the city, evolve, and defeat the mech!",
      },
      onBack,
    );
    this.element = ui.element;
    this.canvas = ui.canvas;
    this.status = ui.status;
    this.status.before(node("p", "library-game-status", ui.status.textContent ?? ""));
    this.viewport = node("div", "dino-viewport");
    this.canvas.replaceWith(this.viewport);
    this.viewport.append(this.canvas);
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.2;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene.background = new THREE.Color("#e8a880");
    this.scene.fog = new THREE.Fog("#d9a398", 150, 360);
    const hemi = new THREE.HemisphereLight("#d5eaff", "#654636", 2.1);
    const sun = new THREE.DirectionalLight("#ffe1b2", 3);
    sun.position.set(-80, 140, 50);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, {
      left: -150,
      right: 150,
      top: 150,
      bottom: -150,
      near: 1,
      far: 400,
    });
    sun.shadow.bias = -0.0007;
    this.scene.add(hemi, sun);
    this.buildWorld();
    this.scene.add(this.dino.group);
    this.camera.position.set(0, 25, 35);
    this.camera.lookAt(0, 6, 0);
    this.laser.visible = false;
    this.civilians = new THREE.InstancedMesh(geometry.box, mat("#ffdbb4"), 50);
    this.cars = new THREE.InstancedMesh(geometry.box, mat("#d94e39"), 35);
    this.civilians.castShadow = true;
    this.cars.castShadow = true;
    this.scene.add(this.civilians, this.cars);
    for (let i = 0; i < 50; i += 1)
      this.peoplePositions.push(
        new THREE.Vector3(((i % 10) - 4.5) * 24 + 8, 0.8, (Math.floor(i / 10) - 2) * 40),
      );
    for (let i = 0; i < 35; i += 1)
      this.carPositions.push(new THREE.Vector3(((i % 10) - 5) * 24, 0.8, ((i * 37) % 220) - 110));
    for (let i = 0; i < 150; i += 1) {
      const mesh = new THREE.Mesh(geometry.box, mat("#b9a190"));
      mesh.visible = false;
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        velocity: new THREE.Vector3(),
        life: 0,
        kind: "debris",
        damage: false,
      });
    }
    for (let i = 0; i < 60; i += 1) {
      const mesh = new THREE.Mesh(geometry.sphere, mat("#ffb441", "#b33c08"));
      mesh.visible = false;
      this.scene.add(mesh);
      this.projectiles.push({ mesh, velocity: new THREE.Vector3(), life: 0, damage: 0 });
    }
    this.hud = node("div", "dino-hud");
    this.bossHud = node("div", "dino-boss");
    this.bossHud.hidden = true;
    this.overlay = node("div", "dino-result");
    this.overlay.hidden = true;
    this.fullButton = node("button", "dino-fullscreen", "FULLSCREEN (F)");
    this.fullButton.type = "button";
    this.fullButton.addEventListener("click", () => this.fullscreen());
    this.viewport.append(this.hud, this.bossHud, this.fullButton, this.overlay);
    const controls: [string, string][] = [
      ["▲ FORWARD", "w"],
      ["▼ BACK", "s"],
      ["◀ LEFT", "a"],
      ["RIGHT ▶", "d"],
      ["SPRINT", "shift"],
      ["BITE / STOMP", " "],
      ["TAIL", "q"],
      ["FIRE", "e"],
      ["ROAR", "r"],
    ];
    for (const [label, key] of controls) {
      const button = node("button", "dino-control", label);
      button.type = "button";
      button.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        button.setPointerCapture(event.pointerId);
        this.press(key);
      });
      const release = (): void => {
        this.keys.delete(key);
      };
      button.addEventListener("pointerup", release);
      button.addEventListener("pointercancel", release);
      button.addEventListener("lostpointercapture", release);
      button.addEventListener("click", (event) => {
        if (event.detail === 0) {
          this.press(key);
          window.setTimeout(release, 180);
        }
      });
      ui.controls.append(button);
    }
    window.addEventListener("keydown", this.keyDown);
    window.addEventListener("keyup", this.keyUp);
    window.addEventListener("blur", this.clearKeys);
    window.addEventListener("resize", this.resize);
    document.addEventListener("fullscreenchange", this.fullscreenChanged);
    this.best = readLibraryBest(BEST_KEY);
    this.updateHud();
  }
  activate(): void {
    if (this.active) return;
    this.active = true;
    this.previous = 0;
    this.resize();
    this.canvas.focus();
    this.frame = requestAnimationFrame(this.tick);
  }
  deactivate(): void {
    this.active = false;
    this.keys.clear();
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    if (document.fullscreenElement === this.element) void document.exitFullscreen();
  }
  private say(text: string): void {
    this.status.textContent = text;
  }
  private readonly keyDown = (event: KeyboardEvent): void => {
    if (!this.active || event.repeat) return;
    if (event.target instanceof HTMLButtonElement && (event.key === " " || event.key === "Enter"))
      return;
    const key = event.key.toLowerCase();
    if (
      [
        "w",
        "a",
        "s",
        "d",
        "shift",
        " ",
        "q",
        "e",
        "r",
        "f",
        "arrowup",
        "arrowdown",
        "arrowleft",
        "arrowright",
      ].includes(key)
    ) {
      event.preventDefault();
      this.press(key);
    }
  };
  private readonly keyUp = (event: KeyboardEvent): void => {
    this.keys.delete(event.key.toLowerCase());
  };
  private readonly clearKeys = (): void => {
    this.keys.clear();
  };
  private press(key: string): void {
    if (!this.active) return;
    this.keys.add(key);
    if (key === "f") this.fullscreen();
    else if (key === " ") this.attack("bite");
    else if (key === "q") this.attack("tail");
    else if (key === "r") this.attack("roar");
    else if (key === "e" && this.level < 1)
      this.say("Reach Alpha at 2,500 points to unlock fire breath.");
  }
  private fullscreen(): void {
    if (!this.active) return;
    if (document.fullscreenElement === this.element) {
      void document.exitFullscreen();
      return;
    }
    if (!this.element.requestFullscreen) {
      this.say("Fullscreen is unavailable in this browser.");
      return;
    }
    this.element
      .requestFullscreen()
      .catch(() => this.say("Fullscreen was blocked by the browser."));
  }
  private readonly fullscreenChanged = (): void => {
    this.fullButton.textContent =
      document.fullscreenElement === this.element ? "EXIT FULLSCREEN (F)" : "FULLSCREEN (F)";
    this.resize();
  };
  private readonly resize = (): void => {
    const full = document.fullscreenElement === this.element;
    const width = full ? window.innerWidth : Math.max(1, this.canvas.clientWidth || 900);
    const height = full
      ? window.innerHeight
      : Math.max(280, Math.min(window.innerHeight * 0.7, width * 0.62));
    this.renderer.setSize(width, height, false);
    this.canvas.style.height = `${height}px`;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  };
  private readonly tick = (time: number): void => {
    this.frame = 0;
    if (!this.active) return;
    let remaining = this.previous ? Math.min((time - this.previous) / 1000, 0.15) : 0;
    this.previous = time;
    while (remaining > 0) {
      const dt = Math.min(remaining, 0.025);
      if (!this.ended) this.update(dt);
      remaining -= dt;
    }
    this.hudTimer -= 1;
    if (this.hudTimer <= 0) {
      this.updateHud();
      this.hudTimer = 6;
    }
    renderWithSettings(this.renderer, this.scene, this.camera);
    this.frame = requestAnimationFrame(this.tick);
  };
  private texture(kind: "road" | "windows" | "sky"): THREE.CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 512;
    const c = canvas.getContext("2d");
    if (!c) throw new Error("Canvas textures are unavailable.");
    if (kind === "sky") {
      const g = c.createLinearGradient(0, 0, 0, 512);
      g.addColorStop(0, "#294c75");
      g.addColorStop(0.55, "#e88d72");
      g.addColorStop(1, "#ffe0a6");
      c.fillStyle = g;
      c.fillRect(0, 0, 512, 512);
      c.fillStyle = "#ffe5a7";
      c.beginPath();
      c.arc(390, 290, 40, 0, Math.PI * 2);
      c.fill();
    } else if (kind === "road") {
      c.fillStyle = "#343b3c";
      c.fillRect(0, 0, 512, 512);
      c.fillStyle = "#bfb2a0";
      c.fillRect(70, 70, 372, 372);
      c.fillStyle = "#737c6d";
      c.fillRect(84, 84, 344, 344);
      c.strokeStyle = "#e4c878";
      c.lineWidth = 3;
      c.setLineDash([22, 17]);
      c.beginPath();
      c.moveTo(0, 35);
      c.lineTo(512, 35);
      c.moveTo(35, 0);
      c.lineTo(35, 512);
      c.stroke();
    } else {
      c.fillStyle = "#82959a";
      c.fillRect(0, 0, 512, 512);
      for (let y = 12; y < 512; y += 32)
        for (let x = 10; x < 512; x += 32) {
          c.fillStyle = (x * 7 + y * 3) % 5 === 0 ? "#ffd895" : "#345b6b";
          c.fillRect(x, y, 19, 20);
        }
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }
  private buildWorld(): void {
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(390, 24, 16),
      new THREE.MeshBasicMaterial({ map: this.texture("sky"), side: THREE.BackSide, fog: false }),
    );
    this.scene.add(sky);
    const road = this.texture("road");
    road.wrapS = road.wrapT = THREE.RepeatWrapping;
    road.repeat.set(10, 10);
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(240, 240),
      new THREE.MeshStandardMaterial({ map: road, roughness: 1 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);
    part(this.scene, "box", "#487f8d", [500, 0.2, 500], [0, -0.4, 0], "#142b35");
    const windows = this.texture("windows");
    for (const lot of generateCityLayout(4721)) {
      const group = new THREE.Group();
      group.position.set(lot.x, 0, lot.z);
      this.scene.add(group);
      part(group, "box", "#b5aaa0", [lot.width + 2, 0.35, lot.depth + 2], [0, 0.15, 0]);
      const texture = windows.clone();
      texture.needsUpdate = true;
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.repeat.set(Math.max(1, lot.width / 7), Math.max(1, lot.height / 7));
      const color =
        lot.type === "fuel"
          ? "#d8a481"
          : lot.type === "house"
            ? "#b99b87"
            : lot.type === "stadium"
              ? "#d4c2a1"
              : "#a4b9ba";
      const mesh = new THREE.Mesh(
        geometry.box,
        new THREE.MeshStandardMaterial({ color, map: texture, roughness: 0.85 }),
      );
      mesh.scale.set(lot.width, lot.height, lot.depth);
      mesh.position.y = lot.height / 2;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
      const cracks = new THREE.LineSegments(crackGeometry, crackMaterial);
      cracks.scale.set(lot.width, lot.height, 1);
      cracks.position.z = lot.depth / 2 + 0.02;
      cracks.visible = false;
      group.add(cracks);
      part(
        group,
        "box",
        lot.type === "fuel" ? "#e7543e" : "#5b6668",
        [lot.width + 0.5, 0.6, lot.depth + 0.5],
        [0, lot.height, 0],
      );
      if (lot.type === "fuel") {
        const tank = part(
          group,
          "cylinder",
          "#ecddd0",
          [2, 5, 2],
          [lot.width * 0.35, 2.5, lot.depth * 0.35],
        );
        tank.rotation.z = Math.PI / 2;
      }
      if (lot.type === "stadium")
        part(
          group,
          "box",
          "#679a64",
          [lot.width * 0.7, 0.2, lot.depth * 0.7],
          [0, lot.height + 0.4, 0],
        );
      const maxHp = 45 + lot.height * 3;
      const value = buildingValue(lot.type, lot.height);
      this.totalValue += value;
      this.buildings.push({
        ...lot,
        group,
        mesh,
        cracks,
        hp: maxHp,
        maxHp,
        value,
        burn: 0,
        collapse: 0,
        gone: false,
      });
    }
    for (let i = 0; i < 38; i += 1) {
      const x = ((i % 10) - 4.5) * 24 + 9;
      const z = (Math.floor(i / 10) - 1.5) * 48 + 8;
      part(this.scene, "cylinder", "#5e4936", [0.35, 4, 0.35], [x, 2, z]);
      part(this.scene, "sphere", "#497c53", [2, 2.4, 2], [x, 5, z]);
      const light = part(this.scene, "cylinder", "#52616a", [0.13, 6, 0.13], [x + 3, 3, z]);
      light.castShadow = false;
      part(this.scene, "sphere", "#ffdda0", [0.45, 0.3, 0.45], [x + 3, 6, z], "#b57939");
    }
    for (let i = 0; i < 20; i += 1) {
      const h = 15 + ((i * 17) % 45);
      part(this.scene, "box", "#9c8290", [14, h, 14], [(i - 10) * 24, h / 2, -170]);
    }
    part(this.scene, "box", "#697d7c", [95, 2, 8], [0, 2, 145]);
    for (const x of [-35, 35]) part(this.scene, "box", "#738885", [3, 13, 3], [x, 6, 145]);
  }
  private sound(frequency: number, duration = 0.1): void {
    try {
      const level = audioLevel("sfx");
      if (level <= 0) return;
      this.audio ??= new AudioContext();
      const oscillator = this.audio.createOscillator();
      const gain = this.audio.createGain();
      oscillator.type = "sawtooth";
      oscillator.frequency.setValueAtTime(frequency, this.audio.currentTime);
      oscillator.frequency.exponentialRampToValueAtTime(
        Math.max(30, frequency / 2),
        this.audio.currentTime + duration,
      );
      gain.gain.setValueAtTime(0.035 * level, this.audio.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, this.audio.currentTime + duration);
      oscillator.connect(gain);
      gain.connect(this.audio.destination);
      oscillator.start();
      oscillator.stop(this.audio.currentTime + duration);
    } catch {
      /* Audio is optional. */
    }
  }
  private spawnParticle(position: THREE.Vector3, kind: Particle["kind"], count: number): void {
    for (let i = 0; i < count; i += 1) {
      const p = this.particles.find((item) => item.life <= 0);
      if (!p) break;
      p.kind = kind;
      p.life = kind === "debris" ? 1.7 + Math.random() : kind === "smoke" ? 1.8 : 0.5;
      p.damage = kind === "debris";
      p.mesh.visible = true;
      p.mesh.position.copy(position);
      p.mesh.material =
        kind === "flame"
          ? mat("#ff9b2b", "#e83b05")
          : kind === "smoke"
            ? mat("#77706b")
            : mat("#aa8d78");
      const size = kind === "debris" ? 0.6 + Math.random() * 1.2 : kind === "smoke" ? 1.5 : 1;
      p.mesh.scale.setScalar(size);
      p.velocity.set(
        (Math.random() - 0.5) * 12,
        4 + Math.random() * 11,
        (Math.random() - 0.5) * 12,
      );
    }
  }
  private hitBuilding(building: Building, damage: number): void {
    if (building.gone) return;
    const result = applyBuildingDamage(building.hp, damage);
    building.hp = result.hp;
    building.cracks.visible = building.hp < building.maxHp * 0.7;
    (building.mesh.material as THREE.MeshStandardMaterial).color.multiplyScalar(0.97);
    building.group.rotation.z = (1 - building.hp / building.maxHp) * 0.1;
    if (!result.destroyed) return;
    building.gone = true;
    building.collapse = 1;
    this.destroyedValue += building.value;
    this.chain = this.time - this.lastDestroy <= 6 ? this.chain + 1 : 1;
    this.lastDestroy = this.time;
    const reward = Math.round(building.value * comboMultiplier(this.chain, 0));
    this.score += reward;
    this.rage = Math.min(100, this.rage + 8);
    this.spawnParticle(
      new THREE.Vector3(building.x, building.height * 0.5, building.z),
      "debris",
      8,
    );
    this.spawnParticle(new THREE.Vector3(building.x, 3, building.z), "smoke", 5);
    this.shake = Math.max(this.shake, 0.9);
    this.sound(95, 0.22);
    if (building.type === "fuel") {
      this.say("FUEL EXPLOSION! Chain reactions damage the whole block.");
      this.spawnParticle(new THREE.Vector3(building.x, 4, building.z), "flame", 15);
      for (const other of this.buildings)
        if (!other.gone && Math.hypot(other.x - building.x, other.z - building.z) < 30)
          this.hitBuilding(other, 80);
      for (const enemy of this.enemies)
        if (
          enemy.group.position.distanceTo(
            new THREE.Vector3(building.x, enemy.group.position.y, building.z),
          ) < 30
        )
          enemy.hp -= 90;
    }
  }
  private attack(kind: "bite" | "tail" | "roar"): void {
    if (this.ended || this.cooldowns[kind] > 0) return;
    this.cooldowns[kind] = kind === "bite" ? 0.55 : kind === "tail" ? 4 : 12;
    const scale = DINO_LEVELS[this.level]!.scale;
    const radius = (kind === "bite" ? 14 : kind === "tail" ? 20 : 32) * scale;
    const damage =
      (kind === "bite" ? 75 : 55) * DINO_LEVELS[this.level]!.damage * (this.mega > 0 ? 2 : 1);
    if (kind === "roar") {
      for (const enemy of this.enemies)
        if (enemy.group.position.distanceTo(this.dino.group.position) < radius) enemy.stun = 4;
      this.health = Math.min(DINO_LEVELS[this.level]!.health, this.health + 16);
      this.rage = Math.min(100, this.rage + 25);
      this.say("ROAR! Enemies stunned, health restored, rage charged.");
    } else {
      for (const building of this.buildings) {
        const dx = building.x - this.dino.group.position.x;
        const dz = building.z - this.dino.group.position.z;
        const distance = Math.max(
          0,
          Math.hypot(dx, dz) - Math.max(building.width, building.depth) / 2,
        );
        const forward = dx * Math.sin(this.heading) - dz * Math.cos(this.heading);
        if (distance < radius && (kind === "tail" || forward > -2))
          this.hitBuilding(building, damage);
      }
      for (const enemy of this.enemies) {
        const dx = enemy.group.position.x - this.dino.group.position.x;
        const dz = enemy.group.position.z - this.dino.group.position.z;
        if (
          Math.hypot(dx, dz) < radius &&
          (kind === "tail" || dx * Math.sin(this.heading) - dz * Math.cos(this.heading) > -2) &&
          (enemy.kind !== "heli" || enemy.group.position.y < 20 * scale)
        ) {
          enemy.hp -= damage;
          enemy.stun = 1;
        }
      }
      this.say(
        kind === "bite"
          ? "CRUNCH! Bite and stomp buildings in front of you."
          : "TAIL SWEEP! Everything nearby takes a hit.",
      );
    }
    this.shake = kind === "roar" ? 1.4 : 0.7;
    this.sound(kind === "roar" ? 65 : 110, 0.2);
  }
  private spawnEnemy(kind: EnemyKind): void {
    const group = new THREE.Group();
    const angle = Math.random() * Math.PI * 2;
    const dist = kind === "boss" ? 45 : 55 + Math.random() * 20;
    group.position.set(
      clamp(this.dino.group.position.x + Math.cos(angle) * dist, -115, 115),
      kind === "heli" ? 17 : 0,
      clamp(this.dino.group.position.z + Math.sin(angle) * dist, -115, 115),
    );
    let hp = 55;
    if (kind === "soldier") {
      part(group, "box", "#536a4a", [1.3, 2.2, 0.8], [0, 1.8, 0]);
      part(group, "sphere", "#e0b48d", [0.6, 0.6, 0.6], [0, 3.2, 0]);
      part(group, "box", "#293c30", [0.45, 0.45, 2], [0.8, 2, -0.5]);
    } else if (kind === "tank") {
      hp = 220;
      part(group, "box", "#68775a", [5, 2, 7], [0, 1.6, 0]);
      part(group, "box", "#465640", [3.2, 1.6, 3.2], [0, 3.2, 0]);
      part(group, "cylinder", "#414c3b", [0.4, 5, 0.4], [0, 3.3, -3]).rotation.x = Math.PI / 2;
    } else if (kind === "heli") {
      hp = 140;
      part(group, "sphere", "#586c6c", [2.4, 1.5, 4], [0, 0, 0]);
      part(group, "box", "#394b4a", [0.5, 0.5, 6], [0, 0, 5]);
      part(group, "box", "#222e30", [12, 0.18, 0.4], [0, 1.7, 0]);
    } else {
      hp = 1800;
      part(group, "box", "#59687b", [10, 11, 6], [0, 14, 0]);
      part(group, "box", "#8497a7", [6, 5, 5], [0, 21, 0]);
      part(group, "box", "#ff6050", [4, 0.8, 0.4], [0, 21, -2.6], "#b40d06");
      for (const side of [-1, 1]) {
        part(group, "box", "#405060", [3, 10, 4], [side * 3, 5, 0]);
        part(group, "box", "#758392", [3, 10, 3], [side * 7, 13, 0]);
      }
    }
    this.scene.add(group);
    this.enemies.push({
      kind,
      group,
      hp,
      maxHp: hp,
      cooldown: 1 + Math.random() * 2,
      stun: 0,
      phase: 0,
    });
    if (kind === "boss") {
      this.bossHud.hidden = false;
      this.say("MECH COMMANDER INBOUND! Dodge missiles and laser, then crush it!");
    }
  }
  private launch(origin: THREE.Vector3, target: THREE.Vector3, damage: number, arc: boolean): void {
    const p = this.projectiles.find((item) => item.life <= 0);
    if (!p) return;
    p.life = 4;
    p.damage = damage;
    p.mesh.position.copy(origin);
    p.mesh.scale.setScalar(arc ? 0.8 : 0.45);
    p.mesh.visible = true;
    p.velocity
      .copy(target)
      .sub(origin)
      .normalize()
      .multiplyScalar(arc ? 30 : 45);
    if (arc) p.velocity.y += 8;
  }
  private update(dt: number): void {
    this.time += dt;
    this.fireSound -= dt;
    this.mega = Math.max(0, this.mega - dt);
    this.shake = Math.max(0, this.shake - dt * 2);
    for (const key of ["bite", "tail", "roar"] as const)
      this.cooldowns[key] = Math.max(0, this.cooldowns[key] - dt);
    const turn =
      Number(this.keys.has("d") || this.keys.has("arrowright")) -
      Number(this.keys.has("a") || this.keys.has("arrowleft"));
    const move =
      Number(this.keys.has("w") || this.keys.has("arrowup")) -
      Number(this.keys.has("s") || this.keys.has("arrowdown"));
    this.heading += turn * dt * 1.6;
    const sprint = move > 0 && this.keys.has("shift") && this.stamina > 0;
    this.stamina = clamp(this.stamina + (sprint ? -22 : 14) * dt, 0, 100);
    const step = move * (sprint ? 24 : 14) * dt;
    this.walk += Math.abs(step) * 0.4;
    this.dino.group.position.x = clamp(
      this.dino.group.position.x + Math.sin(this.heading) * step,
      -116,
      116,
    );
    this.dino.group.position.z = clamp(
      this.dino.group.position.z - Math.cos(this.heading) * step,
      -116,
      116,
    );
    this.dino.group.rotation.y = -this.heading;
    this.dino.group.scale.setScalar(DINO_LEVELS[this.level]!.scale);
    this.dino.legs.forEach((leg, index) => {
      leg.rotation.x = move ? Math.sin(this.walk + index * Math.PI) * 0.55 : 0;
    });
    this.dino.tail.forEach((joint, index) => {
      joint.rotation.y = Math.sin(this.time * 2.5 - index * 0.65) * 0.13;
    });
    this.dino.jaw.rotation.x = this.cooldowns.bite > 0.3 ? 0.35 : 0;
    if (this.keys.has("e") && this.level >= 1 && this.energy > 0) {
      this.energy = Math.max(0, this.energy - 24 * dt);
      const direction = new THREE.Vector3(Math.sin(this.heading), 0, -Math.cos(this.heading));
      const mouth = this.dino.group.position
        .clone()
        .add(new THREE.Vector3(direction.x * 6, 7, direction.z * 6));
      this.spawnParticle(mouth, "flame", 1);
      const flame = this.particles.find(
        (particle) => particle.kind === "flame" && particle.life === 0.5,
      );
      if (flame) flame.velocity.set(direction.x * 32, 1, direction.z * 32);
      for (const building of this.buildings) {
        const dx = building.x - mouth.x;
        const dz = building.z - mouth.z;
        const forward = dx * direction.x + dz * direction.z;
        const side = Math.abs(dx * direction.z - dz * direction.x);
        if (!building.gone && forward > -5 && forward < 32 && side < 6 + forward * 0.35) {
          this.hitBuilding(
            building,
            34 * dt * DINO_LEVELS[this.level]!.damage * (this.mega > 0 ? 2 : 1),
          );
          building.burn = 5;
        }
      }
      for (const enemy of this.enemies) {
        const dx = enemy.group.position.x - mouth.x;
        const dz = enemy.group.position.z - mouth.z;
        const forward = dx * direction.x + dz * direction.z;
        if (
          forward > 0 &&
          forward < 32 &&
          Math.abs(dx * direction.z - dz * direction.x) < 6 + forward * 0.35 &&
          enemy.group.position.y < 22
        )
          enemy.hp -= 45 * dt * (this.mega > 0 ? 2 : 1);
      }
      if (this.fireSound <= 0) {
        this.sound(180, 0.1);
        this.fireSound = 0.25;
      }
    } else this.energy = Math.min(100, this.energy + 12 * dt);
    if (this.rage >= 100 && this.mega <= 0) {
      this.rage = 0;
      this.mega = 12;
      this.say("MEGA REX! Double damage for 12 seconds!");
      this.sound(75, 0.4);
    }
    const nextLevel = dinoLevelForScore(this.score);
    if (nextLevel > this.level) {
      this.health += DINO_LEVELS[nextLevel]!.health - DINO_LEVELS[this.level]!.health;
      this.level = nextLevel;
      this.say(
        `EVOLUTION: ${DINO_LEVELS[this.level]!.name}! ${this.level === 1 ? "Fire breath unlocked (E)." : "Size and damage increased."}`,
      );
    }
    for (const building of this.buildings) {
      if (!building.gone && building.burn > 0) {
        building.burn -= dt;
        this.hitBuilding(building, 7 * dt);
        if (Math.random() < dt * 1.5)
          this.spawnParticle(
            new THREE.Vector3(building.x, building.height, building.z),
            "smoke",
            1,
          );
      }
      if (building.gone && building.collapse > 0) {
        building.collapse = Math.max(0, building.collapse - dt);
        building.group.scale.y = Math.max(0.05, building.collapse);
        building.group.rotation.z += dt * 0.3;
      }
      if (building.gone && Math.random() < dt * 0.015)
        this.spawnParticle(new THREE.Vector3(building.x, 1, building.z), "smoke", 1);
    }
    const ratio = this.destroyedValue / this.totalValue;
    const alert = alertLevel(ratio);
    this.spawnTimer -= dt;
    if (alert > 0 && this.spawnTimer <= 0 && this.enemies.length < 20 && !this.bossSpawned) {
      this.spawnEnemy(
        alert >= 3 && Math.random() < 0.35
          ? "heli"
          : alert >= 2 && Math.random() < 0.5
            ? "tank"
            : "soldier",
      );
      this.spawnTimer = Math.max(2, 8 - alert);
    }
    if (ratio >= 0.97 && !this.bossSpawned) {
      this.bossSpawned = true;
      this.spawnEnemy("boss");
    }
    this.updateEnemies(dt);
    this.updateParticles(dt);
    this.updateTraffic(dt);
    this.updateCamera(dt);
    if (this.health <= 0) this.finish(false);
  }
  private updateEnemies(dt: number): void {
    this.laser.visible = false;
    for (let i = this.enemies.length - 1; i >= 0; i -= 1) {
      const enemy = this.enemies[i]!;
      if (enemy.hp <= 0) {
        this.scene.remove(enemy.group);
        this.enemies.splice(i, 1);
        this.score += enemy.kind === "boss" ? 10000 : 300;
        this.spawnParticle(
          enemy.group.position.clone().add(new THREE.Vector3(0, 3, 0)),
          "debris",
          10,
        );
        this.shake = 1;
        this.sound(80, 0.3);
        if (enemy.kind === "boss") this.finish(true);
        continue;
      }
      enemy.phase += dt;
      enemy.cooldown -= dt;
      enemy.stun = Math.max(0, enemy.stun - dt);
      if (enemy.stun > 0) continue;
      const dx = this.dino.group.position.x - enemy.group.position.x;
      const dz = this.dino.group.position.z - enemy.group.position.z;
      const distance = Math.max(1, Math.hypot(dx, dz));
      enemy.group.rotation.y = Math.atan2(-dx, -dz);
      if (enemy.kind === "heli") {
        enemy.group.position.x +=
          ((-dz / distance) * 10 + (dx / distance) * (distance > 35 ? 4 : -2)) * dt;
        enemy.group.position.z +=
          ((dx / distance) * 10 + (dz / distance) * (distance > 35 ? 4 : -2)) * dt;
        enemy.group.position.y = 16 + Math.sin(enemy.phase * 2) * 2;
      } else if (distance > (enemy.kind === "boss" ? 22 : 28)) {
        const speed = enemy.kind === "soldier" ? 6 : enemy.kind === "tank" ? 4 : 7;
        enemy.group.position.x += (dx / distance) * speed * dt;
        enemy.group.position.z += (dz / distance) * speed * dt;
      }
      if (enemy.kind === "boss" && Math.floor(enemy.phase / 5) % 3 === 2) {
        const angle = Math.atan2(dx, dz) + Math.sin(enemy.phase * 2) * 0.55;
        const direction = new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle));
        const origin = enemy.group.position.clone().add(new THREE.Vector3(0, 4, 0));
        this.laser.position.copy(origin).addScaledVector(direction, 50);
        this.laser.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction);
        this.laser.scale.set(0.35, 100, 0.35);
        this.laser.visible = true;
        const forward = dx * direction.x + dz * direction.z;
        const side = Math.abs(dx * direction.z - dz * direction.x);
        if (forward > 0 && forward < 100 && side < 3 * DINO_LEVELS[this.level]!.scale) {
          this.health -= 12 * dt;
          this.shake = Math.max(this.shake, 0.2);
        }
      }
      if (enemy.cooldown <= 0 && distance < 110) {
        const origin = enemy.group.position
          .clone()
          .add(new THREE.Vector3(0, enemy.kind === "boss" ? 18 : enemy.kind === "heli" ? 0 : 3, 0));
        if (enemy.kind === "boss") {
          const pattern = Math.floor(enemy.phase / 5) % 3;
          if (pattern === 0 && distance < 34) {
            this.health -= 18;
            this.shake = 1.5;
            this.say("MECH STOMP! Get clear of its shockwave.");
          } else if (pattern === 1) {
            for (let n = -1; n <= 1; n += 1)
              this.launch(
                origin,
                this.dino.group.position.clone().add(new THREE.Vector3(n * 4, 3, 0)),
                12,
                true,
              );
          } else {
            this.say("MECH LASER SWEEP! Keep moving!");
          }
          enemy.cooldown = 2;
        } else {
          this.launch(
            origin,
            this.dino.group.position.clone().add(new THREE.Vector3(0, 4, 0)),
            enemy.kind === "soldier" ? 4 : 9,
            enemy.kind === "tank",
          );
          enemy.cooldown = enemy.kind === "soldier" ? 2 : 3.2;
        }
      }
    }
    for (const p of this.projectiles) {
      if (p.life <= 0) continue;
      p.life -= dt;
      p.mesh.position.addScaledVector(p.velocity, dt);
      p.velocity.y -= 9 * dt;
      let hit =
        p.mesh.position.distanceTo(
          this.dino.group.position.clone().add(new THREE.Vector3(0, 4, 0)),
        ) <
        4 * DINO_LEVELS[this.level]!.scale;
      if (hit) {
        this.health -= damageAfterArmor(p.damage, this.level * 0.08);
        this.shake = Math.max(this.shake, 0.35);
      }
      for (const building of this.buildings)
        if (
          !building.gone &&
          Math.abs(p.mesh.position.x - building.x) < building.width / 2 &&
          Math.abs(p.mesh.position.z - building.z) < building.depth / 2 &&
          p.mesh.position.y < building.height &&
          p.mesh.position.y > 0
        ) {
          this.hitBuilding(building, p.damage * 2);
          hit = true;
          break;
        }
      if (hit || p.mesh.position.y < 0 || p.life <= 0) {
        this.spawnParticle(p.mesh.position, "flame", 3);
        p.life = 0;
        p.mesh.visible = false;
      }
    }
  }
  private updateParticles(dt: number): void {
    for (const p of this.particles) {
      if (p.life <= 0) continue;
      p.life -= dt;
      p.mesh.position.addScaledVector(p.velocity, dt);
      if (p.kind === "debris") {
        p.velocity.y -= 18 * dt;
        p.mesh.rotation.x += dt * 3;
        p.mesh.rotation.z += dt * 2;
      } else {
        p.velocity.multiplyScalar(0.98);
        p.mesh.scale.multiplyScalar(1 + dt);
      }
      if (p.kind === "debris" && p.mesh.position.y < 0.5 && p.damage) {
        p.damage = false;
        for (const enemy of this.enemies)
          if (enemy.group.position.distanceTo(p.mesh.position) < 4) enemy.hp -= 10;
      }
      if (p.life <= 0 || p.mesh.position.y < -1) {
        p.life = 0;
        p.mesh.visible = false;
      }
    }
  }
  private updateTraffic(dt: number): void {
    for (let i = 0; i < this.peoplePositions.length; i += 1) {
      const p = this.peoplePositions[i]!;
      const dx = p.x - this.dino.group.position.x;
      const dz = p.z - this.dino.group.position.z;
      const dist = Math.max(0.01, Math.hypot(dx, dz));
      if (dist < 30) {
        p.x = clamp(p.x + (dx / dist) * dt * 8, -119, 119);
        p.z = clamp(p.z + (dz / dist) * dt * 8, -119, 119);
      }
      this.dummy.position.copy(p);
      this.dummy.scale.set(0.8, 1.6, 0.7);
      this.dummy.rotation.y = 0;
      this.dummy.updateMatrix();
      this.civilians.setMatrixAt(i, this.dummy.matrix);
    }
    for (let i = 0; i < this.carPositions.length; i += 1) {
      const p = this.carPositions[i]!;
      p.z += dt * (i % 2 ? 10 : -10);
      if (p.z > 120) p.z = -120;
      if (p.z < -120) p.z = 120;
      if (
        Math.hypot(p.x - this.dino.group.position.x, p.z - this.dino.group.position.z) < 4 &&
        p.y > 0
      ) {
        p.y = -4;
        this.score += 25;
        this.rage = Math.min(100, this.rage + 1);
        this.spawnParticle(new THREE.Vector3(p.x, 1, p.z), "flame", 3);
      }
      this.dummy.position.copy(p);
      this.dummy.scale.set(2, 1.5, 4);
      this.dummy.rotation.y = 0;
      this.dummy.updateMatrix();
      this.cars.setMatrixAt(i, this.dummy.matrix);
    }
    this.civilians.instanceMatrix.needsUpdate = true;
    this.cars.instanceMatrix.needsUpdate = true;
  }
  private updateCamera(dt: number): void {
    const scale = DINO_LEVELS[this.level]!.scale;
    const target = this.dino.group.position
      .clone()
      .add(
        new THREE.Vector3(
          -Math.sin(this.heading) * 30 * scale,
          46 * scale,
          Math.cos(this.heading) * 30 * scale,
        ),
      );
    this.camera.position.lerp(target, 1 - Math.exp(-4 * dt));
    if (this.shake > 0 && getSettings().cameraShake && !getSettings().reducedMotion) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake;
      this.camera.position.y += (Math.random() - 0.5) * this.shake;
    }
    this.camera.lookAt(
      this.dino.group.position.x + Math.sin(this.heading) * 5,
      2 * scale,
      this.dino.group.position.z - Math.cos(this.heading) * 5,
    );
  }
  private updateHud(): void {
    const ratio = this.destroyedValue / this.totalValue;
    const level = DINO_LEVELS[this.level]!;
    const bar = (label: string, value: number, max: number, color: string): string =>
      `<div class="dino-meter"><span>${label}</span><i><b style="width:${clamp((value / max) * 100, 0, 100)}%;background:${color}"></b></i><strong>${Math.ceil(value)}</strong></div>`;
    this.hud.innerHTML = `<div class="dino-hud-top"><span>▰ REX RAMPAGE <em>${level.name}${this.mega > 0 ? " · MEGA" : ""}</em></span><strong>${Math.floor(this.score).toLocaleString()}</strong></div><div class="dino-hud-sub">CITY ${Math.floor(ratio * 100)}% &nbsp; · &nbsp; ALERT ${"★".repeat(alertLevel(ratio))}${"☆".repeat(5 - alertLevel(ratio))} &nbsp; · &nbsp; COMBO ×${comboMultiplier(this.chain, this.time - this.lastDestroy)}<br>BEST ${Math.max(this.best, Math.floor(this.score)).toLocaleString()}</div>${bar("HEALTH", this.health, level.health, "#ff6960")}${bar("STAMINA", this.stamina, 100, "#a5e274")}${bar("FIRE", this.energy, 100, "#ffb04e")}${bar("RAGE", this.rage, 100, "#d685ff")}<div class="dino-cooldowns">BITE ${this.cooldowns.bite > 0 ? this.cooldowns.bite.toFixed(1) : "READY"} · TAIL ${this.cooldowns.tail > 0 ? this.cooldowns.tail.toFixed(1) : "READY"} · ROAR ${this.cooldowns.roar > 0 ? this.cooldowns.roar.toFixed(1) : "READY"}${this.level === 0 ? " · FIRE LOCKED" : ""}</div>`;
    const boss = this.enemies.find((enemy) => enemy.kind === "boss");
    if (boss)
      this.bossHud.innerHTML = `⚠ MECH COMMANDER <span><b style="width:${clamp((boss.hp / boss.maxHp) * 100, 0, 100)}%"></b></span>`;
  }
  private finish(victory: boolean): void {
    if (this.ended) return;
    this.ended = true;
    this.keys.clear();
    const score = Math.floor(this.score);
    if (score > this.best) {
      this.best = score;
      saveLibraryBest(BEST_KEY, score);
    }
    this.overlay.hidden = false;
    this.overlay.replaceChildren();
    this.overlay.append(
      node("p", "dino-result-eyebrow", victory ? "CITY CONQUERED" : "RAMPAGE ENDED"),
      node("h3", "dino-result-title", victory ? "VICTORY" : "GAME OVER"),
      node(
        "p",
        "dino-result-score",
        `${score.toLocaleString()} POINTS · RATING ${ratingFor(score, this.time, this.health)}`,
      ),
    );
    const restart = node("button", "dino-restart", "RAMPAGE AGAIN");
    restart.type = "button";
    restart.addEventListener("click", () => this.reset());
    this.overlay.append(restart);
    this.say(
      victory
        ? "Victory! The mech is defeated. Restart to rampage again."
        : "Game over. Restart to rampage again.",
    );
  }
  private reset(): void {
    this.ended = false;
    this.overlay.hidden = true;
    this.bossHud.hidden = true;
    this.laser.visible = false;
    this.keys.clear();
    this.score = 0;
    this.health = 100;
    this.stamina = 100;
    this.energy = 100;
    this.rage = 0;
    this.mega = 0;
    this.level = 0;
    this.chain = 0;
    this.lastDestroy = -100;
    this.time = 0;
    this.destroyedValue = 0;
    this.heading = 0;
    this.spawnTimer = 4;
    this.bossSpawned = false;
    this.cooldowns = { bite: 0, tail: 0, roar: 0 };
    this.dino.group.position.set(0, 0, 0);
    for (const building of this.buildings) {
      building.hp = building.maxHp;
      building.cracks.visible = false;
      building.gone = false;
      building.burn = 0;
      building.collapse = 0;
      building.group.scale.setScalar(1);
      building.group.rotation.set(0, 0, 0);
      (building.mesh.material as THREE.MeshStandardMaterial).color.set(
        building.type === "fuel"
          ? "#d8a481"
          : building.type === "house"
            ? "#b99b87"
            : building.type === "stadium"
              ? "#d4c2a1"
              : "#a4b9ba",
      );
    }
    for (const enemy of this.enemies) this.scene.remove(enemy.group);
    this.enemies.length = 0;
    for (const p of this.particles) {
      p.life = 0;
      p.mesh.visible = false;
    }
    for (const p of this.projectiles) {
      p.life = 0;
      p.mesh.visible = false;
    }
    this.carPositions.forEach((car) => {
      car.y = 0.8;
    });
    this.camera.position.set(0, 25, 35);
    this.canvas.focus();
    this.say(
      "W/S move, A/D turn, Shift sprint, Space bite, Q tail, E fire at Alpha, R roar, F fullscreen. Destroy the city!",
    );
  }
}
export function createDinoGame(onBack: () => void): LibraryGame {
  return new DinoGame(onBack);
}

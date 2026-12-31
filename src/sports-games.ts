import { renderWithSettings } from "./shared-graphics";
import * as THREE from "three";
import {
  node,
  readLibraryBest,
  saveLibraryBest,
  setupGame,
  type GameConfig,
  type LibraryGame,
} from "./library-shared";

export type SportKind = "soccer" | "basketball" | "golf";
export type SportsMedal = "practice" | "bronze" | "silver" | "gold";
type Vec = { x: number; y: number; z: number };

export function advanceSportsSimulation(elapsed: number, update: (dt: number) => void): void {
  let remaining = Math.min(Math.max(elapsed, 0), 1);
  while (remaining > 0) {
    const step = Math.min(remaining, 0.025);
    update(step);
    remaining -= step;
  }
}

export function getSportsResult(score: number, success: boolean): number {
  if (!Number.isSafeInteger(score) || score < 0) {
    throw new Error("Sports score must be a non-negative whole number.");
  }
  return success ? score + 1 : score;
}

export function getSportsMedal(score: number): SportsMedal {
  if (!Number.isSafeInteger(score) || score < 0) {
    throw new Error("Sports score must be a non-negative whole number.");
  }
  if (score >= 8) return "gold";
  if (score >= 5) return "silver";
  if (score >= 3) return "bronze";
  return "practice";
}

export function getSportsDifficulty(attempt: number): {
  level: number;
  keeperSpeed: number;
  aimSpeed: number;
  meterSpeed: number;
  wind: number;
} {
  if (!Number.isInteger(attempt) || attempt < 1) {
    throw new Error("Sports attempt must be a positive whole number.");
  }
  const level = Math.min(Math.floor((attempt - 1) / 3), 3);
  return {
    level,
    keeperSpeed: 1.3 + level * 0.65,
    aimSpeed: 1.2 + level * 0.5,
    meterSpeed: 0.8 + level * 0.3,
    wind: level * 1.1,
  };
}

// Power 0.5 reproduces the ideal arc; weaker or stronger releases fall short or fly long.
export function getShotVelocity(
  from: Vec,
  target: Vec,
  idealSpeed: number,
  gravity: number,
  power: number,
): Vec {
  const dx = target.x - from.x;
  const dz = target.z - from.z;
  const distance = Math.max(0.01, Math.hypot(dx, dz));
  const time = distance / idealSpeed;
  const vy = (target.y - from.y + 0.5 * gravity * time * time) / time;
  const speed = idealSpeed * (0.8 + 0.4 * THREE.MathUtils.clamp(power, 0, 1));
  return { x: (dx / distance) * speed, y: vy, z: (dz / distance) * speed };
}

const SPORT_CONFIG: Record<SportKind, GameConfig> = {
  soccer: {
    mode: "soccer",
    title: "Skyline Soccer",
    eyebrow: "3D SPORTS · SOCCER",
    instructions:
      "Move with WASD. Hold SPACE to charge power and release near the middle of the meter. Beat the wall and the keeper — they get faster every three kicks.",
  },
  basketball: {
    mode: "basketball",
    title: "Rooftop Hoops",
    eyebrow: "3D SPORTS · BASKETBALL",
    instructions:
      "Move with WASD to find space. Hold SPACE and release near the middle of the meter. The defender contests your shot and gets quicker each round.",
  },
  golf: {
    mode: "golf",
    title: "Meadow Golf",
    eyebrow: "3D SPORTS · GOLF",
    instructions:
      "10 holes, 3 strokes each. Aim with LEFT/RIGHT, hold SPACE for power. Avoid water, sand and trees, and watch the wind.",
  },
};

const TOTAL = 10;
const GOAL_Z = -32;
const WALL_Z = -15;
const HOOP: Vec = { x: 0, y: 7, z: -26 };
const BOARD_Z = -27.7;
const GOLF_TEE: Vec = { x: 0, y: 0, z: 14 };

type Hole = {
  pos: Vec;
  ponds: { x: number; z: number; r: number }[];
  bunkers: { x: number; z: number; r: number }[];
  trees: { x: number; z: number; r: number }[];
  wind: number;
};

export function getGolfHole(index: number): Hole {
  const hx = (((index * 7) % 5) - 2) * 6;
  const hz = -(34 + ((index * 5) % 14));
  const midX = hx / 2;
  const midZ = (GOLF_TEE.z + hz) / 2;
  const side = index % 2 ? 1 : -1;
  const ponds =
    index >= 2 ? [{ x: midX + side * 3, z: midZ, r: 5 + Math.min(index, 6) * 0.4 }] : [];
  if (index >= 6) ponds.push({ x: hx - side * 9, z: hz + 8, r: 4 });
  const bunkers = index >= 1 ? [{ x: hx + side * 4.5, z: hz + 3, r: 3.6 }] : [];
  const trees = [
    { x: hx - 7, z: hz - 2, r: 1.5 },
    { x: -16, z: midZ + 6, r: 1.6 },
    { x: 17, z: midZ - 4, r: 1.6 },
  ];
  if (index >= 4) trees.push({ x: midX - side * 2.5, z: midZ - 10, r: 1.5 });
  const wind = ((index % 3) - 1) * (0.8 + Math.min(index, 8) * 0.35);
  return { pos: { x: hx, y: 0, z: hz }, ponds, bunkers, trees, wind };
}

type Person = {
  group: THREE.Group;
  legs: THREE.Mesh[];
};

function standard(color: string, roughness = 0.8, extra: object = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, ...extra });
}

function makeSky(top: string, bottom: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 2;
  canvas.height = 256;
  const context = canvas.getContext("2d");
  if (context) {
    const gradient = context.createLinearGradient(0, 0, 0, 256);
    gradient.addColorStop(0, top);
    gradient.addColorStop(1, bottom);
    context.fillStyle = gradient;
    context.fillRect(0, 0, 2, 256);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeWood(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const context = canvas.getContext("2d");
  if (context) {
    for (let plank = 0; plank < 16; plank += 1) {
      context.fillStyle = plank % 2 ? "#c98d52" : "#d19a5f";
      context.fillRect(plank * 16, 0, 16, 256);
      context.fillStyle = "rgba(90,50,20,0.25)";
      context.fillRect(plank * 16, 0, 1.5, 256);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

class SportsGame implements LibraryGame {
  readonly element: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly status: HTMLElement;
  private readonly controls: HTMLElement;
  private readonly scoreLabel: HTMLElement;
  private readonly meterFill: HTMLElement;
  private readonly meterLabel: HTMLElement;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(52, 1, 0.1, 300);
  private readonly world = new THREE.Group();
  private readonly dynamic = new THREE.Group();
  private readonly renderer: THREE.WebGLRenderer;
  private readonly player: Person;
  private readonly ball: THREE.Mesh;
  private readonly reticle: THREE.Mesh;
  private readonly aimLine: THREE.Line;
  private readonly trail: THREE.Line;
  private readonly trailPoints: THREE.Vector3[] = [];
  private readonly sparks: { mesh: THREE.Mesh; velocity: THREE.Vector3; life: number }[] = [];
  private readonly keys = new Set<string>();
  private readonly recordKey: string;
  private keeper: Person | null = null;
  private defenders: Person[] = [];
  private actionButton: HTMLButtonElement | null = null;
  private active = false;
  private frame = 0;
  private previousTime = 0;
  private clock = 0;
  private state: "aim" | "charging" | "flying" | "result" | "done" = "aim";
  private chargeTime = 0;
  private power = 0;
  private aimClock = 0;
  private aimOffset = 0;
  private flightClock = 0;
  private resultTimer = 0;
  private pending: { success: boolean; message: string } | null = null;
  private velocity = new THREE.Vector3();
  private previousBall = new THREE.Vector3();
  private score = 0;
  private bestScore = 0;
  private attempt = 0;
  private streak = 0;
  private wind = 0;
  private defenderZ = 0;
  private defenderX = 0;
  private holeIndex = 0;
  private strokes = 0;
  private hole: Hole = getGolfHole(0);
  private lastRest = new THREE.Vector3();
  private readonly holeGroup = new THREE.Group();
  private golfAim = 0;

  constructor(
    private readonly kind: SportKind,
    onBack: () => void,
  ) {
    const ui = setupGame(SPORT_CONFIG[kind], onBack);
    this.element = ui.element;
    this.canvas = ui.canvas;
    this.status = ui.status;
    this.controls = ui.controls;
    this.recordKey = `starfall-arcade-${kind}-best`;
    this.bestScore = readLibraryBest(this.recordKey);
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: "low-power",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const skyTop = kind === "basketball" ? "#1b2a4a" : kind === "soccer" ? "#2c6fb8" : "#5fb1e6";
    const skyBottom = kind === "basketball" ? "#f08a5d" : kind === "soccer" ? "#f4c58a" : "#dff3ff";
    this.scene.background = makeSky(skyTop, skyBottom);
    this.scene.fog = new THREE.Fog(skyBottom, 70, 200);
    this.scene.add(new THREE.HemisphereLight("#fff7e6", "#4d6a4f", 1.7));
    const sun = new THREE.DirectionalLight(kind === "basketball" ? "#ffd9b0" : "#fff1d0", 3.2);
    sun.position.set(-30, 50, 25);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.left = -60;
    sun.shadow.camera.right = 60;
    sun.shadow.camera.top = 60;
    sun.shadow.camera.bottom = -60;
    sun.shadow.camera.far = 160;
    this.scene.add(sun, this.world, this.dynamic);

    this.player = this.makePerson(kind === "golf" ? "#f2f2ea" : "#e45f48", "#22304d");
    this.player.group.scale.setScalar(1.25);
    this.ball = new THREE.Mesh(
      new THREE.SphereGeometry(
        kind === "soccer" ? 0.5 : kind === "basketball" ? 0.55 : 0.34,
        24,
        18,
      ),
      standard(kind === "basketball" ? "#e2762f" : "#fbfbf4", 0.55),
    );
    this.ball.castShadow = true;
    this.reticle = new THREE.Mesh(
      new THREE.TorusGeometry(0.7, 0.1, 8, 24),
      new THREE.MeshBasicMaterial({ color: "#ffe45c", transparent: true, opacity: 0.9 }),
    );
    this.aimLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]),
      new THREE.LineBasicMaterial({ color: "#ffe45c" }),
    );
    const trailGeometry = new THREE.BufferGeometry();
    trailGeometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(28 * 3), 3));
    trailGeometry.setDrawRange(0, 0);
    this.trail = new THREE.Line(
      trailGeometry,
      new THREE.LineBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.55 }),
    );
    this.dynamic.add(this.player.group, this.ball, this.reticle, this.trail, this.holeGroup);
    if (kind === "golf") this.dynamic.add(this.aimLine);

    if (kind === "soccer") this.buildSoccer();
    else if (kind === "basketball") this.buildBasketball();
    else this.buildGolf();

    this.scoreLabel = node("strong", "library-game-score", "");
    const meter = node("div", "sports-meter");
    meter.setAttribute("aria-hidden", "true");
    this.meterFill = node("div", "sports-meter-fill");
    meter.append(this.meterFill, node("span", "sports-meter-sweet"));
    this.meterLabel = node("span", "sports-meter-label", "POWER");
    this.controls.append(this.scoreLabel, this.meterLabel, meter);
    this.buildButtons();
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
    window.addEventListener("resize", this.resize);
    this.restart(false);
    this.resize();
  }

  activate(): void {
    this.active = true;
    this.previousTime = performance.now();
    this.resize();
    this.canvas.focus();
    if (!this.frame) this.frame = requestAnimationFrame(this.tick);
  }

  deactivate(): void {
    this.active = false;
    this.keys.clear();
    if (this.state === "charging") this.state = "aim";
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  private buildButtons(): void {
    const pairs: [string, string][] =
      this.kind === "golf"
        ? [
            ["AIM LEFT", "arrowleft"],
            ["AIM RIGHT", "arrowright"],
          ]
        : [
            ["UP", "arrowup"],
            ["DOWN", "arrowdown"],
            ["LEFT", "arrowleft"],
            ["RIGHT", "arrowright"],
          ];
    for (const [label, hint] of pairs) {
      const control = node("button", "library-game-key", label);
      control.type = "button";
      control.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        this.keys.add(hint);
        control.setPointerCapture(event.pointerId);
      });
      const release = (): void => {
        this.keys.delete(hint);
      };
      control.addEventListener("pointerup", release);
      control.addEventListener("pointercancel", release);
      control.addEventListener("lostpointercapture", release);
      control.addEventListener("click", () => {
        this.keys.add(hint);
        window.setTimeout(release, 180);
      });
      this.controls.append(control);
    }
    const action = node("button", "race-action-button", this.actionLabel());
    action.type = "button";
    action.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      action.setPointerCapture(event.pointerId);
      this.pressAction();
    });
    const release = (): void => this.releaseAction();
    action.addEventListener("pointerup", release);
    action.addEventListener("pointercancel", release);
    action.addEventListener("lostpointercapture", release);
    action.addEventListener("keydown", (event) => {
      if (event.key === " " || event.key === "Enter") {
        event.preventDefault();
        if (!event.repeat) this.pressAction();
      }
    });
    action.addEventListener("keyup", (event) => {
      if (event.key === " " || event.key === "Enter") this.releaseAction();
    });
    this.actionButton = action;
    this.controls.append(action);
  }

  private actionLabel(): string {
    if (this.state === "done") return "PLAY AGAIN";
    return this.kind === "soccer"
      ? "HOLD TO KICK"
      : this.kind === "basketball"
        ? "HOLD TO SHOOT"
        : "HOLD TO SWING";
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (!this.active) return;
    const key = event.key.toLowerCase();
    if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(key)) {
      event.preventDefault();
    }
    if (key === " ") {
      if (!event.repeat) this.pressAction();
      return;
    }
    this.keys.add(key);
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    const key = event.key.toLowerCase();
    if (key === " ") {
      if (this.active) this.releaseAction();
      return;
    }
    this.keys.delete(key);
  };

  private readonly onBlur = (): void => {
    this.keys.clear();
    if (this.state === "charging") this.state = "aim";
  };

  private readonly resize = (): void => {
    const width = Math.max(1, this.canvas.clientWidth || 900);
    const height = Math.max(1, Math.min(window.innerHeight * 0.62, width * 0.62));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  };

  private readonly tick = (time: number): void => {
    this.frame = 0;
    if (!this.active) return;
    this.advanceTo(time);
    this.updateTrail();
    renderWithSettings(this.renderer, this.scene, this.camera);
    this.frame = requestAnimationFrame(this.tick);
  };

  private advanceTo(time: number): void {
    const elapsed = (time - this.previousTime) / 1000;
    this.previousTime = Math.max(this.previousTime, time);
    advanceSportsSimulation(elapsed, (dt) => this.update(dt));
  }

  private makePerson(shirt: string, shorts: string): Person {
    const group = new THREE.Group();
    const add = (mesh: THREE.Mesh, x: number, y: number, z: number): THREE.Mesh => {
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      group.add(mesh);
      return mesh;
    };
    add(new THREE.Mesh(new THREE.BoxGeometry(0.9, 1, 0.5), standard(shirt, 0.7)), 0, 1.45, 0);
    add(new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 12), standard("#efc69f")), 0, 2.2, 0);
    add(new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.9, 0.26), standard(shirt, 0.7)), -0.6, 1.4, 0);
    add(new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.9, 0.26), standard(shirt, 0.7)), 0.6, 1.4, 0);
    const legs = [
      add(new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.95, 0.34), standard(shorts)), -0.22, 0.5, 0),
      add(new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.95, 0.34), standard(shorts)), 0.22, 0.5, 0),
    ];
    return { group, legs };
  }

  private addMesh(
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    position: [number, number, number],
    shadow = true,
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...position);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    this.world.add(mesh);
    return mesh;
  }

  private addBox(
    size: [number, number, number],
    position: [number, number, number],
    color: string,
    shadow = true,
  ): THREE.Mesh {
    return this.addMesh(new THREE.BoxGeometry(...size), standard(color), position, shadow);
  }

  private addFlatLine(points: [number, number][], color: string, y = 0.06): void {
    const geometry = new THREE.BufferGeometry().setFromPoints(
      points.map(([x, z]) => new THREE.Vector3(x, y, z)),
    );
    this.world.add(new THREE.Line(geometry, new THREE.LineBasicMaterial({ color })));
  }

  private addCrowd(rows: number, length: number, x: number, facing: 1 | -1, baseZ: number): void {
    const colors = ["#e8564b", "#f5c542", "#4aa3df", "#ffffff", "#6bd18a", "#b574e6"];
    const count = rows * Math.floor(length / 1.2);
    const crowd = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.7, 1.1, 0.7),
      standard("#ffffff", 0.9),
      count,
    );
    const matrix = new THREE.Matrix4();
    const color = new THREE.Color();
    let index = 0;
    for (let row = 0; row < rows; row += 1) {
      this.addBox(
        [3, 0.8, length],
        [x + facing * row * 3, row * 1.4 + 0.4, baseZ],
        "#4b5563",
        false,
      );
      for (let seat = 0; seat < Math.floor(length / 1.2); seat += 1) {
        matrix.setPosition(
          x + facing * row * 3,
          row * 1.4 + 1.5 + ((seat * 7 + row) % 3) * 0.08,
          baseZ - length / 2 + seat * 1.2 + 0.6,
        );
        crowd.setMatrixAt(index, matrix);
        crowd.setColorAt(
          index,
          color.set(colors[(seat * 3 + row * 5) % colors.length] ?? "#ffffff"),
        );
        index += 1;
      }
    }
    crowd.instanceMatrix.needsUpdate = true;
    if (crowd.instanceColor) crowd.instanceColor.needsUpdate = true;
    this.world.add(crowd);
  }

  private addFloodlight(x: number, z: number): void {
    this.addBox([0.5, 24, 0.5], [x, 12, z], "#8b95a5");
    const lamp = this.addBox([4, 1.4, 1], [x, 24.4, z], "#fff6c8", false);
    lamp.material = new THREE.MeshStandardMaterial({
      color: "#fff6c8",
      emissive: "#ffe9a0",
      emissiveIntensity: 1.6,
    });
  }

  private addNet(
    width: number,
    height: number,
    depth: number,
    position: [number, number, number],
  ): void {
    const net = new THREE.Mesh(
      new THREE.BoxGeometry(width, height, depth, Math.round(width), Math.round(height), 3),
      new THREE.MeshBasicMaterial({
        color: "#ffffff",
        wireframe: true,
        transparent: true,
        opacity: 0.35,
      }),
    );
    net.position.set(...position);
    this.world.add(net);
  }

  private buildSoccer(): void {
    const turf = new THREE.Mesh(new THREE.PlaneGeometry(200, 160), standard("#2f7f4c", 1));
    turf.rotation.x = -Math.PI / 2;
    turf.position.y = -0.1;
    turf.receiveShadow = true;
    this.world.add(turf);
    for (let strip = 0; strip < 12; strip += 1) {
      const stripe = new THREE.Mesh(
        new THREE.PlaneGeometry(70, 6),
        standard(strip % 2 ? "#3d9b5f" : "#46a96a", 1),
      );
      stripe.rotation.x = -Math.PI / 2;
      stripe.position.set(0, 0.01, -34 + strip * 6 + 3);
      stripe.receiveShadow = true;
      this.world.add(stripe);
    }
    const line = "#f5fff0";
    this.addFlatLine(
      [
        [-35, -34],
        [35, -34],
        [35, 36],
        [-35, 36],
        [-35, -34],
      ],
      line,
    );
    this.addFlatLine(
      [
        [-35, 1],
        [35, 1],
      ],
      line,
    );
    this.addFlatLine(
      [
        [-14, -34],
        [-14, -20],
        [14, -20],
        [14, -34],
      ],
      line,
    );
    this.addFlatLine(
      [
        [-7, -34],
        [-7, -27],
        [7, -27],
        [7, -34],
      ],
      line,
    );
    const circle: [number, number][] = [];
    for (let step = 0; step <= 40; step += 1) {
      const angle = (step / 40) * Math.PI * 2;
      circle.push([Math.cos(angle) * 8, 1 + Math.sin(angle) * 8]);
    }
    this.addFlatLine(circle, line);
    const post = "#f7fbff";
    this.addBox([0.4, 6.2, 0.4], [-9, 3.1, GOAL_Z], post);
    this.addBox([0.4, 6.2, 0.4], [9, 3.1, GOAL_Z], post);
    this.addBox([18.4, 0.4, 0.4], [0, 6.2, GOAL_Z], post);
    this.addNet(18, 6.2, 3.4, [0, 3.1, GOAL_Z - 1.7]);
    this.addCrowd(5, 80, -46, -1, 0);
    this.addCrowd(5, 80, 46, 1, 0);
    this.addBox([80, 3, 2], [0, 1.4, -42], "#1f2b3f");
    this.addBox([40, 1.4, 0.4], [0, 3.4, -41], "#f5c542", false);
    for (const [x, z] of [
      [-48, -36],
      [48, -36],
      [-48, 38],
      [48, 38],
    ] as [number, number][]) {
      this.addFloodlight(x, z);
    }
    this.keeper = this.makePerson("#f5c542", "#222222");
    this.keeper.group.scale.setScalar(1.3);
    this.keeper.group.position.set(0, 0, GOAL_Z + 0.8);
    this.defenders = [0, 1, 2].map((index) => {
      const defender = this.makePerson(index === 1 ? "#3b6fd6" : "#2f5bb8", "#ffffff");
      defender.group.scale.setScalar(1.25);
      defender.group.position.set(0, 0, WALL_Z);
      return defender;
    });
    this.dynamic.add(this.keeper.group, ...this.defenders.map((defender) => defender.group));
  }

  private buildBasketball(): void {
    const court = new THREE.Mesh(
      new THREE.PlaneGeometry(60, 66),
      new THREE.MeshStandardMaterial({ map: makeWood(), roughness: 0.45 }),
    );
    court.rotation.x = -Math.PI / 2;
    court.position.set(0, 0, 0);
    court.receiveShadow = true;
    this.world.add(court);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(220, 200), standard("#1d2433", 1));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.05;
    this.world.add(floor);
    const line = "#ffffff";
    this.addFlatLine(
      [
        [-30, -33],
        [30, -33],
        [30, 33],
        [-30, 33],
        [-30, -33],
      ],
      line,
    );
    this.addFlatLine(
      [
        [-7, -33],
        [-7, -14],
        [7, -14],
        [7, -33],
      ],
      line,
    );
    const arc: [number, number][] = [];
    for (let step = 0; step <= 36; step += 1) {
      const angle = Math.PI - (step / 36) * Math.PI;
      arc.push([Math.cos(angle) * 22, HOOP.z + Math.sin(angle) * 22]);
    }
    this.addFlatLine([[-22, -33], ...arc.slice(0, 1), ...arc, [22, -33]], line);
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(1.1, 0.1, 10, 28),
      standard("#ff7a2f", 0.35, { metalness: 0.5 }),
    );
    rim.rotation.x = Math.PI / 2;
    rim.position.set(HOOP.x, HOOP.y, HOOP.z);
    rim.castShadow = true;
    this.world.add(rim);
    const net = new THREE.Mesh(
      new THREE.CylinderGeometry(1.05, 0.6, 1.5, 14, 4, true),
      new THREE.MeshBasicMaterial({
        color: "#ffffff",
        wireframe: true,
        transparent: true,
        opacity: 0.6,
      }),
    );
    net.position.set(HOOP.x, HOOP.y - 0.8, HOOP.z);
    this.world.add(net);
    const board = new THREE.Mesh(
      new THREE.BoxGeometry(6, 3.6, 0.2),
      new THREE.MeshStandardMaterial({
        color: "#dff1ff",
        transparent: true,
        opacity: 0.55,
        roughness: 0.1,
      }),
    );
    board.position.set(0, HOOP.y + 1.4, BOARD_Z);
    this.world.add(board);
    this.addBox([0.5, 12, 0.5], [0, 6, BOARD_Z - 2.5], "#3a4251");
    this.addBox([0.4, 0.4, 2.4], [0, 11.6, BOARD_Z - 1.4], "#3a4251");
    this.addBox([0.3, 4, 0.3], [-30.4, 2, 0], "#ffffff", false);
    this.addCrowd(5, 64, -36, -1, 0);
    this.addCrowd(5, 64, 36, 1, 0);
    this.addBox([60, 18, 2], [0, 9, -40], "#222a3a");
    for (let sign = 0; sign < 6; sign += 1) {
      this.addBox(
        [6, 1.2, 0.2],
        [-25 + sign * 10, 3, -38.9],
        sign % 2 ? "#ff7a2f" : "#4aa3df",
        false,
      );
    }
    for (const x of [-20, 0, 20]) this.addFloodlight(x, -34);
    const defender = this.makePerson("#2f5bb8", "#ffffff");
    defender.group.scale.setScalar(1.3);
    this.defenders = [defender];
    this.dynamic.add(defender.group);
  }

  private buildGolf(): void {
    const turf = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), standard("#3f8c4d", 1));
    turf.rotation.x = -Math.PI / 2;
    turf.position.y = -0.1;
    turf.receiveShadow = true;
    this.world.add(turf);
    for (let strip = 0; strip < 14; strip += 1) {
      const stripe = new THREE.Mesh(
        new THREE.PlaneGeometry(36, 8),
        standard(strip % 2 ? "#58a860" : "#4d9c58", 1),
      );
      stripe.rotation.x = -Math.PI / 2;
      stripe.position.set(0, -0.04, 22 - strip * 8);
      stripe.receiveShadow = true;
      this.world.add(stripe);
    }
    for (let index = 0; index < 26; index += 1) {
      const x = (index % 2 ? 1 : -1) * (30 + (index % 5) * 6);
      const z = 30 - index * 5;
      this.addMesh(new THREE.CylinderGeometry(0.4, 0.6, 3, 8), standard("#6b4a2f"), [x, 1.5, z]);
      this.addMesh(
        new THREE.ConeGeometry(3.2, 7, 10),
        standard(index % 3 ? "#2f7a43" : "#256a3a"),
        [x, 6, z],
      );
    }
    this.addBox([4, 0.4, 3], [0, 0.1, GOLF_TEE.z + 3], "#8a6b4a");
    this.addBox([20, 4, 1], [0, 2, GOLF_TEE.z + 10], "#e9e4d2");
  }

  private rebuildHole(): void {
    this.holeGroup.clear();
    const hole = this.hole;
    const add = (mesh: THREE.Mesh): void => {
      mesh.receiveShadow = true;
      this.holeGroup.add(mesh);
    };
    const green = new THREE.Mesh(
      new THREE.CylinderGeometry(7, 7, 0.08, 36),
      standard("#69c06a", 1),
    );
    green.position.set(hole.pos.x, 0.02, hole.pos.z);
    add(green);
    const cup = new THREE.Mesh(
      new THREE.CylinderGeometry(0.62, 0.62, 0.12, 24),
      standard("#101916"),
    );
    cup.position.set(hole.pos.x, 0.08, hole.pos.z);
    add(cup);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 6, 8), standard("#f4f4ee"));
    pole.position.set(hole.pos.x, 3, hole.pos.z);
    pole.castShadow = true;
    add(pole);
    const flag = new THREE.Mesh(
      new THREE.PlaneGeometry(2.4, 1.3),
      standard("#f16455", 0.7, { side: THREE.DoubleSide }),
    );
    flag.position.set(hole.pos.x + 1.2, 5.3, hole.pos.z);
    add(flag);
    for (const pond of hole.ponds) {
      const water = new THREE.Mesh(
        new THREE.CylinderGeometry(pond.r, pond.r, 0.1, 32),
        new THREE.MeshStandardMaterial({
          color: "#2d8fd8",
          roughness: 0.1,
          metalness: 0.2,
          transparent: true,
          opacity: 0.85,
        }),
      );
      water.position.set(pond.x, 0.04, pond.z);
      add(water);
    }
    for (const bunker of hole.bunkers) {
      const sand = new THREE.Mesh(
        new THREE.CylinderGeometry(bunker.r, bunker.r, 0.1, 28),
        standard("#e8d49a", 1),
      );
      sand.position.set(bunker.x, 0.05, bunker.z);
      add(sand);
    }
    for (const tree of hole.trees) {
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.6, 3, 8), standard("#6b4a2f"));
      trunk.position.set(tree.x, 1.5, tree.z);
      trunk.castShadow = true;
      const crown = new THREE.Mesh(
        new THREE.SphereGeometry(tree.r * 1.8, 12, 10),
        standard("#2f8a4a"),
      );
      crown.position.set(tree.x, 4.4, tree.z);
      crown.castShadow = true;
      this.holeGroup.add(trunk, crown);
    }
  }

  private restart(announce = true): void {
    this.score = 0;
    this.attempt = 0;
    this.streak = 0;
    this.holeIndex = 0;
    this.strokes = 0;
    this.state = "aim";
    this.pending = null;
    this.velocity.set(0, 0, 0);
    if (announce) this.status.textContent = "New challenge started.";
    this.nextAttempt(true);
    if (this.actionButton) this.actionButton.textContent = this.actionLabel();
  }

  private nextAttempt(first = false): void {
    const difficulty = getSportsDifficulty(Math.min(TOTAL, this.attempt + 1));
    this.wind = 0;
    if (this.kind === "golf") {
      this.hole = getGolfHole(this.holeIndex);
      this.wind = this.hole.wind;
      this.strokes = 0;
      this.rebuildHole();
      this.ball.position.set(GOLF_TEE.x, 0.34, GOLF_TEE.z);
      this.lastRest.copy(this.ball.position);
      this.player.group.position.set(-1.6, 0, GOLF_TEE.z + 1);
      this.golfAim = this.holeIndex % 2 ? 0.14 : -0.14;
      this.status.textContent = first
        ? this.status.textContent
        : `Hole ${this.holeIndex + 1} · ${Math.round(this.distanceToHole())} m · wind ${this.windText()}.`;
    } else {
      this.wind = (this.attempt % 2 ? 1 : -1) * difficulty.wind;
      if (first) {
        this.player.group.position.set(0, 0, 18);
      }
      this.placeBallAtPlayer();
    }
    this.state = "aim";
    this.power = 0;
    this.velocity.set(0, 0, 0);
    this.trailPoints.length = 0;
    this.updateHud();
  }

  private windText(): string {
    if (Math.abs(this.wind) < 0.05) return "calm";
    return `${this.wind > 0 ? "→" : "←"} ${Math.abs(this.wind).toFixed(1)}`;
  }

  private distanceToHole(): number {
    return Math.hypot(
      this.ball.position.x - this.hole.pos.x,
      this.ball.position.z - this.hole.pos.z,
    );
  }

  private placeBallAtPlayer(): void {
    const radius = this.kind === "soccer" ? 0.5 : 0.55;
    this.ball.position.set(
      this.player.group.position.x + 0.4,
      this.kind === "basketball" ? 2.3 : radius,
      this.player.group.position.z - 1.4,
    );
  }

  private updateHud(): void {
    const best = `BEST ${this.bestScore}${this.kind === "golf" ? " HOLES" : "/10"}`;
    if (this.state === "done") {
      this.scoreLabel.textContent = `FINAL ${this.score}/10 · ${best}`;
    } else if (this.kind === "golf") {
      this.scoreLabel.textContent = `HOLE ${this.holeIndex + 1}/10 · STROKE ${Math.min(this.strokes + 1, 3)}/3 · SUNK ${this.score} · WIND ${this.windText()} · ${best}`;
    } else {
      const level = getSportsDifficulty(Math.min(TOTAL, this.attempt + 1)).level + 1;
      this.scoreLabel.textContent = `SCORE ${this.score}/10 · SHOT ${Math.min(this.attempt + 1, TOTAL)} · STREAK ${this.streak} · LEVEL ${level} · WIND ${this.windText()} · ${best}`;
    }
  }

  private pressAction(): void {
    if (this.active) this.advanceTo(performance.now());
    if (this.state === "done") {
      this.restart();
      return;
    }
    if (this.state !== "aim") return;
    this.state = "charging";
    this.chargeTime = 0;
  }

  private releaseAction(): void {
    if (this.active) this.advanceTo(performance.now());
    if (this.state !== "charging") return;
    this.shoot();
  }

  private difficulty() {
    return getSportsDifficulty(Math.min(TOTAL, this.attempt + 1));
  }

  private shoot(): void {
    const power = this.power;
    this.state = "flying";
    this.flightClock = 0;
    this.trailPoints.length = 0;
    this.previousBall.copy(this.ball.position);
    if (this.kind === "golf") {
      const base = Math.atan2(
        this.hole.pos.x - this.ball.position.x,
        -(this.hole.pos.z - this.ball.position.z),
      );
      const angle = base + this.golfAim;
      const speed = 9 + power * 26;
      this.velocity.set(Math.sin(angle) * speed, 0, -Math.cos(angle) * speed);
      this.status.textContent = `Stroke ${this.strokes + 1} · power ${Math.round(power * 100)}%.`;
      return;
    }
    const target: Vec =
      this.kind === "soccer"
        ? { x: this.aimReticle().x, y: this.aimReticle().y, z: GOAL_Z }
        : { x: HOOP.x + this.aimOffset, y: HOOP.y, z: HOOP.z };
    const distance = Math.hypot(target.x - this.ball.position.x, target.z - this.ball.position.z);
    const ideal = this.kind === "soccer" ? 32 : Math.max(9, distance * 0.55);
    const gravity = this.kind === "soccer" ? 16 : 24;
    const v = getShotVelocity(this.ball.position, target, ideal, gravity, power);
    this.velocity.set(v.x, v.y, v.z);
    if (this.kind === "basketball") {
      this.defenderZ = this.player.group.position.z - 3.6;
    }
    this.status.textContent = `Shot ${this.attempt + 1} away · power ${Math.round(power * 100)}%.`;
  }

  private aimReticle(): Vec {
    if (this.kind === "soccer") {
      return {
        x: Math.sin(this.aimClock) * 11.5,
        y: 3.1 + Math.sin(this.aimClock * 1.37) * 2.5,
        z: GOAL_Z,
      };
    }
    return { x: HOOP.x + this.aimOffset, y: HOOP.y, z: HOOP.z };
  }

  private endShot(success: boolean, message: string): void {
    if (this.state !== "flying") return;
    this.state = "result";
    this.resultTimer = this.kind === "golf" ? 0.9 : 1.3;
    this.pending = { success, message };
    if (success) {
      this.velocity.multiplyScalar(0.15);
      this.celebrate();
    }
  }

  private celebrate(): void {
    const origin =
      this.kind === "golf"
        ? new THREE.Vector3(this.hole.pos.x, 1, this.hole.pos.z)
        : new THREE.Vector3(
            this.kind === "soccer" ? 0 : HOOP.x,
            this.kind === "soccer" ? 3 : HOOP.y,
            this.kind === "soccer" ? GOAL_Z : HOOP.z,
          );
    const colors = ["#ffe45c", "#ff7a5c", "#6be8c0", "#7bb6ff"];
    for (let index = 0; index < 28; index += 1) {
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.16, 6, 5),
        new THREE.MeshBasicMaterial({ color: colors[index % colors.length] ?? "#ffe45c" }),
      );
      mesh.position.copy(origin);
      this.dynamic.add(mesh);
      this.sparks.push({
        mesh,
        velocity: new THREE.Vector3(
          Math.sin(index * 2.4) * 7,
          6 + (index % 5),
          Math.cos(index * 1.7) * 7,
        ),
        life: 1.1,
      });
    }
  }

  private applyResult(): void {
    const result = this.pending;
    this.pending = null;
    if (!result) return;
    if (this.kind === "golf") {
      this.finishHole(result.success, result.message);
      return;
    }
    this.attempt += 1;
    if (result.success) {
      this.score = getSportsResult(this.score, true);
      this.streak += 1;
    } else {
      this.streak = 0;
    }
    if (this.attempt >= TOTAL) {
      this.finishChallenge(result.message);
      return;
    }
    this.status.textContent = `${result.message} Score ${this.score}/10 · ${this.attempt} of 10 shots.`;
    this.nextAttempt();
  }

  private finishHole(success: boolean, message: string): void {
    this.attempt += 1;
    this.holeIndex += 1;
    if (success) this.score = getSportsResult(this.score, true);
    if (this.attempt >= TOTAL) {
      this.finishChallenge(message);
      return;
    }
    this.status.textContent = `${message} Holes sunk ${this.score}/${this.attempt}.`;
    this.nextAttempt();
  }

  private finishChallenge(message: string): void {
    this.bestScore = Math.max(this.bestScore, this.score);
    const saved = this.bestScore > 0 && saveLibraryBest(this.recordKey, this.bestScore);
    const medal = getSportsMedal(this.score);
    const medalLabel = medal === "practice" ? "Keep practicing" : `${medal.toUpperCase()} MEDAL`;
    this.state = "done";
    this.status.textContent =
      `${message} Challenge complete · ${this.score}/10 · ${medalLabel} · best ${this.bestScore}/10.` +
      (saved ? "" : " Best record could not be saved.");
    if (this.actionButton) this.actionButton.textContent = this.actionLabel();
    this.updateHud();
  }

  private update(dt: number): void {
    this.clock += dt;
    this.updateCharge(dt);
    const difficulty = this.difficulty();
    if (this.kind !== "golf") {
      this.aimClock += dt * difficulty.aimSpeed * (this.state === "charging" ? 1 : 0.7);
      this.aimOffset = Math.sin(this.aimClock) * (1.0 + difficulty.level * 0.25);
    }
    if (this.state === "aim" || this.state === "charging") this.movePlayer(dt);
    this.updateActors(dt, difficulty.keeperSpeed);
    if (this.state === "flying") {
      this.flightClock += dt;
      if (this.kind === "golf") this.stepGolf(dt);
      else this.stepAirborne(dt);
    } else if (this.state === "result") {
      this.coast(dt);
      this.resultTimer -= dt;
      if (this.resultTimer <= 0) this.applyResult();
    }
    this.updateReticle();
    this.updateSparks(dt);
    this.updateCamera(dt);
    this.updateMeter();
  }

  private updateCharge(dt: number): void {
    if (this.state !== "charging") return;
    this.chargeTime += dt;
    const phase =
      (this.chargeTime * getSportsDifficulty(Math.min(TOTAL, this.attempt + 1)).meterSpeed) % 2;
    this.power = phase < 1 ? phase : 2 - phase;
  }

  private updateMeter(): void {
    const percent =
      this.state === "charging" ? this.power * 100 : this.state === "aim" ? 0 : this.power * 100;
    this.meterFill.style.width = `${percent.toFixed(0)}%`;
  }

  private movePlayer(dt: number): void {
    if (this.kind === "golf") {
      const turn =
        Number(this.keys.has("d") || this.keys.has("arrowright")) -
        Number(this.keys.has("a") || this.keys.has("arrowleft"));
      this.golfAim = THREE.MathUtils.clamp(this.golfAim + turn * dt * 0.55, -0.9, 0.9);
      this.player.group.position.set(this.ball.position.x - 1.6, 0, this.ball.position.z + 1);
      this.player.group.rotation.y = -this.golfAim;
      this.animateLegs(0);
      return;
    }
    const forward =
      Number(this.keys.has("w") || this.keys.has("arrowup")) -
      Number(this.keys.has("s") || this.keys.has("arrowdown"));
    const side =
      Number(this.keys.has("d") || this.keys.has("arrowright")) -
      Number(this.keys.has("a") || this.keys.has("arrowleft"));
    const speed = this.state === "charging" ? 5 : 11;
    const minZ = this.kind === "soccer" ? -2 : -6;
    const position = this.player.group.position;
    position.x = THREE.MathUtils.clamp(position.x + side * dt * speed, -28, 28);
    position.z = THREE.MathUtils.clamp(position.z - forward * dt * speed, minZ, 29);
    const moving = side !== 0 || forward !== 0;
    this.animateLegs(moving ? 1 : 0);
    this.player.group.rotation.y = Math.PI * 0 + (moving ? Math.atan2(-side, forward) * 0.0 : 0);
    this.placeBallAtPlayer();
  }

  private animateLegs(amount: number): void {
    const swing = Math.sin(this.clock * 12) * 0.5 * amount;
    this.player.legs[0]?.rotation.set(swing, 0, 0);
    this.player.legs[1]?.rotation.set(-swing, 0, 0);
  }

  private updateActors(dt: number, keeperSpeed: number): void {
    if (this.kind === "soccer" && this.keeper) {
      this.keeper.group.position.x = Math.sin(this.clock * keeperSpeed) * 6.5;
      this.keeper.group.rotation.z = Math.cos(this.clock * keeperSpeed) * 0.12;
      const level = this.difficulty().level;
      this.defenders.forEach((defender, index) => {
        const visible = index <= Math.min(level, 2);
        defender.group.visible = visible;
        const wallShift = Math.sin(this.clock * (0.7 + level * 0.3)) * (3 + level);
        defender.group.position.set(wallShift + (index - 1) * 3.4, 0, WALL_Z);
      });
    } else if (this.kind === "basketball") {
      const defender = this.defenders[0];
      if (!defender) return;
      const speed = 1.2 + this.difficulty().level * 0.7;
      if (this.state !== "flying" && this.state !== "result") {
        this.defenderX = this.player.group.position.x + Math.sin(this.clock * speed) * 2.4;
        this.defenderZ = this.player.group.position.z - 3.6;
      }
      defender.group.position.set(this.defenderX, 0, this.defenderZ);
      defender.group.rotation.y = Math.PI;
      const jump =
        this.state === "flying" && this.flightClock < 0.7 ? Math.sin(this.flightClock * 4.5) : 0;
      defender.group.position.y = Math.max(0, jump) * 0.9;
    }
    if (this.state === "aim") this.animateLegs(0);
    void dt;
  }

  private stepAirborne(dt: number): void {
    const gravity = this.kind === "soccer" ? 16 : 24;
    const radius = this.kind === "soccer" ? 0.5 : 0.55;
    this.previousBall.copy(this.ball.position);
    this.velocity.y -= gravity * dt;
    this.velocity.x += this.wind * dt * (this.kind === "soccer" ? 0.8 : 0.4);
    this.ball.position.addScaledVector(this.velocity, dt);
    this.ball.rotation.x -= this.velocity.z * dt * 0.4;
    if (this.ball.position.y < radius) {
      this.ball.position.y = radius;
      this.velocity.y = Math.abs(this.velocity.y) * 0.5;
      this.velocity.x *= 0.9;
      this.velocity.z *= 0.9;
    }
    const prev = this.previousBall;
    const now = this.ball.position;
    if (this.kind === "soccer") this.checkSoccer(prev, now);
    else this.checkBasketball(prev, now);
    if (
      this.state === "flying" &&
      (this.flightClock > 5 || (now.y <= radius + 0.01 && this.velocity.lengthSq() < 4))
    ) {
      this.endShot(false, this.kind === "soccer" ? "Fell short!" : "Airball!");
    }
  }

  private checkSoccer(prev: THREE.Vector3, now: THREE.Vector3): void {
    if (prev.z > WALL_Z && now.z <= WALL_Z) {
      const level = this.difficulty().level;
      for (const [index, defender] of this.defenders.entries()) {
        if (index > Math.min(level, 2)) continue;
        if (Math.abs(now.x - defender.group.position.x) < 1.2 && now.y < 3.6) {
          this.velocity.z = Math.abs(this.velocity.z) * 0.3;
          this.velocity.x += (now.x - defender.group.position.x) * 4;
          this.endShot(false, "Blocked by the wall!");
          return;
        }
      }
    }
    if (prev.z > GOAL_Z && now.z <= GOAL_Z) {
      const keeperX = this.keeper?.group.position.x ?? 0;
      if (Math.abs(now.x - keeperX) < 2.1 && now.y < 4.6) {
        this.velocity.z = Math.abs(this.velocity.z) * 0.4;
        this.endShot(false, "Keeper save!");
      } else if (Math.abs(now.x) < 9 && now.y < 6.2) {
        this.endShot(true, "GOAL!");
      } else if (Math.abs(now.x) < 9.4 && now.y < 6.8) {
        this.velocity.z = Math.abs(this.velocity.z) * 0.3;
        this.endShot(false, "Off the crossbar!");
      } else {
        this.endShot(false, now.y >= 6.2 ? "Over the bar!" : "Wide of the post!");
      }
    }
  }

  private checkBasketball(prev: THREE.Vector3, now: THREE.Vector3): void {
    const defender = this.defenders[0];
    if (defender && prev.z > this.defenderZ && now.z <= this.defenderZ) {
      if (Math.abs(now.x - this.defenderX) < 1.3 && now.y < 5.4) {
        this.velocity.set(this.velocity.x * 0.3, -2, Math.abs(this.velocity.z) * 0.3);
        this.endShot(false, "Blocked by the defender!");
        return;
      }
    }
    if (
      now.z < BOARD_Z + 0.4 &&
      this.velocity.z < 0 &&
      Math.abs(now.x) < 3 &&
      now.y > 5.6 &&
      now.y < 9.8
    ) {
      this.velocity.z *= -0.45;
      this.velocity.x *= 0.8;
    }
    if (prev.y > HOOP.y && now.y <= HOOP.y && this.velocity.y < 0) {
      const r = Math.hypot(now.x - HOOP.x, now.z - HOOP.z);
      if (r < 0.75) {
        this.endShot(true, "SWISH!");
      } else if (r < 1.2) {
        this.endShot(true, "Rattles in!");
      } else if (r < 1.75) {
        this.velocity.y = Math.abs(this.velocity.y) * 0.45;
        this.velocity.x += (now.x - HOOP.x) * 5;
        this.velocity.z += (now.z - HOOP.z) * 5;
        this.endShot(false, "Rim out!");
      }
    }
  }

  private stepGolf(dt: number): void {
    const hole = this.hole;
    const ball = this.ball.position;
    const speed = this.velocity.length();
    const onSand = hole.bunkers.some(
      (bunker) => Math.hypot(ball.x - bunker.x, ball.z - bunker.z) < bunker.r,
    );
    const friction = onSand ? 20 : 5;
    if (speed > 0) {
      const slowed = Math.max(0, speed - friction * dt);
      this.velocity.multiplyScalar(slowed / speed);
    }
    this.velocity.x += this.wind * dt * 0.5;
    ball.addScaledVector(this.velocity, dt);
    ball.y = 0.34 + Math.abs(Math.sin(this.flightClock * 9)) * Math.min(0.5, speed * 0.015);
    this.ball.rotation.x -= this.velocity.z * dt;
    for (const tree of hole.trees) {
      const dx = ball.x - tree.x;
      const dz = ball.z - tree.z;
      const distance = Math.hypot(dx, dz);
      if (distance < tree.r + 0.34 && distance > 0.001) {
        const normal = new THREE.Vector3(dx / distance, 0, dz / distance);
        this.velocity.reflect(normal).multiplyScalar(0.55);
        ball.x = tree.x + normal.x * (tree.r + 0.36);
        ball.z = tree.z + normal.z * (tree.r + 0.36);
      }
    }
    if (hole.ponds.some((pond) => Math.hypot(ball.x - pond.x, ball.z - pond.z) < pond.r)) {
      this.strokes += 1;
      this.velocity.set(0, 0, 0);
      ball.copy(this.lastRest);
      this.status.textContent = "Splash! One-stroke penalty — ball returned.";
      this.afterStroke(true);
      return;
    }
    if (Math.abs(ball.x) > 55 || ball.z < -75 || ball.z > 30) {
      this.strokes += 1;
      this.velocity.set(0, 0, 0);
      ball.copy(this.lastRest);
      this.status.textContent = "Out of bounds! One-stroke penalty.";
      this.afterStroke(true);
      return;
    }
    const toCup = Math.hypot(ball.x - hole.pos.x, ball.z - hole.pos.z);
    const currentSpeed = this.velocity.length();
    if (toCup < 0.75 && currentSpeed < 14) {
      ball.set(hole.pos.x, 0.05, hole.pos.z);
      this.strokes += 1;
      this.endShot(true, this.strokes === 1 ? "HOLE IN ONE!" : `Hole sunk in ${this.strokes}!`);
      return;
    }
    if (currentSpeed < 0.4 || this.flightClock > 9) {
      this.velocity.set(0, 0, 0);
      this.strokes += 1;
      this.lastRest.copy(ball);
      this.afterStroke(false);
    }
  }

  private afterStroke(penalty: boolean): void {
    if (this.strokes >= 3) {
      this.state = "flying";
      this.endShot(false, "Out of strokes — hole lost.");
      return;
    }
    this.state = "aim";
    this.power = 0;
    this.golfAim = 0;
    this.wind = this.hole.wind;
    if (!penalty) {
      this.status.textContent = `${Math.round(this.distanceToHole())} m to the hole · stroke ${this.strokes + 1} of 3.`;
    }
    this.updateHud();
  }

  private coast(dt: number): void {
    if (this.kind === "golf") return;
    this.velocity.y -= 16 * dt;
    this.ball.position.addScaledVector(this.velocity, dt);
    const radius = this.kind === "soccer" ? 0.5 : 0.55;
    if (this.ball.position.y < radius) {
      this.ball.position.y = radius;
      this.velocity.y = Math.abs(this.velocity.y) * 0.4;
    }
    this.velocity.x *= 0.98;
    this.velocity.z *= 0.98;
  }

  private updateReticle(): void {
    const visible = this.kind !== "golf" && (this.state === "aim" || this.state === "charging");
    this.reticle.visible = visible;
    if (visible) {
      const target = this.aimReticle();
      this.reticle.position.set(target.x, target.y, target.z + 0.3);
      this.reticle.lookAt(this.camera.position);
      this.reticle.rotation.z += this.clock;
    }
    this.aimLine.visible =
      this.kind === "golf" && (this.state === "aim" || this.state === "charging");
    if (this.aimLine.visible) {
      const base = Math.atan2(
        this.hole.pos.x - this.ball.position.x,
        -(this.hole.pos.z - this.ball.position.z),
      );
      const angle = base + this.golfAim;
      this.aimLine.position.set(this.ball.position.x, 0.2, this.ball.position.z);
      this.aimLine.rotation.set(0, -angle, 0);
      this.aimLine.scale.setScalar(8 + this.power * 28);
    }
  }

  private updateTrail(): void {
    if (this.state === "flying" && this.kind !== "golf") {
      this.trailPoints.push(this.ball.position.clone());
      if (this.trailPoints.length > 28) this.trailPoints.shift();
    } else if (this.trailPoints.length > 0 && this.state !== "result") {
      this.trailPoints.length = 0;
    }
    const positions = this.trail.geometry.getAttribute("position");
    this.trailPoints.forEach((point, index) => positions.setXYZ(index, point.x, point.y, point.z));
    positions.needsUpdate = true;
    this.trail.geometry.setDrawRange(0, this.trailPoints.length);
    this.trail.frustumCulled = false;
  }

  private updateSparks(dt: number): void {
    for (let index = this.sparks.length - 1; index >= 0; index -= 1) {
      const spark = this.sparks[index];
      if (!spark) continue;
      spark.life -= dt;
      spark.velocity.y -= 14 * dt;
      spark.mesh.position.addScaledVector(spark.velocity, dt);
      spark.mesh.scale.setScalar(Math.max(0.1, spark.life));
      if (spark.life <= 0) {
        this.dynamic.remove(spark.mesh);
        spark.mesh.geometry.dispose();
        this.sparks.splice(index, 1);
      }
    }
  }

  private updateCamera(dt: number): void {
    const ball = this.ball.position;
    let desired: THREE.Vector3;
    let look: THREE.Vector3;
    if (this.kind === "golf") {
      const base = Math.atan2(this.hole.pos.x - ball.x, -(this.hole.pos.z - ball.z));
      const angle = base + this.golfAim * 0.5;
      desired = new THREE.Vector3(ball.x - Math.sin(angle) * 14, 9, ball.z + Math.cos(angle) * 14);
      look = new THREE.Vector3(ball.x + Math.sin(angle) * 14, 0, ball.z - Math.cos(angle) * 14);
    } else if (this.state === "flying" || this.state === "result") {
      desired = new THREE.Vector3(
        this.player.group.position.x * 0.7,
        10 + Math.min(ball.y, 12) * 0.3,
        Math.max(ball.z + 22, this.player.group.position.z - 2),
      );
      look = new THREE.Vector3(ball.x * 0.6, Math.min(ball.y, 8) * 0.6, ball.z - 6);
    } else {
      desired = new THREE.Vector3(
        this.player.group.position.x * 0.8,
        11,
        this.player.group.position.z + 17,
      );
      look = new THREE.Vector3(
        this.player.group.position.x * 0.5,
        3,
        this.player.group.position.z - 24,
      );
    }
    this.camera.position.lerp(desired, Math.min(1, dt * 3.5));
    this.camera.lookAt(look);
  }
}

export function createSportsGame(kind: SportKind, onBack: () => void): LibraryGame {
  return new SportsGame(kind, onBack);
}

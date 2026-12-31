import { renderWithSettings } from "./shared-graphics";
import * as THREE from "three";
import {
  node,
  readLibraryBest,
  saveLibraryBest,
  setupGame,
  type LibraryGame,
} from "./library-shared";
import { createSportsGame } from "./sports-games";
import { createWesternGame } from "./western-game";
import { createMiningGame } from "./mining-game";
import { createDinoGame } from "./dino-game";
import { createDjGame } from "./dj-game";
import { createNightRacerGame } from "./night-racer";
import { GridGameView } from "./maze-snake-3d";

export type { LibraryGame } from "./library-shared";
export { getSportsMedal, getSportsResult, type SportsMedal } from "./sports-games";

export type LibraryGameMode =
  | "night-racer"
  | "coastline"
  | "western"
  | "mining"
  | "dino"
  | "dj"
  | "soccer"
  | "basketball"
  | "golf"
  | "maze"
  | "snake";

export type GridPoint = { x: number; y: number };
type CityBlock = { x: number; z: number; halfWidth: number; halfDepth: number };

export function getCityCheckpoint(next: number, checkpointCount: number): number {
  if (
    !Number.isInteger(next) ||
    !Number.isInteger(checkpointCount) ||
    checkpointCount < 1 ||
    next < 0 ||
    next >= checkpointCount
  ) {
    throw new Error("City checkpoint index is outside the mission route.");
  }
  return (next + 1) % checkpointCount;
}

export function isCityBlocked(
  point: { x: number; z: number },
  blocks: readonly CityBlock[],
): boolean {
  return blocks.some(
    (block) =>
      Math.abs(point.x - block.x) < block.halfWidth &&
      Math.abs(point.z - block.z) < block.halfDepth,
  );
}

export function getSnakeFoodPosition(
  sequence: number,
  columns: number,
  rows: number,
  occupied: readonly GridPoint[],
): GridPoint | null {
  if (
    !Number.isInteger(sequence) ||
    sequence < 0 ||
    !Number.isInteger(columns) ||
    columns < 1 ||
    !Number.isInteger(rows) ||
    rows < 1
  ) {
    throw new Error("Snake board dimensions and sequence must be non-negative integers.");
  }
  const start = (sequence * 7 + 5) % (columns * rows);
  for (let offset = 0; offset < columns * rows; offset += 1) {
    const index = (start + offset) % (columns * rows);
    const candidate = { x: index % columns, y: Math.floor(index / columns) };
    if (!occupied.some((part) => part.x === candidate.x && part.y === candidate.y)) {
      return candidate;
    }
  }
  return null;
}

export function isMazeWall(layout: readonly string[], point: GridPoint): boolean {
  return layout[point.y]?.[point.x] === "#" || !layout[point.y]?.[point.x];
}

export function getMazeGhostMove(
  options: readonly GridPoint[],
  player: GridPoint,
  frightened: boolean,
): GridPoint | null {
  const distanceFromPlayer = (point: GridPoint): number =>
    Math.abs(point.x - player.x) + Math.abs(point.y - player.y);
  return (
    [...options].sort((a, b) =>
      frightened
        ? distanceFromPlayer(b) - distanceFromPlayer(a)
        : distanceFromPlayer(a) - distanceFromPlayer(b),
    )[0] ?? null
  );
}

export function getSnakeFoodReward(sequence: number): {
  points: number;
  growth: number;
  golden: boolean;
} {
  if (!Number.isSafeInteger(sequence) || sequence < 1) {
    throw new Error("Snake food sequence must be a positive whole number.");
  }
  const golden = sequence % 5 === 0;
  return golden ? { points: 50, growth: 2, golden } : { points: 10, growth: 1, golden };
}

function addDirectionButtons(
  controls: HTMLElement,
  onDirection: (direction: GridPoint) => void,
): void {
  const directions: [string, string, GridPoint][] = [
    ["↑", "Up", { x: 0, y: -1 }],
    ["↓", "Down", { x: 0, y: 1 }],
    ["←", "Left", { x: -1, y: 0 }],
    ["→", "Right", { x: 1, y: 0 }],
  ];
  for (const [label, name, direction] of directions) {
    const button = node("button", "library-game-key", label);
    button.type = "button";
    button.setAttribute("aria-label", `Move ${name}`);
    button.addEventListener("click", () => onDirection(direction));
    controls.append(button);
  }
}

class CityGame implements LibraryGame {
  readonly element: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly status: HTMLElement;
  private readonly controls: HTMLElement;
  private readonly scoreLabel: HTMLElement;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(52, 1, 0.1, 250);
  private readonly world = new THREE.Group();
  private readonly player = new THREE.Group();
  private renderer: THREE.WebGLRenderer;
  private readonly keys = new Set<string>();
  private active = false;
  private frame = 0;
  private previousTime = 0;
  private score = 0;
  private bestScore = 0;
  private heading = 0;
  private cityCheckpoint = 0;
  private cityPosition = new THREE.Vector3(0, 0, 13);
  private readonly cityMarkers: THREE.Group[] = [];
  private readonly cityBlocks: CityBlock[] = [];
  private readonly recordKey: string;

  constructor(onBack: () => void) {
    const ui = setupGame(
      {
        mode: "coastline",
        title: "Coastline Stories",
        eyebrow: "3D OPEN-CITY · MISSION RUN",
        instructions:
          "Drive through the original seaside city. WASD or arrows to drive and steer; reach the glowing route markers.",
      },
      onBack,
    );
    this.element = ui.element;
    this.canvas = ui.canvas;
    this.status = ui.status;
    this.controls = ui.controls;
    this.recordKey = "starfall-arcade-coastline-best";
    this.bestScore = readLibraryBest(this.recordKey);
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: "low-power",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.shadowMap.enabled = false;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.scene.background = new THREE.Color("#8bd4e8");
    this.scene.fog = new THREE.Fog("#8bd4e8", 65, 180);
    this.scene.add(new THREE.HemisphereLight("#ffffff", "#596b50", 2));
    const sun = new THREE.DirectionalLight("#fff1d0", 3);
    sun.position.set(-24, 45, 28);
    this.scene.add(sun, this.world);
    this.buildCity();
    this.world.add(this.player);
    this.scoreLabel = node("strong", "library-game-score", `DELIVERIES 0 · BEST ${this.bestScore}`);
    this.controls.append(this.scoreLabel);

    const buttons: [string, string][] = [
      ["ACCELERATE", "w"],
      ["BRAKE", "s"],
      ["LEFT", "a"],
      ["RIGHT", "d"],
    ];
    for (const [label, hint] of buttons) {
      const control = node("button", "library-game-key", `${label} · ${hint}`);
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
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.clearKeys);
    window.addEventListener("resize", this.resize);
    this.resize();
  }

  activate(): void {
    this.active = true;
    this.previousTime = 0;
    this.resize();
    this.canvas.focus();
    if (!this.frame) this.frame = requestAnimationFrame(this.tick);
  }

  deactivate(): void {
    this.active = false;
    this.keys.clear();
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (!this.active) return;
    const key = event.key.toLowerCase();
    if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(key)) {
      event.preventDefault();
    }
    this.keys.add(key);
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    this.keys.delete(event.key.toLowerCase());
  };

  private readonly clearKeys = (): void => {
    this.keys.clear();
  };

  private readonly resize = (): void => {
    if (!this.renderer) return;
    const width = Math.max(1, this.canvas.clientWidth || 900);
    const height = Math.max(1, Math.min(window.innerHeight * 0.62, width * 0.62));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  };

  private readonly tick = (time: number): void => {
    this.frame = 0;
    if (!this.active) return;
    const dt = this.previousTime ? Math.min((time - this.previousTime) / 1000, 0.05) : 0;
    this.previousTime = time;
    this.updateCity(dt);
    renderWithSettings(this.renderer, this.scene, this.camera);
    this.frame = requestAnimationFrame(this.tick);
  };

  private addBox(
    parent: THREE.Object3D,
    size: [number, number, number],
    position: [number, number, number],
    color: string,
    roughness = 0.85,
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(...size),
      new THREE.MeshStandardMaterial({ color, roughness }),
    );
    mesh.position.set(...position);
    parent.add(mesh);
    return mesh;
  }

  private buildCity(): void {
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(230, 230),
      new THREE.MeshStandardMaterial({ color: "#52935b", roughness: 1 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.12;
    this.world.add(ground);
    this.addBox(this.world, [190, 0.1, 18], [0, -0.01, 0], "#41474b");
    this.addBox(this.world, [18, 0.1, 190], [0, -0.005, 0], "#41474b");
    for (let index = -4; index <= 4; index += 1) {
      this.addBox(this.world, [3, 0.03, 0.18], [index * 17, 0.06, 0], "#f5da79");
      this.addBox(this.world, [0.18, 0.03, 3], [0, 0.06, index * 17], "#f5da79");
    }
    const buildingColors = ["#d9aa77", "#91aab7", "#d0c87b", "#bb8982", "#9aa58d"];
    for (let row = -3; row <= 3; row += 1) {
      for (let col = -3; col <= 3; col += 1) {
        if (row === 0 || col === 0 || (Math.abs(row) <= 1 && Math.abs(col) <= 1)) continue;
        const x = col * 25;
        const z = row * 25;
        const height = 8 + ((row * row + col * col) % 4) * 4;
        const color = buildingColors[Math.abs(row + col) % buildingColors.length]!;
        this.addBox(this.world, [12, height, 12], [x, height / 2, z], color);
        this.cityBlocks.push({ x, z, halfWidth: 8, halfDepth: 8 });
        for (let floor = 1; floor < height / 3; floor += 1) {
          this.addBox(this.world, [12.1, 0.2, 12.1], [x, floor * 3, z], "#e7d8b8");
        }
      }
    }
    const car = this.addBox(this.player, [2.4, 0.85, 4], [0, 0.6, 0], "#dc6048");
    car.material = new THREE.MeshStandardMaterial({
      color: "#dc6048",
      metalness: 0.25,
      roughness: 0.5,
    });
    this.addBox(this.player, [1.7, 0.8, 1.8], [0, 1.4, -0.15], "#9bd5de", 0.28);
    for (let index = 0; index < 4; index += 1) {
      const wheel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.44, 0.44, 0.28, 12),
        new THREE.MeshStandardMaterial({ color: "#20242a", roughness: 1 }),
      );
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(index % 2 ? 1.16 : -1.16, 0.45, index < 2 ? 1.25 : -1.25);
      this.player.add(wheel);
    }
    this.player.position.copy(this.cityPosition);
    const checkpointLocations: [number, number, number][] = [
      [0, 0, 65],
      [65, 0, 0],
      [0, 0, -65],
      [-65, 0, 0],
      [0, 0, 18],
    ];
    for (const [x, y, z] of checkpointLocations) {
      const marker = new THREE.Group();
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(3.2, 0.28, 8, 24),
        new THREE.MeshStandardMaterial({
          color: "#71ffde",
          emissive: "#17b99d",
          emissiveIntensity: 1.2,
        }),
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 2.4;
      marker.position.set(x, y, z);
      marker.add(ring);
      this.world.add(marker);
      this.cityMarkers.push(marker);
    }
    this.updateCityMarker();
    this.camera.position.set(0, 15, 25);
  }

  private updateCity(dt: number): void {
    const acceleration =
      Number(this.keys.has("w") || this.keys.has("arrowup")) -
      Number(this.keys.has("s") || this.keys.has("arrowdown"));
    const steering =
      Number(this.keys.has("d") || this.keys.has("arrowright")) -
      Number(this.keys.has("a") || this.keys.has("arrowleft"));
    const previousPosition = this.cityPosition.clone();
    if (acceleration !== 0) {
      this.heading += steering * dt * 1.3;
      const speed = acceleration * 24;
      this.cityPosition.x += Math.sin(this.heading) * speed * dt;
      this.cityPosition.z += Math.cos(this.heading) * speed * dt;
    }
    this.cityPosition.x = THREE.MathUtils.clamp(this.cityPosition.x, -100, 100);
    this.cityPosition.z = THREE.MathUtils.clamp(this.cityPosition.z, -100, 100);
    if (isCityBlocked({ x: this.cityPosition.x, z: this.cityPosition.z }, this.cityBlocks)) {
      this.cityPosition.copy(previousPosition);
      this.status.textContent = "Building collision · take the next clear street.";
    }
    this.player.position.copy(this.cityPosition);
    this.player.rotation.y = this.heading;
    this.camera.position.lerp(
      new THREE.Vector3(
        this.cityPosition.x - Math.sin(this.heading) * 16,
        11,
        this.cityPosition.z + Math.cos(this.heading) * 16,
      ),
      Math.min(1, dt * 4),
    );
    this.camera.lookAt(this.cityPosition.x, 1.2, this.cityPosition.z);
    const marker = this.cityMarkers[this.cityCheckpoint]!;
    marker.rotation.y += dt * 0.8;
    if (marker.position.distanceTo(this.cityPosition) < 6) {
      this.cityCheckpoint = getCityCheckpoint(this.cityCheckpoint, this.cityMarkers.length);
      this.score += 1;
      this.bestScore = Math.max(this.bestScore, this.score);
      this.updateCityMarker();
      const saved = saveLibraryBest(this.recordKey, this.bestScore);
      this.scoreLabel.textContent = `DELIVERIES ${this.score} · BEST ${this.bestScore}`;
      this.status.textContent =
        `Checkpoint ${this.score} reached · route ${this.cityCheckpoint + 1}/${this.cityMarkers.length}.` +
        (saved ? "" : " Best record could not be saved.");
    }
  }

  private updateCityMarker(): void {
    this.cityMarkers.forEach((marker, index) => {
      marker.visible = index === this.cityCheckpoint;
    });
  }
}

class SnakeGame implements LibraryGame {
  readonly element: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private view: GridGameView | null = null;
  private readonly status: HTMLElement;
  private readonly scoreLabel: HTMLElement;
  private readonly keys = new Set<string>();
  private readonly cell = 24;
  private readonly columns = 24;
  private readonly rows = 18;
  private readonly bestKey = "starfall-arcade-neon-snake-best";
  private snake: GridPoint[] = [];
  private food: GridPoint = { x: 12, y: 8 };
  private direction: GridPoint = { x: 1, y: 0 };
  private queuedDirection: GridPoint = { x: 1, y: 0 };
  private score = 0;
  private bestScore = 0;
  private growth = 0;
  private goldenFood = false;
  private started = false;
  private active = false;
  private gameOver = false;
  private elapsed = 0;
  private frame = 0;
  private previousTime = 0;
  private foodSequence = 0;

  constructor(onBack: () => void) {
    const ui = setupGame(
      {
        mode: "snake",
        title: "Neon Snake",
        eyebrow: "ARCADE · CLASSIC",
        instructions: "Guide the snake with arrows or WASD. Eat sparks, avoid walls and your tail.",
      },
      onBack,
    );
    this.element = ui.element;
    this.canvas = ui.canvas;
    this.canvas.width = this.columns * this.cell;
    this.canvas.height = this.rows * this.cell;
    this.status = ui.status;
    this.bestScore = readLibraryBest(this.bestKey);
    this.scoreLabel = node("strong", "library-game-score", `SCORE 0 · BEST ${this.bestScore}`);
    ui.controls.append(
      this.scoreLabel,
      this.button("START / RESTART", () => {
        this.restart();
        this.beginRun();
      }),
    );
    addDirectionButtons(ui.controls, (direction) => this.queueDirection(direction));
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    this.restart();
  }

  activate(): void {
    this.active = true;
    this.previousTime = 0;
    this.view ??= GridGameView.create(this.canvas, this.columns, this.rows);
    this.draw();
    if (!this.frame) this.frame = requestAnimationFrame(this.tick);
  }

  deactivate(): void {
    this.active = false;
    this.keys.clear();
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.view?.destroy();
    this.view = null;
  }

  private button(label: string, callback: () => void): HTMLButtonElement {
    const button = node("button", "race-action-button", label);
    button.type = "button";
    button.addEventListener("click", callback);
    return button;
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (!this.active) return;
    const key = event.key.toLowerCase();
    const directions: Record<string, GridPoint> = {
      arrowup: { x: 0, y: -1 },
      w: { x: 0, y: -1 },
      arrowdown: { x: 0, y: 1 },
      s: { x: 0, y: 1 },
      arrowleft: { x: -1, y: 0 },
      a: { x: -1, y: 0 },
      arrowright: { x: 1, y: 0 },
      d: { x: 1, y: 0 },
    };
    const next = directions[key];
    if (next) {
      event.preventDefault();
      this.queueDirection(next);
    }
    if (key === " " && this.gameOver) {
      this.restart();
      this.beginRun();
    }
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    this.keys.delete(event.key.toLowerCase());
  };

  private readonly tick = (time: number): void => {
    this.frame = 0;
    if (!this.active) return;
    const dt = this.previousTime ? Math.min((time - this.previousTime) / 1000, 0.05) : 0;
    this.previousTime = time;
    if (this.started && !this.gameOver) {
      this.elapsed += dt;
      while (this.elapsed >= Math.max(0.075, 0.16 - this.score * 0.002)) {
        this.elapsed -= Math.max(0.075, 0.16 - this.score * 0.002);
        this.step();
      }
    }
    this.draw();
    this.frame = requestAnimationFrame(this.tick);
  };

  private restart(): void {
    this.snake = [
      { x: 8, y: 9 },
      { x: 7, y: 9 },
      { x: 6, y: 9 },
    ];
    this.direction = { x: 1, y: 0 };
    this.queuedDirection = this.direction;
    this.score = 0;
    this.growth = 0;
    this.started = false;
    this.gameOver = false;
    this.elapsed = 0;
    this.placeFood();
    this.status.textContent =
      "Press a direction to begin. Every fifth spark is golden for 50 points and extra growth.";
    this.scoreLabel.textContent = `SCORE 0 · BEST ${this.bestScore}`;
    this.draw();
  }

  private beginRun(): void {
    this.started = true;
    this.status.textContent = "Run started. Collect sparks and avoid your tail and the walls.";
  }

  private queueDirection(next: GridPoint): void {
    if (this.gameOver) return;
    if (next.x !== -this.direction.x || next.y !== -this.direction.y) {
      this.queuedDirection = next;
    }
    if (!this.started) this.beginRun();
  }

  private step(): void {
    this.direction = this.queuedDirection;
    const head = this.snake[0]!;
    const next = { x: head.x + this.direction.x, y: head.y + this.direction.y };
    const eating = next.x === this.food.x && next.y === this.food.y;
    if (
      next.x < 0 ||
      next.x >= this.columns ||
      next.y < 0 ||
      next.y >= this.rows ||
      this.snake
        .slice(0, eating ? undefined : -1)
        .some((part) => part.x === next.x && part.y === next.y)
    ) {
      this.finishRun(false);
      return;
    }
    this.snake.unshift(next);
    if (eating) {
      const reward = getSnakeFoodReward(this.foodSequence);
      this.score += reward.points;
      this.growth += reward.growth;
      this.status.textContent = reward.golden
        ? `Golden spark! +${reward.points} points and extra growth.`
        : `Spark collected · +${reward.points} points.`;
      this.placeFood();
    }
    if (this.growth > 0) {
      this.growth -= 1;
    } else {
      this.snake.pop();
    }
    this.scoreLabel.textContent = `SCORE ${this.score} · BEST ${this.bestScore}`;
  }

  private placeFood(): void {
    this.foodSequence += 1;
    const candidate = getSnakeFoodPosition(this.foodSequence, this.columns, this.rows, this.snake);
    if (!candidate) {
      this.finishRun(true);
      return;
    }
    this.food = candidate;
    this.goldenFood = this.foodSequence % 5 === 0;
  }

  private finishRun(boardCleared: boolean): void {
    this.gameOver = true;
    const newBest = this.score > this.bestScore;
    if (newBest) this.bestScore = this.score;
    const saved = newBest && saveLibraryBest(this.bestKey, this.bestScore);
    this.status.textContent = boardCleared
      ? `Board cleared! Final score ${this.score}.`
      : `Run over · final score ${this.score}.`;
    if (newBest) {
      this.status.textContent += saved ? " New best!" : " New best could not be saved.";
    }
    this.status.textContent += " Press START / RESTART to play again.";
    this.scoreLabel.textContent = `SCORE ${this.score} · BEST ${this.bestScore}`;
  }

  private draw(): void {
    this.view?.drawSnake(
      { snake: this.snake, food: this.food, goldenFood: this.goldenFood },
      performance.now(),
    );
  }
}

class MazeGame implements LibraryGame {
  private readonly bestKey = "starfall-arcade-maze-munch-best";
  readonly element: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private view: GridGameView | null = null;
  private readonly status: HTMLElement;
  private readonly scoreLabel: HTMLElement;
  private readonly keys = new Set<string>();
  private readonly layout = [
    "###################",
    "#........#........#",
    "#.##.###.#.###.##.#",
    "#o##..... .....##o#",
    "#.##.##.   .##.##.#",
    "#.................#",
    "#.##.#.#####.#.##.#",
    "#....#...#...#....#",
    "####.### # ###.####",
    "   #.#       #.#   ",
    "####.# ## ## #.####",
    "#........#........#",
    "#.##.###.#.###.##.#",
    "#o.#..... .....#.o#",
    "##.#.#.#####.#.#.##",
    "#....#...#...#....#",
    "#.######.#.######.#",
    "#.................#",
    "###################",
  ];
  private player: GridPoint = { x: 1, y: 1 };
  private ghost: GridPoint = { x: 17, y: 17 };
  private pellets = new Set<string>();
  private score = 0;
  private bestScore = 0;
  private powerTimer = 0;
  private started = false;
  private active = false;
  private over = false;
  private elapsed = 0;
  private frame = 0;
  private previousTime = 0;
  private direction: GridPoint = { x: 0, y: 0 };
  private turn = 0;

  constructor(onBack: () => void) {
    const ui = setupGame(
      {
        mode: "maze",
        title: "Maze Munch",
        eyebrow: "ARCADE · MAZE CHASE",
        instructions: "Collect every spark, avoid the roaming drone. Move with arrows or WASD.",
      },
      onBack,
    );
    this.element = ui.element;
    this.canvas = ui.canvas;
    this.canvas.width = 570;
    this.canvas.height = 570;
    this.status = ui.status;
    this.bestScore = readLibraryBest(this.bestKey);
    this.scoreLabel = node("strong", "library-game-score", `SPARKS 0 · BEST ${this.bestScore}`);
    ui.controls.append(
      this.scoreLabel,
      this.button("START / RESTART", () => {
        this.restart();
        this.started = true;
        this.status.textContent =
          "Run started. Collect every spark and use power sparks to stun the drone.";
      }),
    );
    addDirectionButtons(ui.controls, (direction) => this.setDirection(direction));
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    this.restart();
  }

  activate(): void {
    this.active = true;
    this.previousTime = 0;
    this.view ??= GridGameView.create(this.canvas, 19, this.layout.length, this.layout);
    this.draw();
    if (!this.frame) this.frame = requestAnimationFrame(this.tick);
  }

  deactivate(): void {
    this.active = false;
    this.keys.clear();
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.view?.destroy();
    this.view = null;
  }

  private button(label: string, callback: () => void): HTMLButtonElement {
    const button = node("button", "race-action-button", label);
    button.type = "button";
    button.addEventListener("click", callback);
    return button;
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (!this.active) return;
    const key = event.key.toLowerCase();
    if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(key))
      event.preventDefault();
    const dirs: Record<string, GridPoint> = {
      arrowup: { x: 0, y: -1 },
      w: { x: 0, y: -1 },
      arrowdown: { x: 0, y: 1 },
      s: { x: 0, y: 1 },
      arrowleft: { x: -1, y: 0 },
      a: { x: -1, y: 0 },
      arrowright: { x: 1, y: 0 },
      d: { x: 1, y: 0 },
    };
    if (dirs[key]) this.setDirection(dirs[key]);
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    this.keys.delete(event.key.toLowerCase());
  };

  private readonly tick = (time: number): void => {
    this.frame = 0;
    if (!this.active) return;
    const dt = this.previousTime ? Math.min((time - this.previousTime) / 1000, 0.05) : 0;
    this.previousTime = time;
    if (this.started && !this.over) {
      this.powerTimer = Math.max(0, this.powerTimer - dt);
      this.elapsed += dt;
      if (this.elapsed > (this.powerTimer > 0 ? 0.18 : 0.13)) {
        this.elapsed = 0;
        this.step();
      }
    }
    this.draw();
    this.frame = requestAnimationFrame(this.tick);
  };

  private restart(): void {
    this.player = { x: 1, y: 1 };
    this.ghost = { x: 17, y: 17 };
    this.pellets.clear();
    this.layout.forEach((row, y) =>
      [...row].forEach((tile, x) => {
        if (tile === "." || tile === "o") this.pellets.add(`${x},${y}`);
      }),
    );
    this.score = 0;
    this.powerTimer = 0;
    this.started = false;
    this.over = false;
    this.elapsed = 0;
    this.turn = 0;
    this.status.textContent =
      "Press a direction to begin. Collect every spark; gold power sparks let you stun the violet drone.";
    this.scoreLabel.textContent = `SPARKS ${this.score} · BEST ${this.bestScore}`;
  }

  private setDirection(next: GridPoint): void {
    if (this.over) return;
    if (next.x !== -this.direction.x || next.y !== -this.direction.y) {
      this.direction = next;
    }
    if (!this.started) {
      this.started = true;
      this.status.textContent = "Run started. Gold power sparks let you stun the drone.";
    }
  }

  private step(): void {
    const next = { x: this.player.x + this.direction.x, y: this.player.y + this.direction.y };
    if (!this.isWall(next)) this.player = next;
    const key = `${this.player.x},${this.player.y}`;
    const tile = this.layout[this.player.y]?.[this.player.x];
    if (this.pellets.delete(key)) {
      this.score += 10;
      if (tile === "o") {
        this.powerTimer = 5;
        this.status.textContent = "Power spark! The drone is vulnerable for 5 seconds.";
      } else {
        this.status.textContent = "Spark collected.";
      }
      if (this.pellets.size === 0) {
        this.finishRun(true);
        return;
      }
    }
    this.scoreLabel.textContent = `SPARKS ${this.score} · BEST ${this.bestScore}`;
    this.turn += 1;
    if (this.turn % 2 === 0) {
      const options = [
        { x: this.ghost.x + Math.sign(this.player.x - this.ghost.x), y: this.ghost.y },
        { x: this.ghost.x, y: this.ghost.y + Math.sign(this.player.y - this.ghost.y) },
        { x: this.ghost.x - 1, y: this.ghost.y },
        { x: this.ghost.x + 1, y: this.ghost.y },
      ].filter((point) => !this.isWall(point));
      const move = getMazeGhostMove(options, this.player, this.powerTimer > 0);
      if (move) this.ghost = move;
    }
    if (this.player.x === this.ghost.x && this.player.y === this.ghost.y) {
      if (this.powerTimer > 0) {
        this.score += 100;
        this.powerTimer = 0;
        this.ghost = { x: 17, y: 17 };
        this.status.textContent = "Drone stunned! +100 bonus sparks.";
        this.scoreLabel.textContent = `SPARKS ${this.score} · BEST ${this.bestScore}`;
      } else {
        this.finishRun(false);
      }
    }
  }

  private finishRun(cleared: boolean): void {
    this.over = true;
    const newBest = this.score > this.bestScore;
    if (newBest) this.bestScore = this.score;
    const saved = newBest && saveLibraryBest(this.bestKey, this.bestScore);
    this.status.textContent = cleared
      ? `Maze cleared! Final score ${this.score}.`
      : `The drone caught you · score ${this.score}.`;
    if (newBest) {
      this.status.textContent += saved ? " New best!" : " New best could not be saved.";
    }
    this.status.textContent += " Press RESTART to play again.";
    this.scoreLabel.textContent = `SPARKS ${this.score} · BEST ${this.bestScore}`;
  }

  private isWall(point: GridPoint): boolean {
    return this.layout[point.y]?.[point.x] === "#" || !this.layout[point.y]?.[point.x];
  }

  private draw(): void {
    this.view?.drawMaze(
      {
        player: this.player,
        ghost: this.ghost,
        pellets: this.pellets,
        frightened: this.powerTimer > 0,
      },
      performance.now(),
    );
  }
}

export function createLibraryGame(mode: LibraryGameMode, onBack: () => void): LibraryGame {
  switch (mode) {
    case "night-racer":
      return createNightRacerGame(onBack);
    case "coastline":
    case "soccer":
    case "basketball":
    case "golf":
      return mode === "coastline" ? new CityGame(onBack) : createSportsGame(mode, onBack);
    case "western":
      return createWesternGame(onBack);
    case "mining":
      return createMiningGame(onBack);
    case "dino":
      return createDinoGame(onBack);
    case "dj":
      return createDjGame(onBack);
    case "maze":
      return new MazeGame(onBack);
    case "snake":
      return new SnakeGame(onBack);
  }
}

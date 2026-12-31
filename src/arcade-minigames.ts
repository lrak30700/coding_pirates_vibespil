import {
  ArcadeStage,
  createArcadeStage,
  DefenseStage,
  DescentStage,
  PrismStage,
  VaultStage,
  type PlayPoint,
} from "./arcade-3d";

export type MiniGameMode = "geometry" | "slope" | "defense" | "vault";

export function getVaultHazard(random: () => number = Math.random): number {
  const sample = random();
  if (!Number.isFinite(sample) || sample < 0 || sample >= 1) {
    throw new Error("Vault random value must be from zero up to, but not including, one.");
  }
  return Math.floor(sample * 6);
}

export function getVaultAiPick(
  availablePods: number[],
  random: () => number = Math.random,
): number {
  if (
    availablePods.length === 0 ||
    availablePods.some((pod) => !Number.isInteger(pod) || pod < 0 || pod > 5) ||
    new Set(availablePods).size !== availablePods.length
  ) {
    throw new Error("AI needs a non-empty list of unique available vault pods.");
  }
  const sample = random();
  if (!Number.isFinite(sample) || sample < 0 || sample >= 1) {
    throw new Error("Vault random value must be from zero up to, but not including, one.");
  }
  return availablePods[Math.floor(sample * availablePods.length)]!;
}

export function getVaultPickScore(streak: number): number {
  if (!Number.isSafeInteger(streak) || streak < 1) {
    throw new Error("Vault streak must be a positive whole number.");
  }
  return 100 + (streak - 1) * 25;
}

type MiniGameOptions = {
  mode: MiniGameMode;
  title: string;
  subtitle: string;
  instructions: string;
  width: number;
  height: number;
  onBack: () => void;
};

type StageOption<S extends ArcadeStage> = { createStage: (canvas: HTMLCanvasElement) => S };

function gameNode<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text = "",
): HTMLElementTagNameMap[K] {
  const result = document.createElement(tag);
  result.className = className;
  result.textContent = text;
  return result;
}

function storedBest(key: string): number {
  try {
    const value = Number(window.localStorage.getItem(key));
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
  } catch {
    return 0;
  }
}

function saveBest(key: string, value: number): void {
  try {
    window.localStorage.setItem(key, String(Math.max(0, Math.floor(value))));
  } catch {
    // The run remains playable if local score storage is unavailable.
  }
}

abstract class CanvasArcadeGame<S extends ArcadeStage> {
  readonly element: HTMLElement;
  protected readonly canvas: HTMLCanvasElement;
  protected readonly stage: S | null;
  protected readonly width: number;
  protected readonly height: number;
  private readonly context: CanvasRenderingContext2D | null = null;
  protected readonly controls: HTMLElement;
  protected readonly status: HTMLElement;
  protected readonly scoreLine: HTMLElement;
  protected readonly actionButton: HTMLButtonElement;
  protected readonly keys = new Set<string>();
  protected active = false;
  protected lastFrame = 0;
  private frameQueued = false;

  constructor(options: MiniGameOptions & StageOption<S>) {
    this.element = gameNode("section", `arcade-minigame ${options.mode}-game`);
    const header = gameNode("header", "minigame-header");
    const heading = gameNode("div", "minigame-heading");
    heading.append(
      gameNode("p", "hub-eyebrow", options.subtitle),
      gameNode("h2", "minigame-title", options.title),
    );
    const back = gameNode("button", "arcade-button", "← GAME LIBRARY");
    back.type = "button";
    back.addEventListener("click", options.onBack);
    header.append(heading, back);

    this.scoreLine = gameNode("p", "minigame-score", "");
    this.width = options.width;
    this.height = options.height;
    const createCanvas = (): HTMLCanvasElement => {
      const canvas = gameNode("canvas", "minigame-canvas");
      canvas.width = options.width;
      canvas.height = options.height;
      return canvas;
    };
    let canvas = createCanvas();
    this.stage = createArcadeStage(() => options.createStage(canvas));
    // A canvas that failed to start WebGL cannot be reused for flat drawing.
    if (!this.stage) canvas = createCanvas();
    this.canvas = canvas;
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute("aria-label", `${options.title} game board`);
    if (!this.stage) {
      this.context = this.canvas.getContext("2d");
      if (!this.context) {
        throw new Error(`The browser could not create the ${options.title} canvas.`);
      }
    }

    this.controls = gameNode("div", "minigame-controls");
    this.status = gameNode("p", "minigame-status", options.instructions);
    this.actionButton = gameNode("button", "race-action-button", "RESTART");
    this.actionButton.type = "button";
    const footer = gameNode("div", "minigame-footer");
    footer.append(this.status, this.actionButton);
    this.element.append(header, this.scoreLine, this.canvas, this.controls, footer);

    window.addEventListener("keydown", (event) => {
      if (!this.active) return;
      const key = event.key.toLowerCase();
      if (this.onGameKeyDown(key, event)) {
        event.preventDefault();
        return;
      }
      if (["arrowleft", "arrowright", "arrowup", "arrowdown", " "].includes(key)) {
        event.preventDefault();
        this.keys.add(key);
      } else {
        this.keys.add(key);
      }
    });
    window.addEventListener("keyup", (event) => this.keys.delete(event.key.toLowerCase()));
    window.addEventListener("blur", () => this.keys.clear());
    this.canvas.addEventListener("pointerdown", (event) => {
      this.canvas.focus();
      this.onGamePointerDown(event);
    });
    this.canvas.addEventListener("pointermove", (event) => this.onGamePointerMove(event));
    this.canvas.addEventListener("pointerup", (event) => this.onGamePointerUp(event));
    this.canvas.addEventListener("pointercancel", (event) => this.onGamePointerUp(event));
    this.actionButton.addEventListener("click", () => this.onActionButton());
  }

  activate(): void {
    this.active = true;
    this.lastFrame = 0;
    this.canvas.focus();
    if (!this.frameQueued) {
      this.frameQueued = true;
      window.requestAnimationFrame((time) => this.loop(time));
    }
  }

  deactivate(): void {
    this.active = false;
    this.keys.clear();
  }

  destroy(): void {
    this.deactivate();
    this.stage?.dispose();
  }

  /** The flat drawing surface, used only when WebGL is unavailable. */
  protected get ctx(): CanvasRenderingContext2D {
    return this.context!;
  }

  protected setAction(text: string, disabled = false): void {
    this.actionButton.textContent = text;
    this.actionButton.disabled = disabled;
  }

  protected pointerPosition(event: PointerEvent): PlayPoint {
    if (this.stage) return this.stage.pick(event.clientX, event.clientY) ?? { x: -1, y: -1 };
    const bounds = this.canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - bounds.left) / bounds.width) * this.width,
      y: ((event.clientY - bounds.top) / bounds.height) * this.height,
    };
  }

  protected abstract update(dt: number): void;
  protected abstract draw(): void;
  protected abstract render(stage: S): void;
  protected abstract restart(): void;

  protected onActionButton(): void {
    this.restart();
  }

  protected onGameKeyDown(_key: string, _event: KeyboardEvent): boolean {
    return false;
  }

  protected onGamePointerDown(_event: PointerEvent): void {}

  protected onGamePointerMove(_event: PointerEvent): void {}

  protected onGamePointerUp(_event: PointerEvent): void {}

  private loop(time: number): void {
    this.frameQueued = false;
    if (!this.active) return;
    const dt = this.lastFrame === 0 ? 0 : Math.min((time - this.lastFrame) / 1000, 0.05);
    this.lastFrame = time;
    if (dt > 0) this.update(dt);
    if (this.stage) this.render(this.stage);
    else this.draw();
    this.frameQueued = true;
    window.requestAnimationFrame((nextTime) => this.loop(nextTime));
  }
}

type RunnerObstacle = {
  position: number;
  kind: "spike" | "block" | "orb";
  collected: boolean;
};

export type PrismPulseMode = "campaign" | "endless" | "time-trial";

export const PRISM_MODES: { id: PrismPulseMode; label: string }[] = [
  { id: "campaign", label: "Campaign" },
  { id: "endless", label: "Endless" },
  { id: "time-trial", label: "Prism Rush · 45 sec" },
];

export const PRISM_LEVELS = [
  {
    name: "Starlight Start",
    distance: 900,
    speed: 285,
    gap: 455,
    sky: ["#11183d", "#261544"],
    ground: "#131a31",
    glow: "#53e9df",
  },
  {
    name: "Verdant Circuit",
    distance: 1050,
    speed: 305,
    gap: 420,
    sky: ["#102b39", "#173d37"],
    ground: "#10271f",
    glow: "#6dffc1",
  },
  {
    name: "Emberline",
    distance: 1200,
    speed: 325,
    gap: 390,
    sky: ["#35152c", "#56232e"],
    ground: "#241927",
    glow: "#ff9b68",
  },
  {
    name: "Moonfall",
    distance: 1350,
    speed: 340,
    gap: 365,
    sky: ["#111e48", "#28356b"],
    ground: "#171c3b",
    glow: "#9bb6ff",
  },
  {
    name: "Violet Engine",
    distance: 1500,
    speed: 355,
    gap: 345,
    sky: ["#29133f", "#49205e"],
    ground: "#21152d",
    glow: "#dc8bff",
  },
  {
    name: "Prism Core",
    distance: 1700,
    speed: 370,
    gap: 325,
    sky: ["#092d3a", "#31234f"],
    ground: "#10212f",
    glow: "#8effef",
  },
] as const;

class PrismPulseGame extends CanvasArcadeGame<PrismStage> {
  private readonly saveKey = "starfall-arcade-prism-pulse-best";
  private readonly unlockKey = "starfall-arcade-prism-pulse-unlocked";
  private readonly groundY = 346;
  private readonly playerX = 174;
  private readonly modeSelect: HTMLSelectElement;
  private readonly levelSelect: HTMLSelectElement;
  private best = storedBest(this.saveKey);
  private unlockedLevel = Math.min(PRISM_LEVELS.length, Math.max(1, storedBest(this.unlockKey)));
  private selectedLevel = 0;
  private selectedMode: PrismPulseMode = "campaign";
  private distance = 0;
  private speed = 300;
  private jumpHeight = 0;
  private jumpVelocity = 0;
  private coins = 0;
  private dead = false;
  private levelCleared = false;
  private timeRemaining = 45;
  private patternIndex = 0;
  private nextPattern = 390;
  private readonly obstacles: RunnerObstacle[] = [];

  constructor(onBack: () => void) {
    super({
      mode: "geometry",
      title: "Prism Pulse",
      subtitle: "PRECISION PLATFORMER · NEON CIRCUIT",
      instructions:
        "SPACE / ↑ / CLICK to jump. Chain clean landings and scoop the floating prisms.",
      width: 960,
      height: 420,
      onBack,
      createStage: (canvas) => new PrismStage(canvas, 960, 420),
    });
    const modeLabel = gameNode("label", "minigame-setting", "RUN MODE");
    this.modeSelect = gameNode("select", "minigame-select");
    this.modeSelect.setAttribute("aria-label", "Prism Pulse game mode");
    for (const mode of PRISM_MODES) {
      const option = gameNode("option", "", mode.label);
      option.value = mode.id;
      this.modeSelect.append(option);
    }
    this.modeSelect.addEventListener("change", () => {
      this.selectedMode = this.modeSelect.value as PrismPulseMode;
      this.syncLevelControl();
      this.restart();
    });
    modeLabel.append(this.modeSelect);
    const levelLabel = gameNode("label", "minigame-setting", "CAMPAIGN LEVEL");
    this.levelSelect = gameNode("select", "minigame-select");
    this.levelSelect.setAttribute("aria-label", "Prism Pulse campaign level");
    this.levelSelect.addEventListener("change", () => {
      this.selectedLevel = Number(this.levelSelect.value);
      this.restart();
    });
    levelLabel.append(this.levelSelect);
    this.controls.append(
      modeLabel,
      levelLabel,
      gameNode("span", "minigame-key", "SPACE / ↑ / CLICK · JUMP"),
      gameNode("span", "minigame-key", "R · RESTART"),
    );
    this.syncLevelControl();
    this.restart();
  }

  private get level(): (typeof PRISM_LEVELS)[number] {
    return PRISM_LEVELS[this.selectedLevel]!;
  }

  private syncLevelControl(): void {
    this.levelSelect.replaceChildren();
    PRISM_LEVELS.forEach((level, index) => {
      const option = gameNode(
        "option",
        "",
        `${String(index + 1).padStart(2, "0")} · ${level.name}${index >= this.unlockedLevel ? " · LOCKED" : ""}`,
      );
      option.value = String(index);
      option.disabled = index >= this.unlockedLevel;
      this.levelSelect.append(option);
    });
    this.selectedLevel = Math.min(this.selectedLevel, this.unlockedLevel - 1);
    this.levelSelect.value = String(this.selectedLevel);
    this.levelSelect.disabled = this.selectedMode !== "campaign";
  }

  protected override onActionButton(): void {
    if (
      this.levelCleared &&
      this.selectedMode === "campaign" &&
      this.selectedLevel < PRISM_LEVELS.length - 1
    ) {
      this.selectedLevel += 1;
      this.syncLevelControl();
      this.restart();
      return;
    }
    this.restart();
  }

  protected override onGameKeyDown(key: string, event: KeyboardEvent): boolean {
    if (key === "r") {
      this.restart();
      return true;
    }
    if (key === " " || key === "arrowup" || key === "w") {
      if (!event.repeat) this.jump();
      return true;
    }
    return false;
  }

  protected override onGamePointerDown(): void {
    this.jump();
  }

  protected override restart(): void {
    this.distance = 0;
    this.speed = this.level.speed;
    this.jumpHeight = 0;
    this.jumpVelocity = 0;
    this.coins = 0;
    this.dead = false;
    this.levelCleared = false;
    this.timeRemaining = 45;
    this.patternIndex = 0;
    this.nextPattern = this.level.gap;
    this.obstacles.length = 0;
    this.setAction(this.selectedMode === "campaign" ? "RESTART LEVEL" : "RESTART RUN");
    this.status.textContent = this.modeInstructions();
    this.spawnAhead();
  }

  private modeInstructions(): string {
    if (this.selectedMode === "campaign") {
      return `Level ${this.selectedLevel + 1}: ${this.level.name}. Reach ${this.level.distance} m to unlock the next circuit.`;
    }
    if (this.selectedMode === "time-trial") {
      return "Prism Rush: collect 10 prisms before the 45-second clock runs out.";
    }
    return "Endless mode: survive, chain clean landings, and collect prisms for a distance record.";
  }

  private jump(): void {
    if (!this.active || this.dead || this.jumpHeight > 0) return;
    this.jumpVelocity = 590;
  }

  protected override update(dt: number): void {
    if (this.dead) return;
    this.distance += this.speed * dt;
    this.speed = Math.min(this.level.speed + 175, this.level.speed + this.distance * 0.018);
    if (this.selectedMode === "time-trial") {
      this.timeRemaining = Math.max(0, this.timeRemaining - dt);
    }
    this.jumpHeight += this.jumpVelocity * dt;
    this.jumpVelocity -= 1500 * dt;
    if (this.jumpHeight <= 0) {
      this.jumpHeight = 0;
      this.jumpVelocity = 0;
    }
    this.spawnAhead();

    for (const obstacle of this.obstacles) {
      const screenX = this.playerX + obstacle.position - this.distance;
      if (obstacle.kind === "orb") {
        if (
          !obstacle.collected &&
          Math.abs(screenX - this.playerX) < 27 &&
          this.jumpHeight > 38 &&
          this.jumpHeight < 195
        ) {
          obstacle.collected = true;
          this.coins += 1;
          if (this.selectedMode === "time-trial" && this.coins >= 10) {
            this.finishRun(true);
            return;
          }
        }
        continue;
      }
      if (
        screenX > this.playerX - 20 &&
        screenX < this.playerX + 30 &&
        this.jumpHeight < (obstacle.kind === "block" ? 56 : 42)
      ) {
        this.finishRun(false);
        return;
      }
    }
    if (this.selectedMode === "campaign" && this.distance >= this.level.distance * 10) {
      this.finishRun(true);
      return;
    }
    if (this.selectedMode === "time-trial" && this.timeRemaining <= 0) {
      this.finishRun(false);
      return;
    }
    this.scoreLine.textContent =
      `DISTANCE ${Math.floor(this.distance / 10)} M  ·  PRISMS ${this.coins}  ·  ` +
      `${this.selectedMode === "campaign" ? `LEVEL ${this.selectedLevel + 1}/${PRISM_LEVELS.length}` : this.selectedMode === "time-trial" ? `${this.timeRemaining.toFixed(1)} SEC` : `BEST ${this.best} M`}  ·  SPEED ${Math.floor(this.speed / 3.6)} KM/H`;
  }

  private spawnAhead(): void {
    while (this.nextPattern < this.distance + this.width + 500) {
      const pattern = this.patternIndex;
      const kind =
        pattern % 5 === 3 || (this.selectedLevel > 1 && pattern % 7 === 5) ? "block" : "spike";
      this.obstacles.push({ position: this.nextPattern, kind, collected: false });
      if (pattern % 3 !== 1) {
        this.obstacles.push({
          position: this.nextPattern + 95,
          kind: "orb",
          collected: false,
        });
      }
      this.patternIndex += 1;
      this.nextPattern += this.level.gap + (pattern % 3) * 45;
    }
    while (this.obstacles[0] && this.obstacles[0].position < this.distance - 100) {
      this.obstacles.shift();
    }
  }

  private finishRun(success: boolean): void {
    if (this.dead) return;
    this.dead = true;
    this.levelCleared = success && this.selectedMode === "campaign";
    this.best = Math.max(this.best, Math.floor(this.distance / 10));
    saveBest(this.saveKey, this.best);
    if (success && this.selectedMode === "campaign") {
      this.unlockedLevel = Math.min(
        PRISM_LEVELS.length,
        Math.max(this.unlockedLevel, this.selectedLevel + 2),
      );
      saveBest(this.unlockKey, this.unlockedLevel);
      this.syncLevelControl();
      const next = this.selectedLevel + 1;
      this.status.textContent =
        next < PRISM_LEVELS.length
          ? `${this.level.name} cleared · ${Math.floor(this.distance / 10)} m · ${this.coins} prisms. ${PRISM_LEVELS[next]!.name} unlocked.`
          : `Prism Core mastered! Best distance ${this.best} m with ${this.coins} prisms.`;
      this.setAction(
        next < PRISM_LEVELS.length ? `NEXT: ${PRISM_LEVELS[next]!.name}` : "PLAY AGAIN",
      );
    } else if (success) {
      this.status.textContent = `Prism Rush cleared! ${this.coins} prisms in ${Math.ceil(45 - this.timeRemaining)} sec.`;
      this.setAction("RUSH AGAIN");
    } else {
      const reason =
        this.selectedMode === "time-trial" && this.timeRemaining <= 0 ? "Clock expired" : "Crashed";
      this.status.textContent = `${reason} at ${Math.floor(this.distance / 10)} m · collected ${this.coins} prisms.`;
      this.setAction("RUN AGAIN");
    }
  }

  private get banner(): string {
    if (!this.dead) return "";
    if (this.levelCleared) return "CIRCUIT CLEARED";
    return this.selectedMode === "time-trial" && this.coins >= 10
      ? "PRISM RUSH CLEARED"
      : "RUN OVER";
  }

  protected override render(stage: PrismStage): void {
    stage.update({
      distance: this.distance,
      jumpHeight: this.jumpHeight,
      playerX: this.playerX,
      groundY: this.groundY,
      dead: this.dead,
      banner: this.banner,
      sky: this.level.sky[1],
      ground: this.level.ground,
      glow: this.level.glow,
      obstacles: this.obstacles,
    });
  }

  protected override draw(): void {
    const { ctx, canvas } = this;
    const level = this.level;
    const sky = ctx.createLinearGradient(0, 0, 0, canvas.height);
    sky.addColorStop(0, level.sky[0]);
    sky.addColorStop(0.7, level.sky[1]);
    sky.addColorStop(1, level.ground);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    for (let index = 0; index < 38; index += 1) {
      const x = (index * 173 - this.distance * (0.08 + (index % 3) * 0.035)) % canvas.width;
      const y = 28 + ((index * 83) % 235);
      ctx.fillStyle = `rgba(185, 218, 255, ${0.22 + (index % 4) * 0.12})`;
      ctx.fillRect((x + canvas.width) % canvas.width, y, 2, 2);
    }

    ctx.fillStyle = level.ground;
    ctx.beginPath();
    ctx.moveTo(0, 250);
    for (let x = 0; x <= canvas.width; x += 40) {
      const y = 250 + Math.sin((x + this.distance * 0.08) * 0.018) * 24;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(canvas.width, canvas.height);
    ctx.lineTo(0, canvas.height);
    ctx.fill();

    ctx.fillStyle = level.ground;
    ctx.fillRect(0, this.groundY, canvas.width, canvas.height - this.groundY);
    ctx.strokeStyle = level.glow;
    ctx.shadowColor = level.glow;
    ctx.shadowBlur = 14;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, this.groundY);
    ctx.lineTo(canvas.width, this.groundY);
    ctx.stroke();
    ctx.shadowBlur = 0;
    for (let index = 0; index < 28; index += 1) {
      const x = (index * 52 - ((this.distance * 0.7) % 52) + canvas.width) % canvas.width;
      ctx.fillStyle = `${level.glow}33`;
      ctx.fillRect(x, this.groundY + 27, 24, 2);
    }

    for (const obstacle of this.obstacles) {
      const x = this.playerX + obstacle.position - this.distance;
      if (x < -65 || x > canvas.width + 65) continue;
      if (obstacle.kind === "orb") {
        if (obstacle.collected) continue;
        const pulse = 8 + Math.sin(this.distance * 0.025 + x) * 2;
        ctx.fillStyle = "#ffe68a";
        ctx.shadowColor = "#ffd850";
        ctx.shadowBlur = 18;
        ctx.beginPath();
        ctx.arc(x, this.groundY - 112, pulse, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
      } else if (obstacle.kind === "block") {
        ctx.fillStyle = "#fa546f";
        ctx.shadowColor = "#f646a8";
        ctx.shadowBlur = 18;
        ctx.fillRect(x, this.groundY - 52, 48, 52);
        ctx.fillStyle = "#ffb3cb";
        ctx.fillRect(x + 7, this.groundY - 44, 34, 5);
        ctx.shadowBlur = 0;
      } else {
        ctx.fillStyle = "#ff527e";
        ctx.shadowColor = "#ff3b8f";
        ctx.shadowBlur = 17;
        ctx.beginPath();
        ctx.moveTo(x, this.groundY);
        ctx.lineTo(x + 23, this.groundY - 43);
        ctx.lineTo(x + 46, this.groundY);
        ctx.closePath();
        ctx.fill();
        ctx.shadowBlur = 0;
      }
    }

    const playerY = this.groundY - this.jumpHeight;
    ctx.save();
    ctx.translate(this.playerX, playerY - 30);
    ctx.rotate(this.dead ? 0.8 : this.distance * 0.004);
    ctx.fillStyle = "#63f5e1";
    ctx.shadowColor = "#4fffee";
    ctx.shadowBlur = 24;
    ctx.fillRect(-18, -18, 36, 36);
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#e9fffb";
    ctx.fillRect(-7, -7, 14, 14);
    ctx.restore();

    if (this.dead) {
      ctx.fillStyle = "rgba(8, 8, 24, 0.55)";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "#fff0f8";
      ctx.font = "900 38px system-ui";
      ctx.textAlign = "center";
      ctx.fillText(this.banner, canvas.width / 2, 190);
    }
  }
}

type SlopeObject = {
  distance: number;
  lane: number;
  kind: "barrier" | "crystal" | "mine";
  collected: boolean;
};

export type SlopeUpgradeId = "grip" | "magnet" | "aegis" | "flux";

export const SLOPE_UPGRADES: {
  id: SlopeUpgradeId;
  name: string;
  detail: string;
  baseCost: number;
}[] = [
  { id: "grip", name: "Vector Grip", detail: "Steers faster through sharp curves.", baseCost: 8 },
  { id: "magnet", name: "Prism Magnet", detail: "Pulls crystals from farther away.", baseCost: 10 },
  { id: "aegis", name: "Aegis Shell", detail: "Absorbs one crash per run.", baseCost: 14 },
  { id: "flux", name: "Flux Capacitor", detail: "Longer, stronger Shift boosts.", baseCost: 12 },
];

export function getSlopeUpgradeCost(id: SlopeUpgradeId, level: number): number {
  const upgrade = SLOPE_UPGRADES.find((item) => item.id === id);
  if (!upgrade || level < 0 || !Number.isInteger(level)) {
    throw new Error("Slope upgrade cost requires a known upgrade and a non-negative level.");
  }
  return upgrade.baseCost * (level + 1);
}

export function createDescentPattern(index: number): Omit<SlopeObject, "distance" | "collected">[] {
  if (!Number.isInteger(index) || index < 0) {
    throw new Error("Descent pattern index must be a non-negative integer.");
  }
  const lanes = [-110, 0, 110] as const;
  const barrierLane = lanes[index % lanes.length]!;
  const safeLane = lanes[(index + 1) % lanes.length]!;
  return [
    { lane: barrierLane, kind: index % 6 === 5 ? "mine" : "barrier" },
    { lane: safeLane, kind: "crystal" },
  ];
}

type SlopeProgress = {
  crystals: number;
  upgrades: Record<SlopeUpgradeId, number>;
};

const SLOPE_PROGRESS_KEY = "starfall-arcade-neon-descent-progress";
const SLOPE_MAX_UPGRADE = 3;

function loadSlopeProgress(): SlopeProgress {
  const empty: SlopeProgress = {
    crystals: 0,
    upgrades: { grip: 0, magnet: 0, aegis: 0, flux: 0 },
  };
  try {
    const saved = window.localStorage.getItem(SLOPE_PROGRESS_KEY);
    if (!saved) return empty;
    const parsed: unknown = JSON.parse(saved);
    if (!parsed || typeof parsed !== "object") return empty;
    const value = parsed as Partial<SlopeProgress>;
    const upgrades = value.upgrades;
    return {
      crystals:
        typeof value.crystals === "number" && Number.isFinite(value.crystals)
          ? Math.max(0, Math.floor(value.crystals))
          : 0,
      upgrades: {
        grip: normalizedUpgradeLevel(upgrades?.grip),
        magnet: normalizedUpgradeLevel(upgrades?.magnet),
        aegis: normalizedUpgradeLevel(upgrades?.aegis),
        flux: normalizedUpgradeLevel(upgrades?.flux),
      },
    };
  } catch {
    return empty;
  }
}

function normalizedUpgradeLevel(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.min(SLOPE_MAX_UPGRADE, Math.floor(value)))
    : 0;
}

function saveSlopeProgress(progress: SlopeProgress): void {
  try {
    window.localStorage.setItem(SLOPE_PROGRESS_KEY, JSON.stringify(progress));
  } catch {
    // The run remains playable if progression storage is unavailable.
  }
}

class NeonDescentGame extends CanvasArcadeGame<DescentStage> {
  private readonly saveKey = "starfall-arcade-neon-descent-best";
  private readonly upgradeButtons: { id: SlopeUpgradeId; button: HTMLButtonElement }[] = [];
  private readonly bankLabel: HTMLElement;
  private best = storedBest(this.saveKey);
  private bankedCrystals: number;
  private upgrades: SlopeProgress["upgrades"];
  private distance = 0;
  private lateral = 0;
  private lateralSpeed = 0;
  private speed = 320;
  private crystals = 0;
  private shieldCharges = 0;
  private boostCharge = 100;
  private ended = false;
  private rewardsBanked = false;
  private patternIndex = 0;
  private nextObject = 260;
  private desiredPointerX: number | null = null;
  private readonly objects: SlopeObject[] = [];

  constructor(onBack: () => void) {
    super({
      mode: "slope",
      title: "Neon Descent",
      subtitle: "ENDLESS DOWNHILL · STAY ON THE RIBBON",
      instructions: "A / D or ← / → to steer. Move the ball between barriers and collect crystals.",
      width: 960,
      height: 520,
      onBack,
      createStage: (canvas) => new DescentStage(canvas, 960, 520),
    });
    const progress = loadSlopeProgress();
    this.bankedCrystals = progress.crystals;
    this.upgrades = progress.upgrades;
    this.controls.append(
      gameNode("span", "minigame-key", "A / ← · LEFT"),
      gameNode("span", "minigame-key", "D / → · RIGHT"),
      gameNode("span", "minigame-key", "MOUSE / TOUCH · STEER"),
      gameNode("span", "minigame-key", "SHIFT · FLUX BURST"),
    );
    this.bankLabel = gameNode("strong", "slope-bank", "");
    this.controls.append(this.bankLabel);
    for (const upgrade of SLOPE_UPGRADES) {
      const button = gameNode("button", "slope-upgrade-button");
      button.type = "button";
      button.title = upgrade.detail;
      button.setAttribute("aria-label", `${upgrade.name}: ${upgrade.detail}`);
      button.addEventListener("click", () => this.buyUpgrade(upgrade.id));
      this.upgradeButtons.push({ id: upgrade.id, button });
      this.controls.append(button);
    }
    this.controls.classList.add("slope-controls");
    this.restart();
    this.renderSlopeHud();
  }

  protected override onGameKeyDown(key: string, event: KeyboardEvent): boolean {
    if (key === "r") {
      this.restart();
      return true;
    }
    if (key === "arrowleft" || key === "arrowright" || key === "a" || key === "d") {
      if (!event.repeat) this.keys.add(key);
      this.desiredPointerX = null;
      return true;
    }
    return false;
  }

  protected override onGamePointerDown(event: PointerEvent): void {
    this.setPointerSteering(event);
    this.canvas.setPointerCapture(event.pointerId);
  }

  protected override onGamePointerMove(event: PointerEvent): void {
    if (event.buttons > 0) this.setPointerSteering(event);
  }

  protected override onGamePointerUp(): void {
    this.desiredPointerX = null;
  }

  protected override restart(): void {
    if (this.distance > 0 && !this.ended) this.bankRunCrystals();
    this.distance = 0;
    this.lateral = 0;
    this.lateralSpeed = 0;
    this.speed = 320;
    this.crystals = 0;
    this.shieldCharges = this.upgrades.aegis;
    this.boostCharge = 100;
    this.ended = false;
    this.rewardsBanked = false;
    this.patternIndex = 0;
    this.nextObject = 260;
    this.objects.length = 0;
    this.desiredPointerX = null;
    this.status.textContent =
      "Stay in the open lane: the first barrier is avoidable. Bank crystals after a run and buy permanent upgrades.";
    this.setAction("RESTART RUN");
    this.spawnAhead();
    this.renderSlopeHud();
  }

  private setPointerSteering(event: PointerEvent): void {
    const { x } = this.pointerPosition(event);
    this.desiredPointerX = Math.max(-1, Math.min(1, (x / this.width - 0.5) * 2));
  }

  protected override update(dt: number): void {
    if (this.ended) return;
    const steer =
      Number(this.keys.has("d") || this.keys.has("arrowright")) -
      Number(this.keys.has("a") || this.keys.has("arrowleft"));
    const boostHeld = this.keys.has("shift");
    const boostMultiplier = boostHeld && this.boostCharge > 0 ? 1.35 + this.upgrades.flux * 0.1 : 1;
    if (boostMultiplier > 1) {
      this.boostCharge = Math.max(0, this.boostCharge - dt * (33 - this.upgrades.flux * 5));
    } else {
      this.boostCharge = Math.min(100, this.boostCharge + dt * (14 + this.upgrades.flux * 6));
    }
    if (this.desiredPointerX !== null) {
      this.lateralSpeed += (this.desiredPointerX * 145 - this.lateralSpeed) * dt * 4;
    } else {
      this.lateralSpeed += steer * (360 + this.upgrades.grip * 100) * dt;
      this.lateralSpeed *= Math.max(0, 1 - dt * 2.8);
    }
    this.lateralSpeed = Math.max(-540, Math.min(540, this.lateralSpeed));
    this.lateral += this.lateralSpeed * dt;
    this.distance += this.speed * boostMultiplier * dt;
    this.speed = Math.min(690, 320 + this.distance * 0.035);
    this.spawnAhead();

    const halfTrack = 170;
    if (Math.abs(this.lateral) > halfTrack) {
      if (this.shieldCharges > 0) {
        this.shieldCharges -= 1;
        this.lateral = Math.sign(this.lateral) * 132;
        this.lateralSpeed = 0;
        this.status.textContent = "Aegis Shell absorbed the fall. Keep your line!";
      } else {
        this.finishRun("The ball slipped off the track.");
        return;
      }
    }
    for (const object of this.objects) {
      const relativeDistance = object.distance - this.distance;
      if (relativeDistance < -20 || relativeDistance > 45) continue;
      if (
        object.kind === "crystal" &&
        !object.collected &&
        Math.abs(object.lane - this.lateral) < 38 + this.upgrades.magnet * 16
      ) {
        object.collected = true;
        this.crystals += 1;
      } else if (object.kind !== "crystal" && Math.abs(object.lane - this.lateral) < 52) {
        if (this.shieldCharges > 0) {
          this.shieldCharges -= 1;
          object.collected = true;
          this.lateral = object.lane < 0 ? 70 : -70;
          this.lateralSpeed = 0;
          this.status.textContent = "Aegis Shell shattered on impact. The next hit ends the run.";
        } else {
          this.finishRun(
            object.kind === "mine" ? "Mine impact." : "Barrier hit. Find a cleaner line.",
          );
          return;
        }
      }
    }
    this.scoreLine.textContent =
      `DISTANCE ${Math.floor(this.distance)} M  ·  CRYSTALS ${this.crystals}  ·  ` +
      `BANK ${this.bankedCrystals}  ·  SHIELD ${this.shieldCharges}  ·  BOOST ${Math.floor(this.boostCharge)}%  ·  BEST ${this.best} M`;
  }

  private spawnAhead(): void {
    while (this.nextObject < this.distance + 1800) {
      const pattern = createDescentPattern(this.patternIndex);
      pattern.forEach((object, index) => {
        this.objects.push({
          ...object,
          distance: this.nextObject + (index === 0 ? 0 : 85),
          collected: false,
        });
      });
      this.patternIndex += 1;
      this.nextObject += 260;
    }
    while (this.objects[0] && this.objects[0].distance < this.distance - 100) {
      this.objects.shift();
    }
  }

  private finishRun(message: string): void {
    this.ended = true;
    this.best = Math.max(this.best, Math.floor(this.distance));
    saveBest(this.saveKey, this.best);
    this.bankRunCrystals();
    this.status.textContent = `${message} ${Math.floor(this.distance)} m · ${this.crystals} crystals banked. Upgrade your rig and drop back in.`;
    this.setAction("RACE AGAIN");
    this.renderSlopeHud();
  }

  private bankRunCrystals(): void {
    if (this.rewardsBanked || this.crystals === 0) return;
    this.rewardsBanked = true;
    this.bankedCrystals += this.crystals;
    saveSlopeProgress({ crystals: this.bankedCrystals, upgrades: this.upgrades });
    this.renderSlopeHud();
  }

  private buyUpgrade(id: SlopeUpgradeId): void {
    const level = this.upgrades[id];
    if (level >= SLOPE_MAX_UPGRADE) return;
    const cost = getSlopeUpgradeCost(id, level);
    if (this.bankedCrystals < cost) {
      this.status.textContent = `${SLOPE_UPGRADES.find((upgrade) => upgrade.id === id)!.name} needs ${cost} banked crystals.`;
      return;
    }
    this.bankedCrystals -= cost;
    this.upgrades[id] += 1;
    saveSlopeProgress({ crystals: this.bankedCrystals, upgrades: this.upgrades });
    this.status.textContent = `${SLOPE_UPGRADES.find((upgrade) => upgrade.id === id)!.name} upgraded to level ${this.upgrades[id]}.`;
    this.renderSlopeHud();
  }

  private renderSlopeHud(): void {
    this.bankLabel.textContent = `BANKED CRYSTALS · ${this.bankedCrystals}`;
    for (const { id, button } of this.upgradeButtons) {
      const upgrade = SLOPE_UPGRADES.find((item) => item.id === id)!;
      const level = this.upgrades[id];
      const cost = getSlopeUpgradeCost(id, level);
      button.textContent =
        level >= SLOPE_MAX_UPGRADE
          ? `${upgrade.name} · MAX ${level}/${SLOPE_MAX_UPGRADE}`
          : `${upgrade.name} · ${level}/${SLOPE_MAX_UPGRADE} · ${cost} ◈`;
      button.disabled = level >= SLOPE_MAX_UPGRADE || this.bankedCrystals < cost;
    }
  }

  protected override render(stage: DescentStage): void {
    stage.update({
      distance: this.distance,
      lateral: this.lateral,
      ended: this.ended,
      shield: this.shieldCharges > 0,
      magnet: this.upgrades.magnet,
      objects: this.objects,
    });
  }

  protected override draw(): void {
    const { ctx, canvas } = this;
    const width = canvas.width;
    const height = canvas.height;
    const horizon = 135;
    const biome = Math.floor(this.distance / 4200) % 3;
    const sky = ctx.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, ["#09142c", "#102a23", "#321c3a"][biome]!);
    sky.addColorStop(1, ["#28617a", "#63824b", "#805079"][biome]!);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = ["#182c46", "#263d32", "#39284b"][biome]!;
    ctx.beginPath();
    ctx.moveTo(0, 165);
    for (let x = 0; x <= width; x += 35) {
      ctx.lineTo(x, 160 + Math.sin(x * 0.018 + this.distance * 0.001) * 38);
    }
    ctx.lineTo(width, height);
    ctx.lineTo(0, height);
    ctx.fill();

    const centerAt = (depth: number): number =>
      Math.sin((this.distance + depth) * 0.0018) * 92 +
      Math.sin((this.distance + depth) * 0.0007) * 54;
    const screenY = (depth: number): number =>
      horizon + (height - horizon - 38) * (120 / (depth + 120));
    const scaleAt = (depth: number): number => 360 / (depth + 120);
    for (let depth = 1120; depth > 0; depth -= 38) {
      const nextDepth = Math.max(0, depth - 38);
      const scaleFar = scaleAt(depth);
      const scaleNear = scaleAt(nextDepth);
      const centerFar = width / 2 + (centerAt(depth) - centerAt(0) - this.lateral) * scaleFar;
      const centerNear = width / 2 + (centerAt(nextDepth) - centerAt(0) - this.lateral) * scaleNear;
      const farHalf = 175 * scaleFar;
      const nearHalf = 175 * scaleNear;
      const stripe = Math.floor((this.distance + depth) / 75) % 2 === 0;
      ctx.fillStyle = stripe ? "#293643" : "#222f3e";
      ctx.beginPath();
      ctx.moveTo(centerFar - farHalf, screenY(depth));
      ctx.lineTo(centerFar + farHalf, screenY(depth));
      ctx.lineTo(centerNear + nearHalf, screenY(nextDepth));
      ctx.lineTo(centerNear - nearHalf, screenY(nextDepth));
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = ["#59e8ef", "#a6ef80", "#f0a2ff"][biome]!;
      ctx.globalAlpha = 0.38 + scaleNear * 0.08;
      ctx.lineWidth = Math.max(1, scaleNear * 2);
      ctx.beginPath();
      ctx.moveTo(centerFar - farHalf, screenY(depth));
      ctx.lineTo(centerNear - nearHalf, screenY(nextDepth));
      ctx.moveTo(centerFar + farHalf, screenY(depth));
      ctx.lineTo(centerNear + nearHalf, screenY(nextDepth));
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    for (const object of this.objects) {
      const depth = object.distance - this.distance;
      if (depth < 0 || depth > 1120 || (object.kind === "crystal" && object.collected)) continue;
      const scale = scaleAt(depth);
      const x = width / 2 + (centerAt(depth) - centerAt(0) + object.lane - this.lateral) * scale;
      const y = screenY(depth);
      if (object.kind === "crystal") {
        ctx.save();
        ctx.translate(x, y - 28 * scale);
        ctx.rotate(this.distance * 0.005);
        ctx.fillStyle = "#81ffe1";
        ctx.shadowColor = "#4affd4";
        ctx.shadowBlur = 15 * scale;
        ctx.beginPath();
        ctx.moveTo(0, -16 * scale);
        ctx.lineTo(12 * scale, 0);
        ctx.lineTo(0, 16 * scale);
        ctx.lineTo(-12 * scale, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      } else {
        const size = 40 * scale;
        if (object.kind === "mine") {
          ctx.fillStyle = "#ff8c43";
          ctx.shadowColor = "#ff512f";
          ctx.shadowBlur = 12 * scale;
          ctx.beginPath();
          ctx.arc(x, y - size * 0.55, size * 0.4, 0, Math.PI * 2);
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.strokeStyle = "#ffe3a3";
          ctx.lineWidth = Math.max(1, 2 * scale);
          for (let spoke = 0; spoke < 8; spoke += 1) {
            const angle = (spoke * Math.PI) / 4;
            ctx.beginPath();
            ctx.moveTo(
              x + Math.cos(angle) * size * 0.4,
              y - size * 0.55 + Math.sin(angle) * size * 0.4,
            );
            ctx.lineTo(
              x + Math.cos(angle) * size * 0.68,
              y - size * 0.55 + Math.sin(angle) * size * 0.68,
            );
            ctx.stroke();
          }
        } else {
          ctx.fillStyle = "#e9516b";
          ctx.fillRect(x - size / 2, y - size, size, size);
          ctx.fillStyle = "#ff9aa7";
          ctx.fillRect(x - size / 2, y - size, size, Math.max(2, 4 * scale));
        }
      }
    }

    const ballX = width / 2;
    const ballY = height - 90;
    const ballSize = 34 + Math.min(8, this.speed / 80);
    const ball = ctx.createRadialGradient(
      ballX - ballSize * 0.3,
      ballY - ballSize * 0.35,
      3,
      ballX,
      ballY,
      ballSize,
    );
    ball.addColorStop(0, "#e5fff9");
    ball.addColorStop(0.26, "#65f5d6");
    ball.addColorStop(1, "#087a84");
    ctx.fillStyle = ball;
    ctx.shadowColor = "#46f4dd";
    ctx.shadowBlur = 18;
    ctx.beginPath();
    ctx.arc(ballX, ballY, ballSize, 0, Math.PI * 2);
    ctx.fill();
    if (this.upgrades.magnet > 0) {
      ctx.strokeStyle = "rgba(110, 255, 224, 0.4)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(ballX, ballY, ballSize + 8 + this.upgrades.magnet * 3, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (this.shieldCharges > 0) {
      ctx.strokeStyle = "rgba(148, 183, 255, 0.8)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(ballX, ballY, ballSize + 5, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
    if (this.ended) {
      ctx.fillStyle = "rgba(5, 10, 22, 0.52)";
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = "#ecfcff";
      ctx.textAlign = "center";
      ctx.font = "900 38px system-ui";
      ctx.fillText("DESCENT OVER", width / 2, 220);
    }
  }
}

type DefenseTowerKind = "pulse" | "frost" | "cannon" | "tesla" | "beacon";

type DefenseTower = {
  col: number;
  row: number;
  kind: DefenseTowerKind;
  cooldown: number;
  level: number;
};

type DefenseEnemy = {
  progress: number;
  health: number;
  maxHealth: number;
  speed: number;
  reward: number;
  armor: number;
  slow: number;
  kind: "drone" | "skitter" | "brute" | "wraith" | "boss";
  boss: boolean;
};

export type DefenseUnitKind = "drone" | "skitter" | "brute" | "wraith" | "boss";

export function getDefenseWaveSize(wave: number): number {
  if (!Number.isInteger(wave) || wave < 1) {
    throw new Error("Defense wave must be a positive integer.");
  }
  return 10 + Math.min(20, wave * 2);
}

export function getDefenseUnitKind(
  wave: number,
  spawnIndex: number,
  isFinalBoss = false,
): DefenseUnitKind {
  if (!Number.isInteger(wave) || wave < 1 || !Number.isInteger(spawnIndex) || spawnIndex < 0) {
    throw new Error("Defense units require a positive wave and non-negative spawn index.");
  }
  if (isFinalBoss) return "boss";
  if (wave >= 4 && spawnIndex % 7 === 5) return "wraith";
  if (wave >= 3 && spawnIndex % 6 === 3) return "brute";
  if (spawnIndex % 3 === 1) return "skitter";
  return "drone";
}

type DefenseShot = {
  x: number;
  y: number;
  target: DefenseEnemy;
  speed: number;
  damage: number;
  kind: DefenseTowerKind;
  level: number;
};

type TowerCard = {
  kind: DefenseTowerKind;
  name: string;
  description: string;
  upgradeEffect: string;
  cost: number;
  range: number;
  damage: number;
  cooldown: number;
  color: string;
};

export const DEFENSE_TOWERS: TowerCard[] = [
  {
    kind: "pulse",
    name: "Pulse",
    description: "Reliable long-range energy fire.",
    upgradeEffect: "more damage, range, and fire rate",
    cost: 55,
    range: 145,
    damage: 22,
    cooldown: 0.65,
    color: "#59e8ff",
  },
  {
    kind: "frost",
    name: "Frost",
    description: "Slows clustered aliens with cryo bursts.",
    upgradeEffect: "longer, wider cryo slow",
    cost: 75,
    range: 128,
    damage: 8,
    cooldown: 1,
    color: "#8da9ff",
  },
  {
    kind: "cannon",
    name: "Cannon",
    description: "Lobs heavy shells that explode on impact.",
    upgradeEffect: "larger, more damaging explosions",
    cost: 105,
    range: 118,
    damage: 58,
    cooldown: 1.65,
    color: "#ffb75c",
  },
  {
    kind: "tesla",
    name: "Tesla",
    description: "Chains lightning through nearby alien packs.",
    upgradeEffect: "more chain targets and arc reach",
    cost: 130,
    range: 160,
    damage: 17,
    cooldown: 0.72,
    color: "#d18cff",
  },
  {
    kind: "beacon",
    name: "Beacon",
    description: "Boosts nearby towers' attack speed and range.",
    upgradeEffect: "wider aura and stronger tower buffs",
    cost: 145,
    range: 138,
    damage: 0,
    cooldown: 0,
    color: "#72f0bc",
  },
];

export function getDefenseUpgradeCost(level: number): number {
  if (!Number.isInteger(level) || level < 1 || level >= 5) {
    throw new Error("Defense upgrade cost requires a tower level from one through four.");
  }
  return level * 45;
}

const DEFENSE_PATH = [
  [0, 2],
  [4, 2],
  [4, 6],
  [8, 6],
  [8, 1],
  [11, 1],
] as const;
const GRID_COLUMNS = 12;
const GRID_ROWS = 8;
const GRID_CELL = 58;
const GRID_LEFT = 42;
const GRID_TOP = 65;

function isDefensePathTile(col: number, row: number): boolean {
  for (let index = 1; index < DEFENSE_PATH.length; index += 1) {
    const [x1, y1] = DEFENSE_PATH[index - 1]!;
    const [x2, y2] = DEFENSE_PATH[index]!;
    if (x1 === x2 && col === x1 && row >= Math.min(y1, y2) && row <= Math.max(y1, y2)) return true;
    if (y1 === y2 && row === y1 && col >= Math.min(x1, x2) && col <= Math.max(x1, x2)) return true;
  }
  return false;
}

function defenseGridPoint(col: number, row: number): { x: number; y: number } {
  return {
    x: GRID_LEFT + col * GRID_CELL + GRID_CELL / 2,
    y: GRID_TOP + row * GRID_CELL + GRID_CELL / 2,
  };
}

class NexusDefenseGame extends CanvasArcadeGame<DefenseStage> {
  private readonly saveKey = "starfall-arcade-nexus-defense-best";
  private readonly waveButton: HTMLButtonElement;
  private readonly upgradeButton: HTMLButtonElement;
  private readonly goldLabel: HTMLElement;
  private readonly healthLabel: HTMLElement;
  private readonly waveLabel: HTMLElement;
  private bestWave = storedBest(this.saveKey);
  private gold = 180;
  private lives = 20;
  private wave = 0;
  private selectedKind: TowerCard["kind"] = "pulse";
  private selectedTower: DefenseTower | null = null;
  private spawning = false;
  private spawnRemaining = 0;
  private spawnTimer = 0;
  private waveSpawnCount = 0;
  private readonly towers: DefenseTower[] = [];
  private readonly enemies: DefenseEnemy[] = [];
  private readonly shots: DefenseShot[] = [];
  private readonly waypoints = DEFENSE_PATH.map(([col, row]) => defenseGridPoint(col, row));

  constructor(onBack: () => void) {
    super({
      mode: "defense",
      title: "Nexus Defense",
      subtitle: "TACTICAL TOWER DEFENSE · HOLD THE CORE",
      instructions:
        "Pick from five towers, place them on open ground, then launch endless waves. Select a tower to upgrade between waves.",
      width: 980,
      height: 580,
      onBack,
      createStage: (canvas) =>
        new DefenseStage(canvas, 980, 580, {
          columns: GRID_COLUMNS,
          rows: GRID_ROWS,
          cell: GRID_CELL,
          left: GRID_LEFT,
          top: GRID_TOP,
          path: DEFENSE_PATH.map(([col, row]) => defenseGridPoint(col, row)),
          isPath: isDefensePathTile,
        }),
    });
    this.goldLabel = gameNode("strong", "defense-resource", "");
    this.healthLabel = gameNode("strong", "defense-resource", "");
    this.waveLabel = gameNode("strong", "defense-resource", "");
    this.upgradeButton = gameNode("button", "upgrade-buy", "UPGRADE SELECTED");
    this.upgradeButton.type = "button";
    this.upgradeButton.addEventListener("click", () => this.upgradeSelected());
    this.waveButton = gameNode("button", "race-action-button", "LAUNCH WAVE 1");
    this.waveButton.type = "button";
    this.waveButton.addEventListener("click", () => this.startWave());
    this.controls.classList.add("defense-controls");
    this.controls.append(this.goldLabel, this.healthLabel, this.waveLabel);
    for (const [index, card] of DEFENSE_TOWERS.entries()) {
      const button = gameNode(
        "button",
        "defense-tower-button",
        `${index + 1} · ${card.name} · ${card.cost} C`,
      );
      button.type = "button";
      button.style.setProperty("--tower-color", card.color);
      button.setAttribute("aria-pressed", String(card.kind === this.selectedKind));
      button.title = card.description;
      button.setAttribute("aria-label", `${card.name}, ${card.cost} credits. ${card.description}`);
      button.addEventListener("click", () => {
        this.selectedKind = card.kind;
        this.selectedTower = null;
        this.renderDefenseHud();
      });
      this.controls.append(button);
    }
    this.controls.append(this.upgradeButton, this.waveButton);
    this.actionButton.hidden = true;
    this.restart();
  }

  protected override onGamePointerDown(event: PointerEvent): void {
    const { x, y } = this.pointerPosition(event);
    const col = Math.floor((x - GRID_LEFT) / GRID_CELL);
    const row = Math.floor((y - GRID_TOP) / GRID_CELL);
    if (col < 0 || row < 0 || col >= GRID_COLUMNS || row >= GRID_ROWS) return;
    const existing = this.towers.find((tower) => tower.col === col && tower.row === row);
    if (existing) {
      this.selectedTower = existing;
      this.renderDefenseHud();
      return;
    }
    if (isDefensePathTile(col, row)) {
      this.status.textContent = "Towers need stable ground. Choose an open tile beside the route.";
      return;
    }
    const card = DEFENSE_TOWERS.find((tower) => tower.kind === this.selectedKind)!;
    if (this.gold < card.cost) {
      this.status.textContent = `The ${card.name} tower costs ${card.cost} credits.`;
      return;
    }
    const tower: DefenseTower = { col, row, kind: card.kind, cooldown: 0, level: 1 };
    this.towers.push(tower);
    this.gold -= card.cost;
    this.selectedTower = tower;
    this.status.textContent = `${card.name} tower placed. Select it to upgrade between waves.`;
    this.renderDefenseHud();
  }

  protected override onGameKeyDown(key: string): boolean {
    if (key === "r") {
      this.restart();
      return true;
    }
    if (key === "1" || key === "2" || key === "3" || key === "4" || key === "5") {
      this.selectedKind = DEFENSE_TOWERS[Number(key) - 1]!.kind;
      this.selectedTower = null;
      this.renderDefenseHud();
      return true;
    }
    if (key === "u") {
      this.upgradeSelected();
      return true;
    }
    if (key === " ") {
      this.startWave();
      return true;
    }
    return false;
  }

  protected override restart(): void {
    this.gold = 180;
    this.lives = 20;
    this.wave = 0;
    this.spawning = false;
    this.spawnRemaining = 0;
    this.spawnTimer = 0;
    this.waveSpawnCount = 0;
    this.towers.length = 0;
    this.enemies.length = 0;
    this.shots.length = 0;
    this.selectedTower = null;
    this.status.textContent =
      "Five towers, five levels: place defenses on open tiles, launch the next endless wave, then upgrade when the route is clear.";
    this.setAction("RESTART", true);
    this.renderDefenseHud();
  }

  private startWave(): void {
    if (this.lives <= 0) {
      this.restart();
      return;
    }
    if (this.spawning || this.enemies.length > 0) return;
    this.wave += 1;
    this.bestWave = Math.max(this.bestWave, this.wave);
    saveBest(this.saveKey, this.bestWave);
    this.spawnRemaining = getDefenseWaveSize(this.wave);
    this.waveSpawnCount = 0;
    this.spawnTimer = 0;
    this.spawning = true;
    this.status.textContent =
      this.wave % 5 === 0
        ? `Endless wave ${this.wave}: ${this.spawnRemaining - 1} aliens and an armored core-breaker are incoming.`
        : `Endless wave ${this.wave} incoming · ${this.spawnRemaining} aliens in the assault.`;
    this.renderDefenseHud();
  }

  protected override update(dt: number): void {
    if (this.lives <= 0) return;
    if (this.spawning && this.spawnRemaining > 0) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        this.spawnEnemy();
        this.spawnRemaining -= 1;
        this.spawnTimer = Math.max(0.42, 0.72 - this.wave * 0.012);
      }
      if (this.spawnRemaining === 0) this.spawning = false;
    }

    for (const enemy of this.enemies) {
      const slowFactor = enemy.slow > 0 ? 0.48 : 1;
      const actualSlowFactor = enemy.kind === "wraith" && enemy.slow > 0 ? 0.78 : slowFactor;
      enemy.slow = Math.max(0, enemy.slow - dt);
      enemy.progress += enemy.speed * actualSlowFactor * dt;
      if (enemy.progress >= this.pathLength()) {
        enemy.health = 0;
        this.lives -= 1;
        if (this.lives <= 0) {
          this.lives = 0;
          this.status.textContent = `Core breached on wave ${this.wave}. Best defense: wave ${this.bestWave}.`;
        }
      }
    }
    for (const tower of this.towers) {
      tower.cooldown = Math.max(0, tower.cooldown - dt);
      if (tower.cooldown > 0) continue;
      const card = DEFENSE_TOWERS.find((item) => item.kind === tower.kind)!;
      if (tower.kind === "beacon") continue;
      const origin = defenseGridPoint(tower.col, tower.row);
      const beacons = this.towers
        .filter((other) => other.kind === "beacon")
        .filter((beacon) => {
          const center = defenseGridPoint(beacon.col, beacon.row);
          const beaconCard = DEFENSE_TOWERS.find((item) => item.kind === "beacon")!;
          return (
            Math.hypot(center.x - origin.x, center.y - origin.y) <=
            beaconCard.range + beacon.level * 14
          );
        });
      const rangeBonus = beacons.reduce((total, beacon) => total + 12 + (beacon.level - 1) * 5, 0);
      const fireBonus = beacons.reduce(
        (total, beacon) => total + 0.14 + (beacon.level - 1) * 0.04,
        0,
      );
      const target = this.enemies
        .filter((enemy) => enemy.health > 0)
        .filter(
          (enemy) =>
            this.distanceToEnemy(origin, enemy) <= card.range + tower.level * 10 + rangeBonus,
        )
        .sort((a, b) => b.progress - a.progress)[0];
      if (!target) continue;
      tower.cooldown = card.cooldown / (1 + (tower.level - 1) * 0.12) / (1 + fireBonus);
      this.shots.push({
        x: origin.x,
        y: origin.y,
        target,
        speed: 500,
        damage: card.damage * (1 + (tower.level - 1) * 0.55) * (1 + fireBonus * 0.6),
        kind: tower.kind,
        level: tower.level,
      });
    }
    for (const shot of this.shots) {
      if (shot.target.health <= 0) {
        shot.speed = 0;
        continue;
      }
      const target = this.enemyPosition(shot.target);
      const dx = target.x - shot.x;
      const dy = target.y - shot.y;
      const distance = Math.hypot(dx, dy);
      if (distance < shot.speed * dt + 10) {
        this.damageEnemy(shot.target, shot.damage);
        if (shot.kind === "frost") {
          const duration = 1.2 + (shot.level - 1) * 0.35;
          for (const enemy of this.enemies) {
            if (this.distanceToEnemy(target, enemy) > 36 + shot.level * 8) continue;
            enemy.slow = Math.max(enemy.slow, enemy.kind === "wraith" ? duration * 0.4 : duration);
          }
        }
        if (shot.kind === "cannon") {
          for (const enemy of this.enemies) {
            if (enemy === shot.target || enemy.health <= 0) continue;
            if (this.distanceToEnemy(target, enemy) < 58 + shot.level * 10) {
              this.damageEnemy(enemy, shot.damage * (0.55 + shot.level * 0.08));
            }
          }
        }
        if (shot.kind === "tesla") {
          const chainTargets = this.enemies
            .filter((enemy) => enemy !== shot.target && enemy.health > 0)
            .map((enemy) => ({ enemy, distance: this.distanceToEnemy(target, enemy) }))
            .filter(({ distance }) => distance < 72 + shot.level * 12)
            .sort((a, b) => a.distance - b.distance)
            .slice(0, 1 + Math.floor(shot.level / 2));
          for (const { enemy } of chainTargets) {
            this.damageEnemy(enemy, shot.damage * (0.7 + shot.level * 0.04));
          }
        }
        shot.speed = 0;
      } else {
        shot.x += (dx / distance) * shot.speed * dt;
        shot.y += (dy / distance) * shot.speed * dt;
      }
    }
    for (let index = this.enemies.length - 1; index >= 0; index -= 1) {
      if (this.enemies[index]!.health <= 0) this.enemies.splice(index, 1);
    }
    for (let index = this.shots.length - 1; index >= 0; index -= 1) {
      if (this.shots[index]!.speed === 0) this.shots.splice(index, 1);
    }
    this.renderDefenseHud();
  }

  private spawnEnemy(): void {
    const boss = this.wave % 5 === 0 && this.spawnRemaining === 1;
    const unitIndex = this.waveSpawnCount;
    this.waveSpawnCount += 1;
    const kind = getDefenseUnitKind(this.wave, unitIndex, boss);
    const healthScale =
      kind === "boss"
        ? 7.5
        : kind === "brute"
          ? 2.8
          : kind === "wraith"
            ? 1.25
            : kind === "skitter"
              ? 0.72
              : 1;
    const health = (38 + this.wave * 12) * healthScale;
    const baseSpeed =
      kind === "boss"
        ? 37
        : kind === "brute"
          ? 34
          : kind === "wraith"
            ? 72
            : kind === "skitter"
              ? 86
              : 56;
    this.enemies.push({
      progress: 0,
      health,
      maxHealth: health,
      speed: baseSpeed + Math.min(36, this.wave * 1.4),
      reward:
        (kind === "boss"
          ? 78
          : kind === "brute"
            ? 28
            : kind === "wraith"
              ? 22
              : kind === "skitter"
                ? 16
                : 13) + this.wave,
      armor: kind === "boss" ? 0.32 : kind === "brute" ? 0.18 : kind === "wraith" ? 0.08 : 0,
      slow: 0,
      kind,
      boss,
    });
  }

  private damageEnemy(enemy: DefenseEnemy, damage: number): void {
    if (enemy.health <= 0) return;
    enemy.health -= damage * (1 - enemy.armor);
    if (enemy.health <= 0) this.gold += enemy.reward;
  }

  private upgradeSelected(): void {
    if (!this.selectedTower || this.spawning || this.enemies.length > 0) {
      this.status.textContent = "Select a tower after the wave is clear to upgrade it.";
      return;
    }
    if (this.selectedTower.level >= 5) {
      this.status.textContent = "This tower has reached its level 5 cap.";
      return;
    }
    const cost = getDefenseUpgradeCost(this.selectedTower.level);
    if (this.gold < cost) {
      this.status.textContent = `Upgrading this tower costs ${cost} credits.`;
      return;
    }
    this.gold -= cost;
    this.selectedTower.level += 1;
    const card = DEFENSE_TOWERS.find((item) => item.kind === this.selectedTower!.kind)!;
    this.status.textContent = `${card.name} reached level ${this.selectedTower.level}: ${card.upgradeEffect}.`;
    this.renderDefenseHud();
  }

  private renderDefenseHud(): void {
    this.goldLabel.textContent = `CREDITS ${this.gold}`;
    this.healthLabel.textContent = `CORE ${this.lives} ♥`;
    this.waveLabel.textContent = `ENDLESS WAVE ${this.wave} · BEST ${this.bestWave}`;
    this.waveButton.textContent =
      this.lives <= 0
        ? "CORE BREACHED · RESTART"
        : this.spawning || this.enemies.length > 0
          ? `WAVE ${this.wave} IN PROGRESS`
          : `LAUNCH WAVE ${this.wave + 1}`;
    this.waveButton.disabled = this.spawning || this.enemies.length > 0;
    const selectedCard = this.selectedTower
      ? DEFENSE_TOWERS.find((item) => item.kind === this.selectedTower!.kind)!
      : null;
    const upgradeCost =
      this.selectedTower && this.selectedTower.level < 5
        ? getDefenseUpgradeCost(this.selectedTower.level)
        : null;
    this.upgradeButton.textContent = selectedCard
      ? upgradeCost === null
        ? `${selectedCard.name} · MAX LEVEL 5`
        : `${selectedCard.name} LVL ${this.selectedTower!.level} → ${this.selectedTower!.level + 1} · ${upgradeCost} C`
      : "SELECT A TOWER TO UPGRADE";
    this.upgradeButton.disabled =
      !this.selectedTower ||
      upgradeCost === null ||
      this.gold < upgradeCost ||
      this.spawning ||
      this.enemies.length > 0;
    const buttons = this.controls.querySelectorAll<HTMLButtonElement>(".defense-tower-button");
    buttons.forEach((button, index) => {
      button.setAttribute(
        "aria-pressed",
        String(DEFENSE_TOWERS[index]?.kind === this.selectedKind && !this.selectedTower),
      );
      button.disabled = this.lives <= 0;
    });
    this.scoreLine.textContent = selectedCard
      ? `${selectedCard.name.toUpperCase()} LVL ${this.selectedTower!.level} · ${selectedCard.upgradeEffect.toUpperCase()}`
      : `ENDLESS MODE · WAVE ${this.wave + 1} · ${this.towers.length} TOWERS DEPLOYED · KEYS 1–5 SELECT`;
  }

  private pathLength(): number {
    let length = 0;
    for (let index = 1; index < this.waypoints.length; index += 1) {
      const before = this.waypoints[index - 1]!;
      const after = this.waypoints[index]!;
      length += Math.hypot(after.x - before.x, after.y - before.y);
    }
    return length;
  }

  private enemyPosition(enemy: DefenseEnemy): { x: number; y: number } {
    let remaining = enemy.progress;
    for (let index = 1; index < this.waypoints.length; index += 1) {
      const before = this.waypoints[index - 1]!;
      const after = this.waypoints[index]!;
      const length = Math.hypot(after.x - before.x, after.y - before.y);
      if (remaining <= length) {
        const progress = length === 0 ? 0 : remaining / length;
        return {
          x: before.x + (after.x - before.x) * progress,
          y: before.y + (after.y - before.y) * progress,
        };
      }
      remaining -= length;
    }
    return this.waypoints.at(-1)!;
  }

  private distanceToEnemy(origin: { x: number; y: number }, enemy: DefenseEnemy): number {
    const target = this.enemyPosition(enemy);
    return Math.hypot(target.x - origin.x, target.y - origin.y);
  }

  protected override render(stage: DefenseStage): void {
    stage.update({
      time: performance.now() / 1000,
      breached: this.lives <= 0,
      towers: this.towers.map((tower) => {
        const card = DEFENSE_TOWERS.find((item) => item.kind === tower.kind)!;
        return {
          ...defenseGridPoint(tower.col, tower.row),
          kind: tower.kind,
          level: tower.level,
          color: card.color,
          range: card.range + tower.level * (tower.kind === "beacon" ? 14 : 10),
          selected: tower === this.selectedTower,
        };
      }),
      enemies: this.enemies.map((enemy) => ({
        ...this.enemyPosition(enemy),
        kind: enemy.kind,
        slowed: enemy.slow > 0,
        armored: enemy.armor > 0,
        health: enemy.health / enemy.maxHealth,
        progress: enemy.progress,
      })),
      shots: this.shots.map((shot) => ({
        x: shot.x,
        y: shot.y,
        kind: shot.kind,
        color: DEFENSE_TOWERS.find((item) => item.kind === shot.kind)!.color,
      })),
    });
  }

  protected override draw(): void {
    const { ctx, canvas } = this;
    ctx.fillStyle = "#091321";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (let row = 0; row < GRID_ROWS; row += 1) {
      for (let col = 0; col < GRID_COLUMNS; col += 1) {
        const x = GRID_LEFT + col * GRID_CELL;
        const y = GRID_TOP + row * GRID_CELL;
        const path = isDefensePathTile(col, row);
        ctx.fillStyle = path ? "#283548" : (row + col) % 2 ? "#122435" : "#102131";
        ctx.fillRect(x + 1, y + 1, GRID_CELL - 2, GRID_CELL - 2);
        if (path) {
          ctx.strokeStyle = "rgba(107, 218, 232, 0.16)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(x + 10, y + 10);
          ctx.lineTo(x + GRID_CELL - 10, y + GRID_CELL - 10);
          ctx.moveTo(x + GRID_CELL - 10, y + 10);
          ctx.lineTo(x + 10, y + GRID_CELL - 10);
          ctx.stroke();
        }
      }
    }

    ctx.strokeStyle = "#55e6e3";
    ctx.lineWidth = 7;
    ctx.lineJoin = "round";
    ctx.shadowColor = "#45dded";
    ctx.shadowBlur = 16;
    ctx.beginPath();
    this.waypoints.forEach((point, index) => {
      if (index === 0) ctx.moveTo(point.x, point.y);
      else ctx.lineTo(point.x, point.y);
    });
    ctx.stroke();
    ctx.shadowBlur = 0;

    ctx.fillStyle = "#71f0c8";
    const start = this.waypoints[0]!;
    ctx.beginPath();
    ctx.arc(start.x, start.y, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ffcc7c";
    const end = this.waypoints.at(-1)!;
    ctx.fillRect(end.x - 15, end.y - 17, 30, 34);

    for (const tower of this.towers) {
      const card = DEFENSE_TOWERS.find((item) => item.kind === tower.kind)!;
      const center = defenseGridPoint(tower.col, tower.row);
      const range = card.range + tower.level * (tower.kind === "beacon" ? 14 : 10);
      if (tower.kind === "beacon") {
        ctx.save();
        ctx.globalAlpha = 0.1;
        ctx.fillStyle = card.color;
        ctx.beginPath();
        ctx.arc(center.x, center.y, range, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 0.55;
        ctx.setLineDash([5, 6]);
        ctx.strokeStyle = card.color;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(center.x, center.y, range, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      if (tower === this.selectedTower) {
        ctx.strokeStyle = "rgba(255, 222, 130, 0.42)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(center.x, center.y, range, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.save();
      ctx.translate(center.x, center.y);
      ctx.fillStyle = "#132235";
      ctx.strokeStyle = card.color;
      ctx.lineWidth = 2;
      ctx.shadowColor = card.color;
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.rect(-19, -16, 38, 32);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.fillStyle = card.color;
      ctx.strokeStyle = "#e7f8ff";
      ctx.lineWidth = 1.5;
      if (tower.kind === "pulse") {
        ctx.fillRect(-4, -19, 8, 24);
        ctx.beginPath();
        ctx.arc(0, -4, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(0, -4, 3, 0, Math.PI * 2);
        ctx.fillStyle = "#f4ffff";
        ctx.fill();
      } else if (tower.kind === "frost") {
        ctx.beginPath();
        ctx.arc(0, 0, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        for (let spoke = 0; spoke < 6; spoke += 1) {
          const angle = (spoke * Math.PI) / 3;
          ctx.moveTo(Math.cos(angle) * 3, Math.sin(angle) * 3);
          ctx.lineTo(Math.cos(angle) * 13, Math.sin(angle) * 13);
        }
        ctx.stroke();
      } else if (tower.kind === "cannon") {
        ctx.fillRect(-6, -20, 12, 27);
        ctx.fillStyle = "#fff2cc";
        ctx.fillRect(-3, -18, 6, 17);
      } else if (tower.kind === "tesla") {
        ctx.beginPath();
        ctx.moveTo(4, -20);
        ctx.lineTo(-8, -2);
        ctx.lineTo(-1, -2);
        ctx.lineTo(-5, 17);
        ctx.lineTo(9, -5);
        ctx.lineTo(2, -5);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(0, -20);
        ctx.lineTo(13, -3);
        ctx.lineTo(0, 14);
        ctx.lineTo(-13, -3);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#f2fff8";
        ctx.beginPath();
        ctx.arc(0, -3, 3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      ctx.fillStyle = "#edf9ff";
      ctx.font = "700 11px system-ui";
      ctx.textAlign = "center";
      ctx.fillText(String(tower.level), center.x, center.y + 32);
    }

    for (const enemy of this.enemies) {
      const position = this.enemyPosition(enemy);
      const unitColor =
        enemy.slow > 0
          ? "#a8c0ff"
          : enemy.kind === "boss"
            ? "#ff704f"
            : enemy.kind === "brute"
              ? "#e59b52"
              : enemy.kind === "wraith"
                ? "#c17cff"
                : enemy.kind === "skitter"
                  ? "#7af0ac"
                  : "#ff5878";
      const size =
        enemy.kind === "boss"
          ? 1.6
          : enemy.kind === "brute"
            ? 1.35
            : enemy.kind === "skitter"
              ? 0.82
              : 1;
      ctx.save();
      ctx.translate(position.x, position.y);
      ctx.scale(size, size);
      ctx.fillStyle = unitColor;
      ctx.strokeStyle = enemy.kind === "boss" ? "#ffd28c" : "#d9efff";
      ctx.lineWidth = enemy.kind === "boss" ? 2.5 : 1.5;
      ctx.shadowColor = unitColor;
      ctx.shadowBlur = enemy.kind === "boss" ? 20 : 10;
      if (enemy.kind === "wraith") {
        ctx.beginPath();
        ctx.moveTo(-8, -3);
        ctx.lineTo(-23, -15);
        ctx.lineTo(-18, 3);
        ctx.lineTo(-25, 12);
        ctx.lineTo(-8, 8);
        ctx.moveTo(8, -3);
        ctx.lineTo(23, -15);
        ctx.lineTo(18, 3);
        ctx.lineTo(25, 12);
        ctx.lineTo(8, 8);
        ctx.fill();
      } else {
        const legCount = enemy.kind === "skitter" ? 3 : enemy.kind === "boss" ? 4 : 2;
        for (let leg = 0; leg < legCount; leg += 1) {
          const offset = -10 + (20 * leg) / (legCount - 1);
          ctx.beginPath();
          ctx.moveTo(offset, 5);
          ctx.lineTo(offset - 5, 12);
          ctx.lineTo(offset - 10, 15);
          ctx.moveTo(offset, 5);
          ctx.lineTo(offset + 5, 12);
          ctx.lineTo(offset + 10, 15);
          ctx.stroke();
        }
      }
      ctx.beginPath();
      ctx.ellipse(
        0,
        0,
        enemy.kind === "brute" || enemy.kind === "boss" ? 15 : 11,
        12,
        0,
        0,
        Math.PI * 2,
      );
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;
      if (enemy.kind === "brute" || enemy.kind === "boss") {
        ctx.fillStyle = enemy.kind === "boss" ? "#ffd28c" : "#704d38";
        ctx.beginPath();
        ctx.moveTo(-11, -4);
        ctx.lineTo(-20, -14);
        ctx.lineTo(-8, -11);
        ctx.moveTo(11, -4);
        ctx.lineTo(20, -14);
        ctx.lineTo(8, -11);
        ctx.fill();
      }
      ctx.fillStyle = "#fff4d8";
      ctx.beginPath();
      ctx.ellipse(-4, -2, 2.2, 3, 0, 0, Math.PI * 2);
      ctx.ellipse(4, -2, 2.2, 3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#14202b";
      ctx.beginPath();
      ctx.arc(-4, -2, 1, 0, Math.PI * 2);
      ctx.arc(4, -2, 1, 0, Math.PI * 2);
      ctx.fill();
      if (enemy.armor > 0) {
        ctx.strokeStyle = "rgba(224, 242, 255, 0.72)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, 18, Math.PI * 1.08, Math.PI * 1.92);
        ctx.stroke();
      }
      ctx.restore();
      const barWidth = enemy.kind === "boss" ? 54 : enemy.kind === "brute" ? 38 : 28;
      ctx.fillStyle = "#121721";
      ctx.fillRect(
        position.x - barWidth / 2,
        position.y - (enemy.kind === "boss" ? 32 : 22),
        barWidth,
        4,
      );
      ctx.fillStyle = "#7af0ac";
      ctx.fillRect(
        position.x - barWidth / 2,
        position.y - (enemy.kind === "boss" ? 32 : 22),
        barWidth * Math.max(0, enemy.health / enemy.maxHealth),
        4,
      );
    }

    for (const shot of this.shots) {
      const card = DEFENSE_TOWERS.find((item) => item.kind === shot.kind)!;
      ctx.fillStyle = card.color;
      ctx.shadowColor = card.color;
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(
        shot.x,
        shot.y,
        shot.kind === "cannon" ? 6 : shot.kind === "tesla" ? 5 : 4,
        0,
        Math.PI * 2,
      );
      ctx.fill();
      ctx.shadowBlur = 0;
    }

    ctx.fillStyle = "#b8cada";
    ctx.font = "700 13px system-ui";
    ctx.textAlign = "left";
    ctx.fillText("ENTRY", GRID_LEFT, GRID_TOP - 18);
    ctx.textAlign = "right";
    ctx.fillText("CORE", GRID_LEFT + GRID_COLUMNS * GRID_CELL, GRID_TOP + GRID_CELL * 1.5);
    if (this.lives <= 0) {
      ctx.fillStyle = "rgba(4, 10, 20, 0.72)";
      ctx.fillRect(GRID_LEFT, GRID_TOP, GRID_COLUMNS * GRID_CELL, GRID_ROWS * GRID_CELL);
      ctx.fillStyle = "#ffb5bd";
      ctx.font = "900 36px system-ui";
      ctx.textAlign = "center";
      ctx.fillText("CORE BREACHED", GRID_LEFT + (GRID_COLUMNS * GRID_CELL) / 2, 305);
    }
  }
}

class MysteryVaultGame extends CanvasArcadeGame<VaultStage> {
  private phase: "ready" | "running" | "ai-turn" | "over" = "ready";
  private hazard = -1;
  private score = 0;
  private streak = 0;
  private aiSafePicks = 0;
  private aiDelay = 0;
  private readonly availablePods = new Set<number>();
  private readonly safePods = new Map<number, "player" | "ai">();
  private readonly choiceButtons: HTMLButtonElement[] = [];
  private best = storedBest("starfall-arcade-mystery-vault-best");

  constructor(onBack: () => void) {
    super({
      mode: "vault",
      title: "Mystery Vault",
      subtitle: "ARCADE · PLAYER VS AI",
      instructions: "Pick a pod. A safe pick builds your score; a glitch ends the run.",
      width: 900,
      height: 550,
      onBack,
      createStage: (canvas) =>
        new VaultStage(canvas, 900, 550, {
          left: 175,
          top: 190,
          stepX: 190,
          stepY: 135,
          width: 170,
          height: 110,
        }),
    });
    for (let index = 0; index < 6; index += 1) {
      const choice = gameNode("button", "minigame-key vault-choice", `POD ${index + 1}`);
      choice.type = "button";
      choice.setAttribute("aria-label", `Choose pod ${index + 1}`);
      choice.addEventListener("click", () => this.choosePod(index));
      this.choiceButtons.push(choice);
      this.controls.append(choice);
    }
    this.restart();
  }

  protected override restart(): void {
    this.phase = "ready";
    this.hazard = -1;
    this.score = 0;
    this.streak = 0;
    this.aiSafePicks = 0;
    this.aiDelay = 0;
    this.availablePods.clear();
    this.safePods.clear();
    this.updateHud();
    this.status.textContent =
      "Take turns with the AI. A safe pick scores; a glitch ends the round.";
    this.setAction("START RUN");
    this.refreshChoices();
  }

  protected override onActionButton(): void {
    if (this.phase !== "running") {
      this.phase = "running";
      this.hazard = getVaultHazard();
      this.streak = 0;
      this.aiSafePicks = 0;
      this.score = 0;
      this.availablePods.clear();
      this.safePods.clear();
      for (let index = 0; index < 6; index += 1) this.availablePods.add(index);
      this.updateHud();
      this.status.textContent = "Your turn. Choose one of the six pods.";
      this.setAction("RUN IN PROGRESS", true);
      this.refreshChoices();
    }
  }

  protected override onGameKeyDown(key: string): boolean {
    if (key >= "1" && key <= "6") {
      this.choosePod(Number(key) - 1);
      return true;
    }
    return false;
  }

  protected override onGamePointerDown(event: PointerEvent): void {
    if (this.phase !== "running") return;
    const { x, y } = this.pointerPosition(event);
    const column = Math.floor((x - 175) / 190);
    const row = Math.floor((y - 190) / 135);
    if (column < 0 || column > 2 || row < 0 || row > 1) return;
    const left = 175 + column * 190;
    const top = 190 + row * 135;
    if (x > left + 170 || y > top + 110) return;
    this.choosePod(row * 3 + column);
  }

  protected override update(dt: number): void {
    if (this.phase !== "ai-turn") return;
    this.aiDelay -= dt;
    if (this.aiDelay > 0) return;
    const picked = getVaultAiPick([...this.availablePods]);
    this.resolvePick(picked, "ai");
  }

  private get turnLabel(): string {
    if (this.phase === "running") return "YOUR TURN";
    if (this.phase === "ai-turn") return "AI TURN";
    return this.phase === "over" ? "ROUND OVER" : "READY";
  }

  private podState(index: number): "idle" | "player" | "ai" | "glitch" {
    if (this.phase === "over" && index === this.hazard) return "glitch";
    return this.safePods.get(index) ?? "idle";
  }

  private podText(index: number): string {
    const state = this.podState(index);
    if (state === "glitch") return "GLITCH";
    if (state === "player") return "PLAYER · SAFE";
    return state === "ai" ? "AI · SAFE" : `POD ${index + 1}`;
  }

  protected override render(stage: VaultStage): void {
    stage.update({
      time: performance.now() / 1000,
      turn: this.turnLabel,
      pods: Array.from({ length: 6 }, (_, index) => ({
        state: this.podState(index),
        text: this.podText(index),
        open: this.podState(index) !== "idle",
      })),
    });
  }

  protected override draw(): void {
    const { ctx, canvas } = this;
    const background = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    background.addColorStop(0, "#102838");
    background.addColorStop(0.55, "#111b34");
    background.addColorStop(1, "#25183a");
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.textAlign = "center";
    ctx.fillStyle = "#e7f8ff";
    ctx.font = "900 34px system-ui";
    ctx.fillText("MYSTERY VAULT · PLAYER VS AI", canvas.width / 2, 82);
    ctx.fillStyle = "#a9c5d8";
    ctx.font = "600 15px system-ui";
    ctx.fillText("Take turns · one harmless glitch ends the round", canvas.width / 2, 113);

    for (let index = 0; index < 6; index += 1) {
      const column = index % 3;
      const row = Math.floor(index / 3);
      const x = 175 + column * 190;
      const y = 190 + row * 135;
      const isGlitch = this.phase === "over" && index === this.hazard;
      const owner = this.safePods.get(index);
      const isPlayerSafe = owner === "player";
      const isAiSafe = owner === "ai";
      ctx.fillStyle = isGlitch
        ? "#66304e"
        : isPlayerSafe
          ? "#15534e"
          : isAiSafe
            ? "#184c65"
            : "#182d45";
      ctx.strokeStyle = isGlitch
        ? "#ff91b8"
        : isPlayerSafe
          ? "#7af0c5"
          : isAiSafe
            ? "#70d8ff"
            : "#5c93b0";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(x, y, 170, 110, 18);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = isGlitch
        ? "#ffd0e1"
        : isPlayerSafe
          ? "#c6ffeb"
          : isAiSafe
            ? "#c3efff"
            : "#d4f0ff";
      ctx.font = "850 17px system-ui";
      ctx.fillText(this.podText(index), x + 85, y + 63);
    }

    ctx.fillStyle = "#c7fce9";
    ctx.font = "800 18px system-ui";
    ctx.fillText(this.turnLabel, canvas.width / 2, 493);
  }

  private choosePod(index: number): void {
    if (this.phase !== "running" || !this.availablePods.has(index)) return;
    this.resolvePick(index, "player");
  }

  private resolvePick(index: number, player: "player" | "ai"): void {
    this.availablePods.delete(index);
    if (index === this.hazard) {
      this.phase = "over";
      const winner = player === "player" ? "AI wins" : "You win";
      if (this.score > this.best) {
        this.best = this.score;
        saveBest("starfall-arcade-mystery-vault-best", this.best);
      }
      this.updateHud();
      this.status.textContent = `${player === "player" ? "You" : "The AI"} found the glitch. ${winner} · ${this.score.toLocaleString()} points.`;
      this.setAction("PLAY AGAIN");
      this.refreshChoices();
      return;
    }

    this.safePods.set(index, player);
    if (player === "player") {
      this.streak += 1;
      const earned = getVaultPickScore(this.streak);
      this.score += earned;
      this.phase = "ai-turn";
      this.aiDelay = 0.65;
      this.status.textContent = `Safe pick! +${earned} points. The AI is choosing...`;
    } else {
      this.aiSafePicks += 1;
      this.phase = "running";
      this.status.textContent = "The AI picked safely. Your turn.";
    }
    this.updateHud();
    this.refreshChoices();
  }

  private updateHud(): void {
    this.scoreLine.textContent = `YOU ${this.score.toLocaleString("en")} · AI SAFE ${this.aiSafePicks} · BEST ${this.best.toLocaleString("en")}`;
  }

  private refreshChoices(): void {
    this.choiceButtons.forEach((button, index) => {
      button.disabled = this.phase !== "running" || !this.availablePods.has(index);
      const owner = this.safePods.get(index);
      if (owner) {
        button.textContent = owner === "player" ? `YOU · ${index + 1}` : `AI · ${index + 1}`;
        button.setAttribute(
          "aria-label",
          `Pod ${index + 1}, picked safely by ${owner === "player" ? "you" : "the AI"}`,
        );
      } else {
        button.textContent = `POD ${index + 1}`;
        button.setAttribute("aria-label", `Choose pod ${index + 1}`);
      }
    });
  }
}

export type ArcadeMiniGame = {
  element: HTMLElement;
  activate(): void;
  deactivate(): void;
  destroy(): void;
};

export function createArcadeMiniGame(mode: MiniGameMode, onBack: () => void): ArcadeMiniGame {
  if (mode === "geometry") return new PrismPulseGame(onBack);
  if (mode === "slope") return new NeonDescentGame(onBack);
  if (mode === "defense") return new NexusDefenseGame(onBack);
  return new MysteryVaultGame(onBack);
}

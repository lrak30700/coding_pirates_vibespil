import {
  CAR_CATALOG,
  createDrivingCar,
  DRIVING_TRACKS,
  getCareerRank,
  getRacePosition,
  getRaceRecordReward,
  getRaceReward,
  getRaceXpReward,
  nearestTrackPointIndex,
  stepDriving,
  type CarProfile,
  type DrivingCar,
  type DrivingInput,
  type DrivingTrack,
  type DrivingUpgrades,
} from "./driving";
import { DrivingRenderer } from "./driving-renderer";

type DrivingSave = {
  credits: number;
  wins: number;
  upgrades: DrivingUpgrades;
  bestTimes: Record<string, number>;
  ownedCars: string[];
  activeCar: string;
  carUpgrades: Record<string, DrivingUpgrades>;
  paints: Record<string, string>;
  careerXp: number;
};

const SAVE_KEY = "starfall-arcade-rally-v1";
const LAP_COUNT = 3;
const BASE_UPGRADES: DrivingUpgrades = { engine: 0, tires: 0, turbo: 0 };

function node<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text = "",
): HTMLElementTagNameMap[K] {
  const result = document.createElement(tag);
  result.className = className;
  result.textContent = text;
  return result;
}

function formatTime(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const remainder = (seconds % 60).toFixed(2).padStart(5, "0");
  return `${minutes}:${remainder}`;
}

function defaultSave(): DrivingSave {
  return {
    credits: 500,
    wins: 0,
    upgrades: { ...BASE_UPGRADES },
    bestTimes: {},
    ownedCars: ["comet-gt"],
    activeCar: "comet-gt",
    carUpgrades: { "comet-gt": { ...BASE_UPGRADES } },
    paints: {},
    careerXp: 0,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function savedLevel(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
}

function savedUpgrades(value: unknown, fallback: DrivingUpgrades = BASE_UPGRADES): DrivingUpgrades {
  const upgrades = isRecord(value) ? value : {};
  return {
    engine: savedLevel(upgrades.engine ?? fallback.engine),
    tires: savedLevel(upgrades.tires ?? fallback.tires),
    turbo: savedLevel(upgrades.turbo ?? fallback.turbo),
  };
}

export class DrivingGame {
  readonly element: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: DrivingRenderer;
  private readonly trackSelect: HTMLSelectElement;
  private readonly carSelect: HTMLSelectElement;
  private readonly paintPicker: HTMLInputElement;
  private readonly carStore: HTMLElement;
  private readonly careerSummary: HTMLElement;
  private readonly startButton: HTMLButtonElement;
  private readonly pauseButton: HTMLButtonElement;
  private readonly status: HTMLElement;
  private readonly speedValue: HTMLElement;
  private readonly lapValue: HTMLElement;
  private readonly positionValue: HTMLElement;
  private readonly timerValue: HTMLElement;
  private readonly nitroFill: HTMLElement;
  private readonly driftValue: HTMLElement;
  private readonly garageStats: HTMLElement;
  private readonly garage: HTMLElement;
  private readonly garageTitle: HTMLElement;
  private readonly upgradeButtons: HTMLButtonElement[] = [];
  private readonly keys = new Set<string>();
  private save: DrivingSave;
  private saveWarning = "";
  private track: DrivingTrack = DRIVING_TRACKS[0]!;
  private car: DrivingCar = createDrivingCar(this.track);
  private active = false;
  private racing = false;
  private paused = false;
  private frameQueued = false;
  private lastFrame = 0;
  private raceElapsed = 0;
  private raceProgress = 0;
  private previousTrackIndex = 0;
  private lastCheckpoint = 0;
  private bestTime = 0;

  constructor(private readonly onBack: () => void) {
    this.save = this.loadSave();
    this.element = node("section", "driving-screen");
    const header = node("header", "driving-header");
    const title = node("div", "driving-heading");
    title.append(
      node("p", "hub-eyebrow", "STARFALL ARCADE · RALLY SERIES"),
      node("h2", "driving-title", "Nebula Rally"),
    );
    const backButton = node("button", "arcade-button", "← GAME LIBRARY");
    backButton.type = "button";
    backButton.addEventListener("click", this.onBack);
    header.append(title, backButton);

    const raceBar = node("div", "race-toolbar");
    const trackLabel = node("label", "track-select-label", "ROUTE");
    this.trackSelect = node("select", "track-select");
    this.trackSelect.setAttribute("aria-label", "Choose rally route");
    for (const track of DRIVING_TRACKS) {
      const option = node("option", "", `R${track.unlockRank} · ${track.name}`);
      option.value = track.id;
      this.trackSelect.append(option);
    }
    this.trackSelect.addEventListener("change", () => this.selectTrack(this.trackSelect.value));
    trackLabel.append(this.trackSelect);
    this.careerSummary = node("p", "career-summary", "");
    const carControls = node("div", "car-controls");
    const carLabel = node("label", "track-select-label", "ACTIVE CAR");
    this.carSelect = node("select", "track-select");
    this.carSelect.setAttribute("aria-label", "Select an owned car");
    this.carSelect.addEventListener("change", () => this.selectCar(this.carSelect.value));
    carLabel.append(this.carSelect);
    const paintLabel = node("label", "paint-label", "PAINT");
    this.paintPicker = node("input", "paint-picker");
    this.paintPicker.type = "color";
    this.paintPicker.setAttribute("aria-label", "Customize car paint");
    this.paintPicker.addEventListener("input", () => this.setPaint(this.paintPicker.value));
    paintLabel.append(this.paintPicker);
    carControls.append(carLabel, paintLabel);
    this.carStore = node("section", "car-store");
    const storeHeading = node("div", "store-heading");
    storeHeading.append(
      node("strong", "store-title", "STARFALL MOTORSPORTS · CAR MARKET"),
      node("span", "store-subtitle", "Buy cars to expand your garage. Tune each car separately."),
    );
    const storeGrid = node("div", "car-store-grid");
    for (const profile of CAR_CATALOG) {
      const card = node("article", "car-store-card");
      const swatch = node("span", "car-store-swatch");
      swatch.style.backgroundColor = profile.paint;
      card.append(
        swatch,
        node("strong", "store-car-name", profile.name),
        node("span", "store-car-class", profile.category),
        node("span", "store-car-spec", `${profile.topSpeed} km/h · ${profile.acceleration} launch`),
      );
      const buyButton = node("button", "upgrade-buy", "");
      buyButton.type = "button";
      buyButton.addEventListener("click", () => this.buyCar(profile));
      card.append(buyButton);
      storeGrid.append(card);
    }
    this.carStore.append(storeHeading, storeGrid);
    this.startButton = node("button", "race-action-button", "START 3-LAP RACE");
    this.startButton.type = "button";
    this.startButton.addEventListener("click", () => this.startRace());
    this.pauseButton = node("button", "race-action-button race-pause", "PAUSE");
    this.pauseButton.type = "button";
    this.pauseButton.disabled = true;
    this.pauseButton.addEventListener("click", () => this.togglePause());
    this.status = node("p", "race-status", "Choose a route, tune your car, then race.");
    if (this.saveWarning) this.status.textContent = this.saveWarning;
    raceBar.append(trackLabel, this.startButton, this.pauseButton, this.status);

    const stats = node("div", "race-stats");
    this.speedValue = this.addStat(stats, "SPEED", "0 km/h");
    this.lapValue = this.addStat(stats, "LAP", "—");
    this.positionValue = this.addStat(stats, "POSITION", "—");
    this.timerValue = this.addStat(stats, "TIME / BEST", "0:00.00");
    const nitroPanel = node("div", "race-stat nitro-stat");
    nitroPanel.append(node("span", "race-stat-label", "NITRO"));
    const nitroTrack = node("span", "nitro-track");
    this.nitroFill = node("span", "nitro-fill");
    nitroTrack.append(this.nitroFill);
    nitroPanel.append(nitroTrack);
    this.driftValue = this.addStat(stats, "DRIFT SCORE", "0");
    stats.append(nitroPanel);

    this.canvas = node("canvas", "rally-canvas");
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute(
      "aria-label",
      "Third-person Nebula Rally driving view. Drive with WASD or arrow keys, boost with Shift, and drift with Space.",
    );
    const raceView = node("div", "race-view");
    raceView.append(this.canvas, stats);

    const controls = node("div", "driving-controls");
    controls.append(node("span", "controls-caption", "DRIVE"));
    const controlButtons: [string, string][] = [
      ["ArrowLeft", "◀ STEER"],
      ["ArrowUp", "▲ THROTTLE"],
      ["ArrowDown", "▼ BRAKE"],
      ["ArrowRight", "STEER ▶"],
      ["Shift", "BOOST"],
      [" ", "DRIFT"],
    ];
    for (const [key, label] of controlButtons) {
      const button = node("button", "drive-control-button", label);
      button.type = "button";
      button.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        this.keys.add(key);
        button.setPointerCapture(event.pointerId);
      });
      const release = () => this.keys.delete(key);
      button.addEventListener("pointerup", release);
      button.addEventListener("pointercancel", release);
      button.addEventListener("lostpointercapture", release);
      controls.append(button);
    }

    this.garage = node("section", "rally-garage");
    const garageHeader = node("div", "garage-heading");
    this.garageTitle = node("div", "garage-title", "ENGINEER BAY");
    garageHeader.append(
      this.garageTitle,
      node("div", "garage-description", "Earn race credits and install upgrades in the pit lane."),
    );
    this.garageStats = node("div", "garage-stats", "");
    const upgrades = node("div", "rally-upgrades");
    const upgradeOptions: { key: keyof DrivingUpgrades; name: string; description: string }[] = [
      { key: "engine", name: "Ion motor", description: "+45 km/h top speed and stronger launch." },
      { key: "tires", name: "Mag-grip wheels", description: "Sharper steering and more control." },
      {
        key: "turbo",
        name: "Flux turbocharger",
        description: "Longer boost and faster nitro recovery.",
      },
    ];
    for (const option of upgradeOptions) {
      const card = node("div", "upgrade-card");
      card.append(
        node("strong", "upgrade-title", option.name),
        node("span", "upgrade-description", option.description),
      );
      const button = node("button", "upgrade-buy", "");
      button.type = "button";
      button.addEventListener("click", () => this.buyUpgrade(option.key));
      card.append(button);
      upgrades.append(card);
      this.upgradeButtons.push(button);
    }
    this.garage.append(garageHeader, this.garageStats, upgrades);
    this.element.append(
      header,
      this.careerSummary,
      raceBar,
      carControls,
      this.carStore,
      raceView,
      controls,
      this.garage,
    );
    this.renderer = new DrivingRenderer(this.canvas);
    this.renderer.setTrack(this.track);

    window.addEventListener("keydown", (event) => this.onKeyDown(event));
    window.addEventListener("keyup", (event) => this.keys.delete(event.key.toLowerCase()));
    window.addEventListener("resize", () => this.resize());
    this.renderCareer();
    this.renderCarStore();
    this.resize();
    this.renderGarage();
    this.draw();
  }

  activate(): void {
    this.active = true;
    this.lastFrame = 0;
    this.resize();
    this.canvas.focus();
    if (!this.frameQueued) {
      this.frameQueued = true;
      window.requestAnimationFrame((time) => this.loop(time));
    }
  }

  deactivate(): void {
    this.active = false;
    this.keys.clear();
    this.paused = false;
    this.racing = false;
    this.pauseButton.disabled = true;
    this.pauseButton.textContent = "PAUSE";
  }

  private addStat(parent: HTMLElement, label: string, value: string): HTMLElement {
    const stat = node("div", "race-stat");
    stat.append(node("span", "race-stat-label", label));
    const valueElement = node("strong", "race-stat-value", value);
    stat.append(valueElement);
    parent.append(stat);
    return valueElement;
  }

  private loadSave(): DrivingSave {
    try {
      const raw = window.localStorage.getItem(SAVE_KEY);
      if (!raw) return defaultSave();
      const parsed: unknown = JSON.parse(raw);
      if (!isRecord(parsed)) {
        this.saveWarning = "Rally career save was invalid. A new career has started.";
        return defaultSave();
      }
      const bestTimes: Record<string, number> = {};
      if (isRecord(parsed.bestTimes)) {
        for (const track of DRIVING_TRACKS) {
          const time = parsed.bestTimes[track.id];
          if (typeof time === "number" && Number.isFinite(time) && time > 0) {
            bestTimes[track.id] = time;
          }
        }
      }
      const ownedCars = Array.isArray(parsed.ownedCars)
        ? Array.from(
            new Set(
              parsed.ownedCars.filter(
                (id): id is string =>
                  typeof id === "string" && CAR_CATALOG.some((profile) => profile.id === id),
              ),
            ),
          )
        : ["comet-gt"];
      if (!ownedCars.includes("comet-gt")) ownedCars.unshift("comet-gt");
      const activeCar =
        typeof parsed.activeCar === "string" && ownedCars.includes(parsed.activeCar)
          ? parsed.activeCar
          : "comet-gt";
      const legacyUpgrades = savedUpgrades(parsed.upgrades);
      const carUpgrades: Record<string, DrivingUpgrades> = {};
      for (const id of ownedCars) {
        const saved = isRecord(parsed.carUpgrades) ? parsed.carUpgrades[id] : undefined;
        carUpgrades[id] = savedUpgrades(saved, id === activeCar ? legacyUpgrades : BASE_UPGRADES);
      }
      const paints: Record<string, string> = {};
      if (isRecord(parsed.paints)) {
        for (const id of ownedCars) {
          const paint = parsed.paints[id];
          if (typeof paint === "string" && /^#[\da-f]{6}$/i.test(paint)) paints[id] = paint;
        }
      }
      const careerXp = savedLevel(parsed.careerXp ?? savedLevel(parsed.wins) * 300);
      return {
        credits:
          typeof parsed.credits === "number" && Number.isFinite(parsed.credits)
            ? Math.max(0, parsed.credits)
            : 500,
        wins: savedLevel(parsed.wins),
        upgrades: carUpgrades[activeCar]!,
        bestTimes,
        ownedCars,
        activeCar,
        carUpgrades,
        paints,
        careerXp,
      };
    } catch (error) {
      this.saveWarning =
        error instanceof Error
          ? `Rally career save could not be read: ${error.message}`
          : "Rally career save could not be read.";
      return defaultSave();
    }
  }

  private saveProgress(): void {
    try {
      window.localStorage.setItem(SAVE_KEY, JSON.stringify(this.save));
    } catch (error) {
      this.status.textContent =
        error instanceof Error
          ? `Career save unavailable: ${error.message}`
          : "Career save unavailable.";
    }
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (!this.active) return;
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement)
      return;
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
        "shift",
        " ",
      ].includes(key)
    ) {
      event.preventDefault();
      this.keys.add(key === " " ? " " : key);
    }
    if (key === "escape" && this.racing) {
      this.togglePause();
      event.preventDefault();
    }
  }

  private selectTrack(id: string): void {
    const selected = DRIVING_TRACKS.find((item) => item.id === id);
    if (!selected || selected.unlockRank > getCareerRank(this.save.careerXp)) return;
    this.track = selected;
    this.car = createDrivingCar(this.track);
    this.bestTime = this.save.bestTimes[this.track.id] ?? 0;
    this.renderer.setTrack(this.track);
    this.draw();
  }

  private get activeProfile(): CarProfile {
    return CAR_CATALOG.find((profile) => profile.id === this.save.activeCar) ?? CAR_CATALOG[0]!;
  }

  private get activeUpgrades(): DrivingUpgrades {
    return this.save.carUpgrades[this.save.activeCar] ?? BASE_UPGRADES;
  }

  private selectCar(id: string): void {
    if (!this.save.ownedCars.includes(id) || this.racing) return;
    this.save.activeCar = id;
    this.save.upgrades = this.save.carUpgrades[id] ?? { ...BASE_UPGRADES };
    const paint = this.save.paints[id] ?? this.activeProfile.paint;
    this.paintPicker.value = paint;
    this.car = createDrivingCar(this.track);
    this.renderer.setCar(this.activeProfile, paint);
    this.saveProgress();
    this.renderCarStore();
    this.renderGarage();
    this.draw();
  }

  private setPaint(paint: string): void {
    if (!/^#[\da-f]{6}$/i.test(paint) || this.racing) return;
    this.save.paints[this.save.activeCar] = paint;
    this.renderer.setCar(this.activeProfile, paint);
    this.saveProgress();
    this.renderCarStore();
    this.draw();
  }

  private buyCar(profile: CarProfile): void {
    if (
      this.racing ||
      this.save.ownedCars.includes(profile.id) ||
      this.save.credits < profile.price
    )
      return;
    this.save.credits -= profile.price;
    this.save.ownedCars.push(profile.id);
    this.save.carUpgrades[profile.id] = { ...BASE_UPGRADES };
    this.save.activeCar = profile.id;
    this.save.upgrades = { ...BASE_UPGRADES };
    this.saveProgress();
    this.selectCar(profile.id);
    this.renderCareer();
  }

  private renderCareer(): void {
    const rank = getCareerRank(this.save.careerXp);
    const currentRankXp = this.save.careerXp % 300;
    const nextRankXp = 300 - currentRankXp;
    this.careerSummary.textContent =
      `CAREER RANK ${rank} · ${this.save.careerXp} XP · ${nextRankXp} XP TO RANK ${rank + 1} · ` +
      `${this.save.credits.toLocaleString()} CREDITS · ${this.save.wins} WINS · ${
        this.save.ownedCars.length
      } CARS`;
    for (const option of this.trackSelect.options) {
      const track = DRIVING_TRACKS.find((item) => item.id === option.value);
      if (!track) continue;
      option.disabled = track.unlockRank > rank;
      option.textContent =
        track.unlockRank > rank
          ? `LOCKED · RANK ${track.unlockRank} · ${track.name}`
          : `R${track.unlockRank} · ${track.name}`;
    }
    if (this.track.unlockRank > rank) {
      this.track = DRIVING_TRACKS.find((item) => item.unlockRank <= rank) ?? DRIVING_TRACKS[0]!;
      this.trackSelect.value = this.track.id;
      this.renderer.setTrack(this.track);
      this.car = createDrivingCar(this.track);
    }
  }

  private renderCarStore(): void {
    const options = CAR_CATALOG.filter((profile) => this.save.ownedCars.includes(profile.id)).map(
      (profile) => {
        const option = node("option", "", profile.name);
        option.value = profile.id;
        return option;
      },
    );
    this.carSelect.replaceChildren(...options);
    this.carSelect.value = this.save.activeCar;
    this.carSelect.disabled = this.racing;
    this.paintPicker.value = this.save.paints[this.save.activeCar] ?? this.activeProfile.paint;
    this.paintPicker.disabled = this.racing;
    const cards = this.carStore.querySelectorAll<HTMLButtonElement>(".car-store-card button");
    CAR_CATALOG.forEach((profile, index) => {
      const button = cards[index];
      if (!button) return;
      const owned = this.save.ownedCars.includes(profile.id);
      button.textContent = owned
        ? profile.id === this.save.activeCar
          ? "IN GARAGE · SELECTED"
          : "OWNED · CHOOSE CAR"
        : `BUY · ${profile.price.toLocaleString()} C`;
      button.disabled =
        this.racing ||
        (!owned && this.save.credits < profile.price) ||
        (owned && profile.id === this.save.activeCar);
    });
  }

  private startRace(): void {
    if (this.racing) return;
    this.track =
      DRIVING_TRACKS.find((item) => item.id === this.trackSelect.value) ?? DRIVING_TRACKS[0]!;
    if (this.track.unlockRank > getCareerRank(this.save.careerXp)) {
      this.status.textContent = `Reach career rank ${this.track.unlockRank} to enter this event.`;
      return;
    }
    this.car = createDrivingCar(this.track);
    this.raceElapsed = 0;
    this.raceProgress = 0;
    this.previousTrackIndex = nearestTrackPointIndex(this.car, this.track);
    this.lastCheckpoint = 0;
    this.racing = true;
    this.paused = false;
    this.pauseButton.disabled = false;
    this.pauseButton.textContent = "PAUSE";
    this.trackSelect.disabled = true;
    this.carSelect.disabled = true;
    this.paintPicker.disabled = true;
    this.startButton.disabled = true;
    this.garage.hidden = true;
    this.carStore.classList.add("store-race-locked");
    this.startButton.textContent = "RACE IN PROGRESS";
    this.status.textContent = "Three laps. Hit every checkpoint and push for a clean run.";
    this.canvas.focus();
  }

  private togglePause(): void {
    if (!this.racing) return;
    this.paused = !this.paused;
    this.keys.clear();
    this.pauseButton.textContent = this.paused ? "RESUME" : "PAUSE";
    this.status.textContent = this.paused ? "Race paused · take a breather." : "Race resumed.";
  }

  private buyUpgrade(key: keyof DrivingUpgrades): void {
    if (this.racing) return;
    const upgrades = this.activeUpgrades;
    const level = upgrades[key];
    const baseCost = key === "engine" ? 250 : key === "tires" ? 200 : 300;
    const cost = Math.ceil(baseCost * 1.8 ** level);
    if (this.save.credits < cost) return;
    this.save.credits -= cost;
    upgrades[key] += 1;
    this.save.carUpgrades[this.save.activeCar] = upgrades;
    this.save.upgrades = upgrades;
    this.renderer.setCar(
      this.activeProfile,
      this.save.paints[this.save.activeCar] ?? this.activeProfile.paint,
    );
    this.saveProgress();
    this.renderCareer();
    this.renderCarStore();
    this.renderGarage();
    this.draw();
  }

  private input(): DrivingInput {
    return {
      throttle: this.keys.has("w") || this.keys.has("arrowup"),
      brake: this.keys.has("s") || this.keys.has("arrowdown"),
      steer:
        Number(this.keys.has("d") || this.keys.has("arrowright")) -
        Number(this.keys.has("a") || this.keys.has("arrowleft")),
      boost: this.keys.has("shift"),
      drift: this.keys.has(" "),
    };
  }

  private loop(timestamp: number): void {
    this.frameQueued = false;
    if (!this.active) return;
    const dt = this.lastFrame === 0 ? 0 : Math.min((timestamp - this.lastFrame) / 1000, 0.05);
    this.lastFrame = timestamp;
    if (dt > 0 && this.racing && !this.paused) this.update(dt);
    this.draw();
    this.frameQueued = true;
    window.requestAnimationFrame((nextTime) => this.loop(nextTime));
  }

  private update(dt: number): void {
    this.raceElapsed += dt;
    stepDriving(this.car, this.input(), dt, this.track, this.activeUpgrades, this.activeProfile);
    const nearest = nearestTrackPointIndex(this.car, this.track);
    const count = this.track.points.length;
    const forwardDelta = (nearest - this.previousTrackIndex + count) % count;
    if (forwardDelta <= 8) this.raceProgress += forwardDelta;
    this.previousTrackIndex = nearest;

    const lapProgress = this.raceProgress % count;
    const checkpoint = Math.floor(lapProgress / (count / 4));
    if (checkpoint !== this.lastCheckpoint) {
      this.lastCheckpoint = checkpoint;
      if (checkpoint > 0) this.status.textContent = "Checkpoint passed · keep pushing!";
    }
    if (this.raceProgress >= count * LAP_COUNT) this.finishRace();
    this.renderRaceStats();
  }

  private finishRace(): void {
    this.racing = false;
    this.trackSelect.disabled = false;
    this.carSelect.disabled = false;
    this.paintPicker.disabled = false;
    this.startButton.disabled = false;
    this.pauseButton.disabled = true;
    this.pauseButton.textContent = "PAUSE";
    const position = getRacePosition(this.raceProgress, this.raceElapsed);
    const previousBest = this.save.bestTimes[this.track.id] ?? 0;
    const recordReward = getRaceRecordReward(this.raceElapsed, previousBest);
    const reward =
      getRaceReward(position, this.car.driftScore, this.raceElapsed) + recordReward.credits;
    this.save.credits += reward;
    const xpReward = getRaceXpReward(position, this.car.driftScore) + recordReward.xp;
    const previousRank = getCareerRank(this.save.careerXp);
    this.save.careerXp += xpReward;
    const newRank = getCareerRank(this.save.careerXp);
    if (position === 1) this.save.wins += 1;
    const best = this.save.bestTimes[this.track.id] ?? Number.POSITIVE_INFINITY;
    if (this.raceElapsed < best) this.save.bestTimes[this.track.id] = this.raceElapsed;
    this.bestTime = this.save.bestTimes[this.track.id] ?? this.raceElapsed;
    this.status.textContent =
      reward > 0
        ? `P${position} FINISH · ${formatTime(this.raceElapsed)} · +${reward} credits · +${xpReward} XP${
            recordReward.credits ? " · PERSONAL BEST BONUS" : ""
          }${newRank > previousRank ? ` · RANK ${newRank} UNLOCKED` : ""}`
        : `P${position} FINISH · +${xpReward} XP · no credit payout this time.`;
    this.garageTitle.textContent = `POST-RACE PIT STOP · P${position}`;
    this.garage.hidden = false;
    this.carStore.classList.remove("store-race-locked");
    this.startButton.textContent = "RACE AGAIN";
    this.renderCareer();
    this.renderCarStore();
    this.saveProgress();
    this.renderGarage();
  }

  private resize(): void {
    const bounds = this.canvas.getBoundingClientRect();
    const width = Math.max(320, bounds.width);
    const height = Math.max(300, bounds.height);
    this.renderer.resize(width, height);
    this.draw();
  }

  private draw(): void {
    this.renderer.render(
      this.car,
      this.raceElapsed,
      this.racing,
      this.input().steer,
      this.input().drift && Math.abs(this.car.speed) > 85,
    );
    this.renderRaceStats();
  }

  private renderRaceStats(): void {
    this.speedValue.textContent = `${Math.max(0, Math.round(Math.abs(this.car.speed) * 0.68))} km/h`;
    if (this.racing) {
      const completedLaps = Math.floor(this.raceProgress / this.track.points.length);
      const lapNumber = Math.min(LAP_COUNT, completedLaps + 1);
      this.lapValue.textContent = `${lapNumber} / ${LAP_COUNT}`;
      this.positionValue.textContent = `${getRacePosition(this.raceProgress, this.raceElapsed)} / 4`;
    } else {
      this.lapValue.textContent = this.save.wins > 0 ? `${this.save.wins} FINISHES` : "READY";
      this.positionValue.textContent = "—";
    }
    this.timerValue.textContent = `${formatTime(this.raceElapsed)} / ${
      this.bestTime ? formatTime(this.bestTime) : "—"
    }`;
    this.nitroFill.style.width = `${this.car.nitro}%`;
    this.driftValue.textContent = formatNumber(this.car.driftScore);
  }

  private renderGarage(): void {
    const upgrades = this.activeUpgrades;
    this.garageStats.textContent = `${this.activeProfile.name} · ${formatNumber(
      this.save.credits,
    )} CREDITS · ${this.save.wins} WINS · ENGINE ${upgrades.engine} / TIRES ${
      upgrades.tires
    } / TURBO ${upgrades.turbo}`;
    (["engine", "tires", "turbo"] as const).forEach((key, index) => {
      const level = upgrades[key];
      const baseCost = key === "engine" ? 250 : key === "tires" ? 200 : 300;
      const cost = Math.ceil(baseCost * 1.8 ** level);
      const button = this.upgradeButtons[index];
      if (!button) return;
      button.textContent = `UPGRADE ${level} → ${level + 1} · ${cost} C`;
      button.disabled = this.save.credits < cost;
    });
  }
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat("en", { maximumFractionDigits: 0 }).format(value);
}

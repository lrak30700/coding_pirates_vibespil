import { audioLevel, onSettingsChange } from "./settings";
import { renderWithSettings } from "./shared-graphics";
import * as THREE from "three";
import {
  node,
  readLibraryBest,
  saveLibraryBest,
  setupGame,
  type LibraryGame,
} from "./library-shared";
import "./dj-game.css";

export type Difficulty = "easy" | "normal" | "hard";
export type Judgement = "perfect" | "great" | "good" | "miss";
export type Song = { name: string; bpm: number; scale: readonly number[]; style: string };
export type ChartNote = { time: number; lane: number; length: number; scratch: boolean };
export const SONGS: readonly Song[] = [
  { name: "Neon Nights", bpm: 122, scale: [57, 60, 62, 64, 67], style: "HOUSE · A MINOR" },
  { name: "Bass Cathedral", bpm: 172, scale: [53, 56, 58, 60, 63], style: "DRUM & BASS · F MINOR" },
  { name: "Chrome Sunrise", bpm: 104, scale: [50, 53, 55, 57, 60], style: "SYNTHWAVE · D MINOR" },
];
const WINDOWS: Record<Difficulty, readonly number[]> = {
  easy: [70, 125, 190],
  normal: [50, 100, 155],
  hard: [35, 75, 120],
};
export const SET_BEATS = 320;
export function judgeTiming(deltaMs: number, difficulty: Difficulty): Judgement {
  const d = Math.abs(deltaMs),
    w = WINDOWS[difficulty];
  return d <= w[0]! ? "perfect" : d <= w[1]! ? "great" : d <= w[2]! ? "good" : "miss";
}
export function comboMultiplier(combo: number): number {
  return Math.min(8, 1 + Math.floor(Math.max(0, combo) / 10));
}
export function scoreForHit(judgement: Judgement, combo: number): number {
  return { perfect: 1000, great: 700, good: 400, miss: 0 }[judgement] * comboMultiplier(combo);
}
export function grooveTier(combo: number, accuracy: number): number {
  return Math.max(
    0,
    Math.min(5, Math.floor(Math.max(0, combo) / 8), Math.floor(Math.max(0, accuracy) / 16)),
  );
}
export function listenersDelta(
  current: number,
  judgement: Judgement,
  tier: number,
  dt: number,
): number {
  const change =
    judgement === "miss"
      ? -Math.max(3, current * 0.035)
      : { perfect: 3, great: 2, good: 1 }[judgement] * (1 + tier * 0.45);
  return Math.max(-current, Math.min(9999 - current, change * Math.max(0, dt)));
}
export function beatToSeconds(beat: number, bpm: number): number {
  return (beat * 60) / bpm;
}
export function laneNote(scale: readonly number[], lane: number, octave: number): number {
  const midi = (scale[((lane % scale.length) + scale.length) % scale.length] ?? 60) + octave * 12;
  return 440 * 2 ** ((midi - 69) / 12);
}
export function gradeFor(accuracy: number, peakListeners: number): string {
  return accuracy >= 95 && peakListeners >= 400
    ? "S"
    : accuracy >= 85 && peakListeners >= 150
      ? "A"
      : accuracy >= 70
        ? "B"
        : "C";
}
export function buildChart(song: Song, difficulty: Difficulty, seed: number): ChartNote[] {
  let state = (seed ^ song.bpm) >>> 0;
  const random = (): number => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const notes: ChartNote[] = [],
    last = [-10, -10, -10, -10];
  const base = { easy: 0.43, normal: 0.65, hard: 0.87 }[difficulty];
  for (let beat = 4; beat < SET_BEATS - 2; beat += 0.5) {
    const section = Math.floor(beat / 64);
    const density = [0.72, 0.95, 1, 0.62, 0.9][section] ?? 0.8;
    if (random() > base * density * (beat % 1 ? 0.6 : 1)) continue;
    const lane = Math.floor(random() * 4);
    if (beat - last[lane]! < 1) continue;
    const length = random() < 0.11 && beat < SET_BEATS - 6 ? 1.5 : 0;
    notes.push({ time: beat, lane, length, scratch: !length && random() < 0.1 });
    last[lane] = beat + length;
  }
  return notes;
}

const COLORS = [0x33e7ff, 0xd17cff, 0xff4ca6, 0xffc15e];
const boxGeometry = new THREE.BoxGeometry(1, 1, 1);
const sphereGeometry = new THREE.SphereGeometry(0.5, 8, 6);
const cylinderGeometry = new THREE.CylinderGeometry(1, 1, 0.1, 24);
const noteColors = COLORS.map((color) => new THREE.Color(color));
const materials = COLORS.map(
  (color) =>
    new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 1.4,
      roughness: 0.3,
    }),
);
const darkMaterial = new THREE.MeshStandardMaterial({
  color: 0x101329,
  metalness: 0.5,
  roughness: 0.35,
});
const crowdMaterial = new THREE.MeshStandardMaterial({ color: 0x8781bd, roughness: 0.8 });
const dummy = new THREE.Object3D();
const milestones = [
  [10, "OPEN MIC"],
  [50, "LOCAL FAVOURITE"],
  [150, "CLUB RESIDENT"],
  [400, "FESTIVAL HEADLINER"],
  [1000, "STADIUM LEGEND"],
] as const;

class DjGame implements LibraryGame {
  readonly element: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly status: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(48, 1, 0.1, 100);
  private readonly hud = node("div", "dj-hud");
  private readonly stats = node("div", "dj-stats");
  private readonly announcement = node("div", "dj-announcement");
  private readonly panel = node("div", "dj-panel");
  private readonly startButton = node("button", "dj-button dj-primary", "START SET");
  private readonly pauseButton = node("button", "dj-button", "PAUSE (P)");
  private readonly muteButton = node("button", "dj-button", "MUTE (M)");
  private readonly fullscreenButton = node("button", "dj-button", "FULLSCREEN (F)");
  private readonly trackSelect = node("select", "dj-select");
  private readonly difficultySelect = node("select", "dj-select");
  private readonly volume = node("input", "dj-volume");
  private readonly pads: HTMLButtonElement[] = [];
  private readonly notesMesh: THREE.InstancedMesh;
  private readonly holdMesh: THREE.InstancedMesh;
  private readonly crowd: THREE.InstancedMesh;
  private readonly heads: THREE.InstancedMesh;
  private readonly arms: THREE.InstancedMesh;
  private crowdShown = 0;
  private readonly bars: THREE.Mesh[] = [];
  private readonly platters: THREE.Mesh[] = [];
  private readonly spotlights: THREE.PointLight[] = [];
  private readonly lasers: THREE.Mesh[] = [];
  private readonly speakers: THREE.Mesh[] = [];
  private readonly keys = new Set<number>();
  private readonly holding = new Map<number, { end: number; oscillator: OscillatorNode | null }>();
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private duck: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private layers: GainNode[] = [];
  private timer = 0;
  private nextStep = 0;
  private origin = 0;
  private fallbackOrigin = 0;
  private pausedBeat = 0;
  private frame = 0;
  private active = false;
  private playing = false;
  private muted = false;
  private chart: ChartNote[] = [];
  private judged = new Set<number>();
  private song: Song = SONGS[0]!;
  private difficulty: Difficulty = "normal";
  private combo = 0;
  private maxCombo = 0;
  private score = 0;
  private points = 0;
  private attempts = 0;
  private listeners = 5;
  private peak = 5;
  private hype = 0;
  private dropUntil = 0;
  private tier = 0;
  private lastMilestone = 0;
  private previous = 0;
  private lastHud = 0;
  private best = readLibraryBest("starfall-dj-best");
  private wave = new Uint8Array(64);

  constructor(onBack: () => void) {
    const ui = setupGame(
      {
        mode: "dj",
        title: "Drop the Needle",
        eyebrow: "3D MUSIC · DJ BATTLE",
        instructions:
          "Play the notes on the line. Hold long notes; tap scratch notes. Fill hype to DROP. D F J K (or arrows), Space drop, P pause, M mute, Shift+F fullscreen.",
      },
      onBack,
    );
    this.element = ui.element;
    this.canvas = ui.canvas;
    this.status = ui.status;
    const viewport = node("div", "dj-viewport");
    this.canvas.replaceWith(viewport);
    viewport.append(this.canvas, this.hud, this.stats, this.announcement, this.panel);
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene.background = new THREE.Color(0x08091b);
    this.scene.fog = new THREE.Fog(0x08091b, 15, 42);
    this.camera.position.set(0, 9.5, 14);
    this.camera.lookAt(0, 0, -5);
    this.scene.add(new THREE.HemisphereLight(0xb7caff, 0x251133, 1.7));
    const light = new THREE.DirectionalLight(0xffffff, 1.6);
    light.position.set(2, 10, 4);
    this.scene.add(light);
    const mesh = (
      geometry: THREE.BufferGeometry,
      material: THREE.Material,
      x: number,
      y: number,
      z: number,
      sx: number,
      sy: number,
      sz: number,
    ): THREE.Mesh => {
      const object = new THREE.Mesh(geometry, material);
      object.position.set(x, y, z);
      object.scale.set(sx, sy, sz);
      this.scene.add(object);
      return object;
    };
    mesh(boxGeometry, darkMaterial, 0, -0.22, -4, 7.3, 0.3, 23);
    for (let lane = 0; lane < 5; lane++)
      mesh(boxGeometry, materials[lane % 4]!, (lane - 2) * 1.4, -0.02, -4, 0.035, 0.05, 22);
    mesh(boxGeometry, materials[0]!, 0, 0.03, 5, 5.7, 0.07, 0.12);
    for (let i = 0; i < 4; i++)
      mesh(boxGeometry, materials[i]!, (i - 1.5) * 1.4, 0.02, 5.65, 1.15, 0.1, 0.8);
    mesh(boxGeometry, darkMaterial, 0, 0.4, -18, 12, 0.8, 3);
    for (const x of [-2, 2]) {
      const platter = mesh(cylinderGeometry, darkMaterial, x, 0.88, -18, 1.1, 1, 1.1);
      this.platters.push(platter);
      mesh(boxGeometry, materials[x < 0 ? 0 : 2]!, x, 0.95, -18, 1.2, 0.04, 0.06);
    }
    for (let i = 0; i < 24; i++)
      this.bars.push(mesh(boxGeometry, materials[i % 4]!, (i - 11.5) * 0.45, 2, -21, 0.28, 1, 0.2));
    for (const x of [-8, 8]) {
      this.speakers.push(mesh(boxGeometry, darkMaterial, x, 2, -18, 2.2, 4, 2));
      const laser = mesh(boxGeometry, materials[x < 0 ? 0 : 2]!, x, 5, -14, 0.035, 0.035, 14);
      this.lasers.push(laser);
      for (const y of [1, 2.5, 3.5])
        mesh(sphereGeometry, materials[x < 0 ? 0 : 2]!, x, y, -16.95, 1.3, 1.3, 0.12);
      const spot = new THREE.PointLight(x < 0 ? 0x30ddff : 0xff36b8, 30, 22);
      spot.position.set(x, 6, -12);
      this.scene.add(spot);
      this.spotlights.push(spot);
    }
    for (let x = -6; x <= 6; x += 2)
      for (let z = -15; z <= -9; z += 2)
        mesh(boxGeometry, materials[(x + z + 24) % 4]!, x, -0.1, z, 1.8, 0.06, 1.8);
    this.notesMesh = new THREE.InstancedMesh(boxGeometry, materials[0], 256);
    this.notesMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.notesMesh.frustumCulled = false;
    this.scene.add(this.notesMesh);
    this.holdMesh = new THREE.InstancedMesh(boxGeometry, materials[0], 128);
    this.holdMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.holdMesh.frustumCulled = false;
    this.scene.add(this.holdMesh);
    this.crowd = new THREE.InstancedMesh(boxGeometry, crowdMaterial, 300);
    this.heads = new THREE.InstancedMesh(sphereGeometry, crowdMaterial, 300);
    this.crowd.frustumCulled = false;
    this.heads.frustumCulled = false;
    this.arms = new THREE.InstancedMesh(boxGeometry, crowdMaterial, 300);
    this.arms.frustumCulled = false;
    this.scene.add(this.crowd, this.heads, this.arms);
    mesh(boxGeometry, materials[0]!, 0, 3.2, -23, 3.4, 0.1, 0.1);
    mesh(boxGeometry, materials[0]!, -1.7, 1.6, -23, 0.1, 3.2, 0.1);
    mesh(boxGeometry, materials[0]!, 1.7, 1.6, -23, 0.1, 3.2, 0.1);
    this.panel.append(
      node("p", "dj-kicker", "YOUR SET STARTS HERE"),
      node("h3", "dj-panel-title", "Make the room move."),
      node(
        "p",
        "dj-copy",
        "Hit notes as they cross the glowing line. Hold the long ones, build a combo, and bring the music to life. Fill HYPE then hit DROP for double points.",
      ),
    );
    const choices = node("div", "dj-choices");
    SONGS.forEach((song, i) => {
      const option = node("option", "", `${song.name} · ${song.style} · ${song.bpm} BPM`);
      option.value = String(i);
      this.trackSelect.append(option);
    });
    for (const difficulty of ["easy", "normal", "hard"]) {
      const option = node("option", "", difficulty.toUpperCase());
      option.value = difficulty;
      this.difficultySelect.append(option);
    }
    this.difficultySelect.value = "normal";
    const trackLabel = node("label", "dj-field", "TRACK");
    trackLabel.append(this.trackSelect);
    const difficultyLabel = node("label", "dj-field", "DIFFICULTY");
    difficultyLabel.append(this.difficultySelect);
    choices.append(trackLabel, difficultyLabel);
    this.panel.append(choices, this.startButton);
    const actions = node("div", "dj-actions");
    const restart = node("button", "dj-button", "RESTART");
    const drop = node("button", "dj-button dj-drop", "DROP (SPACE)");
    this.volume.type = "range";
    this.volume.min = "0";
    this.volume.max = "1";
    this.volume.step = "0.01";
    this.volume.value = "0.7";
    this.volume.setAttribute("aria-label", "Music volume");
    const volumeLabel = node("label", "dj-volume-label", "VOLUME");
    volumeLabel.append(this.volume);
    for (const button of [
      this.startButton,
      this.pauseButton,
      this.muteButton,
      this.fullscreenButton,
      restart,
      drop,
    ])
      button.type = "button";
    actions.append(
      this.pauseButton,
      restart,
      this.muteButton,
      this.fullscreenButton,
      drop,
      volumeLabel,
    );
    const pads = node("div", "dj-pads");
    ["D / ←", "F / ↓", "J / ↑", "K / →"].forEach((label, lane) => {
      const button = node("button", `dj-pad dj-pad-${lane}`, label);
      button.type = "button";
      button.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        button.setPointerCapture(event.pointerId);
        this.press(lane);
      });
      const release = (): void => this.release(lane);
      button.addEventListener("pointerup", release);
      button.addEventListener("pointercancel", release);
      button.addEventListener("lostpointercapture", release);
      button.addEventListener("click", (event) => {
        if (!event.detail) {
          this.press(lane);
          window.setTimeout(release, 180);
        }
      });
      this.pads.push(button);
      pads.append(button);
    });
    ui.controls.append(actions, pads);
    this.startButton.addEventListener("click", () => this.start());
    restart.addEventListener("click", () => this.start());
    this.pauseButton.addEventListener("click", () => this.togglePause());
    this.muteButton.addEventListener("click", () => this.toggleMute());
    this.fullscreenButton.addEventListener("click", () => this.toggleFullscreen());
    drop.addEventListener("click", () => this.drop());
    this.volume.addEventListener("input", () => this.setVolume());
    onSettingsChange(() => this.setVolume());
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
    window.addEventListener("resize", this.resize);
    document.addEventListener("fullscreenchange", this.resize);
    this.updateHud();
  }
  activate(): void {
    this.active = true;
    this.previous = 0;
    this.resize();
    this.canvas.focus();
    if (!this.frame) this.frame = requestAnimationFrame(this.tick);
  }
  deactivate(): void {
    this.active = false;
    if (this.playing) this.pause();
    this.clearKeys();
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    if (document.fullscreenElement === this.element) void document.exitFullscreen();
  }
  private start(): void {
    if (!this.active) return;
    if (this.timer) window.clearInterval(this.timer);
    this.clearKeys();
    if (this.context) void this.context.close();
    this.context = null;
    this.layers = [];
    this.master = null;
    this.analyser = null;
    this.duck = null;
    this.song = SONGS[Number(this.trackSelect.value)] ?? SONGS[0]!;
    const selected = this.difficultySelect.value;
    this.difficulty = selected === "easy" || selected === "hard" ? selected : "normal";
    this.chart = buildChart(this.song, this.difficulty, 1729);
    this.judged.clear();
    this.combo = 0;
    this.maxCombo = 0;
    this.score = 0;
    this.points = 0;
    this.attempts = 0;
    this.listeners = 5;
    this.peak = 5;
    this.hype = 0;
    this.tier = 0;
    this.dropUntil = 0;
    this.lastMilestone = 0;
    this.pausedBeat = -4;
    this.nextStep = 0;
    try {
      this.context = this.setupAudio();
    } catch {
      this.context = null;
      this.status.textContent = "Audio unavailable; visual timing is still playable.";
    }
    this.origin = (this.context?.currentTime ?? 0) + beatToSeconds(4, this.song.bpm);
    this.fallbackOrigin = performance.now() / 1000 + beatToSeconds(4, this.song.bpm);
    this.playing = true;
    this.panel.hidden = true;
    this.pauseButton.textContent = "PAUSE (P)";
    this.announcement.textContent = "GET READY";
    this.status.textContent = this.context
      ? `${this.song.name} — get ready!`
      : `${this.song.name} — audio unavailable; visual timing is still playable.`;
    if (this.context) {
      void this.context.resume();
      this.timer = window.setInterval(() => this.schedule(), 25);
      this.schedule();
    }
    this.canvas.focus();
    this.updateHud();
  }
  private setupAudio(): AudioContext | null {
    if (typeof AudioContext === "undefined") return null;
    const context = new AudioContext();
    this.context = context;
    const master = context.createGain(),
      compressor = context.createDynamicsCompressor(),
      analyser = context.createAnalyser(),
      duck = context.createGain();
    const delay = context.createDelay(1),
      feedback = context.createGain(),
      wet = context.createGain();
    delay.delayTime.value = 0.19;
    feedback.gain.value = 0.22;
    wet.gain.value = 0.13;
    delay.connect(feedback);
    feedback.connect(delay);
    delay.connect(wet);
    wet.connect(compressor);
    duck.connect(compressor);
    compressor.connect(master);
    master.connect(analyser);
    analyser.connect(context.destination);
    analyser.fftSize = 128;
    this.master = master;
    this.duck = duck;
    this.analyser = analyser;
    this.wave = new Uint8Array(analyser.frequencyBinCount);
    this.setVolume();
    for (let i = 0; i < 6; i++) {
      const gain = context.createGain();
      gain.gain.value = i === 0 ? 1 : 0.0001;
      gain.connect(duck);
      gain.connect(delay);
      this.layers.push(gain);
    }
    return context;
  }
  private setVolume(): void {
    if (this.context && this.master)
      this.master.gain.setTargetAtTime(
        this.muted ? 0 : Number(this.volume.value) * 0.65 * audioLevel("music"),
        this.context.currentTime,
        0.03,
      );
  }
  private toggleMute(): void {
    this.muted = !this.muted;
    this.muteButton.textContent = this.muted ? "UNMUTE (M)" : "MUTE (M)";
    this.setVolume();
  }
  private tone(
    time: number,
    frequency: number,
    duration: number,
    layer: number,
    type: OscillatorType,
    volume: number,
    slide = 1,
  ): void {
    const context = this.context,
      target = this.layers[layer];
    if (!context || !target) return;
    const oscillator = context.createOscillator(),
      gain = context.createGain(),
      filter = context.createBiquadFilter();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(Math.max(20, frequency), time);
    oscillator.frequency.exponentialRampToValueAtTime(
      Math.max(20, frequency * slide),
      time + duration,
    );
    filter.type = "lowpass";
    filter.frequency.value = type === "sawtooth" ? 1100 + this.tier * 500 : 9000;
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(volume, time + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    oscillator.connect(filter);
    filter.connect(gain);
    gain.connect(target);
    oscillator.start(time);
    oscillator.stop(time + duration + 0.02);
  }
  private noise(
    time: number,
    duration: number,
    layer: number,
    volume: number,
    highpass: number,
  ): void {
    const context = this.context,
      target = this.layers[layer];
    if (!context || !target) return;
    const buffer = context.createBuffer(
        1,
        Math.ceil(context.sampleRate * duration),
        context.sampleRate,
      ),
      data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const source = context.createBufferSource(),
      gain = context.createGain(),
      filter = context.createBiquadFilter();
    source.buffer = buffer;
    filter.type = "highpass";
    filter.frequency.value = highpass;
    gain.gain.setValueAtTime(volume, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(target);
    source.start(time);
    source.stop(time + duration);
  }
  private schedule(): void {
    const context = this.context;
    if (!context || !this.playing) return;
    while (
      this.origin + beatToSeconds(this.nextStep / 2, this.song.bpm) < context.currentTime + 0.12 &&
      this.nextStep < SET_BEATS * 2
    ) {
      const step = this.nextStep++,
        beat = step / 2,
        time = this.origin + beatToSeconds(beat, this.song.bpm);
      if (time < context.currentTime - 0.05) continue;
      if (step % 2 === 0) {
        this.tone(time, 145, 0.18, 0, "sine", 0.8, 0.27);
        if (this.duck) {
          this.duck.gain.setValueAtTime(0.55, time);
          this.duck.gain.linearRampToValueAtTime(1, time + 0.17);
        }
      }
      this.noise(time, step % 2 ? 0.035 : 0.055, 0, 0.055, 6500);
      if (step % 4 === 2) this.noise(time, 0.15, 2, 0.18, 1400);
      if (step % 2 === 0)
        this.tone(
          time,
          laneNote(this.song.scale, Math.floor(beat / 4) % 4, -1),
          0.2,
          1,
          "sawtooth",
          0.13,
        );
      if (step % 16 === 0)
        for (const lane of [0, 1, 3])
          this.tone(
            time,
            laneNote(this.song.scale, (lane + Math.floor(beat / 32)) % 5, 0),
            beatToSeconds(6, this.song.bpm),
            2,
            "triangle",
            0.045,
          );
      if (step % 2 === 1)
        this.tone(
          time,
          laneNote(this.song.scale, (step * 3 + Math.floor(beat / 16)) % 5, 1),
          0.18,
          3,
          "square",
          0.045,
        );
      if (step % 4 === 0)
        this.tone(
          time,
          laneNote(this.song.scale, [0, 2, 3, 2, 1, 3, 4, 2][Math.floor(beat / 2) % 8]!, 1),
          0.3,
          4,
          "sawtooth",
          0.06,
        );
      if (step % 8 === 0) this.tone(time, laneNote(this.song.scale, 0, -2), 0.35, 5, "sine", 0.16);
      if (step % 32 === 0) this.noise(time, 0.8, 5, 0.12, 4000);
    }
  }
  private beat(): number {
    return this.playing
      ? ((this.context
          ? this.context.currentTime - this.origin
          : performance.now() / 1000 - this.fallbackOrigin) *
          this.song.bpm) /
          60
      : this.pausedBeat;
  }
  private pause(): void {
    if (!this.playing) return;
    this.pausedBeat = this.beat();
    this.playing = false;
    if (this.timer) window.clearInterval(this.timer);
    this.timer = 0;
    this.clearKeys();
    if (this.context) void this.context.suspend();
    this.pauseButton.textContent = "RESUME (P)";
    this.status.textContent = "Set paused.";
  }
  private togglePause(): void {
    if (!this.active || !this.chart.length || !this.panel.hidden) return;
    if (this.playing) {
      this.pause();
      return;
    }
    this.playing = true;
    this.fallbackOrigin = performance.now() / 1000 - beatToSeconds(this.pausedBeat, this.song.bpm);
    if (this.context) {
      void this.context.resume();
      this.timer = window.setInterval(() => this.schedule(), 25);
    }
    this.pauseButton.textContent = "PAUSE (P)";
    this.status.textContent = "Set resumed.";
  }
  private press(lane: number): void {
    if (!this.active || !this.playing || this.keys.has(lane)) return;
    this.keys.add(lane);
    this.pads[lane]?.classList.add("dj-pressed");
    const beat = this.beat();
    let found = -1,
      distance = Infinity;
    this.chart.forEach((note, i) => {
      if (note.lane !== lane || this.judged.has(i)) return;
      const d = Math.abs(note.time - beat);
      if (d < distance) {
        distance = d;
        found = i;
      }
    });
    const judgement = judgeTiming(beatToSeconds(distance, this.song.bpm) * 1000, this.difficulty);
    if (found < 0 || judgement === "miss") {
      this.applyJudgement("miss");
      return;
    }
    const note = this.chart[found]!;
    this.judged.add(found);
    this.applyJudgement(judgement);
    const now = this.context?.currentTime ?? 0;
    this.tone(
      now,
      laneNote(this.song.scale, lane, 1),
      note.scratch ? 0.12 : 0.3,
      0,
      note.scratch ? "sawtooth" : "triangle",
      0.16,
      note.scratch ? 1.8 : 1,
    );
    if (note.length) {
      let oscillator: OscillatorNode | null = null;
      if (this.context && this.layers[0]) {
        oscillator = this.context.createOscillator();
        const gain = this.context.createGain();
        oscillator.type = "triangle";
        oscillator.frequency.value = laneNote(this.song.scale, lane, 1);
        gain.gain.value = 0.055;
        oscillator.connect(gain);
        gain.connect(this.layers[0]);
        oscillator.start();
      }
      this.holding.set(lane, { end: note.time + note.length, oscillator });
    }
  }
  private release(lane: number): void {
    this.keys.delete(lane);
    this.pads[lane]?.classList.remove("dj-pressed");
    const hold = this.holding.get(lane);
    if (hold) {
      hold.oscillator?.stop();
      this.holding.delete(lane);
      if (this.playing && this.beat() < hold.end - 0.2) this.applyJudgement("miss");
    }
  }
  private clearKeys(): void {
    for (const lane of [...this.keys]) this.release(lane);
  }
  private applyJudgement(judgement: Judgement): void {
    this.attempts++;
    this.points += { perfect: 1, great: 0.8, good: 0.5, miss: 0 }[judgement];
    if (judgement === "miss") {
      this.combo = 0;
      this.hype = Math.max(0, this.hype - 10);
    } else {
      this.combo++;
      this.maxCombo = Math.max(this.maxCombo, this.combo);
      this.hype = Math.min(100, this.hype + (judgement === "perfect" ? 5 : 3));
      this.score += scoreForHit(judgement, this.combo) * (this.beat() < this.dropUntil ? 2 : 1);
    }
    this.tier = grooveTier(this.combo, this.accuracy());
    this.listeners = Math.max(
      0,
      Math.min(9999, this.listeners + listenersDelta(this.listeners, judgement, this.tier, 1)),
    );
    this.peak = Math.max(this.peak, this.listeners);
    const unlocked = milestones.filter(([count]) => this.listeners >= count).length;
    if (unlocked > this.lastMilestone) {
      this.lastMilestone = unlocked;
      this.announcement.textContent = `${milestones[unlocked - 1]?.[1]} UNLOCKED!`;
      if (this.context) this.noise(this.context.currentTime, 0.6, 0, 0.08, 700);
      this.status.textContent = this.announcement.textContent;
    } else {
      this.announcement.textContent = judgement.toUpperCase();
      this.status.textContent = `${judgement}, ${this.combo} combo, ${Math.floor(this.listeners)} listeners`;
    }
    this.updateLayers();
    this.updateHud();
  }
  private accuracy(): number {
    return this.attempts ? (this.points / this.attempts) * 100 : 100;
  }
  private updateLayers(): void {
    if (!this.context) return;
    const tier = this.beat() < this.dropUntil ? 5 : this.tier;
    this.layers.forEach((gain, i) =>
      gain.gain.setTargetAtTime(i <= tier ? 1 : 0.0001, this.context!.currentTime, 0.18),
    );
  }
  private drop(): void {
    if (!this.playing) return;
    if (this.hype < 100) {
      this.status.textContent = "Build more hype to drop!";
      return;
    }
    this.hype = 0;
    this.dropUntil = this.beat() + 8;
    this.announcement.textContent = "THE DROP · 2× SCORE";
    if (this.context) {
      const now = this.context.currentTime;
      this.noise(now, 0.9, 0, 0.16, 3000);
      for (let i = 0; i < 4; i++)
        this.tone(now + i * 0.12, laneNote(this.song.scale, i, 1), 0.12, 0, "sawtooth", 0.1, 1.4);
    }
    this.status.textContent = "Drop! Double score for eight beats.";
    this.updateLayers();
    this.updateHud();
  }
  private end(): void {
    this.playing = false;
    this.pausedBeat = SET_BEATS;
    if (this.timer) window.clearInterval(this.timer);
    this.timer = 0;
    this.clearKeys();
    if (this.context) void this.context.suspend();
    const peak = Math.floor(this.peak);
    if (peak > this.best) {
      this.best = peak;
      saveLibraryBest("starfall-dj-best", peak);
    }
    const grade = gradeFor(this.accuracy(), peak);
    this.panel.querySelector(".dj-kicker")!.textContent = "SET COMPLETE";
    this.panel.querySelector(".dj-panel-title")!.textContent =
      `GRADE ${grade} · THE CROWD IS YOURS`;
    this.panel.querySelector(".dj-copy")!.textContent =
      `Peak ${peak} listeners · ${this.maxCombo} max combo · ${this.accuracy().toFixed(1)}% accuracy · ${Math.floor(peak / 5)} followers gained · Best ${this.best}`;
    this.trackSelect.value = String((SONGS.indexOf(this.song) + 1) % SONGS.length);
    this.startButton.textContent = "PLAY NEXT TRACK";
    this.panel.hidden = false;
    this.status.textContent = `Set complete. Grade ${grade}, peak ${peak} listeners.`;
  }
  private updateHud(): void {
    this.hud.textContent = `◉ ${Math.floor(this.listeners).toLocaleString()} LISTENERS ${this.combo ? "↗" : "↘"}   ·   PEAK ${Math.floor(this.peak)}   ·   BEST ${this.best}`;
    this.stats.textContent = `${this.song.name.toUpperCase()}  /  ${Math.max(0, Math.floor(this.beat() / 4) + 1)} / 80 BARS\n${this.score.toLocaleString()} PTS   ·   ${this.combo} COMBO  ×${comboMultiplier(this.combo)}   ·   ${this.accuracy().toFixed(1)}%\nGROOVE ${this.tier}/5   ·   HYPE ${Math.floor(this.hype)}%${this.beat() < this.dropUntil ? "   ·   DROP ×2" : ""}`;
  }
  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (!this.active || event.repeat) return;
    const key = event.key.toLowerCase();
    if (event.target instanceof HTMLSelectElement || event.target instanceof HTMLInputElement)
      return;
    if (key === "f" && (event.shiftKey || !this.panel.hidden)) {
      event.preventDefault();
      this.toggleFullscreen();
      return;
    }
    if (event.target instanceof HTMLButtonElement) return;
    const lane = (
      {
        d: 0,
        a: 0,
        arrowleft: 0,
        f: 1,
        s: 1,
        arrowdown: 1,
        j: 2,
        arrowup: 2,
        k: 3,
        l: 3,
        arrowright: 3,
      } as Record<string, number>
    )[key];
    if (lane !== undefined) {
      event.preventDefault();
      this.press(lane);
    } else if (key === " ") {
      event.preventDefault();
      this.drop();
    } else if (key === "p") this.togglePause();
    else if (key === "m") this.toggleMute();
  };
  private readonly onKeyUp = (event: KeyboardEvent): void => {
    if (!this.active) return;
    const lane = (
      {
        d: 0,
        a: 0,
        arrowleft: 0,
        f: 1,
        s: 1,
        arrowdown: 1,
        j: 2,
        arrowup: 2,
        k: 3,
        l: 3,
        arrowright: 3,
      } as Record<string, number>
    )[event.key.toLowerCase()];
    if (lane !== undefined) this.release(lane);
  };
  private readonly onBlur = (): void => {
    if (this.active && this.playing) this.pause();
  };
  private toggleFullscreen(): void {
    if (!this.active) return;
    if (document.fullscreenElement === this.element) {
      void document.exitFullscreen();
      return;
    }
    if (!this.element.requestFullscreen) {
      this.status.textContent = "Fullscreen is unavailable in this browser.";
      return;
    }
    void this.element.requestFullscreen().catch(() => {
      this.status.textContent = "Fullscreen was blocked by the browser.";
    });
  }
  private readonly resize = (): void => {
    if (!this.active) return;
    const width = Math.max(1, this.canvas.clientWidth || 900),
      height = Math.max(260, Math.min(window.innerHeight * 0.68, width * 0.64));
    this.canvas.style.height = `${height}px`;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.fullscreenButton.textContent =
      document.fullscreenElement === this.element
        ? "EXIT FULLSCREEN (SHIFT+F)"
        : "FULLSCREEN (SHIFT+F)";
  };
  private readonly tick = (time: number): void => {
    this.frame = 0;
    if (!this.active) return;
    const dt = this.previous ? Math.min((time - this.previous) / 1000, 0.05) : 0;
    this.previous = time;
    const beat = this.beat();
    if (this.playing) {
      for (let i = 0; i < this.chart.length; i++) {
        const note = this.chart[i]!;
        if (
          !this.judged.has(i) &&
          beatToSeconds(beat - note.time, this.song.bpm) * 1000 > WINDOWS[this.difficulty][2]!
        ) {
          this.judged.add(i);
          this.applyJudgement("miss");
        }
      }
      for (const [lane, hold] of this.holding)
        if (beat >= hold.end) {
          hold.oscillator?.stop();
          this.holding.delete(lane);
          this.score += 500 * comboMultiplier(this.combo);
        }
      if (this.dropUntil && beat >= this.dropUntil) {
        this.dropUntil = 0;
        this.updateLayers();
      }
      if (beat >= SET_BEATS) this.end();
    }
    let noteCount = 0,
      holdCount = 0;
    this.chart.forEach((note, i) => {
      if (this.judged.has(i)) return;
      const z = 5 - (note.time - beat) * 1.2;
      if (z < -15 || z > 6 || noteCount >= 256) return;
      dummy.position.set((note.lane - 1.5) * 1.4, 0.22, z);
      dummy.scale.set(note.scratch ? 0.7 : 1.02, 0.3, note.scratch ? 0.42 : 0.6);
      dummy.rotation.set(0, note.scratch ? Math.PI / 4 : 0, 0);
      dummy.updateMatrix();
      this.notesMesh.setMatrixAt(noteCount, dummy.matrix);
      this.notesMesh.setColorAt(noteCount++, noteColors[note.lane] ?? noteColors[0]!);
      if (note.length && holdCount < 128) {
        dummy.position.z = z - note.length * 0.6;
        dummy.scale.set(0.35, 0.12, note.length * 1.2);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        this.holdMesh.setMatrixAt(holdCount, dummy.matrix);
        this.holdMesh.setColorAt(holdCount++, noteColors[note.lane] ?? noteColors[0]!);
      }
    });
    this.notesMesh.count = noteCount;
    this.holdMesh.count = holdCount;
    this.notesMesh.instanceMatrix.needsUpdate = true;
    this.holdMesh.instanceMatrix.needsUpdate = true;
    if (this.notesMesh.instanceColor) this.notesMesh.instanceColor.needsUpdate = true;
    if (this.holdMesh.instanceColor) this.holdMesh.instanceColor.needsUpdate = true;
    const targetPeople = Math.min(300, this.listeners);
    this.crowdShown += Math.max(-dt * 15, Math.min(dt * 15, targetPeople - this.crowdShown));
    const people = Math.min(300, Math.ceil(Math.max(this.crowdShown, targetPeople)));
    this.crowd.count = people;
    this.heads.count = people;
    this.arms.count = people;
    for (let i = 0; i < people; i++) {
      const side = i % 2 ? 1 : -1,
        row = Math.floor(i / 20),
        x = side * (4.1 + (i % 10) * 0.48),
        z = 4 - row * 1.25,
        bob = Math.sin(beat * Math.PI * 2 + i * 0.7) * (this.beat() < this.dropUntil ? 0.3 : 0.1);
      const arrival = Math.max(0, Math.min(1, this.crowdShown - i));
      dummy.rotation.set(0, Math.sin(beat + i) * 0.2, 0);
      dummy.position.set(x * arrival, 0.7 + bob, -23 + (z + 23) * arrival);
      dummy.scale.set(0.38, 1.1, 0.27);
      dummy.updateMatrix();
      this.crowd.setMatrixAt(i, dummy.matrix);
      dummy.position.y = 1.45 + bob;
      dummy.scale.set(0.4, 0.4, 0.4);
      dummy.updateMatrix();
      this.heads.setMatrixAt(i, dummy.matrix);
      dummy.position.x += 0.3;
      dummy.position.y = 1.3 + bob;
      dummy.rotation.z = Math.sin(beat * 2 + i) * 0.5 + (this.tier >= 3 ? 1 : 0.4);
      dummy.scale.set(0.18, 0.8, 0.18);
      dummy.updateMatrix();
      this.arms.setMatrixAt(i, dummy.matrix);
    }
    this.crowd.instanceMatrix.needsUpdate = true;
    this.heads.instanceMatrix.needsUpdate = true;
    this.arms.instanceMatrix.needsUpdate = true;
    if (this.analyser && this.playing) this.analyser.getByteFrequencyData(this.wave);
    this.bars.forEach((bar, i) => {
      const power =
        this.analyser && this.playing
          ? (this.wave[i] ?? 0) / 255
          : 0.25 + 0.2 * Math.sin(time / 300 + i);
      bar.scale.y = 0.3 + power * 4;
      bar.position.y = 1.2 + bar.scale.y / 2;
    });
    this.lasers.forEach((laser, i) => {
      laser.visible = this.tier >= 2 || this.lastMilestone >= 2 || beat < this.dropUntil;
      laser.rotation.y = Math.sin(time / 650 + i * 2) * (0.25 + this.tier * 0.1);
    });
    this.speakers.forEach((speaker) => {
      speaker.scale.x = 2.2 * (1 + Math.max(0, Math.sin(beat * Math.PI * 2)) * 0.05);
    });
    this.platters.forEach((platter) => {
      platter.rotation.y += dt * 2;
    });
    this.spotlights.forEach((spot, i) => {
      spot.position.x = (i ? 1 : -1) * (7 + Math.sin(time / 900 + i) * 2);
      spot.intensity = 20 + this.tier * 9 + (beat < this.dropUntil ? 40 : 0);
    });
    if (time - this.lastHud > 200) {
      this.lastHud = time;
      this.updateHud();
    }
    renderWithSettings(this.renderer, this.scene, this.camera);
    this.frame = requestAnimationFrame(this.tick);
  };
}
export function createDjGame(onBack: () => void): LibraryGame {
  return new DjGame(onBack);
}

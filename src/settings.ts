export type GraphicsTier = "high" | "low" | "very-low";
export type Settings = {
  theme: "dark" | "light";
  graphics: GraphicsTier;
  resolution: number;
  brightness: number;
  contrast: number;
  uiScale: number;
  reducedMotion: boolean;
  masterVolume: number;
  musicVolume: number;
  sfxVolume: number;
  muted: boolean;
  musicMuted: boolean;
  sfxMuted: boolean;
  fov: number;
  sensitivity: number;
  invertY: boolean;
  showFps: boolean;
  cameraShake: boolean;
  motionBlur: boolean;
  particles: boolean;
  colorGrade: boolean;
  highContrast: boolean;
};

export const SETTINGS_KEY = "starfall-arcade-settings-v1";
export const DEFAULT_SETTINGS: Readonly<Settings> = {
  theme: "dark",
  graphics: "high",
  resolution: 1,
  brightness: 1,
  contrast: 1,
  uiScale: 1,
  reducedMotion: false,
  masterVolume: 1,
  musicVolume: 1,
  sfxVolume: 1,
  muted: false,
  musicMuted: false,
  sfxMuted: false,
  fov: 72,
  sensitivity: 0.7,
  invertY: false,
  showFps: false,
  cameraShake: true,
  motionBlur: true,
  particles: true,
  colorGrade: true,
  highContrast: false,
};

export function parseSettings(value: unknown): Settings {
  const data = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const number = (key: string, fallback: number, min: number, max: number): number =>
    typeof data[key] === "number" && Number.isFinite(data[key])
      ? Math.min(max, Math.max(min, data[key]))
      : fallback;
  return {
    theme: data.theme === "light" ? "light" : "dark",
    graphics: data.graphics === "low" || data.graphics === "very-low" ? data.graphics : "high",
    resolution: number("resolution", 1, 0.5, 1),
    brightness: number("brightness", 1, 0.5, 1.5),
    contrast: number("contrast", 1, 0.5, 1.5),
    uiScale: number("uiScale", 1, 0.8, 1.3),
    reducedMotion: data.reducedMotion === true,
    masterVolume: number("masterVolume", 1, 0, 1),
    musicVolume: number("musicVolume", 1, 0, 1),
    sfxVolume: number("sfxVolume", 1, 0, 1),
    muted: data.muted === true,
    musicMuted: data.musicMuted === true,
    sfxMuted: data.sfxMuted === true,
    fov: number("fov", 72, 50, 100),
    sensitivity: number("sensitivity", 0.7, 0.3, 2.5),
    invertY: data.invertY === true,
    showFps: data.showFps === true,
    cameraShake: data.cameraShake !== false,
    motionBlur: data.motionBlur !== false,
    particles: data.particles !== false,
    colorGrade: data.colorGrade !== false,
    highContrast: data.highContrast === true,
  };
}

function load(): Settings {
  try {
    const saved = window.localStorage.getItem(SETTINGS_KEY);
    if (saved) return parseSettings(JSON.parse(saved) as unknown);
    return parseSettings({ theme: window.localStorage.getItem("starfall-arcade-theme") });
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}
let current = load();
const listeners = new Set<(settings: Readonly<Settings>) => void>();
export function getSettings(): Readonly<Settings> {
  return { ...current };
}
export function updateSettings(update: Partial<Settings>): void {
  current = parseSettings({ ...current, ...update });
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(current));
  } catch {
    // Settings still apply for the current session when storage is blocked.
  }
  for (const listener of listeners) listener(getSettings());
}
export function onSettingsChange(listener: (settings: Readonly<Settings>) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function audioLevel(kind: "music" | "sfx"): number {
  return current.muted || (kind === "music" ? current.musicMuted : current.sfxMuted)
    ? 0
    : current.masterVolume * (kind === "music" ? current.musicVolume : current.sfxVolume);
}

let clearingProgress = false;
export function isClearingProgress(): boolean {
  return clearingProgress;
}

/** Delete only this arcade's saves; callers should reload immediately afterwards. */
export function clearGameProgress(): void {
  clearingProgress = true;
  try {
    const storage = window.localStorage;
    const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index));
    for (const key of keys) {
      if (
        key &&
        key !== SETTINGS_KEY &&
        key !== "starfall-arcade-theme" &&
        (key.startsWith("starfall-arcade-") ||
          key === "starfall-dino-best" ||
          key === "starfall-dj-best" ||
          key === "neon-coast-nights-v1")
      ) {
        storage.removeItem(key);
      }
    }
  } catch (error) {
    clearingProgress = false;
    throw error;
  }
}

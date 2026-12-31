import {
  DEFAULT_SETTINGS,
  clearGameProgress,
  getSettings,
  onSettingsChange,
  updateSettings,
  type Settings,
} from "./settings";

export function createSettingsDialog(host: HTMLElement): HTMLButtonElement {
  const trigger = document.createElement("button");
  trigger.className = "theme-toggle";
  trigger.type = "button";
  trigger.textContent = "SETTINGS";
  trigger.setAttribute("aria-haspopup", "dialog");
  const dialog = document.createElement("dialog");
  dialog.className = "settings-dialog";
  dialog.setAttribute("aria-labelledby", "settings-title");
  const title = document.createElement("h2");
  title.id = "settings-title";
  title.textContent = "Settings";
  const form = document.createElement("div");
  form.className = "settings-form";
  const controls: { sync: (settings: Readonly<Settings>) => void }[] = [];
  function select<K extends "theme" | "graphics">(
    key: K,
    label: string,
    options: [string, string][],
  ): void {
    const wrapper = document.createElement("label");
    wrapper.textContent = label;
    const input = document.createElement("select");
    for (const [value, text] of options) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = text;
      input.append(option);
    }
    input.addEventListener("change", () => updateSettings({ [key]: input.value }));
    wrapper.append(input);
    form.append(wrapper);
    controls.push({
      sync: (settings) => {
        input.value = settings[key];
      },
    });
  }
  function range(
    key:
      | "resolution"
      | "brightness"
      | "contrast"
      | "uiScale"
      | "masterVolume"
      | "musicVolume"
      | "sfxVolume"
      | "fov"
      | "sensitivity",
    label: string,
    min: number,
    max: number,
  ): void {
    const wrapper = document.createElement("label");
    wrapper.textContent = label;
    const input = document.createElement("input");
    input.type = "range";
    input.min = String(min);
    input.max = String(max);
    input.step = key === "fov" ? "1" : "0.05";
    const output = document.createElement("output");
    input.addEventListener("input", () => updateSettings({ [key]: Number(input.value) }));
    wrapper.append(input, output);
    form.append(wrapper);
    controls.push({
      sync: (settings) => {
        input.value = String(settings[key]);
        output.textContent =
          key === "fov" ? `${settings[key]}°` : `${Math.round(settings[key] * 100)}%`;
      },
    });
  }
  select("theme", "Theme", [
    ["dark", "Dark"],
    ["light", "Light"],
  ]);
  select("graphics", "Graphics", [
    ["high", "High"],
    ["low", "Low"],
    ["very-low", "Very low"],
  ]);
  const qualityNote = document.createElement("p");
  qualityNote.textContent =
    "High turns on every 3D effect, Low keeps noise, surface detail, sky, soft shadows and color grade, and Very low turns them all off. Changes apply immediately; progress reset reloads the arcade.";
  form.append(qualityNote);
  range("resolution", "3D resolution scale", 0.5, 1);
  range("fov", "FOV baseline (72° neutral)", 50, 100);
  range("sensitivity", "Mouse sensitivity (Neon Siege)", 0.3, 2.5);
  range("brightness", "Game brightness", 0.5, 1.5);
  range("contrast", "Game contrast", 0.5, 1.5);
  range("uiScale", "UI text scale", 0.8, 1.3);
  range("masterVolume", "Master volume", 0, 1);
  range("musicVolume", "Music volume", 0, 1);
  range("sfxVolume", "Sound effects volume", 0, 1);
  function checkbox(
    key:
      | "muted"
      | "musicMuted"
      | "sfxMuted"
      | "reducedMotion"
      | "invertY"
      | "showFps"
      | "cameraShake"
      | "motionBlur"
      | "particles"
      | "colorGrade"
      | "highContrast",
    label: string,
  ): void {
    const wrapper = document.createElement("label");
    const input = document.createElement("input");
    input.type = "checkbox";
    input.addEventListener("change", () => updateSettings({ [key]: input.checked }));
    wrapper.append(input, document.createTextNode(` ${label}`));
    form.append(wrapper);
    controls.push({
      sync: (settings) => {
        input.checked = settings[key];
      },
    });
  }
  checkbox("muted", "Mute all audio");
  checkbox("musicMuted", "Mute music");
  checkbox("sfxMuted", "Mute sound effects");
  checkbox("showFps", "Show browser frame rate");
  checkbox("invertY", "Invert mouse Y (Neon Siege)");
  checkbox("cameraShake", "Camera shake (Dino and Neon Coast Nights)");
  checkbox("motionBlur", "Motion blur (High graphics)");
  checkbox("particles", "Particles (High graphics)");
  checkbox("colorGrade", "Color grade");
  checkbox("reducedMotion", "Reduce motion");
  checkbox("highContrast", "High contrast UI");
  const reset = document.createElement("button");
  reset.type = "button";
  reset.textContent = "Reset settings";
  reset.addEventListener("click", () => updateSettings(DEFAULT_SETTINGS));
  const fullscreen = document.createElement("button");
  fullscreen.type = "button";
  fullscreen.textContent = "Toggle fullscreen";
  fullscreen.addEventListener("click", () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen();
  });
  const resetProgress = document.createElement("button");
  resetProgress.type = "button";
  resetProgress.textContent = "Reset game progress";
  resetProgress.addEventListener("click", () => {
    if (!window.confirm("Delete all arcade game progress and reload? This cannot be undone."))
      return;
    try {
      clearGameProgress();
      window.location.reload();
    } catch {
      window.alert("Progress could not be reset because storage is unavailable.");
    }
  });
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "Close";
  close.addEventListener("click", () => dialog.close());
  dialog.append(title, form, fullscreen, resetProgress, reset, close);
  host.append(dialog);
  const fps = document.createElement("output");
  fps.className = "settings-fps";
  fps.setAttribute("aria-label", "Browser frame rate");
  host.append(fps);
  let frame = 0;
  let count = 0;
  let start = 0;
  function measure(time: number): void {
    if (!getSettings().showFps) {
      frame = 0;
      return;
    }
    if (!start) start = time;
    count++;
    if (time - start >= 1000) {
      fps.textContent = `${Math.round((count * 1000) / (time - start))} FPS`;
      count = 0;
      start = time;
    }
    frame = requestAnimationFrame(measure);
  }
  document.addEventListener("fullscreenchange", () => {
    const container = document.fullscreenElement ?? host;
    container.append(trigger, dialog, fps);
  });
  trigger.addEventListener("click", () => {
    if (!dialog.open) dialog.showModal();
  });
  dialog.addEventListener("keydown", (event) => {
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      dialog.close();
    }
  });
  dialog.addEventListener("close", () => trigger.focus());
  function sync(settings: Readonly<Settings>): void {
    document.documentElement.dataset.theme = settings.theme;
    document.documentElement.dataset.reducedMotion = String(settings.reducedMotion);
    document.documentElement.dataset.highContrast = String(settings.highContrast);
    document.documentElement.dataset.graphics = settings.graphics;
    document.documentElement.dataset.particles = String(settings.particles);
    document.documentElement.dataset.colorGrade = String(
      settings.colorGrade && settings.graphics !== "very-low",
    );
    fps.hidden = !settings.showFps;
    if (settings.showFps && !frame) {
      start = 0;
      count = 0;
      frame = requestAnimationFrame(measure);
    }
    document.documentElement.style.setProperty("--game-brightness", String(settings.brightness));
    document.documentElement.style.setProperty("--game-contrast", String(settings.contrast));
    document.documentElement.style.fontSize = `${settings.uiScale * 100}%`;
    for (const control of controls) control.sync(settings);
  }
  onSettingsChange(sync);
  sync(getSettings());
  return trigger;
}

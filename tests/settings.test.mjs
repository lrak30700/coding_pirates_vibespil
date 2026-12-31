import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllGlobals());

describe("shared settings", () => {
  it("validates stored values, bounds numeric settings and migrates the old theme", async () => {
    vi.stubGlobal("window", {
      localStorage: { getItem: (key) => (key === "starfall-arcade-theme" ? "light" : null) },
    });
    const { getSettings, parseSettings } = await import("../src/settings.ts");
    expect(getSettings().theme).toBe("light");
    expect(
      parseSettings({
        graphics: "invalid",
        brightness: 99,
        resolution: -1,
        contrast: NaN,
        reducedMotion: "yes",
      }),
    ).toMatchObject({
      graphics: "high",
      brightness: 1.5,
      resolution: 0.5,
      contrast: 1,
      reducedMotion: false,
    });
  });
  it("independently mutes music and sound effects", async () => {
    vi.stubGlobal("window", { localStorage: { getItem: () => null, setItem: vi.fn() } });
    const { audioLevel, updateSettings } = await import("../src/settings.ts");
    updateSettings({ masterVolume: 0.5, musicVolume: 0.4, sfxVolume: 0.8, musicMuted: true });
    expect(audioLevel("music")).toBe(0);
    expect(audioLevel("sfx")).toBe(0.4);
    updateSettings({ musicMuted: false, sfxMuted: true });
    expect(audioLevel("music")).toBe(0.2);
    expect(audioLevel("sfx")).toBe(0);
    updateSettings({ muted: true });
    expect(audioLevel("music")).toBe(0);
  });
  it("clears arcade saves without deleting settings or unrelated data", async () => {
    const values = new Map([
      ["starfall-arcade-settings-v1", "{}"],
      ["starfall-arcade-clicker-v1", "progress"],
      ["starfall-dino-best", "5"],
      ["neon-coast-nights-v1", "progress"],
      ["unrelated", "keep"],
    ]);
    const storage = {
      get length() {
        return values.size;
      },
      key: (index) => [...values.keys()][index] ?? null,
      getItem: (key) => values.get(key) ?? null,
      removeItem: (key) => values.delete(key),
    };
    vi.stubGlobal("window", { localStorage: storage });
    const { clearGameProgress, isClearingProgress } = await import("../src/settings.ts");
    clearGameProgress();
    expect(isClearingProgress()).toBe(true);
    expect([...values.keys()]).toEqual(["starfall-arcade-settings-v1", "unrelated"]);
  });
  it("notifies listeners, persists updates and survives blocked storage", async () => {
    const store = { getItem: vi.fn(() => null), setItem: vi.fn() };
    vi.stubGlobal("window", { localStorage: store });
    const { getSettings, updateSettings, onSettingsChange } = await import("../src/settings.ts");
    const listener = vi.fn();
    const unsubscribe = onSettingsChange(listener);
    updateSettings({ graphics: "very-low", resolution: 0.7 });
    expect(listener).toHaveBeenCalledWith(
      expect.objectContaining({ graphics: "very-low", resolution: 0.7 }),
    );
    expect(JSON.parse(store.setItem.mock.calls[0][1]).graphics).toBe("very-low");
    unsubscribe();
    store.setItem.mockImplementation(() => {
      throw new Error("denied");
    });
    expect(() => updateSettings({ theme: "light" })).not.toThrow();
    expect(getSettings().theme).toBe("light");
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe("renderer controls", () => {
  it("updates only when quality or resolution changes, and restores shadows", async () => {
    vi.stubGlobal("window", { localStorage: { getItem: () => null, setItem: vi.fn() } });
    const { updateSettings } = await import("../src/settings.ts");
    const { renderWithSettings } = await import("../src/shared-graphics.ts");
    const renderer = {
      shadowMap: { enabled: true, needsUpdate: false },
      getPixelRatio: () => 2,
      getSize: (target) => target.set(640, 480),
      setPixelRatio: vi.fn(),
      setSize: vi.fn(),
      render: vi.fn(),
    };
    renderWithSettings(renderer, {}, {});
    renderWithSettings(renderer, {}, {});
    expect(renderer.setSize).toHaveBeenCalledTimes(1);
    updateSettings({ graphics: "very-low", resolution: 0.5 });
    renderWithSettings(renderer, {}, {});
    expect(renderer.shadowMap.enabled).toBe(false);
    expect(renderer.setPixelRatio).toHaveBeenLastCalledWith(0.65);
    updateSettings({ graphics: "high", resolution: 1 });
    renderWithSettings(renderer, {}, {});
    expect(renderer.shadowMap.enabled).toBe(true);
    expect(renderer.setPixelRatio).toHaveBeenLastCalledWith(2);
    expect(renderer.render).toHaveBeenCalledTimes(4);
  });
  it("reapplies the chosen quality after a game resets its pixel ratio", async () => {
    vi.stubGlobal("window", { localStorage: { getItem: () => null, setItem: vi.fn() } });
    const { updateSettings } = await import("../src/settings.ts");
    const { renderWithSettings } = await import("../src/shared-graphics.ts");
    let ratio = 2;
    const renderer = {
      shadowMap: {},
      getPixelRatio: () => ratio,
      getSize: (target) => target.set(640, 480),
      setPixelRatio: (value) => (ratio = value),
      setSize: vi.fn(),
      render: vi.fn(),
    };
    updateSettings({ graphics: "low", resolution: 0.5 });
    renderWithSettings(renderer, {}, {});
    renderer.setPixelRatio(1.5);
    renderWithSettings(renderer, {}, {});
    expect(ratio).toBeCloseTo(0.6);
  });
});

describe("shared scene effects", () => {
  it("restores material maps across quality changes and disposal", async () => {
    vi.stubGlobal("window", { localStorage: { getItem: () => null, setItem: vi.fn() } });
    const THREE = await import("three");
    const { updateSettings } = await import("../src/settings.ts");
    const { renderWithSettings, disposeSharedGraphics } = await import("../src/shared-graphics.ts");
    const renderer = {
      shadowMap: { enabled: true },
      getPixelRatio: () => 1,
      getSize: (target) => target.set(640, 480),
      setPixelRatio: vi.fn(),
      setSize: vi.fn(),
      render: vi.fn(),
    };
    const scene = new THREE.Scene();
    const material = new THREE.MeshStandardMaterial();
    scene.add(new THREE.Mesh(new THREE.BoxGeometry(), material));
    const camera = new THREE.PerspectiveCamera();
    renderWithSettings(renderer, scene, camera);
    expect(material.normalMap).not.toBeNull();
    expect(material.roughnessMap).not.toBeNull();
    updateSettings({ graphics: "low" });
    renderWithSettings(renderer, scene, camera);
    expect(material.normalMap).not.toBeNull();
    expect(material.roughnessMap).toBeNull();
    updateSettings({ graphics: "very-low" });
    renderWithSettings(renderer, scene, camera);
    expect(material.normalMap).toBeNull();
    updateSettings({ graphics: "high" });
    renderWithSettings(renderer, scene, camera);
    disposeSharedGraphics(renderer);
    expect(material.normalMap).toBeNull();
    expect(material.roughnessMap).toBeNull();
  });

  it("adjusts the perspective FOV for a frame and restores it even on failure", async () => {
    vi.stubGlobal("window", { localStorage: { getItem: () => null, setItem: vi.fn() } });
    const THREE = await import("three");
    const { updateSettings } = await import("../src/settings.ts");
    const { renderWithFov } = await import("../src/shared-graphics.ts");
    const camera = new THREE.PerspectiveCamera(60);
    updateSettings({ fov: 90 });
    expect(() =>
      renderWithFov(camera, () => {
        expect(camera.fov).toBe(78);
        throw new Error("render failure");
      }),
    ).toThrow("render failure");
    expect(camera.fov).toBe(60);
  });
});

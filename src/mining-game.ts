import { renderWithSettings } from "./shared-graphics";
import * as THREE from "three";
import { node, setupGame, type LibraryGame } from "./library-shared";

type Ore = { name: string; color: string; value: number; hardness: number; sector: number };
export const ORES: readonly Ore[] = [
  { name: "Iron", color: "#a9b5c5", value: 12, hardness: 1, sector: 0 },
  { name: "Copper", color: "#e8965e", value: 18, hardness: 1.2, sector: 0 },
  { name: "Ice", color: "#82eaff", value: 22, hardness: 1.3, sector: 0 },
  { name: "Gold", color: "#ffd36a", value: 40, hardness: 1.7, sector: 1 },
  { name: "Platinum", color: "#d8dcff", value: 60, hardness: 2, sector: 1 },
  { name: "Crystal", color: "#d888ff", value: 90, hardness: 2.5, sector: 2 },
  { name: "Ancient artifact", color: "#ff78c8", value: 150, hardness: 3, sector: 2 },
];
export const SECTORS = ["Home Belt", "Aurora Expanse", "Void Frontier"] as const;
export function sectorForLevel(level: number): number {
  return level >= 5 ? 2 : level >= 3 ? 1 : 0;
}
export function levelForMiningXp(xp: number): number {
  return 1 + Math.floor(Math.sqrt(Math.max(0, xp) / 100));
}
export function miningShot(charge: number, laser: number, hardness: number): number {
  return (Math.max(0, Math.min(1, charge)) * (1 + laser * 0.6)) / hardness;
}
export function collectOre(amount: number, used: number, capacity: number): number {
  return Math.max(0, Math.min(amount, capacity - used));
}
export function contractReward(collected: number, goal: number): number {
  return collected >= goal ? 300 + goal * 25 : 0;
}

type Rock = { mesh: THREE.Group; ore: Ore; health: number; scanned: boolean; spin: number };
type Upgrade = "laser" | "cargo" | "shields" | "scanner";
const UPGRADE_NAMES: Record<Upgrade, string> = {
  laser: "Mining laser",
  cargo: "Cargo hold",
  shields: "Shields",
  scanner: "Scanner",
};
function button(label: string, action: () => void): HTMLButtonElement {
  const b = node("button", "mining-button", label);
  b.type = "button";
  b.addEventListener("click", action);
  return b;
}

class MiningGame implements LibraryGame {
  readonly element: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly status: HTMLElement;
  private readonly hud = node("div", "mining-hud");
  private readonly panel = node("section", "mining-panel");
  private readonly meter = node("div", "mining-meter");
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(55, 1, 0.1, 600);
  private readonly renderer: THREE.WebGLRenderer;
  private readonly ship = new THREE.Group();
  private readonly beam: THREE.Line;
  private readonly rocks: Rock[] = [];
  private readonly keys = new Set<string>();
  private readonly fullButton: HTMLButtonElement;
  private active = false;
  private frame = 0;
  private previous = 0;
  private time = 0;
  private sector = 0;
  private xp = 0;
  private credits = 100;
  private upgrades: Record<Upgrade, number> = { laser: 0, cargo: 0, shields: 0, scanner: 0 };
  private cargo: Record<string, number> = {};
  private discovered = new Set<string>();
  private hull = 100;
  private heat = 0;
  private energy = 100;
  private charge = 0;
  private yaw = 0;
  private beamTime = 0;
  private contractTime = 0;
  private contractCollected = 0;
  private hazardCooldown = 0;
  private panelOpen = false;

  constructor(onBack: () => void) {
    const ui = setupGame(
      {
        mode: "mining",
        title: "Stellar Prospector",
        eyebrow: "3D SPACE MINING · EXPLORATION",
        instructions:
          "W/S thrust · A/D steer · Hold and release Space to mine · E scan · B dock/shop · J codex · 1–3 sectors · F fullscreen · R restart.",
      },
      onBack,
    );
    this.element = ui.element;
    this.canvas = ui.canvas;
    this.status = ui.status;
    const viewport = node("div", "mining-viewport");
    this.canvas.replaceWith(viewport);
    viewport.append(this.canvas);
    const top = node("div", "mining-top");
    const actions = node("div", "mining-actions");
    this.fullButton = button("FULLSCREEN · F", () => this.fullscreen());
    actions.append(
      button("DOCK / SHOP · B", () => this.openShop()),
      button("CODEX · J", () => this.openCodex()),
      button("CONTRACT", () => this.startContract()),
      this.fullButton,
    );
    top.append(this.hud, actions);
    this.panel.hidden = true;
    viewport.append(top, this.meter, this.panel);
    const held = (label: string, key: string): void => {
      const b = button(label, () => {});
      b.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        b.setPointerCapture(event.pointerId);
        this.press(key);
      });
      const release = (): void => this.release(key);
      b.addEventListener("pointerup", release);
      b.addEventListener("pointercancel", release);
      b.addEventListener("lostpointercapture", release);
      b.addEventListener("click", (event) => {
        if (event.detail === 0) {
          this.press(key);
          window.setTimeout(release, 500);
        }
      });
      ui.controls.append(b);
    };
    held("◀ STEER", "a");
    held("THRUST ▲", "w");
    held("REVERSE ▼", "s");
    held("STEER ▶", "d");
    held("CHARGE / FIRE", " ");
    ui.controls.append(
      button("SCAN · E", () => this.scan()),
      ...SECTORS.map((name, i) => button(`${i + 1} · ${name}`, () => this.travel(i))),
      button("RESTART · R", () => this.restart()),
    );
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene.background = new THREE.Color("#05091d");
    this.scene.fog = new THREE.FogExp2("#080d27", 0.003);
    this.scene.add(new THREE.AmbientLight("#9faee7", 1.5));
    const sun = new THREE.DirectionalLight("#ffe2b1", 3);
    sun.position.set(-30, 45, 20);
    this.scene.add(sun);
    const stars: number[] = [];
    for (let i = 0; i < 1000; i++)
      stars.push(
        (Math.random() - 0.5) * 450,
        (Math.random() - 0.25) * 250,
        (Math.random() - 0.5) * 450,
      );
    const starGeometry = new THREE.BufferGeometry();
    starGeometry.setAttribute("position", new THREE.Float32BufferAttribute(stars, 3));
    this.scene.add(
      new THREE.Points(starGeometry, new THREE.PointsMaterial({ color: "#c6ddff", size: 0.65 })),
    );
    const planet = new THREE.Mesh(
      new THREE.SphereGeometry(28, 32, 24),
      new THREE.MeshStandardMaterial({ color: "#4e559b", roughness: 0.9, emissive: "#171138" }),
    );
    planet.position.set(-100, 25, -160);
    this.scene.add(planet);
    const nebula = new THREE.Mesh(
      new THREE.SphereGeometry(55, 24, 16),
      new THREE.MeshBasicMaterial({
        color: "#983fa8",
        transparent: true,
        opacity: 0.09,
        depthWrite: false,
      }),
    );
    nebula.position.set(90, 15, -170);
    this.scene.add(nebula);
    const station = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(5, 0.65, 12, 32),
      new THREE.MeshStandardMaterial({ color: "#81a8c9", metalness: 0.7, roughness: 0.3 }),
    );
    ring.rotation.x = Math.PI / 2;
    station.add(ring);
    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(2),
      new THREE.MeshStandardMaterial({ color: "#7ce8ff", emissive: "#186b92", metalness: 0.6 }),
    );
    station.add(core);
    station.position.set(0, 0, 0);
    this.scene.add(station);
    const body = new THREE.Mesh(
      new THREE.ConeGeometry(1.3, 4, 4),
      new THREE.MeshStandardMaterial({ color: "#d7e9f4", metalness: 0.65, roughness: 0.35 }),
    );
    body.rotation.x = -Math.PI / 2;
    this.ship.add(body);
    const wings = new THREE.Mesh(
      new THREE.BoxGeometry(4, 0.25, 1.2),
      new THREE.MeshStandardMaterial({ color: "#58738e", metalness: 0.7 }),
    );
    wings.position.z = 0.7;
    this.ship.add(wings);
    const engine = new THREE.Mesh(
      new THREE.ConeGeometry(0.55, 2, 8),
      new THREE.MeshBasicMaterial({ color: "#58dbff", transparent: true, opacity: 0.8 }),
    );
    engine.rotation.x = Math.PI / 2;
    engine.position.z = 2.4;
    this.ship.add(engine);
    this.ship.position.set(0, 0, 8);
    this.scene.add(this.ship);
    this.beam = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
      new THREE.LineBasicMaterial({ color: "#8effff" }),
    );
    this.beam.visible = false;
    this.scene.add(this.beam);
    this.populate();
    window.addEventListener("keydown", this.keyDown);
    window.addEventListener("keyup", this.keyUp);
    window.addEventListener("blur", this.clearKeys);
    window.addEventListener("resize", this.resize);
    document.addEventListener("fullscreenchange", this.resize);
    this.updateHud();
  }
  private populate(): void {
    for (const rock of this.rocks) {
      this.scene.remove(rock.mesh);
      rock.mesh.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          const mesh = object as THREE.Mesh<
            THREE.BufferGeometry,
            THREE.Material | THREE.Material[]
          >;
          mesh.geometry.dispose();
          if (Array.isArray(mesh.material)) mesh.material.forEach((material) => material.dispose());
          else mesh.material.dispose();
        }
      });
    }
    this.rocks.length = 0;
    const available = ORES.filter((ore) => ore.sector <= this.sector);
    for (let i = 0; i < 30; i++) {
      const ore = available[Math.floor(Math.random() * available.length)]!;
      const group = new THREE.Group();
      const stone = new THREE.Mesh(
        new THREE.DodecahedronGeometry(1.6 + Math.random() * 1.5, 1),
        new THREE.MeshStandardMaterial({ color: "#475166", roughness: 0.9, flatShading: true }),
      );
      group.add(stone);
      for (let j = 0; j < 4; j++) {
        const crystal = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.45 + Math.random() * 0.35),
          new THREE.MeshStandardMaterial({
            color: ore.color,
            emissive: ore.color,
            emissiveIntensity: 0.25,
            metalness: 0.45,
          }),
        );
        crystal.position.set(
          (Math.random() - 0.5) * 3,
          (Math.random() - 0.5) * 2,
          (Math.random() - 0.5) * 3,
        );
        group.add(crystal);
      }
      const angle = i * 2.4;
      const distance = 15 + Math.random() * 65;
      group.position.set(
        Math.sin(angle) * distance,
        (Math.random() - 0.5) * 3,
        Math.cos(angle) * distance,
      );
      this.scene.add(group);
      this.rocks.push({ mesh: group, ore, health: 1, scanned: false, spin: Math.random() - 0.5 });
    }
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
    this.clearKeys();
    cancelAnimationFrame(this.frame);
    if (document.fullscreenElement === this.element) void document.exitFullscreen();
  }
  private say(message: string): void {
    this.status.textContent = message;
  }
  private readonly keyDown = (event: KeyboardEvent): void => {
    if (!this.active || event.repeat) return;
    const key = event.key.toLowerCase();
    if (event.target instanceof HTMLButtonElement && (key === " " || key === "enter")) return;
    if (key === "escape" && this.panelOpen) {
      this.closePanel();
      return;
    }
    if ([" ", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(key))
      event.preventDefault();
    if (key === "b") this.openShop();
    else if (key === "j") this.openCodex();
    else if (key === "e") this.scan();
    else if (key === "f") this.fullscreen();
    else if (key === "r") this.restart();
    else if (["1", "2", "3"].includes(key)) this.travel(Number(key) - 1);
    else this.press(key);
  };
  private readonly keyUp = (event: KeyboardEvent): void => {
    if (this.active) this.release(event.key.toLowerCase());
  };
  private readonly clearKeys = (): void => {
    this.keys.clear();
    this.charge = 0;
  };
  private press(key: string): void {
    if (this.active && !this.panelOpen) this.keys.add(key);
  }
  private release(key: string): void {
    if (this.keys.has(key) && key === " ") this.fire();
    this.keys.delete(key);
  }
  private target(range: number): Rock | undefined {
    const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    return this.rocks
      .filter((rock) => {
        const delta = rock.mesh.position.clone().sub(this.ship.position);
        delta.y = 0;
        return (
          delta.length() <= range && delta.length() > 0 && forward.dot(delta.normalize()) > 0.88
        );
      })
      .sort(
        (a, b) =>
          a.mesh.position.distanceToSquared(this.ship.position) -
          b.mesh.position.distanceToSquared(this.ship.position),
      )[0];
  }
  private scan(): void {
    if (!this.active || this.panelOpen) return;
    const rock = this.target(25 + this.upgrades.scanner * 10);
    if (!rock) {
      this.say("No asteroid in scanner cone. Steer towards a rock and move closer.");
      return;
    }
    rock.scanned = true;
    this.discovered.add(rock.ore.name);
    this.say(
      `Scan: ${rock.ore.name} · hardness ${rock.ore.hardness} · ${rock.ore.value} credits/unit.`,
    );
  }
  private fire(): void {
    if (this.charge < 0.1) {
      this.charge = 0;
      return;
    }
    const rock = this.target(22);
    if (this.energy < 12 || this.heat >= 90) {
      this.say("Laser unavailable: recharge energy or let heat cool.");
      this.charge = 0;
      return;
    }
    this.energy -= 12;
    this.heat = Math.min(100, this.heat + 22 * this.charge);
    if (!rock) this.say("Laser missed. Aim at an asteroid within range.");
    else {
      this.beam.geometry.setFromPoints([this.ship.position, rock.mesh.position]);
      this.beamTime = 0.18;
      rock.health -= miningShot(this.charge, this.upgrades.laser, rock.ore.hardness);
      if (rock.health <= 0) {
        const units = collectOre(3, this.cargoUsed(), this.capacity());
        if (units === 0) {
          rock.health = 0.01;
          this.say("Cargo full! Return to the station to sell.");
        } else {
          this.cargo[rock.ore.name] = (this.cargo[rock.ore.name] ?? 0) + units;
          this.xp += units * 20;
          this.contractCollected += this.contractTime > 0 ? units : 0;
          this.discovered.add(rock.ore.name);
          this.say(`Mined ${units} ${rock.ore.name}. Return to the station to sell.`);
          rock.health = 1;
          rock.scanned = false;
          const angle = Math.random() * Math.PI * 2;
          rock.mesh.position.set(
            Math.sin(angle) * (30 + Math.random() * 40),
            0,
            Math.cos(angle) * (30 + Math.random() * 40),
          );
        }
      } else
        this.say(
          `Laser hit ${rock.scanned ? rock.ore.name : "unknown ore"}. Integrity ${Math.ceil(rock.health * 100)}%.`,
        );
    }
    this.charge = 0;
  }
  private cargoUsed(): number {
    return Object.values(this.cargo).reduce((a, b) => a + b, 0);
  }
  private capacity(): number {
    return 12 + this.upgrades.cargo * 6;
  }
  private docked(): boolean {
    return this.ship.position.length() < 12;
  }
  private openShop(): void {
    if (!this.active) return;
    if (!this.docked()) {
      this.say(
        "Fly within 12 units of the station to dock. The station is at the center of the belt.",
      );
      return;
    }
    this.clearKeys();
    this.panelOpen = true;
    this.panel.hidden = false;
    this.panel.replaceChildren();
    const head = node("div", "mining-panel-head");
    head.append(
      node("h3", "", "STATION DOCK"),
      button("CLOSE", () => this.closePanel()),
    );
    this.panel.append(
      head,
      node(
        "p",
        "mining-copy",
        `Credits: ${this.credits} · Cargo: ${this.cargoUsed()}/${this.capacity()} · Hull: ${Math.ceil(this.hull)}%`,
      ),
    );
    this.panel.append(
      button("SELL ALL ORE", () => {
        const value = ORES.reduce((sum, ore) => sum + (this.cargo[ore.name] ?? 0) * ore.value, 0);
        this.credits += value;
        this.cargo = {};
        this.say(`Sold cargo for ${value} credits.`);
        this.openShop();
      }),
      button("REPAIR HULL · 50 CREDITS", () => {
        if (this.credits >= 50 && this.hull < 100) {
          this.credits -= 50;
          this.hull = 100;
          this.say("Hull repaired.");
          this.openShop();
        } else this.say("Repair requires damage and 50 credits.");
      }),
    );
    for (const key of Object.keys(UPGRADE_NAMES) as Upgrade[]) {
      const level = this.upgrades[key];
      const cost = 100 * (level + 1);
      const row = node("div", "mining-row");
      row.append(
        node("span", "", `${UPGRADE_NAMES[key]} · tier ${level + 1}`),
        button(level >= 3 ? "MAX" : `UPGRADE · ${cost}`, () => {
          if (level >= 3 || this.credits < cost) {
            this.say("Upgrade unavailable or insufficient credits.");
            return;
          }
          this.credits -= cost;
          this.upgrades[key]++;
          this.say(`${UPGRADE_NAMES[key]} upgraded.`);
          this.openShop();
        }),
      );
      this.panel.append(row);
    }
  }
  private openCodex(): void {
    if (!this.active) return;
    this.clearKeys();
    this.panelOpen = true;
    this.panel.hidden = false;
    this.panel.replaceChildren();
    const head = node("div", "mining-panel-head");
    head.append(
      node("h3", "", "ORE CODEX"),
      button("CLOSE", () => this.closePanel()),
    );
    this.panel.append(head, node("p", "mining-copy", "Scan or mine ore to record its properties."));
    for (const ore of ORES)
      this.panel.append(
        node(
          "p",
          "mining-row",
          this.discovered.has(ore.name)
            ? `${ore.name} · ${ore.value} credits/unit · hardness ${ore.hardness}`
            : `Unknown signature · ${SECTORS[ore.sector]}`,
        ),
      );
  }
  private closePanel(): void {
    this.panelOpen = false;
    this.panel.hidden = true;
    this.canvas.focus();
  }
  private travel(index: number): void {
    if (!this.active || this.panelOpen) return;
    if (!this.docked()) {
      this.say("Return to the station to change sectors.");
      return;
    }
    if (index > sectorForLevel(levelForMiningXp(this.xp))) {
      this.say(`Sector locked. Reach level ${index === 1 ? 3 : 5}.`);
      return;
    }
    this.sector = index;
    const sky = ["#05091d", "#10102c", "#1c0b27"][index]!;
    this.scene.background = new THREE.Color(sky);
    this.populate();
    this.say(`Warp complete: ${SECTORS[index]}.`);
  }
  private startContract(): void {
    if (!this.active || this.panelOpen) return;
    if (this.contractTime > 0) {
      this.say("A contract is already active.");
      return;
    }
    this.contractTime = 120;
    this.contractCollected = 0;
    this.say("Contract started: mine 15 units in 120 seconds for 675 credits!");
  }
  private restart(): void {
    if (!this.active) return;
    this.clearKeys();
    this.closePanel();
    this.sector = 0;
    this.scene.background = new THREE.Color("#05091d");
    this.time = 0;
    this.hazardCooldown = 0;
    this.beamTime = 0;
    this.xp = 0;
    this.credits = 100;
    this.upgrades = { laser: 0, cargo: 0, shields: 0, scanner: 0 };
    this.cargo = {};
    this.discovered.clear();
    this.hull = 100;
    this.heat = 0;
    this.energy = 100;
    this.contractTime = 0;
    this.ship.position.set(0, 0, 8);
    this.yaw = 0;
    this.populate();
    this.say("New expedition launched.");
  }
  private fullscreen(): void {
    if (!this.active) return;
    if (document.fullscreenElement === this.element) void document.exitFullscreen();
    else if (this.element.requestFullscreen)
      void this.element
        .requestFullscreen()
        .catch(() => this.say("Fullscreen was blocked by the browser."));
    else this.say("Fullscreen is unavailable.");
  }
  private readonly resize = (): void => {
    if (!this.active) return;
    const width = Math.max(1, this.canvas.clientWidth || 900);
    const height =
      document.fullscreenElement === this.element
        ? window.innerHeight
        : Math.max(300, Math.min(window.innerHeight * 0.7, width * 0.62));
    this.canvas.style.height = `${height}px`;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.fullButton.textContent =
      document.fullscreenElement === this.element ? "EXIT FULLSCREEN · F" : "FULLSCREEN · F";
  };
  private readonly tick = (now: number): void => {
    if (!this.active) return;
    const dt = this.previous ? Math.min((now - this.previous) / 1000, 0.05) : 0;
    this.previous = now;
    if (!this.panelOpen) this.update(dt);
    this.camera.position
      .copy(this.ship.position)
      .add(new THREE.Vector3(Math.sin(this.yaw) * 12, 8, Math.cos(this.yaw) * 12));
    this.camera.lookAt(
      this.ship.position
        .clone()
        .add(new THREE.Vector3(-Math.sin(this.yaw) * 12, 0, -Math.cos(this.yaw) * 12)),
    );
    this.beam.visible = this.beamTime > 0;
    this.updateHud();
    renderWithSettings(this.renderer, this.scene, this.camera);
    this.frame = requestAnimationFrame(this.tick);
  };
  private update(dt: number): void {
    this.time += dt;
    this.beamTime = Math.max(0, this.beamTime - dt);
    this.hazardCooldown = Math.max(0, this.hazardCooldown - dt);
    const turn =
      Number(this.keys.has("a") || this.keys.has("arrowleft")) -
      Number(this.keys.has("d") || this.keys.has("arrowright"));
    this.yaw += turn * dt * 1.6;
    this.ship.rotation.y = this.yaw;
    const thrust =
      Number(this.keys.has("w") || this.keys.has("arrowup")) -
      Number(this.keys.has("s") || this.keys.has("arrowdown"));
    this.ship.position.x -= Math.sin(this.yaw) * thrust * 12 * dt;
    this.ship.position.z -= Math.cos(this.yaw) * thrust * 12 * dt;
    this.ship.position.x = THREE.MathUtils.clamp(this.ship.position.x, -95, 95);
    this.ship.position.z = THREE.MathUtils.clamp(this.ship.position.z, -95, 95);
    if (this.keys.has(" ")) this.charge = Math.min(1, this.charge + dt * 0.7);
    this.heat = Math.max(0, this.heat - dt * 5);
    this.energy = Math.min(100, this.energy + dt * 8);
    for (const rock of this.rocks) {
      rock.mesh.position.x += Math.sin(this.time * 0.1 + rock.spin * 10) * dt * 0.35;
      rock.mesh.position.z += Math.cos(this.time * 0.1 + rock.spin * 10) * dt * 0.35;
      rock.mesh.rotation.y += rock.spin * dt;
      rock.mesh.rotation.x += rock.spin * dt * 0.4;
      if (this.hazardCooldown === 0 && rock.mesh.position.distanceTo(this.ship.position) < 3) {
        this.hull = Math.max(0, this.hull - 15 / (1 + this.upgrades.shields * 0.5));
        this.hazardCooldown = 2;
        this.say("Collision! Hull damaged. Dock for repairs.");
      }
    }
    if (Math.floor(this.time / 45) !== Math.floor((this.time - dt) / 45) && !this.docked()) {
      this.hull = Math.max(0, this.hull - 12 / (1 + this.upgrades.shields * 0.5));
      this.heat = Math.min(100, this.heat + 25);
      this.say("Solar flare! Hull and heat affected; the station provides shelter.");
    }
    if (this.hull <= 0) {
      this.hull = 50;
      this.ship.position.set(0, 0, 8);
      this.cargo = {};
      this.say("Hull lost! Rescue returned you to the station; cargo was lost.");
    }
    if (this.contractTime > 0) {
      this.contractTime = Math.max(0, this.contractTime - dt);
      if (this.contractTime === 0) {
        const reward = contractReward(this.contractCollected, 15);
        this.credits += reward;
        this.say(
          reward
            ? `Contract complete! Earned ${reward} credits.`
            : `Contract expired: ${this.contractCollected}/15 units mined.`,
        );
      }
    }
  }
  private updateHud(): void {
    const target = this.target(25 + this.upgrades.scanner * 10);
    this.hud.textContent = `${SECTORS[this.sector]} · LV ${levelForMiningXp(this.xp)} · ${this.credits} CR\nHULL ${Math.ceil(this.hull)}% · HEAT ${Math.ceil(this.heat)}% · ENERGY ${Math.floor(this.energy)}%\nCARGO ${this.cargoUsed()}/${this.capacity()} · STATION ${Math.round(this.ship.position.length())}m\nSOLAR FLARE IN ${Math.ceil(45 - (this.time % 45))}s\n${target ? `TARGET: ${target.scanned ? target.ore.name : "unknown"} · ${Math.round(target.mesh.position.distanceTo(this.ship.position))}m` : "TARGET: none"}${this.contractTime > 0 ? `\nCONTRACT ${this.contractCollected}/15 · ${Math.ceil(this.contractTime)}s` : ""}`;
    this.meter.textContent = `LASER CHARGE ${Math.round(this.charge * 100)}%`;
  }
}
export function createMiningGame(onBack: () => void): LibraryGame {
  return new MiningGame(onBack);
}

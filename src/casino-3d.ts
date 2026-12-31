import * as THREE from "three";
import type { CasinoMode, PlayingCard } from "./social-casino";
import { disposeObject, label, TableStage } from "./table-stage";
import "./stages.css";

type CasinoView = {
  mode: CasinoMode;
  roulette: number | null;
  player: PlayingCard[];
  dealer: PlayingCard[];
  hideDealer: boolean;
  horses: number[];
  slots: string[] | null;
  dice: [number, number] | null;
  action: number;
};

const wheelNumbers = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14,
  31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
];
const reds = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

export class CasinoStage {
  private readonly stage: TableStage;
  private readonly content = new THREE.Group();
  private wheel: THREE.Group | null = null;
  private horses: THREE.Group[] = [];
  private animated: THREE.Object3D[] = [];
  private view: CasinoView | null = null;
  private key = "";
  private started = 0;
  private lastAction = -1;

  constructor(host: HTMLElement) {
    this.stage = new TableStage(host, (time) => this.animate(time));
    const { scene, camera } = this.stage;
    camera.position.set(0, 6, 9);
    camera.zoom = 1.3;
    camera.updateProjectionMatrix();
    camera.lookAt(0, 0, 0);
    scene.add(new THREE.HemisphereLight(0xc3eeff, 0x24112e, 2));
    const light = new THREE.DirectionalLight(0xffe6b0, 3);
    light.position.set(-4, 8, 5);
    scene.add(light, this.content);
  }

  update(view: CasinoView): void {
    this.view = view;
    const key = JSON.stringify({ ...view, horses: [] });
    if (key === this.key) return;
    this.key = key;
    if (view.action !== this.lastAction) {
      this.started = performance.now() / 1000;
      this.lastAction = view.action;
    }
    disposeObject(this.content);
    this.content.clear();
    this.wheel = null;
    this.horses = [];
    this.animated = [];
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(3.8, 4, 0.3, 64),
      new THREE.MeshStandardMaterial({ color: 0x153e37, roughness: 0.8, metalness: 0.15 }),
    );
    base.position.y = -0.3;
    this.content.add(base);
    if (view.mode === "roulette") this.buildWheel(view.roulette);
    else if (view.mode === "blackjack" || view.mode === "poker") this.buildCards(view);
    else if (view.mode === "derby") this.buildHorses();
    else if (view.mode === "slots") this.buildSlots(view.slots);
    else this.buildDice(view.dice);
  }

  private buildWheel(result: number | null): void {
    const wheel = new THREE.Group();
    this.wheel = wheel;
    this.content.add(wheel);
    const rim = new THREE.Mesh(
      new THREE.CylinderGeometry(2.6, 2.7, 0.3, 64),
      new THREE.MeshStandardMaterial({ color: 0xb77935, metalness: 0.8, roughness: 0.25 }),
    );
    wheel.add(rim);
    wheelNumbers.forEach((number, index) => {
      const angle = (index / wheelNumbers.length) * Math.PI * 2;
      const slice = new THREE.Mesh(
        new THREE.CylinderGeometry(
          2.38,
          2.38,
          0.08,
          64,
          1,
          false,
          angle,
          (Math.PI * 2) / wheelNumbers.length,
        ),
        new THREE.MeshStandardMaterial({
          color: number === 0 ? 0x147c4b : reds.has(number) ? 0xb02a40 : 0x121827,
          roughness: 0.4,
        }),
      );
      slice.position.y = 0.2;
      wheel.add(slice);
      const mark = label(
        String(number),
        "#fff",
        number === 0 ? "#147c4b" : reds.has(number) ? "#b02a40" : "#121827",
      );
      mark.scale.set(0.25, 0.25, 1);
      mark.rotation.x = -Math.PI / 2;
      mark.rotation.z = -angle;
      mark.position.set(
        Math.sin(angle + Math.PI / wheelNumbers.length) * 2.05,
        0.25,
        Math.cos(angle + Math.PI / wheelNumbers.length) * 2.05,
      );
      wheel.add(mark);
    });
    const hub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.38, 0.7, 0.5, 32),
      new THREE.MeshStandardMaterial({ color: 0xf2c66c, metalness: 0.85, roughness: 0.2 }),
    );
    hub.position.y = 0.4;
    wheel.add(hub);
    if (result !== null) {
      const angle = ((wheelNumbers.indexOf(result) + 0.5) * Math.PI * 2) / wheelNumbers.length;
      const ball = new THREE.Mesh(
        new THREE.SphereGeometry(0.11, 20, 12),
        new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.2 }),
      );
      ball.position.set(Math.sin(angle) * 2.05, 0.39, Math.cos(angle) * 2.05);
      wheel.add(ball);
    }
  }

  private buildCards(view: CasinoView): void {
    for (const [row, cards] of [view.dealer, view.player].entries()) {
      cards.forEach((card, index) => {
        const hidden = row === 0 && view.hideDealer && index === 1;
        const rank =
          card.rank === 1 || card.rank === 14
            ? "A"
            : card.rank === 11
              ? "J"
              : card.rank === 12
                ? "Q"
                : card.rank === 13
                  ? "K"
                  : String(card.rank);
        const text = hidden ? "✦" : `${rank}${card.suit}`;
        const face = label(
          text,
          hidden ? "#f4cf77" : card.suit === "♥" || card.suit === "♦" ? "#bd253e" : "#111827",
          hidden ? "#24315b" : "#fffaf0",
        );
        face.scale.set(0.85, 1.18, 1);
        face.rotation.x = -Math.PI / 2;
        face.position.set((index - (cards.length - 1) / 2) * 1.05, 0.09, row === 0 ? -1.05 : 1.05);
        const body = new THREE.Mesh(
          new THREE.BoxGeometry(0.85, 0.08, 1.18),
          new THREE.MeshStandardMaterial({ color: 0xe7d8ba, roughness: 0.7 }),
        );
        body.position.set(face.position.x, 0.04, face.position.z);
        this.content.add(body, face);
      });
    }
  }

  private buildHorses(): void {
    const colors = [0xffc356, 0x55dded, 0xf384a4, 0xb89bff];
    for (let i = 0; i < 4; i++) {
      const lane = new THREE.Mesh(
        new THREE.BoxGeometry(6.6, 0.04, 0.65),
        new THREE.MeshStandardMaterial({ color: i % 2 ? 0x6d4b44 : 0x806252 }),
      );
      lane.position.set(0, 0, (i - 1.5) * 0.8);
      this.content.add(lane);
      const horse = new THREE.Group();
      const material = new THREE.MeshStandardMaterial({ color: colors[i]!, roughness: 0.5 });
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.35, 0.3), material);
      body.position.y = 0.55;
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.4, 0.26), material);
      head.position.set(0.4, 0.8, 0);
      horse.add(body, head);
      for (const x of [-0.25, 0.25])
        for (const z of [-0.1, 0.1]) {
          const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.45, 0.1), material);
          leg.position.set(x, 0.24, z);
          horse.add(leg);
        }
      horse.position.z = (i - 1.5) * 0.8;
      this.content.add(horse);
      this.horses.push(horse);
    }
  }

  private buildSlots(result: string[] | null): void {
    const housing = new THREE.Mesh(
      new THREE.BoxGeometry(4.5, 2.4, 0.45),
      new THREE.MeshStandardMaterial({ color: 0x7450a5, metalness: 0.7, roughness: 0.25 }),
    );
    housing.position.y = 1.3;
    this.content.add(housing);
    (result ?? ["✦", "✦", "✦"]).forEach((symbol, i) => {
      const reel = new THREE.Group();
      const drum = new THREE.Mesh(
        new THREE.CylinderGeometry(0.58, 0.58, 1, 32),
        new THREE.MeshStandardMaterial({ color: 0xffe6b5, metalness: 0.3, roughness: 0.35 }),
      );
      drum.rotation.z = Math.PI / 2;
      reel.add(drum);
      const face = label(symbol, "#9c316e", "#fff6de");
      face.scale.set(0.85, 0.85, 1);
      face.position.z = 0.59;
      reel.add(face);
      reel.position.set((i - 1) * 1.3, 1.3, 0.25);
      this.content.add(reel);
      this.animated.push(reel);
    });
  }

  private buildDice(result: [number, number] | null): void {
    (result ?? [1, 1]).forEach((value, i) => {
      const die = new THREE.Group();
      die.add(
        new THREE.Mesh(
          new THREE.BoxGeometry(1.35, 1.35, 1.35),
          new THREE.MeshStandardMaterial({ color: 0xfff8e9, roughness: 0.35 }),
        ),
      );
      const face = label(String(value));
      face.scale.set(1.15, 1.15, 1);
      face.rotation.x = -Math.PI / 2;
      face.position.y = 0.68;
      die.add(face);
      die.position.set((i - 0.5) * 2.2, 0.7, 0);
      this.content.add(die);
      this.animated.push(die);
    });
  }

  private animate(time: number): void {
    const elapsed = Math.max(0, time - this.started);
    const remaining = Math.max(0, 1 - elapsed / 2);
    if (this.wheel)
      this.wheel.rotation.y = remaining * remaining * 15 + Math.sin(time * 0.25) * 0.04;
    this.horses.forEach((horse, index) => {
      horse.position.x = -3 + (this.view?.horses[index] ?? 0) * 6;
      horse.position.y = Math.abs(Math.sin(time * 9 + index)) * 0.08;
    });
    this.animated.forEach((item, index) => {
      item.rotation.x = remaining * remaining * Math.PI * (4 + index * 2);
    });
  }

  dispose(): void {
    this.stage.dispose();
  }
}

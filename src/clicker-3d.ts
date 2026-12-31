import * as THREE from "three";
import type { GeneratorId } from "./clicker";
import { disposeObject, TableStage } from "./table-stage";
import "./stages.css";

export class ClickerStage {
  private readonly stage: TableStage;
  private readonly core: THREE.Mesh;
  private readonly fleet = new THREE.Group();
  private readonly ray = new THREE.Raycaster();
  private levels = "";
  private pulse = 0;

  constructor(
    private readonly host: HTMLElement,
    private readonly harvest: () => void,
  ) {
    this.stage = new TableStage(host, (time) => this.animate(time));
    const { scene, camera } = this.stage;
    camera.position.set(0, 3.2, 8);
    camera.lookAt(0, 0, 0);
    scene.add(new THREE.HemisphereLight(0x9feaff, 0x10102b, 2));
    const light = new THREE.PointLight(0x59e8ff, 60, 25);
    light.position.set(1, 3, 4);
    scene.add(light);
    this.core = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.15, 1),
      new THREE.MeshStandardMaterial({
        color: 0x2ad9e8,
        emissive: 0x075065,
        roughness: 0.3,
        metalness: 0.45,
        flatShading: true,
      }),
    );
    scene.add(this.core, this.fleet);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.7, 0.025, 8, 100),
      new THREE.MeshStandardMaterial({
        color: 0x8cf5ff,
        emissive: 0x075e7a,
        metalness: 0.8,
        roughness: 0.2,
      }),
    );
    ring.rotation.x = Math.PI / 2.4;
    scene.add(ring);
    host.addEventListener("pointerdown", this.onPointer);
  }

  update(levels: Record<GeneratorId, number>): void {
    const key = JSON.stringify(levels);
    if (key === this.levels) return;
    this.levels = key;
    disposeObject(this.fleet);
    this.fleet.clear();
    const colors = [0x6acaff, 0xffc35e, 0xff7c75, 0xc98dff];
    (Object.keys(levels) as GeneratorId[]).forEach((id, type) => {
      const count = Math.min(levels[id], 8);
      for (let i = 0; i < count; i++) {
        const angle = (i / 8) * Math.PI * 2 + type * 1.4;
        const radius = 1.8 + type * 0.25;
        const group = new THREE.Group();
        const body = new THREE.Mesh(
          new THREE.BoxGeometry(0.42 + type * 0.07, 0.22 + type * 0.12, 0.35),
          new THREE.MeshStandardMaterial({
            color: colors[type]!,
            metalness: 0.65,
            roughness: 0.3,
            emissive: colors[type]!,
            emissiveIntensity: 0.15,
          }),
        );
        group.add(body);
        const top = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.17 + type * 0.035),
          new THREE.MeshStandardMaterial({
            color: 0xd8faff,
            emissive: colors[type]!,
            emissiveIntensity: 0.45,
          }),
        );
        top.position.y = 0.25 + type * 0.06;
        group.add(top);
        group.position.set(
          Math.cos(angle) * radius,
          0.8 + (type - 1.5) * 0.24,
          Math.sin(angle) * radius,
        );
        this.fleet.add(group);
      }
    });
  }

  private readonly onPointer = (event: PointerEvent): void => {
    const rect = this.stage.renderer.domElement.getBoundingClientRect();
    this.ray.setFromCamera(
      new THREE.Vector2(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      ),
      this.stage.camera,
    );
    if (this.ray.intersectObject(this.core).length) {
      this.pulse = 1;
      this.harvest();
    }
  };

  private animate(time: number): void {
    this.core.rotation.set(time * 0.19, time * 0.3, time * 0.1);
    this.pulse *= 0.9;
    this.core.scale.setScalar(1 + this.pulse * 0.15);
    this.fleet.rotation.y = Math.sin(time * 0.2) * 0.25;
  }

  dispose(): void {
    this.host.removeEventListener("pointerdown", this.onPointer);
    this.stage.dispose();
  }
}

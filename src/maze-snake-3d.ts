import * as THREE from "three";
import { disposeSharedGraphics, renderWithSettings } from "./shared-graphics";

type Point = { x: number; y: number };
type SnakeState = { snake: readonly Point[]; food: Point; goldenFood: boolean };
type MazeState = {
  player: Point;
  ghost: Point;
  pellets: ReadonlySet<string>;
  frightened: boolean;
};

export class GridGameView {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(42, 1, 0.1, 200);
  private readonly renderer: THREE.WebGLRenderer;
  private readonly columns: number;
  private readonly rows: number;
  private readonly actors = new THREE.Group();
  private readonly pellets = new Map<
    string,
    { mesh: THREE.InstancedMesh; index: number; point: Point; size: number; visible: boolean }
  >();
  private readonly segments: THREE.Mesh[] = [];
  private readonly segmentGeometry = new THREE.SphereGeometry(0.43, 16, 12);
  private readonly segmentMaterial = new THREE.MeshStandardMaterial({
    color: "#20d7ae",
    emissive: "#025b4c",
    roughness: 0.32,
    metalness: 0.25,
  });
  private readonly headMaterial = new THREE.MeshStandardMaterial({
    color: "#a4ffdc",
    emissive: "#067b61",
    roughness: 0.3,
  });
  private readonly ghostMaterial = new THREE.MeshStandardMaterial({
    color: "#d070ff",
    emissive: "#651b99",
    roughness: 0.3,
  });
  private readonly player = new THREE.Group();
  private readonly ghost = new THREE.Group();
  private readonly food = new THREE.Group();
  private readonly foodMaterial = new THREE.MeshStandardMaterial({
    color: "#ffbd50",
    emissive: "#b44b08",
    emissiveIntensity: 1.5,
    metalness: 0.3,
    roughness: 0.25,
  });
  private width = 0;
  private height = 0;

  static create(
    canvas: HTMLCanvasElement,
    columns: number,
    rows: number,
    layout?: readonly string[],
  ): GridGameView | null {
    try {
      return new GridGameView(canvas, columns, rows, layout);
    } catch {
      return null;
    }
  }

  private constructor(
    private readonly canvas: HTMLCanvasElement,
    columns: number,
    rows: number,
    layout?: readonly string[],
  ) {
    this.columns = columns;
    this.rows = rows;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: "low-power",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.scene.background = new THREE.Color("#050d20");
    this.scene.add(new THREE.HemisphereLight("#d9f9ff", "#10143d", 2.2));
    const light = new THREE.DirectionalLight("#d1eaff", 2.5);
    light.position.set(-10, 25, 16);
    this.scene.add(light, this.actors);

    const base = new THREE.Mesh(
      new THREE.BoxGeometry(columns + 1, 0.55, rows + 1),
      new THREE.MeshStandardMaterial({ color: "#101f3b", metalness: 0.5, roughness: 0.45 }),
    );
    base.position.y = -0.36;
    this.scene.add(base);
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(columns, rows),
      new THREE.MeshStandardMaterial({ color: "#0a1a31", metalness: 0.25, roughness: 0.55 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.07;
    this.scene.add(floor);
    const gridVertices: number[] = [];
    for (let x = 0; x <= columns; x++) {
      gridVertices.push(x - columns / 2, -0.05, -rows / 2, x - columns / 2, -0.05, rows / 2);
    }
    for (let z = 0; z <= rows; z++) {
      gridVertices.push(-columns / 2, -0.05, z - rows / 2, columns / 2, -0.05, z - rows / 2);
    }
    const gridGeometry = new THREE.BufferGeometry();
    gridGeometry.setAttribute("position", new THREE.Float32BufferAttribute(gridVertices, 3));
    this.scene.add(
      new THREE.LineSegments(gridGeometry, new THREE.LineBasicMaterial({ color: "#183e54" })),
    );

    if (layout) this.buildMaze(layout);
    else this.buildSnake();
    this.scene.add(this.player, this.ghost, this.food);
  }

  private position(object: THREE.Object3D, point: Point, height: number): void {
    object.position.set(point.x - (this.columns - 1) / 2, height, point.y - (this.rows - 1) / 2);
  }

  private buildMaze(layout: readonly string[]): void {
    const wallGeometry = new THREE.BoxGeometry(0.93, 0.8, 0.93);
    const wallMaterial = new THREE.MeshStandardMaterial({
      color: "#2459a0",
      emissive: "#082254",
      metalness: 0.5,
      roughness: 0.35,
    });
    const capGeometry = new THREE.BoxGeometry(0.77, 0.045, 0.77);
    const capMaterial = new THREE.MeshStandardMaterial({
      color: "#55b6f0",
      emissive: "#126295",
      emissiveIntensity: 0.7,
      metalness: 0.4,
    });
    const pelletGeometry = new THREE.SphereGeometry(0.1, 10, 8);
    const pelletMaterial = new THREE.MeshStandardMaterial({
      color: "#e4ffeb",
      emissive: "#55dfb4",
      emissiveIntensity: 1.2,
    });
    const powerMaterial = new THREE.MeshStandardMaterial({
      color: "#ffd36a",
      emissive: "#d56a16",
      emissiveIntensity: 1.5,
    });
    const tiles = layout.flatMap((row, y) => [...row].map((tile, x) => ({ tile, x, y })));
    const walls = tiles.filter(({ tile }) => tile === "#");
    const wallMesh = new THREE.InstancedMesh(wallGeometry, wallMaterial, walls.length);
    const capMesh = new THREE.InstancedMesh(capGeometry, capMaterial, walls.length);
    const transform = new THREE.Object3D();
    walls.forEach(({ x, y }, index) => {
      this.position(transform, { x, y }, 0.4);
      transform.updateMatrix();
      wallMesh.setMatrixAt(index, transform.matrix);
      this.position(transform, { x, y }, 0.825);
      transform.updateMatrix();
      capMesh.setMatrixAt(index, transform.matrix);
    });
    this.scene.add(wallMesh, capMesh);
    for (const [kind, material, size] of [
      [".", pelletMaterial, 1],
      ["o", powerMaterial, 2.2],
    ] as const) {
      const points = tiles.filter(({ tile }) => tile === kind);
      const mesh = new THREE.InstancedMesh(pelletGeometry, material, points.length);
      points.forEach(({ x, y }, index) => {
        this.position(transform, { x, y }, 0.24);
        transform.scale.setScalar(size);
        transform.updateMatrix();
        mesh.setMatrixAt(index, transform.matrix);
        this.pellets.set(`${x},${y}`, { mesh, index, point: { x, y }, size, visible: true });
      });
      this.scene.add(mesh);
    }
    const playerBody = new THREE.Mesh(
      new THREE.SphereGeometry(0.4, 20, 14),
      new THREE.MeshStandardMaterial({ color: "#ffe264", emissive: "#ad6a00", roughness: 0.3 }),
    );
    this.player.add(playerBody);
    const ghostBody = new THREE.Mesh(new THREE.SphereGeometry(0.4, 20, 14), this.ghostMaterial);
    ghostBody.scale.set(1, 0.9, 1);
    this.ghost.add(ghostBody);
    const eyeGeometry = new THREE.SphereGeometry(0.105, 12, 8);
    const eyeMaterial = new THREE.MeshStandardMaterial({ color: "#ffffff", emissive: "#7493ba" });
    for (const x of [-0.15, 0.15]) {
      const eye = new THREE.Mesh(eyeGeometry, eyeMaterial);
      eye.position.set(x, 0.1, 0.34);
      this.ghost.add(eye);
    }
  }

  private buildSnake(): void {
    const jewel = new THREE.Mesh(new THREE.OctahedronGeometry(0.37), this.foodMaterial);
    this.food.add(jewel);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.045, 8, 32), this.foodMaterial);
    ring.rotation.x = Math.PI / 2;
    this.food.add(ring);
  }

  drawSnake(state: SnakeState, time: number): void {
    while (this.segments.length < state.snake.length) {
      const segment = new THREE.Mesh(this.segmentGeometry, this.segmentMaterial);
      segment.scale.y = 0.8;
      this.actors.add(segment);
      this.segments.push(segment);
    }
    this.segments.forEach((segment, index) => {
      const part = state.snake[index];
      segment.visible = !!part;
      if (part) this.position(segment, part, 0.38);
      segment.material = index === 0 ? this.headMaterial : this.segmentMaterial;
    });
    this.position(this.food, state.food, 0.48 + Math.sin(time / 300) * 0.08);
    this.food.rotation.y = time / 800;
    this.food.scale.setScalar(state.goldenFood ? 1.25 : 1);
    this.foodMaterial.color.set(state.goldenFood ? "#fff198" : "#ffad52");
    this.render();
  }

  drawMaze(state: MazeState, time: number): void {
    const transform = new THREE.Object3D();
    for (const [key, pellet] of this.pellets) {
      const visible = state.pellets.has(key);
      if (visible === pellet.visible) continue;
      pellet.visible = visible;
      this.position(transform, pellet.point, 0.24);
      transform.scale.setScalar(visible ? pellet.size : 0);
      transform.updateMatrix();
      pellet.mesh.setMatrixAt(pellet.index, transform.matrix);
      pellet.mesh.instanceMatrix.needsUpdate = true;
    }
    this.position(this.player, state.player, 0.48 + Math.sin(time / 250) * 0.04);
    this.position(this.ghost, state.ghost, 0.54 + Math.sin(time / 300) * 0.06);
    this.ghostMaterial.color.set(state.frightened ? "#65eaff" : "#d070ff");
    this.ghostMaterial.emissive.set(state.frightened ? "#087aab" : "#651b99");
    this.render();
  }

  private render(): void {
    const width = Math.max(1, this.canvas.clientWidth || this.canvas.width);
    const height = Math.max(1, this.canvas.clientHeight || this.canvas.height);
    if (width !== this.width || height !== this.height) {
      this.width = width;
      this.height = height;
      this.renderer.setSize(width, height, false);
      this.camera.aspect = width / height;
      const span = Math.max(this.rows * 1.35, (this.columns * 1.3) / this.camera.aspect);
      const distance = span / (2 * Math.tan(THREE.MathUtils.degToRad(42 / 2)));
      this.camera.position.set(0, distance * 0.88, distance * 0.48);
      this.camera.lookAt(0, 0, 0);
      this.camera.updateProjectionMatrix();
    }
    renderWithSettings(this.renderer, this.scene, this.camera);
  }

  destroy(): void {
    disposeSharedGraphics(this.renderer);
    const geometries = new Set<THREE.BufferGeometry>([this.segmentGeometry]);
    const materials = new Set<THREE.Material>([
      this.segmentMaterial,
      this.headMaterial,
      this.ghostMaterial,
      this.foodMaterial,
    ]);
    this.scene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.geometry) geometries.add(mesh.geometry);
      if (mesh.material)
        for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material])
          materials.add(material);
    });
    geometries.forEach((geometry) => geometry.dispose());
    materials.forEach((material) => material.dispose());
    this.renderer.dispose();
  }
}

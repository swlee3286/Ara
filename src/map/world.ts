/** 동네 전체를 3D 장면으로 만들고, 차 가까이에 있는 구역만 보이게 한다. */
import {
  AlwaysStencilFunc,
  Color,
  CustomBlending,
  DirectionalLight,
  DoubleSide,
  Fog,
  HemisphereLight,
  InstancedBufferAttribute,
  InstancedMesh,
  KeepStencilOp,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  NotEqualStencilFunc,
  PlaneGeometry,
  ReplaceStencilOp,
  Scene,
  ShaderMaterial,
  SrcColorFactor,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  ZeroFactor,
  type BufferGeometry,
  type Camera,
  type DataArrayTexture,
  type Material,
  type Object3D,
  type WebGLRenderer,
} from 'three';
import { buildBuildings, sitesOf } from './buildings';
import { CELL, Cells, meshCells } from './cells';
import { buildExtras, type Extras } from './fine/extras';
import { BOUNCE, fineSky, finish, SKYLIGHT, SKY_POWER, SUNLIGHT, SUN_POWER, type Light } from './fine/light';
import type { FineTextures } from './fine/paint';
import { DENSITY, groundSkin, letterSkin, REACH, shadeSkin, wallSkin } from './fine/skin';
import { leafSkin, treeShape } from './fine/trees';
import { buildGround, buildShadows, SUN } from './ground';
import { LAYERS, layerIndex } from './layers';
import type { Letters } from './letters';
import { blend, MeshBuilder, rgb, WHITE } from './mesh';
import { plantShape } from './models';
import { noPlants, placePlants, type Plant, type PlantKind, type Plants } from './plants';
import { RoadIndex } from './roads';
import { buildSigns } from './signs';
import { HORIZON, makeFarHills, makeSky, sunDirection } from './sky';
import { streamBeds } from './streams';
import { buildStructures, type Portal } from './structures';
import { buildTerrain, type Terrain } from './terrain';
import type { MapData, Pt } from './types';
import { Walls } from './walls';
import { roughWidth, type Writing } from './writing';

/** 화면에 그릴 모양만 모은 것. 그림판이 없는 곳(자동 시험)에서도 만들 수 있다. */
export interface Shapes {
  roads: RoadIndex;
  terrain: Terrain;
  walls: Walls;
  ground: MeshBuilder;
  shadows: MeshBuilder;
  openings: MeshBuilder;
  cells: Cells<MeshBuilder>;
  hills: Cells<MeshBuilder>;
  plants: Cells<Plants>;
  writings: Writing[];
  /** 고운 화면에서만 더하는 것 */
  extras?: Extras;
}

export function buildShapes(map: MapData, fine = false): Shapes {
  const roads = new RoadIndex(map);
  const terrain = buildTerrain(map, roads);
  const walls = new Walls();
  const cells = meshCells();
  const beds = streamBeds(map, roads);
  const { openings, portals } = buildStructures(map, cells, walls, beds);
  const sites = sitesOf(map);
  const front = fine ? meshCells() : undefined;
  const writings = [...buildBuildings(sites, roads, cells, walls, front), ...buildSigns(map, sites, roads, cells, walls)];
  for (const { board, p, right, size, width, text } of writings) {
    if (!board) continue;
    const half = Math.min(width, roughWidth(text, size)) / 2 + size * 0.25;
    const [nx, ny] = [Math.sin(right), -Math.cos(right)];
    cells
      .at(p[0], p[1])
      .box([p[0] - nx * 0.09, p[1] - ny * 0.09, p[2] - size * 0.68], right, half, 0.06, size * 1.36, { color: board, bottom: true });
  }
  const plants = new Cells<Plants>(noPlants);
  const low = writings.filter((w) => w.p[2] < 4).map((w): Pt => [w.p[0], w.p[1]]);
  placePlants(map, roads, terrain, plants, walls, low);
  return {
    roads,
    terrain,
    walls,
    ground: buildGround(map, beds),
    shadows: buildShadows(map),
    openings,
    cells,
    hills: hillMesh(terrain, portals),
    plants,
    writings,
    extras: front && buildExtras(map, roads, plants, front),
  };
}

/** 산 겉면. 평지와 만나는 가장자리는 땅속으로 살짝 묻는다. */
function hillMesh(terrain: Terrain, portals: Portal[]): Cells<MeshBuilder> {
  const cells = meshCells();
  const { cols, rows, step, x0, y0, heights } = terrain;
  const layer = layerIndex('canopy');
  const [low, high] = [rgb('#86a35f'), rgb('#6f9558')];
  const known = new Map<MeshBuilder, Map<number, number>>();
  const h = (i: number, j: number) => heights[Math.min(rows - 1, Math.max(0, j)) * cols + Math.min(cols - 1, Math.max(0, i))];
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < cols - 1; i++) {
      const corners = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
      if (corners.every(([a, b]) => h(a, b) <= 0)) continue;
      const [x, y] = [x0 + (i + 0.5) * step, y0 + (j + 0.5) * step];
      // 터널 입구 앞을 가리는 조각은 뺀다. 빈자리는 입구 벽과 지붕이 덮는다.
      const hidden = portals.some((p) => {
        const [dx, dy] = [x - p.x, y - p.y];
        const out = dx * Math.cos(p.heading) + dy * Math.sin(p.heading);
        const side = Math.abs(dy * Math.cos(p.heading) - dx * Math.sin(p.heading));
        return out > -9 && out < 18 && side < p.edge + 5;
      });
      if (hidden) continue;
      const mesh = cells.at(x, y);
      let seen = known.get(mesh);
      if (!seen) known.set(mesh, (seen = new Map()));
      const [a, b, c, d] = corners.map(([u, v]) => {
        const key = v * cols + u;
        let index = seen.get(key);
        if (index === undefined) {
          const z = h(u, v);
          const [gx, gy] = [(h(u + 1, v) - h(u - 1, v)) / (2 * step), (h(u, v + 1) - h(u, v - 1)) / (2 * step)];
          const n = Math.hypot(gx, gy, 1);
          const [px, py] = [x0 + u * step, y0 + v * step];
          index = mesh.vertex([px, py, z > 0 ? z : -0.2], [-gx / n, -gy / n, 1 / n], px / LAYERS.canopy[0], py / LAYERS.canopy[1], blend(low, high, Math.min(1, z / 40)), layer);
          seen.set(key, index);
        }
        return index;
      });
      // 짧은 대각선으로 나눠야 능선이 매끈하다.
      if (Math.abs(h(i, j) - h(i + 1, j + 1)) <= Math.abs(h(i + 1, j) - h(i, j + 1))) {
        mesh.triangle(a, b, c);
        mesh.triangle(a, c, d);
      } else {
        mesh.triangle(a, b, d);
        mesh.triangle(b, c, d);
      }
    }
  }
  return cells;
}

/** 여러 무늬를 한 장에 쌓은 그림에서 점마다 정해 둔 무늬를 골라 붙이게 한다. */
function layered<T extends Material>(material: T, textures: DataArrayTexture): T {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.layers = { value: textures };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float layer;\nvarying vec3 vTile;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTile = vec3(uv, layer);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform mediump sampler2DArray layers;\nvarying vec3 vTile;')
      .replace('#include <map_fragment>', 'diffuseColor *= vec4(texture(layers, vTile).rgb, 1.0);');
  };
  return material;
}

const RANGE = { cells: 1750, hills: 4200, street: 620, broad: 520, pine: 520, bush: 200, lamp: 480, shade: 380, near: 260, far: 800 };
/** 안개. 먼 구역이 갑자기 사라지는 것이 보이지 않게 한다. */
const HAZE = { near: 260, far: 2350 };

/** 그림자 진 땅의 밝기. 거울에 비친 그림은 색을 다루는 방식이 달라 같은 어둡기로 보이게 값을 바꾼다. */
const SHADE = { screen: new Color(0.6, 0.65, 0.74), mirror: new Color(0.6 ** 2.2, 0.65 ** 2.2, 0.74 ** 2.2) };

/**
 * 겹쳐도 한 번만 어두워지는 그림자. 이미 칠한 자리는 표시해 두고 다시 칠하지 않는다.
 * 고운 화면에서는 center에서 inner 안쪽을 그림자 지도로 그리므로 그 바깥에만 칠한다.
 */
function shadowMaterial(tint: { value: Color }, center: { value: Vector2 }, inner: number): ShaderMaterial {
  return new ShaderMaterial({
    side: DoubleSide,
    depthTest: false,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: ZeroFactor,
    blendDst: SrcColorFactor,
    stencilWrite: true,
    stencilRef: 1,
    stencilFuncMask: 1,
    stencilWriteMask: 1,
    stencilFunc: NotEqualStencilFunc,
    stencilZPass: ReplaceStencilOp,
    uniforms: { tint, center, inner: { value: inner }, near: { value: HAZE.near }, far: { value: HAZE.far } },
    vertexShader: `
      varying float vDepth;
      varying vec2 vPlace;
      void main() {
        vec4 p = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          p = instanceMatrix * p;
        #endif
        vPlace = (modelMatrix * p).xy;
        p = modelViewMatrix * p;
        vDepth = -p.z;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      uniform vec3 tint;
      uniform vec2 center;
      uniform float inner;
      uniform float near;
      uniform float far;
      varying float vDepth;
      varying vec2 vPlace;
      void main() {
        float clear = smoothstep(near, far, vDepth);
        if (inner > 0.0) clear = max(clear, 1.0 - smoothstep(inner * 0.8, inner * 0.97, distance(vPlace, center)));
        gl_FragColor = vec4(mix(tint, vec3(1.0), clear), 1.0);
      }`,
  });
}

/**
 * 차를 따라다니는 둥근 땅. 색은 없고 깊이만 남겨 땅 아래 것을 가린다.
 * 아주 큰 삼각형 하나로 만들면 계산 오차 때문에 바닥에 가까운 것까지 가려져서, 가까울수록 잘게 나눈다.
 */
function floorShape(): BufferGeometry {
  const mesh = new MeshBuilder();
  const sides = 24;
  const rings = [2, 6, 16, 45, 120, 320, 900, 2600, 9000].map((radius) =>
    Array.from({ length: sides }, (_, i) => {
      const a = (i / sides) * Math.PI * 2;
      return mesh.vertex([Math.cos(a) * radius, Math.sin(a) * radius, 0], [0, 0, 1], 0, 0, WHITE, 0);
    }),
  );
  const middle = mesh.vertex([0, 0, 0], [0, 0, 1], 0, 0, WHITE, 0);
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    mesh.triangle(middle, rings[0][i], rings[0][j]);
    for (let k = 1; k < rings.length; k++) {
      mesh.triangle(rings[k - 1][i], rings[k][i], rings[k][j]);
      mesh.triangle(rings[k - 1][i], rings[k][j], rings[k - 1][j]);
    }
  }
  return mesh.build();
}

/** 거울에는 이보다 먼 구역을 그리지 않는다. */
const MIRROR_RANGE = 620;

/** 고운 화면에 쓰는 무늬와 빛 */
export interface Fine {
  textures: FineTextures;
  light: Light;
  /** 비스듬한 면의 무늬를 또렷하게 하는 정도 */
  sharp: number;
}

/** 고운 화면에서 촘촘한 나무를 그리는 거리 */
const DETAILED = 45;
/** 그림자를 만드는 자리의 가운데를 차보다 이만큼 앞에 둔다. */
const AHEAD = 50;

interface Part {
  object: Object3D;
  x: number;
  y: number;
  /** 이보다 가까우면 더 촘촘한 것이 대신 그려진다. */
  from: number;
  range: number;
  /** 지금 자리에서 보이는지, 거울에도 보이는지 */
  seen: boolean;
  close: boolean;
}

export class World {
  readonly scene = new Scene();
  private readonly parts: Part[] = [];
  private readonly sky: Mesh;
  /** 차를 따라다니는 둥근 땅들 */
  private readonly floors: Mesh[] = [];
  private readonly spot = { x: Infinity, y: Infinity };
  private readonly tint = { value: SHADE.screen };
  private readonly center = { value: new Vector2(Infinity, Infinity) };
  private readonly shadow: ShaderMaterial;
  private readonly sun = new DirectionalLight('#fff1d8', 2.35);
  private reach = 1;

  constructor(
    shapes: Shapes,
    textures: DataArrayTexture,
    letters: Letters,
    private readonly fine?: Fine,
  ) {
    const { scene, sun } = this;
    scene.matrixAutoUpdate = false;
    if (!fine) scene.fog = new Fog(HORIZON, HAZE.near, HAZE.far);
    this.shadow = shadowMaterial(this.tint, this.center, fine ? REACH : 0);
    this.sky = fine ? fineSky(fine.light) : makeSky();
    const hills = makeFarHills();
    if (fine) (hills.material as Material).onBeforeCompile = (shader) => finish(shader, fine.light);
    scene.add(this.sky, hills);

    const ground = new Mesh(
      shapes.ground.build(),
      fine ? groundSkin(fine.textures, fine.light) : layered(new MeshBasicMaterial({ vertexColors: true, depthTest: false, depthWrite: false }), textures),
    );
    const { shadow } = this;
    const shadows = new Mesh(shapes.shadows.build(), shadow);
    const openings = new Mesh(
      shapes.openings.build(),
      new MeshBasicMaterial({
        colorWrite: false,
        depthTest: false,
        depthWrite: false,
        stencilWrite: true,
        stencilRef: 2,
        stencilWriteMask: 2,
        stencilFunc: AlwaysStencilFunc,
        stencilZPass: ReplaceStencilOp,
      }),
    );
    // 땅은 뒤에 있는 것을 가려야 하지만, 파인 곳에서는 안이 들여다보여야 한다.
    const floor = new Mesh(
      floorShape(),
      new MeshBasicMaterial({
        colorWrite: false,
        stencilWrite: true,
        stencilRef: 2,
        stencilFuncMask: 2,
        stencilWriteMask: 0,
        stencilFunc: NotEqualStencilFunc,
        stencilZPass: KeepStencilOp,
      }),
    );
    this.floors.push(floor);
    [ground, shadows, openings, floor].forEach((mesh, i) => {
      mesh.renderOrder = -90 + i * 10;
      mesh.frustumCulled = false;
      scene.add(mesh);
    });

    const solid = fine ? wallSkin(fine.textures, fine.light) : layered(new MeshLambertMaterial({ vertexColors: true }), textures);
    const solids = (cells: Cells<MeshBuilder>, range: number) => {
      for (const { x, y, value } of cells.map.values()) if (value.triangles) this.add(new Mesh(value.build(), solid), x, y, range);
    };
    solids(shapes.cells, RANGE.cells);
    solids(shapes.hills, RANGE.hills);
    if (fine && shapes.extras) {
      solids(shapes.extras.solids, RANGE.street);
      this.addStains(shapes.extras.stains);
      const shade = new Mesh(floorShape(), shadeSkin(this.tint, this.center));
      shade.renderOrder = -85;
      shade.frustumCulled = false;
      shade.receiveShadow = true;
      this.floors.push(shade);
      scene.add(shade);
    }
    this.addPlants(shapes.plants, shadow);
    this.addWritings(shapes.writings, letters);

    sun.position.copy(sunDirection());
    const air = new HemisphereLight('#dceaf6', '#a8a692', 1.75);
    if (fine) {
      sun.color.copy(SUNLIGHT);
      sun.intensity = SUN_POWER;
      air.color.copy(SKYLIGHT);
      air.groundColor.copy(BOUNCE);
      air.intensity = SKY_POWER;
      sun.castShadow = true;
      sun.shadow.mapSize.set(DENSITY, DENSITY);
      Object.assign(sun.shadow.camera, { left: -REACH, right: REACH, top: REACH, bottom: -REACH, near: 10, far: 760 });
      sun.shadow.bias = -0.00035;
      sun.shadow.normalBias = 0.05;
      sun.shadow.radius = 1.5;
      sun.shadow.autoUpdate = false;
    }
    scene.add(sun, sun.target, air);
    // 거의 모든 것이 제자리에 있으니 위치 계산은 한 번만 한다.
    scene.updateMatrixWorld(true);
    scene.matrixWorldAutoUpdate = false;
  }

  private add(object: Mesh, x: number, y: number, range: number, from = -Infinity): void {
    object.castShadow = object.receiveShadow = this.fine !== undefined;
    object.matrixAutoUpdate = false;
    object.matrixWorldAutoUpdate = false;
    object.visible = false;
    this.scene.add(object);
    this.parts.push({ object, x, y, from, range, seen: false, close: false });
  }

  /** 벽 아래 그늘과 노면의 때. 땅 색에 곱해서 어둡게 한다. */
  private addStains(cells: Cells<MeshBuilder>): void {
    const material = new MeshBasicMaterial({
      vertexColors: true,
      depthTest: false,
      depthWrite: false,
      fog: false,
      blending: CustomBlending,
      blendSrc: ZeroFactor,
      blendDst: SrcColorFactor,
    });
    // 색이 아니라 곱하는 값이라서 화면 색으로 바꾸지 않는다.
    material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <colorspace_fragment>', '');
    };
    for (const { x, y, value } of cells.map.values()) {
      if (!value.triangles) continue;
      const mesh = new Mesh(value.build(), material);
      mesh.renderOrder = -88;
      this.add(mesh, x, y, RANGE.near);
      mesh.castShadow = false;
    }
  }

  private addPlants(cells: Cells<Plants>, shadow: ShaderMaterial): void {
    const { fine } = this;
    const material = new MeshLambertMaterial({ vertexColors: true, fog: !fine });
    if (fine) material.onBeforeCompile = (shader) => finish(shader, fine.light);
    const leaves = fine && leafSkin(fine.light, fine.sharp);
    const kinds: PlantKind[] = ['street', 'broad', 'pine', 'bush', 'lamp'];
    const shapes = new Map(kinds.map((kind) => [kind, plantShape(kind)]));
    const trees = new Map<PlantKind, [near: BufferGeometry, far: BufferGeometry]>();
    if (fine) for (const kind of kinds) if (kind !== 'lamp') trees.set(kind, [treeShape(kind, true), treeShape(kind, false)]);
    const matrix = new Matrix4();
    const tint = new Color();
    const copies = (geometry: BufferGeometry, use: Material, list: Plant[], place: (plant: Plant) => void) => {
      const mesh = new InstancedMesh(geometry, use, list.length);
      list.forEach((plant, i) => {
        place(plant);
        mesh.setMatrixAt(i, matrix);
      });
      return mesh;
    };
    const disc = new PlaneGeometry(1, 1);
    disc.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5, 0, 5, 6, 0, 6, 7]);
    disc.setAttribute(
      'position',
      new InstancedBufferAttribute(new Float32Array(Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4), 0]).flat()), 3),
    );
    for (const { x, y, value } of cells.map.values()) {
      for (const kind of kinds) {
        const list = value[kind];
        if (!list.length) continue;
        const plant = (geometry: BufferGeometry, use: Material, from: number, to: number) => {
          const mesh = copies(geometry, use, list, (p) => {
            matrix.makeRotationZ(p.turn).scale({ x: p.size, y: p.size, z: p.size } as never).setPosition(p.x, p.y, p.z);
          });
          list.forEach((p, i) => mesh.setColorAt(i, kind === 'lamp' ? tint.set(1, 1, 1) : tint.setRGB(0.82 + p.tone * 0.4, 0.88 + p.tone * 0.2, 0.8 + p.tone * 0.12)));
          mesh.computeBoundingSphere();
          this.add(mesh, x, y, to, from);
        };
        const detailed = trees.get(kind);
        if (detailed && leaves) {
          plant(detailed[0], leaves, -Infinity, DETAILED);
          plant(detailed[1], leaves, DETAILED, RANGE[kind]);
        } else plant(shapes.get(kind)!, material, -Infinity, RANGE[kind]);
      }
      const shaded = [...value.street, ...value.broad, ...value.pine, ...value.bush].filter((p) => p.z > -0.1 && p.z < 0.1);
      if (!shaded.length) continue;
      const mesh = copies(disc, shadow, shaded, (p) => {
        const reach = (value.bush.includes(p) ? 0.5 : 3.6) * p.size;
        const r = (value.bush.includes(p) ? 0.9 : 1.9) * p.size;
        matrix.makeScale(r, r * 1.15, 1).setPosition(p.x + SUN[0] * reach, p.y + SUN[1] * reach, 0);
      });
      mesh.renderOrder = -79;
      mesh.computeBoundingSphere();
      this.add(mesh, x, y, RANGE.shade);
    }
  }

  private addWritings(writings: Writing[], letters: Letters): void {
    const cells = new Cells<Record<'near' | 'far', Writing[]>>(() => ({ near: [], far: [] }));
    for (const w of writings) cells.at(w.p[0], w.p[1])[w.far ? 'far' : 'near'].push(w);
    const ink = this.fine ? letterSkin(letters.material, this.fine.light) : letters.material;
    for (const { x, y, value } of cells.map.values()) {
      for (const kind of ['near', 'far'] as const) {
        if (!value[kind].length) continue;
        const mesh = new Mesh(letters.build(value[kind]), ink);
        mesh.renderOrder = 10;
        this.add(mesh, x, y, RANGE[kind]);
        mesh.castShadow = false;
      }
    }
  }

  /** 거울에 비칠 그림을 그리는 동안 켠다. */
  set mirrored(on: boolean) {
    this.tint.value = on ? SHADE.mirror : SHADE.screen;
    for (const part of this.parts) part.object.visible = on ? part.close : part.seen;
  }

  /** 풍경을 그리는 거리의 배. 느린 컴퓨터에서 줄인다. */
  set range(k: number) {
    this.reach = k;
    this.spot.x = Infinity;
  }

  /** 달리다가 처음 보는 구역에서 멈칫하지 않게 모든 것을 그래픽 장치에 미리 올려 둔다. */
  warm(renderer: WebGLRenderer, camera: Camera): void {
    const target = new WebGLRenderTarget(4, 4, { stencilBuffer: true });
    for (const { object } of this.parts) Object.assign(object, { visible: true, frustumCulled: false });
    renderer.setRenderTarget(target);
    renderer.render(this.scene, camera);
    renderer.setRenderTarget(null);
    target.dispose();
    for (const { object } of this.parts) Object.assign(object, { visible: false, frustumCulled: true });
    this.spot.x = Infinity;
  }

  /** 차가 움직이면 하늘을 따라 옮기고, 가까운 구역만 켠다. heading은 차가 바라보는 방향 */
  update(x: number, y: number, z: number, heading: number): void {
    this.sky.position.set(x, y, z);
    this.sky.updateMatrixWorld();
    for (const floor of this.floors) {
      floor.position.set(x, y, 0);
      floor.updateMatrixWorld();
    }
    if (this.fine) this.castShadows(x + Math.cos(heading) * AHEAD, y + Math.sin(heading) * AHEAD);
    if (Math.hypot(x - this.spot.x, y - this.spot.y) < 12) return;
    Object.assign(this.spot, { x, y });
    for (const part of this.parts) {
      const d = Math.hypot(part.x - x, part.y - y) - CELL * 0.7;
      part.seen = part.object.visible = d >= part.from && d < part.range * this.reach;
      part.close = part.seen && d < MIRROR_RANGE;
    }
  }

  /**
   * 해가 비추는 자리를 차 둘레로 옮기고 그림자를 다시 만든다. 움직이지 않는 것뿐이라 자리를 옮길 때만 하면 된다.
   * 그림자 가장자리가 떨리지 않게 그림자 지도의 칸에 맞춰 옮긴다.
   */
  private castShadows(x: number, y: number): void {
    const { sun, center } = this;
    if (Math.hypot(x - center.value.x, y - center.value.y) < 12) return;
    const way = sunDirection();
    const right = new Vector3(0, 1, 0).cross(way).normalize();
    const over = way.clone().cross(right);
    const step = (REACH * 2 * 8) / DENSITY;
    const at = new Vector3(x, y, 0);
    const snap = (axis: Vector3) => Math.round(at.dot(axis) / step) * step - at.dot(axis);
    at.addScaledVector(right, snap(right)).addScaledVector(over, snap(over));
    center.value.set(x, y);
    sun.target.position.copy(at);
    sun.position.copy(at).addScaledVector(way, 380);
    sun.target.updateMatrixWorld();
    sun.updateMatrixWorld();
    sun.shadow.needsUpdate = true;
  }
}

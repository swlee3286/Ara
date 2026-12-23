/** 동네 전체를 3D 장면으로 만들고, 차 가까이에 있는 구역만 보이게 한다. */
import {
  AlwaysStencilFunc,
  Color,
  EqualStencilFunc,
  IncrementStencilOp,
  Mesh,
  NotEqualStencilFunc,
  Object3D,
  ReplaceStencilOp,
  Scene,
  Vector3,
  WebGLRenderTarget,
  ZeroStencilOp,
  type BufferGeometry,
  type Camera,
  type Material,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { Fleet } from '../actors/fleet';
import { Throng } from '../actors/throng';
import { SIDES, type Side, type View } from '../actors/view';
import type { Vehicle } from '../traffic/cars';
import type { Person } from '../traffic/people';
import { CELL, Cells } from './cells';
import { Forest } from './forest';
import { Goalpost, type End } from './goalpost';
import type { Bay } from './lot';
import { SignalLamps } from './lamps';
import type { Letters } from './letters';
import { FOG, noiseTexture, REACH, SHADED, simplify, sunDirection, type Light } from './light';
import { MeshBuilder, WHITE } from './mesh';
import { SunShadow } from './shadow';
import type { Shapes } from './shapes';
import { Sheet } from './sheet';
import { casterSkin, farShadeSkin, glowSkin, groundSkin, letterSkin, maskSkin, OVERLAY, stainSkin, wallSkin } from './skin';
import { bakeScenery, bakeSky, makeFarHills, makeSky } from './sky';
import { Target } from './target';
import { paintTextures, sharpen } from './textures';
import type { Writing } from './writing';

/** 종류마다 그리는 거리(m) */
const RANGE = { cells: 1750, hills: 4200, small: 340, boards: 700, shade: 1900, stains: 260, fine: 90, near: 260, far: 800, words: 160 };
/** 이보다 작은 글자(m)는 아주 가까울 때만 그린다. */
const FINE = 0.24;
/** 거울에는 이보다 먼 구역을 그리지 않는다. 뒤의 것은 셈을 덜어 낸 그림에서 쓴다. */
const MIRROR_RANGE = { full: 620, plain: 220 };
/** 그림자를 만드는 자리의 가운데를 차보다 이만큼 앞에 두고, 이만큼 옮겨 가면 새로 만든다. */
const AHEAD = 50;
const STRIDE = 12;

/**
 * 그리는 순서. 앞을 가리는 것부터 그리면 그 뒤에 숨은 것은 칠하지 않고 건너뛸 수 있다.
 * 그래서 건물, 나무, 땅, 산, 하늘 순서로 그리고 하늘은 끝까지 빈 자리에만 그린다.
 */
const ORDER = { openings: 0, solid: 1, near: 2, far: 3, floor: 4, ground: 5, words: 6, stains: 7, sun: 7.8, shade: 8, under: 8.2, hills: 9, sky: 10, text: 11, lamps: 12 };

/** 화면의 점마다 남기는 표시(스텐실): 그늘을 칠한 땅, 파인 곳, 땅이 보이는 곳, 아직 안 칠한 땅 */
const MARK = { shaded: 1, hole: 2, land: 4, bare: 8 };
const onLand = { stencilWrite: true, stencilWriteMask: 0, stencilRef: MARK.land, stencilFuncMask: MARK.land, stencilFunc: EqualStencilFunc };
/** 겹친 그늘은 한 번만 칠한다. */
const onceOnLand = { ...onLand, stencilWriteMask: MARK.shaded, stencilFuncMask: MARK.land | MARK.shaded, stencilZPass: IncrementStencilOp };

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

interface Part {
  object: Mesh;
  x: number;
  y: number;
  range: number;
  /** 셈을 덜어 낸 그림에서는 빼는 것인지 */
  extra: boolean;
  /** 지금 자리에서 보이는지, 거울에도 보이는지 */
  seen: boolean;
  close: boolean;
}

/** 컴퓨터 빠르기에 맞춰 바꾸는 것 */
export interface Detail {
  /** 풍경을 그리는 거리의 배 */
  range: number;
  /** 나무를 잎까지 그리는 거리의 배 */
  leaves: number;
  /** 다른 차와 사람을 고운 모양으로 그리는 거리의 배 */
  actors: number;
  /** 그림자 지도 한 변의 칸 수 */
  shadow: number;
  /** 셈을 덜어 낸 그림. 그림자 지도를 만들지 않고 먼 곳은 안개로 가린다. */
  plain: boolean;
}

export class World {
  readonly scene = new Scene();
  readonly light: Light;
  private readonly lamps: SignalLamps;
  private readonly sheet: Sheet;
  private readonly forest: Forest;
  private readonly parts: Part[] = [];
  private readonly goalpost: Goalpost;
  private readonly target: Target;
  /** 다른 차와 걷는 사람. 앞을 볼 때 보일 것과 거울에 비칠 것을 따로 담는다. */
  private readonly fleet: Fleet;
  private readonly throng: Throng;
  private readonly moving: Record<Side, Object3D> = { front: new Object3D(), back: new Object3D() };
  private readonly sky: Mesh;
  private readonly floor: Mesh;
  private readonly horizon: Mesh;
  private readonly spot = { x: Infinity, y: Infinity };
  /** 비스듬히 볼 일이 많은 무늬 */
  private readonly patterns: Texture[];
  private readonly shadow: SunShadow;
  private detail: Detail = { range: 1, leaves: 1, actors: 1, shadow: 4096, plain: false };

  constructor(
    private readonly renderer: WebGLRenderer,
    shapes: Shapes,
    letters: Letters,
    /** 비스듬히 본 무늬를 또렷하게 하는 정도 */
    private readonly sharp: number,
  ) {
    const { scene } = this;
    scene.matrixAutoUpdate = false;
    const tint = { value: new Color(...SHADED).convertLinearToSRGB() };

    const shadow = (this.shadow = new SunShadow(renderer, REACH, 330, this.detail.shadow));
    const light = (this.light = {
      noiseMap: { value: noiseTexture() },
      sceneryMap: { value: bakeScenery(renderer) },
      shadowMap: shadow.map,
      shadowFrom: shadow.from,
      shadowSpot: { value: new Vector3(Infinity, Infinity, 1 / shadow.density) },
    });
    const textures = paintTextures(sharp);
    this.patterns = [textures.ground, textures.wall, letters.texture];

    const solid = wallSkin(light, textures);
    const back = casterSkin();
    for (const [cells, range] of [[shapes.cells, RANGE.cells], [shapes.hills, RANGE.hills], [shapes.small, RANGE.small], [shapes.boards, RANGE.boards]] as const) {
      this.addCells(cells, solid, range, ORDER.solid, { use: (geometry) => shadow.add(new Mesh(geometry, back)) });
    }
    this.addCells(shapes.stains, stainSkin(onLand), RANGE.stains, ORDER.stains, { extra: true });
    const ink = (rest = {}) => letterSkin(light, letters.texture, letters.size, rest);
    const text = ink();
    this.addWritings(shapes.writings, letters, { text, words: ink({ ...OVERLAY, ...onLand }) });

    const { board, words, caster } = (this.goalpost = new Goalpost(shapes.roads.map, shapes.walls, shapes.plants, letters, { board: solid, words: text, caster: back }));
    [board.renderOrder, words.renderOrder] = [ORDER.solid, ORDER.text];
    const target = (this.target = new Target({ ground: glowSkin('#ffc21a', onLand), arrow: solid, caster: back }));
    [target.ground.renderOrder, target.arrow.renderOrder] = [ORDER.words, ORDER.solid];
    scene.add(board, words, target.ground, target.arrow);
    shadow.add(caster, target.caster);

    this.forest = new Forest(renderer, light, shapes.plants, sharp, ORDER, (vertex) => farShadeSkin(light, tint, onceOnLand, vertex));
    shadow.add(...this.forest.casters);
    scene.add(...this.forest.meshes);

    this.fleet = new Fleet(light, tint, MARK.shaded, sharp, ORDER);
    this.throng = new Throng(light, tint, MARK.shaded, ORDER);
    for (const side of SIDES) {
      this.moving[side].add(...[this.fleet, this.throng].flatMap((actors) => actors.flocks(side).map(({ mesh }) => mesh)));
      scene.add(this.moving[side]);
    }
    this.mirrored = false;

    this.sheet = new Sheet(shapes.ground);
    const bare = { stencilWrite: true, stencilRef: 0, stencilFuncMask: MARK.bare, stencilFunc: NotEqualStencilFunc, stencilWriteMask: MARK.bare, stencilZPass: ZeroStencilOp };
    this.put(this.sheet.geometry, groundSkin(light, textures, { ...bare, depthTest: false, depthWrite: false }), ORDER.ground);
    this.addCells(shapes.shadows, farShadeSkin(light, tint, onceOnLand), RANGE.shade, ORDER.shade);
    this.put(
      shapes.openings.build(),
      maskSkin({
        depthTest: false,
        depthWrite: false,
        stencilWrite: true,
        stencilRef: MARK.hole,
        stencilWriteMask: MARK.hole,
        stencilFunc: AlwaysStencilFunc,
        stencilZPass: ReplaceStencilOp,
      }),
      ORDER.openings,
    );
    // 건물에 가리지 않은 땅을 찾아 표시한다. 파인 곳에서는 안이 들여다보여야 하므로 뺀다.
    this.floor = this.put(
      floorShape(),
      maskSkin({
        stencilWrite: true,
        stencilRef: MARK.hole | MARK.land | MARK.bare,
        stencilFuncMask: MARK.hole,
        stencilFunc: NotEqualStencilFunc,
        stencilWriteMask: MARK.land | MARK.bare,
        stencilZPass: ReplaceStencilOp,
      }),
      ORDER.floor,
    );
    this.lamps = new SignalLamps(shapes.signals, shapes.heads, shapes.walkHeads, light);
    this.lamps.mesh.renderOrder = ORDER.lamps;
    scene.add(this.lamps.mesh);
    this.horizon = makeFarHills(light);
    this.horizon.renderOrder = ORDER.hills;
    this.sky = makeSky(light, bakeSky(renderer));
    this.sky.renderOrder = ORDER.sky;
    scene.add(this.horizon, this.sky);
    // 거의 모든 것이 제자리에 있으니 위치 계산은 한 번만 한다.
    scene.updateMatrixWorld(true);
    scene.matrixWorldAutoUpdate = false;
  }

  /** 늘 보이는 것 */
  private put(geometry: BufferGeometry, material: Material, order: number): Mesh {
    const mesh = new Mesh(geometry, material);
    mesh.renderOrder = order;
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    return mesh;
  }

  /** 구역마다 나눠 담은 것. 먼 구역은 그리지 않는다. */
  private addCells(cells: Cells<MeshBuilder>, material: Material, range: number, order: number, { extra = false, use }: { extra?: boolean; use?: (geometry: BufferGeometry) => void } = {}): void {
    for (const { x, y, value } of cells.map.values()) {
      if (!value.triangles) continue;
      const geometry = value.build();
      use?.(geometry);
      this.add(new Mesh(geometry, material), x, y, range, order, extra);
    }
  }

  private add(object: Mesh, x: number, y: number, range: number, order: number, extra = false): void {
    object.renderOrder = order;
    object.matrixAutoUpdate = false;
    object.visible = false;
    this.scene.add(object);
    this.parts.push({ object, x, y, range, extra, seen: false, close: false });
  }

  /** words는 노면에 쓴 글자의 겉면 */
  private addWritings(writings: Writing[], letters: Letters, ink: Record<'text' | 'words', Material>): void {
    const cells = new Cells<Record<'fine' | 'near' | 'far' | 'words', Writing[]>>(() => ({ fine: [], near: [], far: [], words: [] }));
    for (const w of writings) cells.at(w.p[0], w.p[1])[w.flat ? 'words' : w.far ? 'far' : w.size < FINE ? 'fine' : 'near'].push(w);
    for (const { x, y, value } of cells.map.values()) {
      for (const kind of ['fine', 'near', 'far', 'words'] as const) {
        const use = kind === 'words' ? kind : 'text';
        if (value[kind].length) this.add(new Mesh(letters.build(value[kind]), ink[use]), x, y, RANGE[kind], ORDER[use]);
      }
    }
  }

  /** 거울에 비칠 그림을 그리는 동안 켠다. */
  set mirrored(on: boolean) {
    for (const part of this.parts) part.object.visible = on ? part.close : part.seen;
    this.moving.front.visible = !on;
    this.moving.back.visible = on;
  }

  /** 얼마나 자세히 그릴지 바꾼다. */
  tune(detail: Detail): void {
    this.detail = detail;
    this.shadow.density = detail.shadow;
    // 그림자 지도가 없으면 미리 만들어 둔 그늘이 어디에나 지도록 지도의 자리를 아주 멀리 둔다.
    this.light.shadowSpot.value.set(detail.plain ? 1e6 : Infinity, 0, 1 / detail.shadow);
    this.spot.x = Infinity;
    simplify(this.scene, detail.plain);
    sharpen(this.renderer, this.patterns, detail.plain ? 1 : this.sharp);
    this.horizon.visible = !detail.plain;
  }

  /** 달리다가 처음 보는 구역에서 멈칫하지 않게 모든 것을 그래픽 장치에 미리 올려 둔다. */
  warm(camera: Camera): void {
    const target = new WebGLRenderTarget(4, 4, { stencilBuffer: true });
    // 보는 쪽이 달라도 같은 모양과 셰이더를 쓰므로 한쪽만 올리면 된다.
    const moving = [...this.fleet.flocks('front'), ...this.throng.flocks('front')];
    for (const { object } of this.parts) Object.assign(object, { visible: true, frustumCulled: false });
    for (const flock of moving) flock.count = 1;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, camera);
    this.renderer.setRenderTarget(null);
    target.dispose();
    for (const { object } of this.parts) Object.assign(object, { visible: false, frustumCulled: true });
    for (const flock of moving) flock.count = 0;
    this.spot.x = Infinity;
  }

  /** 도착하는 자리에 표지를 세운다. 정한 곳이 없으면(null) 치운다. */
  mark(end: End | null): void {
    if (this.goalpost.show(end)) this.reshade();
  }

  /** 주차 연습에서 세울 칸을 알려 준다. null이면 치운다. */
  aim(bay: Bay | null): void {
    if (this.target.show(bay)) this.reshade();
  }

  /** 세운 것이 바뀌었으니 다음에 그릴 때 그림자를 새로 만든다. */
  private reshade(): void {
    if (!this.detail.plain) this.light.shadowSpot.value.x = Infinity;
  }

  /** 신호등을 그때의 불빛으로 바꾼다. time은 신호가 돌기 시작한 뒤 지난 시간(초) */
  signal(time: number): void {
    this.lamps.update(time);
  }

  /** 다른 차와 사람을 지금 자리에 그린다. time은 깜빡이와 몸짓의 시계(초) */
  populate(cars: readonly Vehicle[], people: readonly Person[], view: View, time: number): void {
    const { actors, plain } = this.detail;
    this.fleet.update(cars, view, time, actors, plain);
    this.throng.update(people, view, time, actors, plain);
  }

  /** 차가 움직이면 하늘과 땅을 따라 옮기고, 가까운 구역만 켠다. heading은 차가 바라보는 방향 */
  update(x: number, y: number, z: number, heading: number): void {
    this.sky.position.set(x, y, z);
    this.sky.updateMatrixWorld();
    this.floor.position.set(x, y, 0);
    this.floor.updateMatrixWorld();
    const { range, leaves, plain } = this.detail;
    const [sx, sy] = [x + Math.cos(heading) * AHEAD, y + Math.sin(heading) * AHEAD];
    const middle = this.light.shadowSpot.value;
    if (!plain && !(Math.hypot(sx - middle.x, sy - middle.y) < STRIDE)) {
      middle.set(sx, sy, middle.z);
      this.forest.arrangeCasters(sx, sy);
      this.shadow.draw(sunDirection(), new Vector3(sx, sy, 0));
    }
    if (Math.hypot(x - this.spot.x, y - this.spot.y) < 8) return;
    Object.assign(this.spot, { x, y });
    const [end, behind] = plain ? [FOG, MIRROR_RANGE.plain] : [Infinity, MIRROR_RANGE.full];
    for (const part of this.parts) {
      const d = Math.hypot(part.x - x, part.y - y) - CELL * 0.7;
      part.seen = part.object.visible = d < Math.min(end, part.range * range) && !(plain && part.extra);
      part.close = part.seen && d < behind;
    }
    this.sheet.update(x, y, range);
    this.forest.arrange(x, y, range, leaves);
  }
}

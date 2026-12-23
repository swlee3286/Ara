/**
 * 달리는 쪽에서 본 도로. 앞으로 갈수록 q가 커지고, 중앙선에서 오른쪽으로 갈수록 u가 커진다.
 * 도로에 그려진 선, 정지선, 횡단보도의 자리를 모두 이 두 숫자로 바꿔 두어 판정하는 쪽에서는 도로의 방향을 따지지 않는다.
 */
import { along, wrapAngle } from '../map/geom';
import { centerOf, paintLines, speedParts, uturnZones, widthOf, type PaintLine, type Range } from '../map/marks';
import type { RoadIndex } from '../map/roads';
import type { Junction, Lane, MapData, Road, StopLine, Turn } from '../map/types';
import { asker, type Ask, type Signal } from '../traffic/signals';

/** 정지선의 폭(m) */
export const STOP = 0.5;
/** 칠한 선의 반쪽 폭(m) */
const HALF = 0.075;
/** 도로의 끝을 지났는지 알 수 있게 조금 앞에서 끊는다(m). */
const EDGE = 0.05;

/** 달리다 만나는 정지선 */
export interface Stop {
  /** 먼저 닿는 쪽 가장자리 */
  q: number;
  rule: StopLine['rule'];
  /** 교차로 번호. 도로 중간이면 -1 */
  junction: number;
  /** 그때 이쪽으로 가도 되는지. 신호가 없으면 null */
  ask: Ask | null;
  /** 여기를 지나면 교차로 안이거나 횡단보도를 다 지난 것이다. */
  clear: number;
}

/** 도로 위의 자리 */
export interface Spot {
  q: number;
  u: number;
}

interface Part {
  from: number;
  to: number;
  solid: boolean;
}

/** 도로 하나를 한쪽으로 달리는 길 */
export class Way {
  /** 1차로부터 차례로. 일방통행 길을 거꾸로 달리면 비어 있다. */
  readonly lanes: Lane[];
  /** 차로가 시작하고 끝나는 자리. 그 밖은 교차로 안이다. */
  readonly from: number;
  readonly to: number;
  /** 뒤쪽과 앞쪽의 교차로 */
  readonly before: Junction;
  readonly after: Junction;
  /** 만나는 차례로 */
  readonly stops: Stop[];
  /** 횡단보도. id는 지도에 적힌 차례 */
  readonly zebras: { id: number; from: number; to: number }[];
  /** 차로 사이의 선이 그려진 범위 */
  readonly painted: Range;
  /** k번째 선(1이면 1차로와 2차로 사이) */
  private readonly lines: Part[][];
  /** 중앙선이나 분리대 쪽 노란 선이 그려진 곳과, 그 선의 오른쪽 가장자리 */
  private readonly middle: { from: number; to: number; edge: number }[];
  /** 유턴할 수 있는 곳 */
  readonly openings: Range[];
  private readonly center: number;
  /** 어린이보호구역 */
  readonly zones: Range[];
  private readonly speeds: { from: number; to: number; speed: number }[];

  constructor(
    private readonly roads: RoadIndex,
    readonly road: Road,
    readonly dir: 1 | -1,
    paint: readonly PaintLine[],
    signals: readonly Signal[],
  ) {
    const { map } = roads;
    const { junctions, laneWidth: w } = map;
    // 양쪽 차가 함께 쓰는 좁은 길에는 중앙선이 없다. 달리는 쪽의 왼쪽 가장자리부터 잰다.
    this.center = road.shared ? (-dir * w) / 2 : centerOf(road, w);
    this.lanes = map.lanes.filter((l) => l.road === road.id && l.dir === dir).sort((a, b) => a.index - b.index);
    [this.before, this.after] = (dir === 1 ? [road.from, road.to] : [road.to, road.from]).map((id) => junctions[id]);

    const inner = paint.filter((l) => l.kind === 'lane' || l.kind === 'solid' || l.kind === 'center').map((l) => ({ ...l, ...this.turned(l) }));
    this.painted = [Math.min(...inner.map((l) => l.from)), Math.max(...inner.map((l) => l.to))];
    // 옆길이 붙기만 하는 곳에서는 본길의 선이 끝까지 이어진다.
    const [begin, end] = dir === 1 ? road.trim : [road.trim[1], road.trim[0]];
    this.from = this.painted[0] < 0.3 ? EDGE : begin;
    this.to = this.painted[1] > road.length - 0.3 ? road.length - EDGE : road.length - end;

    const uOf = (side: number) => (side - this.center) * dir;
    this.lines = Array.from({ length: this.lanes.length + 1 }, (_, k) =>
      inner.filter((l) => l.kind !== 'center' && Math.abs(uOf(l.side) - k * w) < 0.1).map(({ from, to, kind }) => ({ from, to, solid: kind === 'solid' })),
    );
    // 겹선은 내 쪽의 것만 남긴다.
    this.middle = inner.filter((l) => l.kind === 'center' && uOf(l.side) > -0.05).map(({ from, to, side }) => ({ from, to, edge: uOf(side) + HALF }));
    this.openings = uturnZones(map).filter((z) => z.road === road.id && z.dir === dir).map((z) => this.turned(z)).map(({ from, to }): Range => [from, to]);
    this.zebras = map.crosswalks
      .map((c, id) => ({ id, road: c.road, ...this.turned({ from: c.s - c.width / 2, to: c.s + c.width / 2 }) }))
      .filter((z) => z.road === road.id)
      .sort((a, b) => a.from - b.from);
    this.stops = map.stopLines
      .filter((l) => l.road === road.id && l.dir === dir)
      .map((l): Stop => {
        const q = this.qOf(l.s);
        const zebra = this.zebras.find((z) => z.to > q && z.from < q + 8);
        return { q, rule: l.rule, junction: l.junction, ask: asker(signals, l), clear: l.junction >= 0 ? this.to : (zebra?.to ?? q + 1) };
      })
      .sort((a, b) => a.q - b.q);
    this.zones = road.zones.map(([from, to]) => this.turned({ from, to })).map(({ from, to }): Range => [from, to]);
    this.speeds = speedParts(road).map((p) => ({ speed: p.speed, ...this.turned(p) }));
  }

  /** 도로 시작점에서 잰 자리를 달리는 쪽으로 잰 자리로 바꾼다. */
  private qOf(s: number): number {
    return this.dir === 1 ? s : this.road.length - s;
  }

  private turned({ from, to }: { from: number; to: number }): { from: number; to: number } {
    const [a, b] = [this.qOf(from), this.qOf(to)];
    return { from: Math.min(a, b), to: Math.max(a, b) };
  }

  /** 차선이 도로의 끝까지, 도로의 시작부터 그려져 있는지. 옆길이 붙거나 갈라지기만 하는 곳이다. */
  get through(): boolean {
    return this.to > this.road.length - EDGE * 2;
  }

  get begun(): boolean {
    return this.from < EDGE * 2;
  }

  /** 차로의 폭과, 오른쪽 차로들을 합친 폭 */
  get laneWidth(): number {
    return this.roads.map.laneWidth;
  }

  get width(): number {
    return this.lanes.length * this.laneWidth;
  }

  /** 점이 이 도로의 어디쯤인지. 도로에서 margin보다 멀리 벗어나 있으면 null */
  at(x: number, y: number, z: number, margin = 6): Spot | null {
    const spot = this.roads.at(x, y, z, margin, this.road.id);
    return spot && { q: this.qOf(spot.s), u: (spot.side - this.center) * this.dir };
  }

  /** 앞으로 달리는 방향 */
  heading(q: number): number {
    const { heading } = along(this.road.pts, this.dir === 1 ? q : this.road.length - q);
    return this.dir === 1 ? heading : wrapAngle(heading + Math.PI);
  }

  /** q 지점의 앞뒤 span(m) 안에서 길이 꺾인 각도 */
  bendAt(q: number, span: number): number {
    return Math.abs(wrapAngle(this.heading(Math.min(this.to, q + span)) - this.heading(Math.max(this.from, q - span))));
  }

  /** 옆으로 u만큼 간 자리의 차로. 도로 밖이면 가장 가까운 차로 */
  laneAt(u: number): number {
    return Math.min(this.lanes.length - 1, Math.max(0, Math.floor(u / this.laneWidth)));
  }

  /** 차로 가운데의 u */
  middleOf(lane: number): number {
    return (lane + 0.5) * this.laneWidth;
  }

  /** k번째 차선의 q 지점. bare는 횡단보도처럼 선이 끊긴 곳 */
  lineAt(k: number, q: number): 'lane' | 'solid' | 'bare' {
    const part = this.lines[k]?.find((p) => q >= p.from && q <= p.to);
    return !part ? 'bare' : part.solid ? 'solid' : 'lane';
  }

  /** k번째 차선에서 q 지점을 지나 있는 흰 실선이 시작하는 자리 */
  solidFrom(k: number, q: number): number {
    return this.lines[k]?.find((p) => p.solid && q >= p.from && q <= p.to)?.from ?? Infinity;
  }

  /** 중앙선의 오른쪽 가장자리. 그려져 있지 않은 곳이면 null */
  centerAt(q: number): number | null {
    return this.middle.find((p) => q >= p.from && q <= p.to)?.edge ?? null;
  }

  /** q 지점의 제한속도 */
  limitAt(q: number): number {
    return this.speeds.find((p) => q >= p.from - 0.01 && q <= p.to + 0.01)?.speed ?? Infinity;
  }

  schoolAt(q: number): boolean {
    return this.zones.some(([a, b]) => q >= a && q <= b);
  }

  /** 반대쪽 차도의 폭 */
  get facing(): number {
    return widthOf(this.road, this.laneWidth) - this.width;
  }
}

/** 동네의 모든 길. 처음 쓸 때 하나씩 만든다. */
export class Ways {
  readonly map: MapData;
  private readonly made = new Map<string, Way>();
  private readonly paint = new Map<number, PaintLine[]>();
  private readonly ends = new Map<number, [road: number, dir: 1 | -1][]>();
  private readonly turns = new Map<string, Turn[]>();

  constructor(
    readonly roads: RoadIndex,
    private readonly signals: readonly Signal[],
  ) {
    this.map = roads.map;
    const put = <K, V>(map: Map<K, V[]>, key: K, value: V) => map.set(key, [...(map.get(key) ?? []), value]);
    for (const line of paintLines(this.map)) put(this.paint, line.road, line);
    for (const { id, from, to } of this.map.roads) {
      put(this.ends, from, [id, 1]);
      put(this.ends, to, [id, -1]);
    }
    for (const turn of this.map.turns) put(this.turns, this.pair(this.map.lanes[turn.from], this.map.lanes[turn.to]), turn);
  }

  private pair(a: { road: number; dir: number }, b: { road: number; dir: number }): string {
    return `${a.road}:${a.dir}>${b.road}:${b.dir}`;
  }

  of(road: number, dir: 1 | -1): Way {
    const key = `${road}:${dir}`;
    let way = this.made.get(key);
    if (!way) this.made.set(key, (way = new Way(this.roads, this.map.roads[road], dir, this.paint.get(road) ?? [], this.signals)));
    return way;
  }

  /** 교차로에서 나가는 길. 거꾸로 들어가게 되는 일방통행 길도 넣는다. */
  leaving(junction: number): Way[] {
    return (this.ends.get(junction) ?? []).map(([road, dir]) => this.of(road, dir));
  }

  /** 한 길에서 다른 길로 갈 수 있는 회전들 */
  between(from: Way, to: Way): Turn[] {
    return this.turns.get(this.pair({ road: from.road.id, dir: from.dir }, { road: to.road.id, dir: to.dir })) ?? [];
  }

  /** 이 길의 끝에서 할 수 있는 회전들 */
  from(way: Way): Turn[] {
    return this.leaving(way.after.id).flatMap((to) => this.between(way, to));
  }
}

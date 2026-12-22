/**
 * 차로 가운데 선, 정지선, 횡단보도, 교차로 노면과 회전 경로(기획서 3장 6번).
 * 한국은 우측통행이라 진행 방향의 오른쪽에 차로를 놓는다.
 */
import {
  along,
  bezier,
  dist,
  intersect,
  mix,
  nearest,
  offset,
  segmentDistance,
  signedArea,
  slice,
} from '../../src/map/geom';
import type { Crosswalk, Lane, Pt, Pt3, StopLine, Turn, TurnKind } from '../../src/map/types';
import { edgeLength, halfWidth, outward, type Edge, type Graph, type Leg } from './graph';
import { between, branchesOf, RANK, type Cluster, type Junctions, type Move } from './junctions';
import type { OsmData } from './osm';
import { CROSSING, crossingWidths, LANE_WIDTH } from './rules';

const DEG = Math.PI / 180;

/** 지도의 도로는 꺾은선이라, 꺾인 점마다 둥근 곡선으로 바꾼다. */
export function roundBends(graph: Graph): void {
  for (const edge of graph.edges) {
    const radius = isMajor(edge) ? 45 : 9;
    const { pts, keys } = edge;
    const newPts: Pt3[] = [pts[0]];
    const newKeys: string[] = [keys[0]];
    const spansAt = edge.spans.map((span) => along(edge.pts, span.to).p);
    for (let i = 1; i < pts.length - 1; i++) {
      const [a, p, b] = [pts[i - 1], pts[i], pts[i + 1]];
      const da = dist(a, p);
      const db = dist(p, b);
      const bend = between(Math.atan2(p[1] - a[1], p[0] - a[0]), Math.atan2(b[1] - p[1], b[0] - p[0]));
      // 앞뒤 꺾인 점과 곡선이 겹치지 않게 선분의 절반까지만 쓴다.
      const t = Math.min(radius * Math.tan(Math.min(bend, 2.6) / 2), da * 0.48, db * 0.48);
      if (bend < 3 * DEG || t < 0.3) {
        newPts.push(p);
        newKeys.push(keys[i]);
        continue;
      }
      const from = mix(p, a, t / da);
      const to = mix(p, b, t / db);
      for (const k of [0, 0.25, 0.5, 0.75, 1]) {
        const m = 1 - k;
        newPts.push([
          m * m * from[0] + 2 * m * k * p[0] + k * k * to[0],
          m * m * from[1] + 2 * m * k * p[1] + k * k * to[1],
          p[2],
        ]);
        newKeys.push(k === 0.5 ? keys[i] : '');
      }
    }
    newPts.push(pts[pts.length - 1]);
    newKeys.push(keys[keys.length - 1]);
    edge.pts = newPts;
    edge.keys = newKeys;
    respan(edge, spansAt);
  }
}

/** 도로 모양을 바꾼 뒤 구간 경계를 새 길이에 맞춘다. */
function respan(edge: Edge, ends: Pt3[]): void {
  let from = 0;
  edge.spans.forEach((span, i) => {
    span.from = from;
    span.to = i === edge.spans.length - 1 ? edgeLength(edge) : Math.max(from, nearest(edge.pts, ends[i]).s);
    from = span.to;
  });
}

const isMajor = (edge: Edge): boolean => edge.cls === 'secondary' || edge.cls === 'tertiary';

/**
 * 지도에 너무 붙어 그려진 왕복 분리 도로를 벌려 양쪽 차로가 겹치지 않게 한다.
 * 분리가 시작되는 끝에서는 두 차도가 왕복 도로의 오른쪽 절반과 왼쪽 절반 자리로 자연스럽게 모인다.
 */
export function spreadDualRoads(graph: Graph): void {
  const before = new Map([...graph.edges].map((e) => [e, e.pts]));
  for (const edge of graph.edges) {
    if (!edge.dual) continue;
    const ends = edge.spans.map((span) => along(edge.pts, span.to).p);
    edge.pts = before.get(edge)!.map((p, i, pts) => {
      let push = 0;
      for (const mate of edge.partners) {
        const need = halfWidth(edge) + halfWidth(mate) + 0.6;
        push = Math.max(push, (need - nearest(before.get(mate)!, p).d) / 2);
      }
      if (push <= 0) return p;
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(pts.length - 1, i + 1)];
      const len = dist(a, b) || 1;
      return [p[0] + ((b[1] - a[1]) / len) * push, p[1] - ((b[0] - a[0]) / len) * push, p[2]];
    });
    respan(edge, ends);
  }
}

/** 교차로에 붙은 길 끝을 바깥쪽으로 본 모양 */
interface LegShape {
  leg: Leg;
  pts: Pt3[];
  half: number;
  length: number;
  major: boolean;
}

const shapeOf = (leg: Leg): LegShape => ({
  leg,
  pts: outward(leg),
  half: halfWidth(leg.edge),
  length: edgeLength(leg.edge),
  major: isMajor(leg.edge),
});

/** 교차로 모퉁이의 둥근 정도(보도 끝 반지름, m) */
const cornerRadius = (a: LegShape, b: LegShape): number => (a.major && b.major ? 8 : a.major || b.major ? 5 : 4);

/**
 * 길 끝을 다른 길의 노면과 겹치지 않을 때까지 뒤로 물린 거리.
 * 우회전이 모퉁이 반지름대로 돌아갈 수 있게, 좁은 각으로 만날수록 더 물린다.
 */
function clearDistance(me: LegShape, others: LegShape[], limit: number, rounded: boolean): number {
  for (let s = 0; s < limit; s += 0.5) {
    const { p, heading } = along(me.pts, s);
    const nx = Math.sin(heading) * me.half;
    const ny = -Math.cos(heading) * me.half;
    const right: Pt = [p[0] + nx, p[1] + ny];
    const left: Pt = [p[0] - nx, p[1] - ny];
    const clear = others.every((other) => {
      let run = 0;
      // 제자리로 돌아오는 고리 길은 반대쪽 끝에서 절반까지만 견준다.
      const reach = other.leg.edge === me.leg.edge ? me.length / 2 : 90;
      for (let i = 1; i < other.pts.length && run < reach; i++) {
        const a = other.pts[i - 1];
        const b = other.pts[i];
        run += dist(a, b);
        const angle = between(Math.atan2(b[1] - a[1], b[0] - a[0]), heading);
        const margin = rounded && angle > 25 * DEG ? cornerRadius(me, other) * (1 + Math.cos(angle)) : 0.2;
        if (segmentDistance(left, right, a, b) < other.half + margin) return false;
      }
      return true;
    });
    if (clear) return s;
  }
  return limit;
}

/** 합류하거나 갈라지는 차가 부드럽게 옮겨 갈 수 있게 본길에서 비워 두는 거리(m) */
const MERGE_ROOM = 8;

export type Trims = Map<Edge, [from: number, to: number]>;

function trimLegs(clusters: Cluster[]): Trims {
  const trims: Trims = new Map();
  const set = (leg: Leg, d: number) => {
    const t = trims.get(leg.edge) ?? [0, 0];
    t[leg.end] = d;
    trims.set(leg.edge, t);
  };
  for (const cluster of clusters) {
    const shapes = cluster.legs.map(shapeOf);
    // 양쪽 교차로가 한 도로를 나눠 쓰므로 절반까지만 물린다.
    const limit = (s: LegShape) => Math.min(60, s.length / 2 - 1);
    if (cluster.kind === 'end' || cluster.kind === 'edge') {
      for (const { leg } of shapes) set(leg, 0);
    } else if (cluster.kind === 'joint') {
      const [a, b] = shapes;
      const narrow = Math.abs(a.half - b.half) > 0.1;
      for (const shape of shapes) set(shape.leg, Math.min(limit(shape), Math.max(narrow ? 10 : 0, bendTrim(a, b))));
    } else if (cluster.kind === 'split') {
      for (const shape of shapes) set(shape.leg, Math.min(6, limit(shape)));
    } else {
      const branches = cluster.kind === 'merge' && cluster.nodes.length === 1 ? branchesOf(cluster.nodes[0]) : [];
      const main = cluster.legs.filter((l) => !branches.some((b) => b.edge === l.edge && b.end === l.end));
      const shallow =
        branches.length > 0 &&
        branches.every((b) => main.some((m) => between(headingOf(m), headingOf(b)) < 60 * DEG));
      const blocks = [...cluster.inner].map((edge): LegShape => shapeOf({ edge, end: 0 }));
      const mainShapes = shapes.filter((s) => main.includes(s.leg));
      for (const shape of shapes) {
        if (shallow && mainShapes.includes(shape)) {
          set(shape.leg, Math.min(limit(shape), Math.max(MERGE_ROOM, bendTrim(mainShapes[0], mainShapes[1]))));
          continue;
        }
        const others = [...shapes.filter((s) => s !== shape), ...blocks];
        set(shape.leg, clearDistance(shape, others, limit(shape), !shallow));
      }
    }
  }
  return trims;
}

/** 이어지는 두 길이 꺾인 만큼 물려서, 그 사이를 부드러운 곡선으로 잇게 한다. */
function bendTrim(a: LegShape, b: LegShape): number {
  const bend = Math.PI - between(along(a.pts, 0).heading, along(b.pts, 0).heading);
  return bend < 3 * DEG ? 0 : (a.major ? 45 : 9) * Math.tan(Math.min(bend, 2.6) / 2);
}

const headingOf = (leg: Leg): number => along(outward(leg), Math.min(12, edgeLength(leg.edge) * 0.6)).heading;

/** 도로 가운데 선에서 중앙선까지의 거리(오른쪽 +). 왕복 차로 수가 다르면 중앙선이 치우친다. */
const centerOffset = (lanes: readonly [number, number]): number => ((lanes[1] - lanes[0]) / 2) * LANE_WIDTH;

export interface Shapes {
  trims: Trims;
  lanes: Lane[];
  turns: Turn[];
  stopLines: StopLine[];
  crosswalks: Crosswalk[];
  polygons: Map<Cluster, Pt[]>;
}

const laneKey = (edge: Edge, dir: 1 | -1, index: number): string => `${edge.id}:${dir}:${index}`;

function buildLanes(edges: Edge[], roadId: Map<Edge, number>, trims: Trims) {
  const lanes: Lane[] = [];
  const at = new Map<string, Lane>();
  for (const edge of edges) {
    const length = edgeLength(edge);
    const [ta, tb] = trims.get(edge)!;
    const base = slice(edge.pts, ta, length - tb);
    const center = centerOffset(edge.lanes);
    for (const dir of [1, -1] as const) {
      const count = edge.lanes[dir === 1 ? 0 : 1];
      for (let index = 0; index < count; index++) {
        const shift = edge.shared ? 0 : center + dir * (index + 0.5) * LANE_WIDTH;
        const pts = offset(base, shift);
        if (dir === -1) pts.reverse();
        const lane: Lane = { id: lanes.length, road: roadId.get(edge)!, dir, index, pts };
        lanes.push(lane);
        at.set(laneKey(edge, dir, index), lane);
      }
    }
  }
  return { lanes, at };
}

const range = (from: number, to: number): number[] => Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i);

/** 직진 차로 짝. 나가는 쪽이 넓으면 중앙선에 맞추고, 좁으면 바깥 차로에 맞춘다. */
const straightTarget = (i: number, n: number, m: number): number => (m >= n ? i : Math.max(0, i - (n - m)));

/** 들어오는 길의 차로마다 갈 수 있는 방향을 나눈다. */
function laneChoices(cluster: Cluster, from: Leg, moves: Move[]): { move: Move; pairs: [number, number][] }[] {
  const count = (leg: Leg, entering: boolean) => leg.edge.lanes[(leg.end === 1) === entering ? 0 : 1];
  const n = count(from, true);
  const out = moves.map((move) => ({ move, m: count(move.to, false), pairs: [] as [number, number][] }));
  const has = (kind: TurnKind) => out.some((o) => o.move.kind === kind);

  if (cluster.kind !== 'cross') {
    const main = out.find((o) => o.move.kind === 'straight')?.m ?? 0;
    // 본길이 좁아지면 남는 차로가 갈라지는 길로 간다.
    const spare = Math.max(1, n - main);
    for (const o of out) {
      const joint = cluster.kind === 'joint' || cluster.kind === 'split';
      if (o.move.kind === 'straight') {
        const first = has('left') ? Math.max(0, n - o.m) : 0;
        const last = has('right') ? Math.min(n, first + o.m) : n;
        o.pairs = range(first, last).map((i) => [i, joint ? Math.min(i, o.m - 1) : straightTarget(i - first, last - first, o.m)]);
        if (joint) for (const extra of range(n, o.m)) o.pairs.push([n - 1, extra]);
      } else if (o.move.kind === 'merge') {
        // 오른쪽에서 들어오면 맨 바깥 차로로, 왼쪽에서 들어오면 1차로로 합류한다.
        const fromRight = o.move.angle > 0;
        o.pairs = range(0, n).map((i) => [i, fromRight ? Math.max(0, o.m - n + i) : Math.min(i, o.m - 1)]);
      } else {
        const lanes = Math.min(spare, o.m);
        // 갈라지는 길의 차로가 더 많으면 가장 안쪽 차로에서 나머지로 퍼진다.
        o.pairs = range(0, o.m).map((i) => {
          const k = Math.min(i, lanes - 1);
          return o.move.kind === 'right' ? [n - 1 - k, o.m - 1 - i] : [k, i];
        });
      }
    }
    return out;
  }

  const left = has('left');
  const straight = has('straight');
  const right = has('right');
  let leftLanes = 0;
  if (left) {
    if (n === 1) leftLanes = 1;
    else if (straight) leftLanes = n >= 5 ? 2 : 1;
    else leftLanes = right ? Math.ceil(n / 2) : n;
  }
  // 3차로 이상이면 1차로는 좌회전 전용, 2차로 이하면 직진과 함께 쓴다.
  const straightFrom = left && n >= 3 ? leftLanes : 0;
  const rightLanes = !right ? 0 : straight || left ? 1 : Math.min(n, 2);
  for (const o of out) {
    if (o.move.kind === 'left') o.pairs = range(0, Math.min(leftLanes, o.m)).map((i) => [i, i]);
    else if (o.move.kind === 'straight') o.pairs = range(straightFrom, n).map((i) => [i, straightTarget(i, n, o.m)]);
    else if (o.move.kind === 'right') o.pairs = range(0, Math.min(rightLanes, o.m)).map((i) => [n - 1 - i, o.m - 1 - i]);
    else if (o.move.kind === 'uturn') o.pairs = [[0, o.m - 1]];
  }
  return out;
}

/** 곡선에서 가장 급하게 도는 곳의 반지름 */
function tightest(a: Pt3, ctrl: Turn['ctrl'], b: Pt3): number {
  const pts = bezier(a, ctrl, b, 16);
  let radius = Infinity;
  for (let i = 1; i < pts.length - 1; i++) {
    const [p, q, r] = [pts[i - 1], pts[i], pts[i + 1]];
    const bend = between(Math.atan2(q[1] - p[1], q[0] - p[0]), Math.atan2(r[1] - q[1], r[0] - q[0]));
    if (bend > 1e-4) radius = Math.min(radius, (dist(p, q) + dist(q, r)) / 2 / bend);
  }
  return radius;
}

/** 두 차로 끝을 잇는 곡선의 조절점. 가장 완만하게 도는 것을 고른다. */
function controls(a: Pt3, ha: number, b: Pt3, hb: number, kind: TurnKind): Turn['ctrl'] {
  const d = dist(a, b);
  const pull = (ka: number, kb: number): Turn['ctrl'] => [
    a[0] + Math.cos(ha) * ka,
    a[1] + Math.sin(ha) * ka,
    b[0] - Math.cos(hb) * kb,
    b[1] - Math.sin(hb) * kb,
  ];
  if (kind === 'uturn') return pull(Math.max(4, d * 0.7), Math.max(4, d * 0.7));
  const choices = [pull(d * 0.36, d * 0.36)];
  const den = Math.sin(hb - ha);
  // 두 진행 방향이 만나는 점까지의 거리
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const ta = (dx * Math.sin(hb) - dy * Math.cos(hb)) / den;
  const tb = (dy * Math.cos(ha) - dx * Math.sin(ha)) / den;
  if (ta > 0 && tb > 0 && Number.isFinite(ta + tb)) {
    // 짧은 쪽 거리로 원을 그리고, 긴 쪽은 그만큼 곧게 간다.
    const angle = between(ha, hb);
    const cut = Math.min(ta, tb) * (1 - ((4 / 3) * Math.tan(angle / 4)) / Math.tan(angle / 2));
    choices.push(pull(ta - cut, tb - cut), pull(Math.min(ta, d) * 0.6, Math.min(tb, d) * 0.6));
  }
  const radius = choices.map((c) => tightest(a, c, b));
  return choices[radius.indexOf(Math.max(...radius))];
}

const headingAt = (pts: readonly Pt3[], last: boolean): number => {
  const [a, b] = last ? pts.slice(-2) : pts;
  return Math.atan2(b[1] - a[1], b[0] - a[0]);
};

function buildTurns(clusters: Cluster[], at: Map<string, Lane>): Turn[] {
  const turns: Turn[] = [];
  const enterDir = (leg: Leg): 1 | -1 => (leg.end === 1 ? 1 : -1);
  const leaveDir = (leg: Leg): 1 | -1 => (leg.end === 0 ? 1 : -1);
  for (const cluster of clusters) {
    const froms = new Set(cluster.moves.map((m) => m.from));
    for (const from of froms) {
      const open = cluster.moves.filter((m) => m.from === from && !m.blocked);
      for (const { move, pairs } of laneChoices(cluster, from, open)) {
        const seen = new Set<string>();
        for (const [i, k] of pairs) {
          if (seen.has(`${i}:${k}`)) continue;
          seen.add(`${i}:${k}`);
          const a = at.get(laneKey(from.edge, enterDir(from), i))!;
          const b = at.get(laneKey(move.to.edge, leaveDir(move.to), k))!;
          const end = a.pts[a.pts.length - 1];
          const start = b.pts[0];
          turns.push({
            id: turns.length,
            junction: cluster.id,
            from: a.id,
            to: b.id,
            kind: move.kind,
            ctrl: controls(end, headingAt(a.pts, true), start, headingAt(b.pts, false), move.kind),
          });
        }
      }
    }
  }
  return turns;
}

/** 승용차가 돌 수 있는 가장 작은 반지름(m) */
const TURN_RADIUS = 5.5;

/** 너무 급하게 돌아야 하는 곳은 길 끝을 조금 더 물려 돌 자리를 넓힌다. 넓힌 곳이 있으면 true */
function widen(edges: Edge[], lanes: Lane[], turns: Turn[], trims: Trims, isLoop: (edge: Edge) => boolean): boolean {
  const legs = new Map<string, Leg>();
  for (const turn of turns) {
    const from = lanes[turn.from];
    const to = lanes[turn.to];
    if (turn.kind === 'uturn' || tightest(from.pts[from.pts.length - 1], turn.ctrl, to.pts[0]) >= TURN_RADIUS) continue;
    for (const [road, end] of [[from.road, from.dir === 1 ? 1 : 0], [to.road, to.dir === 1 ? 0 : 1]] as const) {
      legs.set(`${road}:${end}`, { edge: edges[road], end });
    }
  }
  let grown = false;
  for (const { edge, end } of legs.values()) {
    const trim = trims.get(edge)!;
    // 양쪽 교차로 사이에 도로가 조금은 남게 한다. 제자리로 돌아오는 고리 길은 줄이지 않는다.
    if (edgeLength(edge) - trim[0] - trim[1] < 5 || isLoop(edge)) continue;
    trim[end] += 1.5;
    grown = true;
  }
  return grown;
}

/** 교차로 노면. 각 길 끝의 모서리를 둘러 잇고 모퉁이는 둥글린다. */
function polygonOf(cluster: Cluster, trims: Trims): Pt[] {
  if (cluster.kind === 'end' || cluster.kind === 'edge' || cluster.legs.length < 2) return [];
  const ends = cluster.legs.map((leg) => {
    const shape = shapeOf(leg);
    const t = trims.get(leg.edge)![leg.end];
    const { p, heading } = along(shape.pts, t);
    const nx = Math.sin(heading) * shape.half;
    const ny = -Math.cos(heading) * shape.half;
    return { p, heading, right: [p[0] + nx, p[1] + ny] as Pt, left: [p[0] - nx, p[1] - ny] as Pt };
  });
  const cx = ends.reduce((s, e) => s + e.p[0], 0) / ends.length;
  const cy = ends.reduce((s, e) => s + e.p[1], 0) / ends.length;
  // 길 끝이 가운데와 겹치면(갈림점의 큰길) 도로 방향으로 순서를 정한다.
  const bearing = (e: (typeof ends)[number]) =>
    Math.hypot(e.p[0] - cx, e.p[1] - cy) < 3 ? e.heading : Math.atan2(e.p[1] - cy, e.p[0] - cx);
  ends.sort((a, b) => bearing(a) - bearing(b));
  const poly: Pt[] = [];
  ends.forEach((end, i) => {
    const next = ends[(i + 1) % ends.length];
    poly.push(end.right, end.left);
    // 이 길의 왼쪽 가장자리와 다음 길의 오른쪽 가장자리가 만나는 모퉁이
    const a = end.left;
    const b = next.right;
    const ua: Pt = [-Math.cos(end.heading), -Math.sin(end.heading)];
    const ub: Pt = [-Math.cos(next.heading), -Math.sin(next.heading)];
    const den = ua[0] * ub[1] - ua[1] * ub[0];
    if (Math.abs(den) < 0.2) return;
    const t = ((b[0] - a[0]) * ub[1] - (b[1] - a[1]) * ub[0]) / den;
    const u = ((b[0] - a[0]) * ua[1] - (b[1] - a[1]) * ua[0]) / den;
    if (t <= 0 || u <= 0) return;
    // 좁은 각에서는 모퉁이 점이 멀리 있어서, 우회전하는 차가 지나갈 자리가 남을 만큼만 파고든다.
    const k = Math.min(1, (dist(a, b) * 0.7) / Math.min(t, u));
    const c: Pt = [
      (a[0] + ua[0] * t * k + b[0] + ub[0] * u * k) / 2,
      (a[1] + ua[1] * t * k + b[1] + ub[1] * u * k) / 2,
    ];
    for (const s of [0.25, 0.5, 0.75]) {
      const m = 1 - s;
      poly.push([
        m * m * a[0] + 2 * m * s * c[0] + s * s * b[0],
        m * m * a[1] + 2 * m * s * c[1] + s * s * b[1],
      ]);
    }
  });
  const crossed = poly.some((a, i) =>
    poly.some((c, j) => {
      if (j <= i + 1 || (i === 0 && j === poly.length - 1)) return false;
      return intersect(a, poly[i + 1], c, poly[(j + 1) % poly.length]) !== null;
    }),
  );
  return crossed || signedArea(poly) <= 0 ? hull(ends.flatMap((e) => [e.right, e.left])) : poly;
}

/** 볼록 껍질(반시계 방향) */
function hull(points: Pt[]): Pt[] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: Pt[]): Pt[] => {
    const out: Pt[] = [];
    for (const p of list) {
      while (out.length >= 2) {
        const [a, b] = [out[out.length - 2], out[out.length - 1]];
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(pts), ...half(pts.reverse())];
}

interface MappedCrossing {
  edge: Edge;
  s: number;
  signal: boolean;
}

/** 지도에 표시된 횡단보도 */
function mappedCrossings(graph: Graph, osm: OsmData): MappedCrossing[] {
  const out: MappedCrossing[] = [];
  for (const edge of graph.edges) {
    let s = 0;
    edge.keys.forEach((key, i) => {
      if (i > 0) s += dist(edge.pts[i - 1], edge.pts[i]);
      const tags = key ? osm.nodes.get(key)?.tags : undefined;
      if (tags?.highway !== 'crossing') return;
      out.push({ edge, s, signal: tags.crossing === 'traffic_signals' || tags['crossing:signals'] === 'yes' });
    });
  }
  return out;
}

/** 신호등 없는 교차로에서 일시정지 표지를 따라 들어오는 길. 작은 길에서 큰길로 나오는 쪽이 멈춘다. */
function stoppingLegs(cluster: Cluster): Leg[] {
  if (cluster.signal || cluster.roundabout || cluster.stop === false) return [];
  const legs = cluster.legs.filter((leg) => !leg.edge.link);
  const ranks = legs.map((leg) => RANK[leg.edge.cls]);
  const best = Math.min(...ranks);
  if (best > RANK.tertiary && !cluster.stop) return [];
  // 모두 같은 등급인 곳은 overrides.json에서 정했을 때만 세우고, 그때는 모든 쪽이 멈춘다.
  const same = ranks.every((r) => r === best);
  return legs.filter((_, i) => ranks[i] > best || (same && cluster.stop));
}

function buildCrossings(j: Junctions, graph: Graph, osm: OsmData, trims: Trims, roadId: Map<Edge, number>) {
  const stopLines: StopLine[] = [];
  const crosswalks: Crosswalk[] = [];
  const mapped = mappedCrossings(graph, osm).filter((c) => roadId.has(c.edge));
  const { gap, stopGap } = CROSSING;
  const widthsOf = ({ lanes, dual }: Edge) => crossingWidths((lanes[0] + lanes[1]) * (dual ? 2 : 1));

  for (const cluster of j.clusters) {
    if (cluster.kind !== 'cross') continue;
    const stopping = stoppingLegs(cluster);
    const sides = cluster.legs.map((leg) => {
      const { edge, end } = leg;
      const length = edgeLength(edge);
      const [near, far] = [trims.get(edge)![end], length - trims.get(edge)![1 - end]];
      const fromEnd = (d: number) => (end === 0 ? d : length - d);
      const found = mapped.filter((c) => c.edge === edge && fromEnd(c.s) < Math.min(45, length / 2));
      for (const c of found) mapped.splice(mapped.indexOf(c), 1);
      const wanted = found.length ? Math.min(...found.map((c) => fromEnd(c.s))) : 0;
      const centerOf = (width: number) => Math.max(wanted, near + gap + width / 2);
      const fits = (center: number, width: number) => center + width / 2 + stopGap + 1 < far;
      // 교차로 사이가 너무 짧으면 횡단보도를 두지 않는다.
      const width = (cluster.signal || found.length) && !edge.link ? widthsOf(edge).find((w) => fits(centerOf(w), w)) : undefined;
      return { leg, near, far, fromEnd, src: found.length ? ('osm' as const) : ('rule' as const), fits, width, center: width ? centerOf(width) : 0 };
    });
    // 중앙분리대가 있는 길에서는 들어오는 쪽과 나가는 쪽의 횡단보도가 한 줄로 이어지게 한다.
    for (const arm of cluster.arms) {
      const pair = sides.filter(({ leg, width }) => width && (leg === arm.in || leg === arm.out));
      if (pair.length < 2) continue;
      const out = pair.map(({ leg, fromEnd, center }) => {
        const { p } = along(leg.edge.pts, fromEnd(center));
        return p[0] * Math.cos(arm.angle) + p[1] * Math.sin(arm.angle);
      });
      const width = Math.min(pair[0].width!, pair[1].width!);
      pair.forEach((side, i) => {
        const center = side.center + Math.max(...out) - out[i];
        if (side.fits(center, width)) Object.assign(side, { center, width });
      });
    }
    for (const { leg, near, far, fromEnd, src, width, center } of sides) {
      const { edge, end } = leg;
      const road = roadId.get(edge)!;
      if (width) crosswalks.push({ road, s: fromEnd(center), width, junction: cluster.id, signal: cluster.signal !== null, src });
      const entering = edge.lanes[end === 1 ? 0 : 1] > 0;
      const rule = cluster.signal ? 'signal' : stopping.includes(leg) ? 'stop' : width ? 'yield' : null;
      if (!rule || !entering) continue;
      const line = width ? center + width / 2 + stopGap : near + 1;
      stopLines.push({ road, dir: end === 1 ? 1 : -1, s: fromEnd(Math.min(line, far - 0.5)), junction: cluster.id, rule });
    }
  }

  // 교차로와 떨어져 있는 횡단보도와 보행자 신호등
  const middle = [...mapped];
  for (const { edge, s } of j.midSignals) {
    if (!roadId.has(edge)) continue;
    const near = middle.find((c) => c.edge === edge && Math.abs(c.s - s) < 20);
    if (near) near.signal = true;
    else middle.push({ edge, s, signal: true });
  }
  for (const c of middle) {
    const length = edgeLength(c.edge);
    const [ta, tb] = trims.get(c.edge)!;
    const sideOf = (width: number) => width / 2 + stopGap + 1;
    const width = widthsOf(c.edge).find((w) => length - ta - tb >= sideOf(w) * 2);
    if (!width) continue;
    const s = Math.min(length - tb - sideOf(width), Math.max(ta + sideOf(width), c.s));
    const road = roadId.get(c.edge)!;
    crosswalks.push({ road, s, width, junction: -1, signal: c.signal, src: mapped.includes(c) ? 'osm' : 'rule' });
    const rule = c.signal ? 'signal' : 'yield';
    if (c.edge.lanes[0]) stopLines.push({ road, dir: 1, s: s - width / 2 - stopGap, junction: -1, rule });
    if (c.edge.lanes[1]) stopLines.push({ road, dir: -1, s: s + width / 2 + stopGap, junction: -1, rule });
  }
  return { stopLines, crosswalks };
}

export function buildShapes(graph: Graph, j: Junctions, osm: OsmData, edges: Edge[], roadId: Map<Edge, number>): Shapes {
  const trims = trimLegs(j.clusters);
  let { lanes, at } = buildLanes(edges, roadId, trims);
  let turns = buildTurns(j.clusters, at);
  const isLoop = (edge: Edge) => j.of.get(edge.a) === j.of.get(edge.b);
  for (let i = 0; i < 6 && widen(edges, lanes, turns, trims, isLoop); i++) {
    ({ lanes, at } = buildLanes(edges, roadId, trims));
    turns = buildTurns(j.clusters, at);
  }
  return {
    trims,
    lanes,
    turns,
    ...buildCrossings(j, graph, osm, trims, roadId),
    polygons: new Map(j.clusters.map((c) => [c, polygonOf(c, trims)])),
  };
}


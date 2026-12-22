/**
 * 입체 교차 높이(기획서 3장 5번).
 *
 * 노드를 함께 쓰지 않고 엇갈리는 곳을 모두 찾아, 지하차도는 내리고 고가도로는 올린다.
 * 다른 도로와 엇갈리지 않는 하천 다리와 산 밑 터널은 땅 높이 그대로 둔다(물이 낮고 산이 높은 것이다).
 */
import { dist, intersect } from '../../src/map/geom';
import type { Pt, Pt3 } from '../../src/map/types';
import { edgeLength, halfWidth, nodeOf, opposite, type Edge, type Graph, type Leg } from './graph';
import { HEIGHT, LANE_WIDTH } from './rules';

export interface Overpass {
  p: Pt;
  upper: { edge: Edge | null; s: number };
  lower: { edge: Edge | null; s: number };
}

export interface BackgroundRoad {
  pts: Pt[];
  layer: number;
}

const layerAt = (edge: Edge, s: number): number =>
  edge.spans.find((span) => s >= span.from - 0.01 && s <= span.to + 0.01)?.layer ?? 0;

interface Segment {
  edge: Edge | null;
  a: readonly number[];
  b: readonly number[];
  s: number;
  layer: number | null;
  half: number;
  keyA: string;
  keyB: string;
}

interface Crossing extends Overpass {
  /** 낮추거나 높일 도로와 그 위치, 높이 차가 유지되어야 하는 반쪽 길이 */
  move: Edge;
  at: number;
  rise: number;
  reach: number;
}

function findCrossings(graph: Graph, background: BackgroundRoad[]): Crossing[] {
  const segments: Segment[] = [];
  for (const edge of graph.edges) {
    let s = 0;
    for (let i = 1; i < edge.pts.length; i++) {
      const a = edge.pts[i - 1];
      const b = edge.pts[i];
      segments.push({ edge, a, b, s, layer: null, half: halfWidth(edge), keyA: edge.keys[i - 1], keyB: edge.keys[i] });
      s += dist(a, b);
    }
  }
  const roads = segments.length;
  for (const { pts, layer } of background) {
    for (let i = 1; i < pts.length; i++) {
      segments.push({ edge: null, a: pts[i - 1], b: pts[i], s: 0, layer, half: LANE_WIDTH, keyA: '', keyB: '' });
    }
  }
  const out: Crossing[] = [];
  for (let i = 0; i < roads; i++) {
    const one = segments[i];
    for (let j = i + 1; j < segments.length; j++) {
      const two = segments[j];
      if (
        Math.max(one.a[0], one.b[0]) < Math.min(two.a[0], two.b[0]) ||
        Math.max(two.a[0], two.b[0]) < Math.min(one.a[0], one.b[0]) ||
        Math.max(one.a[1], one.b[1]) < Math.min(two.a[1], two.b[1]) ||
        Math.max(two.a[1], two.b[1]) < Math.min(one.a[1], one.b[1])
      ) {
        continue;
      }
      if (two.edge && [one.keyA, one.keyB].some((k) => k === two.keyA || k === two.keyB)) continue;
      const hit = intersect(one.a, one.b, two.a, two.b);
      if (!hit) continue;
      const s1 = one.s + hit.t * dist(one.a, one.b);
      const s2 = two.s + hit.u * dist(two.a, two.b);
      const l1 = layerAt(one.edge!, s1);
      const l2 = two.edge ? layerAt(two.edge, s2) : two.layer!;
      const p: Pt = [one.a[0] + (one.b[0] - one.a[0]) * hit.t, one.a[1] + (one.b[1] - one.a[1]) * hit.t];
      if (l1 === l2) {
        if (!two.edge) continue;
        throw new Error(`도로가 엇갈리는데 위아래를 알 수 없습니다: ${one.edge!.name} × ${two.edge.name}`);
      }
      const upper = l1 > l2 ? { seg: one, s: s1, layer: l1 } : { seg: two, s: s2, layer: l2 };
      const lower = l1 > l2 ? { seg: two, s: s2, layer: l2 } : { seg: one, s: s1, layer: l1 };
      const down = lower.layer < 0 && lower.seg.edge !== null;
      const moved = down ? lower : upper;
      const still = down ? upper : lower;
      if (!moved.seg.edge) continue;
      const cos =
        ((one.b[0] - one.a[0]) * (two.b[0] - two.a[0]) + (one.b[1] - one.a[1]) * (two.b[1] - two.a[1])) /
        (dist(one.a, one.b) * dist(two.a, two.b));
      const sin = Math.max(0.3, Math.sqrt(1 - cos * cos));
      out.push({
        p,
        upper: { edge: upper.seg.edge, s: upper.s },
        lower: { edge: lower.seg.edge, s: lower.s },
        move: moved.seg.edge,
        at: moved.s,
        rise: down ? -HEIGHT.clearance : HEIGHT.clearance,
        reach: (still.seg.half + moved.seg.half * Math.abs(cos)) / sin + 1,
      });
    }
  }
  return out;
}

/** 오르막 곡선. 0에서 1(최대 높이), 1에서 0(평지)이고 양 끝을 부드럽게 둥글린다. */
function ramp(t: number): number {
  const k = 0.2;
  const m = 1 / (1 - k);
  if (t <= 0) return 1;
  if (t >= 1) return 0;
  if (t < k) return 1 - (m * t * t) / (2 * k);
  if (t > 1 - k) return (m * (1 - t) * (1 - t)) / (2 * k);
  return 1 - m * (t - k / 2);
}
const RAMP_LENGTH = (HEIGHT.clearance / HEIGHT.grade) * 1.25;

interface Chain {
  /** 이어진 도로들. flip이면 도로 방향과 반대로 지난다. */
  parts: { edge: Edge; start: number; length: number; flip: boolean }[];
  length: number;
  /** 양 끝이 지도 경계라서 오르막이 지도 밖으로 이어져도 되는지 */
  open: [boolean, boolean];
}

/** 갈림길이 나올 때까지 앞뒤로 이어진 도로를 한 줄로 늘어놓는다. */
function chainOf(edge: Edge): Chain {
  const follow = (leg: Leg): { list: Leg[]; open: boolean } => {
    const list: Leg[] = [];
    let at = leg;
    for (;;) {
      const node = nodeOf(at);
      if (node.legs.length !== 2) return { list, open: node.cut };
      const next = node.legs.find((l) => l.edge !== at.edge);
      if (!next || next.edge === edge || list.some((l) => l.edge === next.edge)) return { list, open: false };
      list.push(next);
      at = opposite(next);
    }
  };
  const back = follow({ edge, end: 0 });
  const front = follow({ edge, end: 1 });
  const order = [
    ...back.list.reverse().map((leg) => ({ edge: leg.edge, flip: leg.end === 0 })),
    { edge, flip: false },
    ...front.list.map((leg) => ({ edge: leg.edge, flip: leg.end === 1 })),
  ];
  const chain: Chain = { parts: [], length: 0, open: [back.open, front.open] };
  for (const part of order) {
    const length = edgeLength(part.edge);
    chain.parts.push({ ...part, start: chain.length, length });
    chain.length += length;
  }
  return chain;
}

function setHeights(edge: Edge, z: (s: number) => number): void {
  const pts: Pt3[] = [];
  const keys: string[] = [];
  let s = 0;
  edge.pts.forEach((p, i) => {
    if (i > 0) {
      const prev = edge.pts[i - 1];
      const d = dist(prev, p);
      const steps = Math.ceil(d / 6);
      for (let k = 1; k < steps; k++) {
        const t = k / steps;
        const here = z(s + d * t);
        // 평평한 곳에는 점을 더 넣지 않는다.
        if (here === z(s) && here === z(s + d)) continue;
        pts.push([prev[0] + (p[0] - prev[0]) * t, prev[1] + (p[1] - prev[1]) * t, here]);
        keys.push('');
      }
      s += d;
    }
    pts.push([p[0], p[1], z(s)]);
    keys.push(edge.keys[i]);
  });
  edge.pts = pts;
  edge.keys = keys;
}

/** 엇갈리는 도로의 높이를 정하고, 엇갈리는 곳을 돌려준다. */
export function applyHeights(graph: Graph, background: BackgroundRoad[]): Overpass[] {
  const crossings = findCrossings(graph, background);
  const done = new Set<Edge>();
  for (const crossing of crossings) {
    if (done.has(crossing.move)) continue;
    const chain = chainOf(crossing.move);
    const ranges: { from: number; to: number; rise: number }[] = [];
    for (const part of chain.parts) {
      for (const c of crossings) {
        if (c.move !== part.edge) continue;
        const at = part.start + (part.flip ? part.length - c.at : c.at);
        ranges.push({ from: at - c.reach, to: at + c.reach, rise: c.rise });
      }
    }
    const rise = ranges[0].rise;
    const from = Math.min(...ranges.map((r) => r.from));
    const to = Math.max(...ranges.map((r) => r.to));
    const room = [chain.open[0] ? Infinity : from, chain.open[1] ? Infinity : chain.length - to];
    const [before, after] = room.map((r) => Math.max(1, Math.min(RAMP_LENGTH, r)));
    const z = (s: number): number => {
      if (s < from) return rise * ramp((from - s) / before);
      if (s > to) return rise * ramp((s - to) / after);
      return rise;
    };
    for (const part of chain.parts) {
      done.add(part.edge);
      setHeights(part.edge, (s) => z(part.start + (part.flip ? part.length - s : s)));
    }
  }
  return crossings;
}


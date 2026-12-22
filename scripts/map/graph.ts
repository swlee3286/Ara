/** 도로를 지도 범위에서 자르고, 만나는 점에서 끊어 연결 그래프로 만든다(기획서 3장 3번, 7번). */
import { along, lengthOf } from '../../src/map/geom';
import type { Pt, Pt3, RoadClass, Source, Structure } from '../../src/map/types';
import { LANE_WIDTH } from './rules';
import type { RoadWay } from './ways';

export interface EdgeSpan {
  from: number;
  to: number;
  way: string;
  speed: number;
  speedSrc: Source;
  lanesSrc: Source;
  structure: Structure;
  layer: number;
}

export interface Edge {
  id: number;
  name: string;
  cls: RoadClass;
  link: boolean;
  oneway: boolean;
  lanes: [number, number];
  shared: boolean;
  spans: EdgeSpan[];
  a: Node;
  b: Node;
  pts: Pt3[];
  /** pts마다 해당하는 OSM 노드 번호. 새로 넣은 점은 빈 문자열 */
  keys: string[];
  /** 왕복 분리 도로일 때 반대쪽 차도까지의 거리와 그 도로들 */
  dual: number;
  partners: Set<Edge>;
}

/** 노드에 붙은 도로의 한쪽 끝. end가 0이면 도로가 여기서 시작하고, 1이면 여기서 끝난다. */
export interface Leg {
  edge: Edge;
  end: 0 | 1;
}

export interface Node {
  key: string;
  p: Pt;
  /** 지도 경계에서 잘린 끝 */
  cut: boolean;
  legs: Leg[];
}

export interface Graph {
  nodes: Set<Node>;
  edges: Set<Edge>;
}

export const nodeOf = (leg: Leg): Node => (leg.end === 0 ? leg.edge.a : leg.edge.b);
export const farNode = (leg: Leg): Node => (leg.end === 0 ? leg.edge.b : leg.edge.a);
export const opposite = (leg: Leg): Leg => ({ edge: leg.edge, end: leg.end === 0 ? 1 : 0 });
/** 이 길을 따라 노드로 들어올 수 있는지 / 노드에서 나갈 수 있는지 */
export const canEnter = (leg: Leg): boolean => leg.edge.lanes[leg.end === 1 ? 0 : 1] > 0;
export const canLeave = (leg: Leg): boolean => leg.edge.lanes[leg.end === 0 ? 0 : 1] > 0;
/** 노드에서 바깥쪽으로 가는 순서의 점들 */
export const outward = (leg: Leg): Pt3[] => (leg.end === 0 ? leg.edge.pts : [...leg.edge.pts].reverse());
export const edgeLength = (edge: Edge): number => lengthOf(edge.pts);
export const halfWidth = (edge: Edge): number =>
  ((edge.shared ? 1 : edge.lanes[0] + edge.lanes[1]) * LANE_WIDTH) / 2;
/** 노드 쪽 끝에 있는 구간 번호 */
export const wayAt = (leg: Leg): string => leg.edge.spans[leg.end === 0 ? 0 : leg.edge.spans.length - 1].way;

/** 노드에서 d미터 나간 곳에서 도로가 향하는 방향 */
export function tangentOut(leg: Leg, d: number): number {
  const pts = outward(leg);
  return along(pts, Math.min(d, lengthOf(pts) * 0.6)).heading;
}

/** 노드에서 d미터 나간 지점을 바라보는 방향 */
export function chordOut(leg: Leg, d: number): number {
  const pts = outward(leg);
  const { p } = along(pts, Math.min(d, lengthOf(pts)));
  return Math.atan2(p[1] - pts[0][1], p[0] - pts[0][0]);
}

interface Vertex {
  key: string;
  p: Pt;
  cut: boolean;
}

/** 지도 범위 안에 있는 부분만 남긴다. 한 도로가 나갔다 들어오면 여러 조각이 된다. */
function clip(way: RoadWay, position: (ref: string) => Pt, halfX: number, halfY: number): Vertex[][] {
  const inside = (p: Pt) => Math.abs(p[0]) <= halfX && Math.abs(p[1]) <= halfY;
  const pieces: Vertex[][] = [];
  let piece: Vertex[] = [];
  let cuts = 0;
  const cutAt = (a: Pt, b: Pt, t: number): Vertex => ({
    key: `cut:${way.id}:${cuts++}`,
    p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t],
    cut: true,
  });
  const finish = () => {
    if (piece.length > 1) pieces.push(piece);
    piece = [];
  };
  const refs = way.refs.filter((ref, i) => i === 0 || ref !== way.refs[i - 1]);
  if (inside(position(refs[0]))) piece.push({ key: refs[0], p: position(refs[0]), cut: false });
  for (let i = 1; i < refs.length; i++) {
    const a = position(refs[i - 1]);
    const b = position(refs[i]);
    // 선분이 사각형 안에 있는 범위 [t0, t1]
    let t0 = 0;
    let t1 = 1;
    for (const axis of [0, 1] as const) {
      const half = axis === 0 ? halfX : halfY;
      const d = b[axis] - a[axis];
      if (d === 0) {
        if (Math.abs(a[axis]) > half) t1 = -1;
        continue;
      }
      const u = (-half - a[axis]) / d;
      const v = (half - a[axis]) / d;
      t0 = Math.max(t0, Math.min(u, v));
      t1 = Math.min(t1, Math.max(u, v));
    }
    if (t0 >= t1) {
      finish();
      continue;
    }
    if (t0 > 0) {
      finish();
      piece.push(cutAt(a, b, t0));
    }
    if (t1 < 1) {
      piece.push(cutAt(a, b, t1));
      finish();
    } else {
      piece.push({ key: refs[i], p: b, cut: false });
    }
  }
  finish();
  return pieces;
}

const sameRoad = (e: Edge, f: Edge): boolean =>
  e.name === f.name &&
  e.cls === f.cls &&
  e.link === f.link &&
  e.oneway === f.oneway &&
  e.shared === f.shared &&
  e.lanes[0] === f.lanes[0] &&
  e.lanes[1] === f.lanes[1];

function reverse(edge: Edge): void {
  const len = edgeLength(edge);
  edge.pts.reverse();
  edge.keys.reverse();
  edge.lanes = [edge.lanes[1], edge.lanes[0]];
  edge.spans = edge.spans.map((s) => ({ ...s, from: len - s.to, to: len - s.from })).reverse();
  for (const leg of new Set([...edge.a.legs, ...edge.b.legs])) {
    if (leg.edge === edge) leg.end = leg.end === 0 ? 1 : 0;
  }
  [edge.a, edge.b] = [edge.b, edge.a];
}

/** 버스정류장이나 다리에서 나뉜 구간처럼, 차로와 이름이 그대로인 도로를 다시 하나로 잇는다. */
function joinStraight(graph: Graph): void {
  for (const node of [...graph.nodes]) {
    if (node.cut || node.legs.length !== 2) continue;
    const [one, two] = node.legs;
    const e = one.edge;
    const f = two.edge;
    if (e === f) continue;
    if (e.oneway && one.end === two.end) continue;
    if (one.end === 0 && two.end === 0) reverse(e);
    else if (one.end === 1 && two.end === 1) {
      if (e.lanes[0] !== e.lanes[1]) continue;
      reverse(f);
    }
    if (!sameRoad(e, f)) continue;
    const [first, second] = one.end === 1 ? [e, f] : [f, e];
    const base = edgeLength(first);
    first.pts.push(...second.pts.slice(1));
    first.keys.push(...second.keys.slice(1));
    first.spans.push(...second.spans.map((s) => ({ ...s, from: s.from + base, to: s.to + base })));
    first.b = second.b;
    const far = second.b.legs.find((l) => l.edge === second && l.end === 1)!;
    far.edge = first;
    graph.edges.delete(second);
    graph.nodes.delete(node);
  }
}

export function buildGraph(
  ways: RoadWay[],
  position: (ref: string) => Pt,
  halfX: number,
  halfY: number,
): Graph {
  const pieces = ways.flatMap((way) => clip(way, position, halfX, halfY).map((verts) => ({ way, verts })));
  const uses = new Map<string, number>();
  for (const { verts } of pieces) for (const v of verts) uses.set(v.key, (uses.get(v.key) ?? 0) + 1);

  const nodes = new Map<string, Node>();
  const nodeAt = (v: Vertex): Node => {
    let node = nodes.get(v.key);
    if (!node) nodes.set(v.key, (node = { key: v.key, p: v.p, cut: v.cut, legs: [] }));
    return node;
  };
  const edges = new Set<Edge>();
  for (const { way, verts } of pieces) {
    let start = 0;
    for (let i = 1; i < verts.length; i++) {
      if (i < verts.length - 1 && uses.get(verts[i].key)! < 2) continue;
      const part = verts.slice(start, i + 1);
      start = i;
      const pts = part.map((v): Pt3 => [v.p[0], v.p[1], 0]);
      const edge: Edge = {
        id: edges.size,
        name: way.name,
        cls: way.cls,
        link: way.link,
        oneway: way.oneway,
        lanes: [...way.lanes],
        shared: way.shared,
        spans: [
          {
            from: 0,
            to: lengthOf(pts),
            way: way.id,
            speed: way.speed,
            speedSrc: way.speedSrc,
            lanesSrc: way.lanesSrc,
            structure: way.structure,
            layer: way.layer,
          },
        ],
        a: nodeAt(part[0]),
        b: nodeAt(part[part.length - 1]),
        pts,
        keys: part.map((v) => v.key),
        dual: 0,
        partners: new Set(),
      };
      edge.a.legs.push({ edge, end: 0 });
      edge.b.legs.push({ edge, end: 1 });
      edges.add(edge);
    }
  }
  const graph: Graph = { nodes: new Set(nodes.values()), edges };
  joinStraight(graph);
  return graph;
}

/** 방향별로 따로 그려진 왕복 분리 도로의 짝을 찾는다. 우측통행이라 반대쪽 차도는 항상 왼쪽에 있다. */
export function pairDualRoads(graph: Graph): void {
  const oneways = [...graph.edges].filter((e) => e.oneway && !e.link);
  for (const edge of oneways) {
    const major = edge.cls === 'secondary' || edge.cls === 'tertiary';
    const reach = major ? 45 : 12;
    const others = oneways.filter((o) => o !== edge && o.cls === edge.cls && o.name === edge.name);
    const gaps: number[] = [];
    const len = edgeLength(edge);
    const steps = Math.max(3, Math.round(len / 10));
    for (let i = 0; i < steps; i++) {
      const { p, heading } = along(edge.pts, (len * (i + 0.5)) / steps);
      const left: Pt = [-Math.sin(heading), Math.cos(heading)];
      let gap = Infinity;
      let mate: Edge | null = null;
      for (const other of others) {
        for (let k = 1; k < other.pts.length; k++) {
          const a = other.pts[k - 1];
          const b = other.pts[k];
          const back = Math.cos(Math.atan2(b[1] - a[1], b[0] - a[0]) - heading);
          if (back > -0.8) continue;
          // 왼쪽으로 그은 수직선이 반대쪽 차도와 만나는 거리
          const da = (a[0] - p[0]) * Math.cos(heading) + (a[1] - p[1]) * Math.sin(heading);
          const db = (b[0] - p[0]) * Math.cos(heading) + (b[1] - p[1]) * Math.sin(heading);
          if (da * db > 0 || da === db) continue;
          const t = da / (da - db);
          const q: Pt = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
          const d = (q[0] - p[0]) * left[0] + (q[1] - p[1]) * left[1];
          if (d > 0 && d < Math.min(gap, reach)) {
            gap = d;
            mate = other;
          }
        }
      }
      if (mate) {
        gaps.push(gap);
        edge.partners.add(mate);
      }
    }
    if (gaps.length >= steps / 2) {
      gaps.sort((x, y) => x - y);
      edge.dual = gaps[Math.floor(gaps.length / 2)];
    }
  }
}

export interface Walk {
  /** 지나온 도로와 그 사이의 이음점 */
  edges: Edge[];
  joints: Node[];
  /** 마지막 도로가 붙은 끝(도착 노드 쪽) */
  arrival: Leg;
  length: number;
}

/** 이음점(두 갈래뿐인 노드)을 지나 다음 갈림길이나 끝까지 따라간다. */
export function walk(start: Leg): Walk {
  const edges = [start.edge];
  const joints: Node[] = [];
  let arrival = opposite(start);
  let length = edgeLength(start.edge);
  for (;;) {
    const node = nodeOf(arrival);
    if (node.cut || node.legs.length !== 2) break;
    const next = node.legs.find((l) => l.edge !== arrival.edge);
    if (!next || edges.includes(next.edge)) break;
    joints.push(node);
    edges.push(next.edge);
    length += edgeLength(next.edge);
    arrival = opposite(next);
  }
  return { edges, joints, arrival, length };
}


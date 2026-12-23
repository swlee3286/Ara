/**
 * 교차로 묶기, 교통섬 옆길, 신호등, 교차로 안에서 갈 수 있는 방향(기획서 3장 4번과 6번).
 */
import { along, dist, wrapAngle } from '../../src/map/geom';
import type { JunctionKind, Pt, RoadClass, Source, TurnKind } from '../../src/map/types';
import {
  canEnter,
  canLeave,
  chordOut,
  edgeLength,
  halfWidth,
  nodeOf,
  opposite,
  outward,
  tangentOut,
  walk,
  wayAt,
  type Edge,
  type Graph,
  type Leg,
  type Node,
} from './graph';
import type { OsmData } from './osm';
import type { Overrides } from './overrides';
import { CLUSTER, LANE_WIDTH } from './rules';

/** 못 가는 이유: 지도의 회전 제한, 교통섬 옆길로만 가야 함, 신호 없는 큰길의 중앙선, 너무 급하게 꺾임 */
export type Block = 'restriction' | 'slip' | 'centerline' | 'sharp';

export interface Move {
  from: Leg;
  to: Leg;
  kind: TurnKind;
  /** 왼쪽으로 꺾으면 + */
  angle: number;
  blocked: Block | null;
}

export interface ArmInfo {
  in: Leg | null;
  out: Leg | null;
  angle: number;
  name: string;
  cls: RoadClass;
}

export interface Slip {
  from: Cluster;
  to: Cluster;
  edges: Edge[];
  /** 옆길 때문에 교차로 안에서 막히는 방향 */
  enter: Leg;
  leave: Leg;
}

export interface Cluster {
  id: number;
  kind: JunctionKind;
  nodes: Node[];
  inner: Set<Edge>;
  legs: Leg[];
  arms: ArmInfo[];
  p: Pt;
  parent: Cluster | null;
  slips: Slip[];
  signal: Source | null;
  /** overrides.json에서 정한 일시정지 표지 */
  stop: boolean | undefined;
  name: string;
  named: boolean;
  moves: Move[];
  roundabout: boolean;
}

/** 교차로가 아니라 도로 중간에 있는 신호등 */
export interface MidSignal {
  edge: Edge;
  s: number;
}

export interface Junctions {
  clusters: Cluster[];
  of: Map<Node, Cluster>;
  midSignals: MidSignal[];
}

const DEG = Math.PI / 180;
export const between = (a: number, b: number): number => Math.abs(wrapAngle(a - b));
const major = (cls: RoadClass): boolean => cls === 'secondary' || cls === 'tertiary';
export const RANK: Record<RoadClass, number> = { secondary: 0, tertiary: 1, unclassified: 2, residential: 3 };

/** 갈림길에서 곧게 이어지는 큰길 두 갈래 */
function mainPair(node: Node): [Leg, Leg] {
  let best: [Leg, Leg] = [node.legs[0], node.legs[1]];
  let bestCost = Infinity;
  node.legs.forEach((p, i) => {
    for (const q of node.legs.slice(i + 1)) {
      const flows = (canEnter(p) && canLeave(q)) || (canEnter(q) && canLeave(p));
      const cost =
        Math.PI -
        between(chordOut(p, 15), chordOut(q, 15)) +
        (flows ? 0 : 10) +
        (p.edge.link ? 1 : 0) +
        (q.edge.link ? 1 : 0) +
        (p.edge.cls !== q.edge.cls ? 0.35 : 0) +
        (p.edge.name !== q.edge.name ? 0.2 : 0);
      if (cost < bestCost) {
        bestCost = cost;
        best = [p, q];
      }
    }
  });
  return best;
}

export const branchesOf = (node: Node): Leg[] => {
  const main = mainPair(node);
  return node.legs.filter((l) => !main.includes(l));
};

function kindOf(node: Node): JunctionKind {
  if (node.cut) return 'edge';
  const { legs } = node;
  if (legs.length === 1) return 'end';
  if (legs.length === 2) return 'joint';
  const oneways = legs.filter((l) => l.edge.oneway);
  if (legs.length === 3 && oneways.length === 3) return 'merge';
  if (legs.length === 3 && oneways.length === 2) {
    const [a, b] = oneways;
    if (canEnter(a) !== canEnter(b) && between(chordOut(a, 15), chordOut(b, 15)) < 75 * DEG) return 'split';
  }
  const main = mainPair(node);
  const merging = legs
    .filter((l) => !main.includes(l))
    .every(
      (l) =>
        l.edge.oneway &&
        (l.edge.link || main.some((m) => between(chordOut(m, 15), chordOut(l, 15)) < 55 * DEG)),
    );
  return merging ? 'merge' : 'cross';
}

/** 이 길과 가로로 만나는 도로 중 가장 넓은 것의 반폭 */
function sideWidth(node: Node, path: Leg): number {
  const dir = chordOut(path, 15);
  let width = 0;
  for (const leg of node.legs) {
    const turn = between(chordOut(leg, 15), dir);
    if (leg.edge !== path.edge && turn > 35 * DEG && turn < 145 * DEG) width = Math.max(width, halfWidth(leg.edge));
  }
  return width;
}

function shouldMerge(u: Node, path: Leg, v: Node, arrival: Leg, length: number, kinds: Map<Node, JunctionKind>): boolean {
  if (length <= CLUSTER.gap + sideWidth(u, path) + sideWidth(v, arrival)) return true;
  if ([u, v].some((n) => kinds.get(n) === 'merge')) return false;
  const dual = [u, v].some((n) => n.legs.some((l) => l.edge.dual > 0));
  if (dual && length <= CLUSTER.dual) return true;
  const facing = u.legs.some((l) => v.legs.some((m) => l.edge !== path.edge && l.edge.partners.has(m.edge)));
  return facing && length <= CLUSTER.median;
}

function groupNodes(graph: Graph, overrides: Overrides): Junctions {
  const kinds = new Map<Node, JunctionKind>();
  for (const node of graph.nodes) kinds.set(node, kindOf(node));

  const up = new Map<Node, Node>();
  const root = (n: Node): Node => {
    let r = n;
    while (up.has(r)) r = up.get(r)!;
    return r;
  };
  const union = (a: Node, b: Node) => {
    const ra = root(a);
    const rb = root(b);
    if (ra !== rb) up.set(rb, ra);
  };
  const inner = new Set<Edge>();
  for (const u of graph.nodes) {
    if (u.legs.length < 3) continue;
    for (const leg of u.legs) {
      const path = walk(leg);
      const v = nodeOf(path.arrival);
      if (v === u || v.legs.length < 3) continue;
      if (!shouldMerge(u, leg, v, path.arrival, path.length, kinds)) continue;
      union(u, v);
      for (const joint of path.joints) union(u, joint);
      for (const edge of path.edges) inner.add(edge);
    }
  }
  const byKey = new Map([...graph.nodes].map((n) => [n.key, n]));
  const find = (id: string): Node => {
    const node = byKey.get(id);
    if (!node) throw new Error(`overrides.json: ${id}번 교차로가 지도에 없습니다.`);
    return node;
  };
  for (const [id, o] of Object.entries(overrides.교차로)) {
    const node = find(id);
    for (const other of o.묶기 ?? []) union(node, find(other));
  }

  const groups = new Map<Node, Node[]>();
  for (const node of graph.nodes) {
    const r = root(node);
    groups.set(r, [...(groups.get(r) ?? []), node]);
  }
  const clusters: Cluster[] = [];
  const of = new Map<Node, Cluster>();
  for (const nodes of groups.values()) {
    nodes.sort((a, b) => a.key.length - b.key.length || (a.key < b.key ? -1 : 1));
    const all = nodes.map((n) => kinds.get(n)!);
    const kind = (['cross', 'split', 'merge', 'joint'] as const).find((k) => all.includes(k)) ?? all[0];
    const core = nodes.filter((n) => n.legs.length > 2);
    const mid = core.length ? core : nodes;
    const cluster: Cluster = {
      id: clusters.length,
      kind,
      nodes,
      inner: new Set(),
      legs: [],
      arms: [],
      p: [mid.reduce((s, n) => s + n.p[0], 0) / mid.length, mid.reduce((s, n) => s + n.p[1], 0) / mid.length],
      parent: null,
      slips: [],
      signal: null,
      stop: undefined,
      name: '',
      named: false,
      moves: [],
      roundabout: false,
    };
    clusters.push(cluster);
    for (const node of nodes) of.set(node, cluster);
  }
  for (const edge of graph.edges) {
    const cluster = of.get(edge.a)!;
    if (cluster !== of.get(edge.b) || edge.a === edge.b) continue;
    // 묶인 노드 사이를 곧게 잇는 길은 교차로 안쪽, 멀리 돌아오는 고리 길은 바깥 도로로 본다.
    if (inner.has(edge) || edgeLength(edge) <= 1.3 * dist(edge.a.p, edge.b.p) + 5) cluster.inner.add(edge);
  }
  for (const cluster of clusters) {
    for (const node of cluster.nodes) {
      for (const leg of node.legs) if (!cluster.inner.has(leg.edge)) cluster.legs.push(leg);
    }
  }
  return { clusters, of, midSignals: [] };
}

/** 갈림점에서 큰길을 따라가며 처음 만나는 교차로 */
function coreAlong(start: Leg, of: Map<Node, Cluster>): { core: Cluster; leg: Leg } | null {
  let leg = start;
  let length = 0;
  for (let hop = 0; hop < 6; hop++) {
    const path = walk(leg);
    length += path.length;
    if (length > CLUSTER.slip) return null;
    const node = nodeOf(path.arrival);
    const cluster = of.get(node)!;
    if (cluster.kind === 'cross') return { core: cluster, leg: path.arrival };
    if (cluster.kind !== 'merge') return null;
    const main = mainPair(node);
    const i = main.findIndex((l) => l.edge === path.arrival.edge);
    if (i < 0) return null;
    leg = main[1 - i];
  }
  return null;
}

/** 교통섬 옆길(우회전 전용 길)을 찾아 그 갈림점을 교차로에 딸린 것으로 표시한다. */
function attachSlips({ clusters, of }: Junctions): void {
  const coreOf = (node: Node, branch: Leg) => {
    const main = mainPair(node);
    const dir = chordOut(branch, 15);
    const [a, b] = main;
    return coreAlong(between(chordOut(a, 15), dir) <= between(chordOut(b, 15), dir) ? a : b, of);
  };
  for (const cluster of clusters) {
    if (cluster.kind !== 'merge') continue;
    for (const node of cluster.nodes) {
      if (node.legs.length < 3) continue;
      for (const branch of branchesOf(node)) {
        if (!canLeave(branch)) continue;
        const path = walk(branch);
        const end = nodeOf(path.arrival);
        const target = of.get(end)!;
        if (target.kind !== 'merge' || !branchesOf(end).some((l) => l.edge === path.arrival.edge)) continue;
        const near = coreOf(node, branch);
        const far = coreOf(end, path.arrival);
        if (!near || !far || near.core !== far.core || near.leg.edge === far.leg.edge) continue;
        cluster.parent = near.core;
        target.parent = near.core;
        near.core.slips.push({ from: cluster, to: target, edges: path.edges, enter: near.leg, leave: far.leg });
      }
    }
  }
}

/** 들어오는 차도와 나가는 차도를 짝지어 길 한 갈래로 만든다. */
function buildArms(cluster: Cluster): void {
  const arms: ArmInfo[] = [];
  const add = (inLeg: Leg | null, outLeg: Leg | null) => {
    const legs = [...new Set([inLeg, outLeg])].filter((l): l is Leg => l !== null);
    const x = legs.reduce((s, l) => s + Math.cos(tangentOut(l, 20)), 0);
    const y = legs.reduce((s, l) => s + Math.sin(tangentOut(l, 20)), 0);
    const { name, cls } = legs[0].edge;
    arms.push({ in: inLeg, out: outLeg, angle: Math.atan2(y, x), name, cls });
  };
  const ins: Leg[] = [];
  const outs: Leg[] = [];
  for (const leg of cluster.legs) {
    if (canEnter(leg) && canLeave(leg)) add(leg, leg);
    else (canEnter(leg) ? ins : outs).push(leg);
  }
  for (const leg of ins) {
    let best = -1;
    let bestCost = 40 * DEG;
    outs.forEach((out, i) => {
      if (leg.edge === out.edge || leg.edge.link !== out.edge.link || leg.edge.cls !== out.edge.cls) return;
      const start = along(outward(leg), 20).p;
      if (dist(start, along(outward(out), 20).p) > CLUSTER.median) return;
      const partner = leg.edge.partners.has(out.edge) || out.edge.partners.has(leg.edge);
      const cost = between(tangentOut(leg, 20), tangentOut(out, 20)) - (partner ? 1 : 0);
      if (cost < bestCost) {
        bestCost = cost;
        best = i;
      }
    });
    add(leg, best >= 0 ? outs.splice(best, 1)[0] : null);
  }
  for (const leg of outs) add(null, leg);
  cluster.arms = arms.sort((a, b) => a.angle - b.angle);
}

function cleanName(tags: Record<string, string>): string {
  const raw = tags['name:ko'] ?? tags.name ?? '';
  return raw.replace(/\(\(.*?\)\)/g, '').replace(/^\s*\((.*)\)\s*$/, '$1').trim();
}

function nameClusters({ clusters }: Junctions, osm: OsmData, overrides: Overrides): void {
  for (const cluster of clusters) {
    for (const { key } of cluster.nodes) {
      const tags = osm.nodes.get(key)?.tags;
      if (!tags) continue;
      if (tags.highway === 'mini_roundabout') cluster.roundabout = true;
      if (tags.public_transport || tags.bus) continue;
      const name = cleanName(tags);
      if (name && !cluster.named) {
        cluster.name = name;
        cluster.named = true;
      }
    }
    if (!cluster.named) {
      const arms = [...cluster.arms].sort((a, b) => RANK[a.cls] - RANK[b.cls]);
      const names = [...new Set(arms.map((a) => a.name).filter(Boolean))];
      const main = arms.filter((a) => a.cls === arms[0].cls);
      if (names.length === 0) cluster.name = '이름 없는 길';
      else if (major(main[0].cls) && main.every((a) => !a.name)) cluster.name = ['이름 없는 큰길', ...names.slice(0, 2)].join('·');
      else if (names.length === 1) cluster.name = arms.some((a) => !a.name) ? `${names[0]} 옆길` : names[0];
      else cluster.name = names.slice(0, 3).join('·');
    }
  }
  for (const [id, o] of Object.entries(overrides.교차로)) {
    if (!o.이름) continue;
    const cluster = clusters.find((c) => c.nodes.some((n) => n.key === id))!;
    cluster.name = o.이름;
    cluster.named = true;
  }
}

/** 도로 위의 한 지점에서 앞뒤로 가장 가까운 교차로 */
function crossNear(edge: Edge, s: number, limit: number, of: Map<Node, Cluster>): Cluster | null {
  const ahead: { leg: Leg; left: number }[] = [
    { leg: { edge, end: 0 }, left: edgeLength(edge) - s },
    { leg: { edge, end: 1 }, left: s },
  ];
  let best: Cluster | null = null;
  let bestD = limit;
  for (const { leg, left } of ahead) {
    let at = opposite(leg);
    let d = left;
    for (let hop = 0; hop < 5 && d <= bestD; hop++) {
      const node = nodeOf(at);
      const cluster = of.get(node)!;
      if (cluster.kind === 'cross') {
        best = cluster;
        bestD = d;
        break;
      }
      let next: Leg | undefined;
      if (node.legs.length === 2) next = node.legs.find((l) => l.edge !== at.edge);
      else if (cluster.kind === 'merge') {
        const main = mainPair(node);
        const i = main.findIndex((l) => l.edge === at.edge);
        if (i >= 0) next = main[1 - i];
      }
      if (!next) break;
      d += edgeLength(next.edge);
      at = opposite(next);
    }
  }
  return best;
}

function placeSignals(j: Junctions, graph: Graph, osm: OsmData, overrides: Overrides): void {
  const spots = new Map<string, { edge: Edge; s: number }>();
  for (const edge of graph.edges) {
    let s = 0;
    edge.keys.forEach((key, i) => {
      if (i > 0) s += dist(edge.pts[i - 1], edge.pts[i]);
      if (key) spots.set(key, { edge, s });
    });
  }
  const byKey = new Map([...graph.nodes].map((n) => [n.key, n]));
  for (const { id, tags } of osm.nodes.values()) {
    if (tags.highway !== 'traffic_signals') continue;
    const node = byKey.get(id);
    const cluster = node && j.of.get(node)!;
    if (cluster?.kind === 'cross') {
      cluster.signal = 'osm';
      continue;
    }
    const spot = spots.get(id);
    if (!spot) continue;
    const near = cluster?.parent ?? crossNear(spot.edge, spot.s, 45, j.of);
    if (near) near.signal = 'osm';
    else if (cluster?.kind !== 'edge') j.midSignals.push(spot);
  }
  for (const cluster of j.clusters) {
    if (cluster.kind !== 'cross' || cluster.signal || cluster.roundabout) continue;
    if (isBig(cluster) && hasConflict(cluster)) cluster.signal = 'rule';
  }
  for (const [id, o] of Object.entries(overrides.교차로)) {
    const cluster = j.clusters.find((c) => c.nodes.some((n) => n.key === id))!;
    if (o.신호등 !== undefined) cluster.signal = o.신호등 ? 'override' : null;
    cluster.stop = o.일시정지 ?? cluster.stop;
  }
}

/** 큰 교차로: 간선이나 보조간선이 세 갈래 이상이거나, 지도에 ○○사거리처럼 이름이 붙은 큰길 교차로 */
function isBig(cluster: Cluster): boolean {
  const big = cluster.arms.filter((a) => major(a.cls) && !(a.in ?? a.out)!.edge.link).length;
  return big >= 3 || (big >= 2 && cluster.named && /(거리|교차로)$/.test(cluster.name));
}

/** 서로 부딪힐 수 있는 방향이 있는지. 우회전과 한 방향 직진만 되는 곳에는 신호가 필요 없다. */
function hasConflict({ moves }: Cluster): boolean {
  const open = moves.filter((m) => !m.blocked);
  if (open.some((m) => m.kind === 'left')) return true;
  const ahead = open.filter((m) => m.kind === 'straight').map((m) => tangentOut(m.from, 20));
  return ahead.some((a) => ahead.some((b) => between(a, b) > 45 * DEG && between(a, b) < 135 * DEG));
}

interface Restriction {
  kind: string;
  from: string;
  to: string;
}

function readRestrictions(osm: OsmData): Map<string, Restriction[]> {
  const out = new Map<string, Restriction[]>();
  for (const { members, tags } of osm.relations.values()) {
    if (tags.type !== 'restriction' || !tags.restriction) continue;
    const ref = (role: string, type: string) => members.find((m) => m.role === role && m.type === type)?.ref;
    const via = ref('via', 'node');
    const from = ref('from', 'way');
    const to = ref('to', 'way');
    if (!via || !from || !to) continue;
    out.set(via, [...(out.get(via) ?? []), { kind: tags.restriction, from, to }]);
  }
  return out;
}

const signedTurn = (from: Leg, to: Leg, d: number): number =>
  wrapAngle(chordOut(to, d) - chordOut(from, d) - Math.PI);

function findMoves(cluster: Cluster, restrictions: Map<string, Restriction[]>): Move[] {
  const nodeKind = new Map(cluster.nodes.map((n) => [n, kindOf(n)]));
  const inner = (leg: Leg) => cluster.inner.has(leg.edge);

  const check = (node: Node, from: Leg, to: Leg): Block | null => {
    const turn = Math.abs(signedTurn(from, to, 15));
    const rules = (restrictions.get(node.key) ?? []).filter((r) => r.from === wayAt(from));
    for (const { kind, to: target } of rules) {
      if (kind.startsWith('only_') && target !== wayAt(to)) return 'restriction';
      if (kind.startsWith('no_') && target === wayAt(to)) {
        // 같은 도로의 유턴 금지가 직진까지 막지 않게 한다.
        if (kind !== 'no_u_turn' || from.edge === to.edge || turn > 150 * DEG) return 'restriction';
      }
    }
    if (nodeKind.get(node) === 'merge' && node.legs.length > 2) {
      const branches = branchesOf(node);
      const touches = [from, to].some((l) => branches.some((b) => b.edge === l.edge));
      if (touches && turn > 110 * DEG) return 'sharp';
    }
    return turn > 165 * DEG ? 'sharp' : null;
  };

  /** 교차로 안쪽 길을 따라 from에서 to까지 가는 가장 짧은 길. 막힌 길뿐이면 그 이유를 남긴다. */
  const reach = (from: Leg): Map<Leg, Block | null> => {
    const found = new Map<Leg, { blocked: Block | null; length: number }>();
    const visit = (at: Leg, blocked: Block | null, length: number, seen: Node[]) => {
      const node = nodeOf(at);
      for (const next of node.legs) {
        if (next.edge === at.edge && next.end === at.end) continue;
        if (!canLeave(next)) continue;
        const block = blocked ?? check(node, at, next);
        if (inner(next)) {
          const far = opposite(next);
          if (!seen.includes(nodeOf(far))) visit(far, block, length + edgeLength(next.edge), [...seen, nodeOf(far)]);
          continue;
        }
        const old = found.get(next);
        const better = !old || (old.blocked && !block) || (!!old.blocked === !!block && length < old.length);
        if (better) found.set(next, { blocked: block, length });
      }
    };
    visit(from, null, 0, [nodeOf(from)]);
    return new Map([...found].map(([leg, { blocked }]) => [leg, blocked]));
  };

  const moves: Move[] = [];
  const heading = (leg: Leg) => tangentOut(leg, 20);
  const armOf = (leg: Leg) => cluster.arms.find((a) => a.in === leg || a.out === leg)!;

  for (const from of cluster.legs) {
    if (!canEnter(from)) continue;
    const arm = armOf(from);
    const list: Move[] = [];
    for (const [to, blocked] of reach(from)) {
      const angle =
        cluster.kind === 'cross' ? wrapAngle(heading(to) - heading(from) - Math.PI) : signedTurn(from, to, 15);
      // 온 길로 되돌아가거나, 고리 길을 다시 도는 방향은 뺀다.
      if (armOf(to) === arm || to.edge === from.edge) continue;
      list.push({ from, to, kind: 'straight', angle, blocked });
    }
    if (cluster.kind === 'cross') {
      // 옆에 나란히 붙은 길로 거의 되돌아가는 방향은, 달리 갈 곳이 있으면 막는다.
      const open = list.filter((m) => !m.blocked);
      const sharp = (m: Move) => Math.abs(m.angle) > 150 * DEG;
      if (!open.every(sharp)) for (const move of open) if (sharp(move)) move.blocked = 'sharp';
      const ahead = list
        .filter((m) => Math.abs(m.angle) <= 45 * DEG && !m.blocked)
        .sort(
          (a, b) =>
            Math.abs(a.angle) - (a.to.edge.name === from.edge.name ? 0.3 : 0) -
            (Math.abs(b.angle) - (b.to.edge.name === from.edge.name ? 0.3 : 0)),
        )[0];
      for (const move of list) {
        if (move === ahead) continue;
        const base = ahead ? ahead.angle : 0;
        if (move.blocked && Math.abs(move.angle) <= 45 * DEG && !ahead) continue;
        move.kind = move.angle > base ? 'left' : 'right';
      }
    } else if (cluster.kind === 'merge') {
      const node = nodeOf(from);
      const branches = node.legs.length > 2 ? branchesOf(node) : [];
      const joining = branches.some((b) => b.edge === from.edge);
      for (const move of list) {
        const leaving = branches.some((b) => b.edge === move.to.edge);
        if (!joining && !leaving) continue;
        if (joining && Math.abs(move.angle) <= 60 * DEG) move.kind = 'merge';
        else move.kind = move.angle > 0 ? 'left' : 'right';
      }
    }
    moves.push(...list);
  }

  for (const slip of cluster.slips) {
    for (const move of moves) {
      if (move.from.edge === slip.enter.edge && move.to.edge === slip.leave.edge && !move.blocked) move.blocked = 'slip';
    }
  }
  return moves;
}

/** 왕복 4차로 이상인 한 줄 도로는 신호 없는 곳에서 중앙선을 넘을 수 없다. 옆길 끝에서 큰길을 가로질러 건너편 옆길로 갈 수도 없다. */
function blockCenterline(moves: Move[]): void {
  const wide = (e: Edge) => !e.oneway && e.lanes[0] >= 2 && e.lanes[1] >= 2;
  const main = moves.filter((m) => m.kind === 'straight' && wide(m.from.edge) && wide(m.to.edge));
  if (main.length === 0) return;
  for (const move of moves) {
    if (move.blocked || main.includes(move) || move.kind === 'right' || move.kind === 'merge') continue;
    move.blocked = 'centerline';
  }
}

/** 유턴 구역(게임용으로 지정): 신호가 있고 좌회전할 수 있으며, 한쪽이 3차로 이상이고 한 번에 돌 만큼 넓은 길 */
function findUturns(cluster: Cluster, restrictions: Map<string, Restriction[]>, forced: boolean): Move[] {
  const out: Move[] = [];
  for (const arm of cluster.arms) {
    if (!arm.in || !arm.out) continue;
    const { edge } = arm.in;
    const inLanes = edge.lanes[arm.in.end === 1 ? 0 : 1];
    const outLanes = arm.out.edge.lanes[arm.out.end === 0 ? 0 : 1];
    const width = edge === arm.out.edge ? outLanes * LANE_WIDTH : edge.dual;
    const banned = cluster.nodes.some((n) =>
      (restrictions.get(n.key) ?? []).some((r) => r.kind === 'no_u_turn' && r.from === wayAt(arm.in!)),
    );
    const canTurnLeft = cluster.moves.some((m) => m.from === arm.in && m.kind === 'left' && !m.blocked);
    const allowed =
      cluster.signal !== null && canTurnLeft && major(arm.cls) && inLanes >= 3 && width >= 9 && !banned;
    if (allowed || forced) out.push({ from: arm.in, to: arm.out, kind: 'uturn', angle: Math.PI, blocked: null });
  }
  return out;
}

export function buildJunctions(graph: Graph, osm: OsmData, overrides: Overrides): Junctions {
  const j = groupNodes(graph, overrides);
  const restrictions = readRestrictions(osm);
  attachSlips(j);
  for (const cluster of j.clusters) buildArms(cluster);
  nameClusters(j, osm, overrides);
  for (const cluster of j.clusters) cluster.moves = findMoves(cluster, restrictions);
  placeSignals(j, graph, osm, overrides);

  const uturns = new Map(Object.entries(overrides.교차로).map(([id, o]) => [id, o.유턴]));
  for (const cluster of j.clusters) {
    if (cluster.kind === 'merge') blockCenterline(cluster.moves);
    if (cluster.kind !== 'cross') continue;
    if (!cluster.signal && !cluster.roundabout) blockCenterline(cluster.moves);
    const uturn = cluster.nodes.map((n) => uturns.get(n.key)).find((v) => v !== undefined);
    if (uturn !== false) cluster.moves.push(...findUturns(cluster, restrictions, uturn === true));
  }
  return j;
}

/** 실제와 다를 수 있는 곳과 추정한 값을 모아 확인 화면에 넘긴다. */
import { TURN_NAMES } from '../../src/check/style';
import type { Check, CheckKind, Estimate, Review } from '../../src/check/types';
import { along, compass, dist, lengthOf, nearest } from '../../src/map/geom';
import type { MapData, Pt, Source } from '../../src/map/types';
import { edgeLength, farNode, outward, walk, type Edge, type Graph, type Leg, type Node } from './graph';
import type { Overpass } from './height';
import { between, type ArmInfo, type Cluster, type Junctions, type Move } from './junctions';
import type { OsmData } from './osm';
import { schoolZones, type Scenery } from './scenery';
import { isDrivable } from './ways';

export interface ReviewInput {
  osm: OsmData;
  position: (ref: string) => Pt;
  graph: Graph;
  junctions: Junctions;
  scenery: Scenery;
  overpasses: Overpass[];
  roadId: Map<Edge, number>;
  map: MapData;
}

const KIND_ORDER: CheckKind[] = [
  'arms',
  'turn',
  'lone',
  'close',
  'signal',
  'merged',
  'roundabout',
  'overpass',
  'gap',
  'construction',
];

/** 이름은 사거리인데 세 갈래인 것처럼, 이름과 지도 모양이 다른 곳 */
function wrongArms({ named, name, arms, nodes }: Cluster, osm: OsmData): string | null {
  const word = named ? /[삼사오육](?=거리$)/.exec(name)?.[0] : undefined;
  if (!word || '삼사오육'.indexOf(word) + 3 === arms.length) return null;
  const keys = new Set(nodes.map((n) => n.key));
  const touching = [...osm.ways.values()].filter((w) => w.refs.some((r) => keys.has(r))).map((w) => w.tags.highway);
  const why = touching.includes('construction')
    ? '공사 중인 도로는 뺐음'
    : touching.includes('service')
      ? '건물 출입로는 세지 않음'
      : '';
  return `이름은 ${word}거리, 지도는 ${['두', '세', '네', '다섯', '여섯'][arms.length - 2]} 갈래${why && ` (${why})`}`;
}

/** 왕복 분리 도로의 한쪽 차도에만 이어진 큰 교차로. 지도에서 건너편 연결을 빠뜨렸을 수 있다. */
function oneSided({ arms, legs }: Cluster): boolean {
  const main = arms.filter((a) => a.cls === 'secondary' || a.cls === 'tertiary').map((a) => (a.in ?? a.out)!.edge);
  if (main.filter((e) => !e.link).length < 3) return false;
  return main.some((e) => e.dual > 0 && !legs.some((l) => e.partners.has(l.edge)));
}

/** 못 가는 방향: 지도에서 금지했거나, 이어지는 길이 없는 직진과 좌회전 */
function missingTurns({ arms, moves }: Cluster): string[] {
  const armOf = (leg: Leg): ArmInfo => arms.find((a) => a.in === leg || a.out === leg)!;
  const out: string[] = [];
  const say = (from: ArmInfo, kind: Move['kind'], why: string) => {
    const text = `${compass(from.angle)}에서 오는 차의 ${TURN_NAMES[kind]}${why}`;
    if (!out.includes(text)) out.push(text);
  };
  for (const from of arms) {
    if (!from.in) continue;
    for (const to of arms) {
      if (to === from || !to.out) continue;
      const move = moves.find((m) => m.from === from.in && armOf(m.to) === to);
      if (move) {
        if (move.blocked === 'restriction' && move.kind !== 'right') say(from, move.kind, ' 금지 표시');
        continue;
      }
      const turn = ((to.angle - from.angle - Math.PI + Math.PI * 5) % (Math.PI * 2)) - Math.PI;
      if (Math.abs(turn) < Math.PI / 4) say(from, 'straight', ' 길 없음');
      else if (turn > 0) say(from, 'left', ' 길 없음');
    }
  }
  return out;
}

function junctionChecks({ osm, junctions, map }: ReviewInput): Check[] {
  const { clusters, of } = junctions;
  const checks: Check[] = [];
  const add = (kind: CheckKind, c: Cluster, why: string) =>
    checks.push({ kind, title: c.name, why, p: [map.junctions[c.id].p[0], map.junctions[c.id].p[1]], junction: c.id });
  for (const c of clusters) {
    if (c.kind !== 'cross') continue;
    if (c.roundabout) add('roundabout', c, '');
    const arms = wrongArms(c, osm);
    if (arms) add('arms', c, arms);
    const usable = map.junctions[c.id].arms.some((a) => map.roads[Math.max(a.in, a.out)].course);
    if (usable && oneSided(c)) add('turn', c, '건너편 차도와 이어지지 않아 우회전만 됨');
    if (c.signal || c.named) {
      const missing = missingTurns(c);
      if (missing.length) add('turn', c, missing.join(', '));
    }
    if (c.signal === 'rule') add('signal', c, '');
    const nodes = c.nodes.filter((n) => n.legs.length > 2).length;
    const others = new Set(c.legs.map((l) => of.get(farNode(l))).filter((n) => n !== c));
    if (nodes > 1 && others.size > 2) add('merged', c, `지도에는 교차점 ${nodes}개`);
  }
  // 신호등이 있는 두 교차로가 아주 가까우면 실제로는 한 교차로일 수 있다.
  const seen = new Set<string>();
  for (const c of clusters) {
    if (c.kind !== 'cross' || !c.signal) continue;
    for (const leg of c.legs) {
      const path = walk(leg);
      const node = path.arrival.end === 0 ? path.arrival.edge.a : path.arrival.edge.b;
      const other = of.get(node)!;
      const key = [c.id, other.id].sort((a, b) => a - b).join();
      if (other === c || other.kind !== 'cross' || !other.signal || path.length > 60 || seen.has(key)) continue;
      seen.add(key);
      add('close', c, `${other.name}까지 ${Math.round(path.length)}m`);
    }
  }
  return checks;
}

function loneSignals({ junctions }: ReviewInput): Check[] {
  const named = junctions.clusters.filter((c) => c.kind === 'cross' && c.named);
  return junctions.midSignals.map(({ edge, s }): Check => {
    const { p } = along(edge.pts, s);
    // 어디인지 알 수 있게 이름 있는 교차로에서 잰 방향과 거리를 적는다.
    const [near] = named.map((c) => ({ c, d: dist(c.p, p) })).sort((a, b) => a.d - b.d);
    const angle = near && Math.atan2(p[1] - near.c.p[1], p[0] - near.c.p[0]);
    return {
      kind: 'lone',
      title: edge.name || '이름 없는 길',
      why: near ? `${near.c.name}에서 ${compass(angle)}으로 ${Math.round(near.d / 10) * 10}m` : '',
      p: [p[0], p[1]],
      junction: -1,
    };
  });
}

function crossings({ overpasses }: ReviewInput): Check[] {
  const groups: { p: Pt; under: string; over: Set<string> }[] = [];
  for (const { p, upper, lower } of overpasses) {
    if (!upper.edge || !lower.edge) continue;
    const under = lower.edge.name;
    let group = groups.find((g) => g.under === under && dist(g.p, p) < 120);
    if (!group) groups.push((group = { p, under, over: new Set() }));
    if (upper.edge.name) group.over.add(upper.edge.name);
  }
  return groups.map(({ p, under, over }) => ({
    kind: 'overpass',
    title: under || '이름 없는 연결로',
    why: `${[...over].join(', ')} 아래로 지나감`,
    p,
    junction: -1,
  }));
}

/** 다른 도로 바로 앞에서 끝나는 막다른 길. 지도에서 이어 그리는 것을 빠뜨렸을 수 있다. */
function gaps({ graph, junctions }: ReviewInput): Check[] {
  const out: Check[] = [];
  for (const node of graph.nodes) {
    if (node.cut || node.legs.length !== 1) continue;
    const [leg] = node.legs;
    const own = new Set<Node>([leg.edge.a, leg.edge.b]);
    const back = outward(leg);
    const heading = along(back, 5).heading + Math.PI;
    let best: { edge: Edge; d: number } | null = null;
    for (const edge of graph.edges) {
      if (edge === leg.edge || own.has(edge.a) || own.has(edge.b)) continue;
      const { d, s } = nearest(edge.pts, node.p);
      if (d > 20 || (best && best.d <= d)) continue;
      const q = along(edge.pts, s).p;
      if (between(Math.atan2(q[1] - node.p[1], q[0] - node.p[0]), heading) > Math.PI / 3) continue;
      best = { edge, d };
    }
    if (!best) continue;
    out.push({
      kind: 'gap',
      title: leg.edge.name || '이름 없는 길',
      why: `${best.edge.name || '옆 도로'}까지 ${Math.round(best.d)}m를 남기고 끝남`,
      p: node.p,
      junction: junctions.of.get(node)!.id,
    });
  }
  return out;
}

const NOT_FOR_CARS = /^(motorway|trunk|service|pedestrian|footway|cycleway|path|steps)/;

/** 공사 중이라 뺀 도로. 주행 도로와 이어지는 것만, 같은 이름끼리 묶어서 긴 것부터 보여 준다. */
function constructions({ osm, position, map }: ReviewInput): Check[] {
  interface Group {
    name: string;
    refs: Set<string>;
    lines: Pt[][];
    meets: Set<string>;
    /** 개통 예정일과 지도에서 마지막으로 확인한 날 */
    opening: Set<string>;
    checked: string;
  }
  const [minX, minY, maxX, maxY] = map.bounds;
  const inside = (p: Pt) => p[0] > minX && p[0] < maxX && p[1] > minY && p[1] < maxY;
  const roadsAt = new Map<string, string[]>();
  for (const { refs, tags } of osm.ways.values()) {
    if (isDrivable(tags)) for (const r of refs) roadsAt.set(r, [...(roadsAt.get(r) ?? []), tags.name ?? '']);
  }
  const month = (date: string) => `${date.slice(0, 4)}년 ${Number(date.slice(5, 7))}월`;
  let groups: Group[] = [];
  for (const { refs, tags } of osm.ways.values()) {
    if (tags.highway !== 'construction' || NOT_FOR_CARS.test(tags.construction ?? '')) continue;
    const name = tags.name ?? '';
    if ((!name && tags.construction === 'residential') || !refs.some((r) => inside(position(r)))) continue;
    const group: Group = {
      name,
      refs: new Set(refs),
      lines: [refs.map(position)],
      meets: new Set(refs.flatMap((r) => roadsAt.get(r) ?? []).filter(Boolean)),
      opening: new Set(tags.opening_date ? [tags.opening_date] : []),
      checked: tags.check_date ?? '',
    };
    const joined = groups.filter((g) => name && g.name === name && refs.some((r) => g.refs.has(r)));
    for (const g of joined) {
      for (const r of g.refs) group.refs.add(r);
      for (const m of g.meets) group.meets.add(m);
      for (const o of g.opening) group.opening.add(o);
      group.lines.push(...g.lines);
      if (g.checked > group.checked) group.checked = g.checked;
    }
    groups = [...groups.filter((g) => !joined.includes(g)), group];
  }
  return groups
    .map((g) => ({ ...g, length: g.lines.reduce((sum, l) => sum + lengthOf(l), 0) }))
    .filter((g) => g.meets.size > 0 && g.length >= 150)
    .sort((a, b) => b.length - a.length)
    .map(({ name, lines, length, meets, opening, checked }): Check => {
      const visible = lines.flat().filter(inside);
      const others = [...meets].filter((m) => m !== name).slice(0, 2);
      return {
        kind: 'construction',
        title: name || `이름 없는 길 (${others.join(' ~ ')})`,
        why: [
          `${Math.round(length / 10) * 10}m`,
          ...(opening.size ? [`개통 예정 ${[...opening].sort().map(month).join(', ')}`] : []),
          ...(checked ? [`지도에서 마지막으로 확인한 때 ${month(checked)}`] : []),
        ].join(' · '),
        p: visible[Math.floor(visible.length / 2)],
        junction: -1,
      };
    });
}

function estimates({ map }: ReviewInput): Estimate[] {
  interface Row extends Estimate {
    laneValues: Map<string, number>;
    speedValues: Map<string, number>;
    longest: number;
  }
  const rows = new Map<string, Row>();
  const guessed = (src: Source) => src === 'rule';
  for (const road of map.roads) {
    if (road.link) continue;
    const key = road.name || `이름 없는 ${road.cls}`;
    let row = rows.get(key);
    if (!row) {
      row = {
        name: road.name,
        cls: road.cls,
        length: 0,
        lanes: 0,
        speed: 0,
        laneText: '',
        speedText: '',
        p: [0, 0],
        laneValues: new Map(),
        speedValues: new Map(),
        longest: 0,
      };
      rows.set(key, row);
    }
    const share = road.dual ? 0.5 : 1;
    row.length += road.length * share;
    if (road.length > row.longest) {
      row.longest = road.length;
      const { p } = along(road.pts, road.length / 2);
      row.p = [Math.round(p[0]), Math.round(p[1])];
    }
    const lanes = String(road.shared ? 1 : road.dual ? road.lanes[0] * 2 : road.lanes[0] + road.lanes[1]);
    for (const span of road.spans) {
      const d = (span.to - span.from) * share;
      if (guessed(span.lanesSrc)) row.lanes += d;
      if (guessed(span.speedSrc)) row.speed += d;
      row.laneValues.set(lanes, (row.laneValues.get(lanes) ?? 0) + d);
      row.speedValues.set(String(span.speed), (row.speedValues.get(String(span.speed)) ?? 0) + d);
    }
  }
  const text = (values: Map<string, number>, total: number) =>
    [...values]
      .filter(([, d]) => d > total * 0.03)
      .map(([v]) => Number(v))
      .sort((a, b) => a - b)
      .join('·');
  return [...rows.values()]
    .map(
      ({ laneValues, speedValues, longest: _, ...row }): Estimate => ({
        ...row,
        length: Math.round(row.length),
        lanes: Math.round(row.lanes),
        speed: Math.round(row.speed),
        laneText: text(laneValues, row.length),
        speedText: text(speedValues, row.length),
      }),
    )
    .sort((a, b) => b.lanes + b.speed - a.lanes - a.speed);
}

export function makeReview(input: ReviewInput): Review {
  const { junctions, roadId, scenery } = input;
  const checks = [
    ...junctionChecks(input),
    ...loneSignals(input),
    ...crossings(input),
    ...gaps(input),
    ...constructions(input),
  ];
  checks.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
  const children = scenery.schools.filter((s) => s.children);
  const zoneLength = (zones: [number, number][]) => zones.reduce((sum, [a, b]) => sum + b - a, 0);
  let all = 0;
  let small = 0;
  for (const [edge] of roadId) {
    if (edge.cls === 'secondary') continue;
    const share = edge.dual ? 0.5 : 1;
    const pts = edge.pts.map((p): Pt => [p[0], p[1]]);
    all += zoneLength(schoolZones(pts, edgeLength(edge), scenery.schools)) * share;
    small += zoneLength(schoolZones(pts, edgeLength(edge), children)) * share;
  }
  return {
    checks: checks.map((c) => ({ ...c, p: [Math.round(c.p[0]), Math.round(c.p[1])] })),
    estimates: estimates(input),
    blocked: junctions.clusters.flatMap((c) =>
      c.moves
        .filter((m) => m.blocked && roadId.has(m.from.edge) && roadId.has(m.to.edge))
        .map((m) => ({
          junction: c.id,
          from: roadId.get(m.from.edge)!,
          to: roadId.get(m.to.edge)!,
          kind: m.kind,
          why: m.blocked!,
        })),
    ),
    zones: { all: Math.round(all), children: Math.round(small) },
  };
}

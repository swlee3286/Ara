/** map.osm을 게임이 읽는 map.json 내용으로 바꾼다(기획서 3장). */
import type { Building, Junction, MapData, Pt, Pt3, Road, Span } from '../../src/map/types';
import type { Review } from '../../src/check/types';
import { clearRoads } from './clear';
import { addExtras, NO_EXTRAS, type Extras } from './extras';
import { buildGraph, edgeLength, pairDualRoads, type Leg } from './graph';
import { applyHeights } from './height';
import { buildSchools, fillTowns } from './infill';
import { buildJunctions, type Cluster } from './junctions';
import { parseOsm, projection } from './osm';
import type { Overrides } from './overrides';
import { makeReview } from './review';
import { LANE_WIDTH } from './rules';
import { readScenery, schoolZones } from './scenery';
import { buildShapes, roundBends, spreadDualRoads } from './shape';
import { tightSpots } from './tight';
import { readWays } from './ways';

const cm = (v: number): number => Math.round(v * 100) / 100 + 0;
const dm = (v: number): number => Math.round(v * 10) / 10 + 0;
const roundPts = <T extends readonly number[]>(pts: readonly T[], by = cm): T[] =>
  pts.map((p) => p.map(by) as unknown as T);
const tidy = (b: Building): Building => ({
  ...b,
  height: dm(b.height),
  pts: roundPts(b.pts, dm),
  ...(b.holes ? { holes: b.holes.map((h) => roundPts(h, dm)) } : {}),
});

/**
 * 지도 밖으로만 이어지는 도로를 코스에서 뺀다.
 * 한 방향이라도 안에서 들어와 안으로 나갈 수 있으면 남긴다. 막다른 길은 지도 안에 있으므로 남긴다.
 */
function markCourse(map: Pick<MapData, 'roads' | 'lanes' | 'turns' | 'junctions'>): void {
  const { roads, lanes, turns, junctions } = map;
  const key = (road: number, dir: number) => road * 2 + (dir === 1 ? 0 : 1);
  const next = new Map<number, Set<number>>();
  const prev = new Map<number, Set<number>>();
  const directions = new Set(lanes.map((l) => key(l.road, l.dir)));
  for (const d of directions) {
    next.set(d, new Set());
    prev.set(d, new Set());
  }
  for (const turn of turns) {
    const a = key(lanes[turn.from].road, lanes[turn.from].dir);
    const b = key(lanes[turn.to].road, lanes[turn.to].dir);
    next.get(a)!.add(b);
    prev.get(b)!.add(a);
  }
  const spread = (links: Map<number, Set<number>>, junctionAt: (d: number) => number): Set<number> => {
    // 지도 경계이거나, 이어지던 도로가 주행 도로에서 빠져 길이 끊긴 곳
    const outside = new Set(
      [...directions].filter((d) => {
        const { kind } = junctions[junctionAt(d)];
        return kind === 'edge' || (links.get(d)!.size === 0 && kind !== 'end');
      }),
    );
    for (let grown = true; grown; ) {
      grown = false;
      for (const d of directions) {
        const to = links.get(d)!;
        if (outside.has(d) || to.size === 0 || ![...to].every((t) => outside.has(t))) continue;
        outside.add(d);
        grown = true;
      }
    }
    return outside;
  };
  const leaving = spread(next, (d) => (d % 2 === 0 ? roads[d >> 1].to : roads[d >> 1].from));
  const coming = spread(prev, (d) => (d % 2 === 0 ? roads[d >> 1].from : roads[d >> 1].to));
  for (const road of roads) {
    road.course = [key(road.id, 1), key(road.id, -1)].some((d) => directions.has(d) && !leaving.has(d) && !coming.has(d));
  }
}

export function convert(xml: string, overrides: Overrides, extras: Extras = NO_EXTRAS): { map: MapData; review: Review } {
  const osm = parseOsm(xml);
  const { project, locate, halfX, halfY } = projection(osm.bounds);
  const position = (ref: string): Pt => {
    const node = osm.nodes.get(ref);
    if (!node) throw new Error(`map.osm에 ${ref}번 점이 없습니다.`);
    return project(node.lat, node.lon);
  };
  addExtras(osm, extras, position, locate);

  const ways = readWays(osm, overrides, position);
  const graph = buildGraph(ways, position, halfX, halfY);
  pairDualRoads(graph);
  const junctions = buildJunctions(graph, osm, overrides);
  roundBends(graph);
  spreadDualRoads(graph);
  const scenery = readScenery(osm, position, halfX, halfY);
  const overpasses = applyHeights(graph, scenery.service);

  const inner = new Set(junctions.clusters.flatMap((c) => [...c.inner]));
  const edges = [...graph.edges].filter((e) => !inner.has(e));
  const roadId = new Map(edges.map((e, i) => [e, i]));
  const shapes = buildShapes(graph, junctions, osm, edges, roadId);

  const roads = edges.map((edge, id): Road => {
    const length = edgeLength(edge);
    const [t0, t1] = shapes.trims.get(edge)!;
    return {
      id,
      name: edge.name,
      cls: edge.cls,
      link: edge.link,
      oneway: edge.oneway,
      dual: dm(edge.dual),
      from: junctions.of.get(edge.a)!.id,
      to: junctions.of.get(edge.b)!.id,
      pts: roundPts(edge.pts),
      length: cm(length),
      lanes: edge.lanes,
      shared: edge.shared,
      spans: edge.spans.map(
        ({ from, to, way, speed, speedSrc, lanesSrc, structure }): Span => ({
          from: cm(from),
          to: cm(to),
          way,
          speed,
          speedSrc,
          lanesSrc,
          structure,
        }),
      ),
      zones:
        edge.cls === 'secondary'
          ? []
          : schoolZones(edge.pts.map((p): Pt => [p[0], p[1]]), length, scenery.schools).map(([a, b]) => [cm(a), cm(b)]),
      trim: [cm(t0), cm(t1)],
      course: true,
    };
  });

  const idOf = (leg: Leg | null): number => (leg ? roadId.get(leg.edge)! : -1);
  const heightAt = ({ legs, p }: Cluster): Pt3 => {
    const z = legs.map(({ edge, end }) => edge.pts[end === 0 ? 0 : edge.pts.length - 1][2]);
    return [cm(p[0]), cm(p[1]), cm(z.reduce((a, b) => a + b, 0) / Math.max(1, z.length))];
  };
  const list = junctions.clusters.map(
    (c): Junction => ({
      id: c.id,
      kind: c.kind,
      osm: c.nodes.filter((n) => !n.cut).map((n) => n.key),
      name: c.name,
      named: c.named,
      p: heightAt(c),
      parent: c.parent?.id ?? -1,
      arms: c.arms.map((a) => ({ name: a.name, cls: a.cls, angle: cm(a.angle), in: idOf(a.in), out: idOf(a.out) })),
      signal: c.signal,
      polygon: roundPts(shapes.polygons.get(c)!),
    }),
  );

  clearRoads(scenery.buildings, roads, list);
  // 어린이보호구역에서는 신호등 없는 횡단보도 앞에서 건너는 사람이 없어도 멈춰야 한다.
  for (const line of shapes.stopLines) {
    if (line.rule === 'yield' && roads[line.road].zones.some(([a, b]) => line.s > a && line.s < b)) line.rule = 'stop';
  }

  const map: MapData = {
    version: 1,
    attribution: '© OpenStreetMap contributors',
    laneWidth: LANE_WIDTH,
    bounds: [-halfX, -halfY, halfX, halfY].map(cm) as MapData['bounds'],
    junctions: list,
    roads,
    lanes: shapes.lanes.map((l) => ({ ...l, pts: roundPts(l.pts) })),
    turns: shapes.turns.map((t) => ({ ...t, ctrl: t.ctrl.map(cm) as typeof t.ctrl })),
    stopLines: shapes.stopLines.map((l) => ({ ...l, s: cm(l.s) })),
    crosswalks: shapes.crosswalks.map((c) => ({ ...c, s: cm(c.s) })),
    tight: { lanes: [], turns: [] },
    busStops: scenery.busStops.map((b) => ({ ...b, p: b.p.map(cm) as Pt })),
    buildings: scenery.buildings.map(tidy),
    areas: scenery.areas.map((a) => ({
      ...a,
      pts: roundPts(a.pts, dm),
      ...(a.holes ? { holes: a.holes.map((h) => roundPts(h, dm)) } : {}),
    })),
    lines: scenery.lines.map((l) => ({ ...l, pts: roundPts(l.pts, dm) })),
    labels: scenery.labels.map((l) => ({ ...l, p: l.p.map(dm) as Pt })),
    places: scenery.places.map((l) => ({ ...l, p: l.p.map(dm) as Pt })),
  };
  // 지도에 건물 모양이 없는 학교와 동네를 채운다.
  const schools = buildSchools(map);
  map.buildings.push(...schools.buildings.map(tidy));
  map.areas.push(...schools.areas.map((a) => ({ ...a, pts: roundPts(a.pts, dm) })));
  map.buildings.push(...fillTowns(map, extras.동네).map(tidy));
  markCourse(map);
  map.tight = tightSpots(map);
  return { map, review: makeReview({ osm, position, graph, junctions, scenery, overpasses, roadId, map }) };
}


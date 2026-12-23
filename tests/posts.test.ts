/** 3단계: 신호등과 표지판이 운전자에게 보이는 자리에, 규칙과 같은 내용으로 서 있는지 확인한다. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { along, dist, distToSegment, insidePolygon, nearest, wrapAngle } from '../src/map/geom';
import { speedParts } from '../src/map/marks';
import { LENS } from '../src/map/poles';
import { LIGHT, placeSignals } from '../src/map/posts';
import { RoadIndex } from '../src/map/roads';
import { GUIDE, placeRoadSigns, SIGNS, type Sign } from '../src/map/roadsigns';
import { buildShapes } from '../src/map/shapes';
import { FreeSpots } from '../src/map/spots';
import type { Lane, MapData, Pt } from '../src/map/types';
import { planSignals } from '../src/traffic/signals';

const map: MapData = JSON.parse(readFileSync(new URL('../map.json', import.meta.url), 'utf8'));
const { roads, lanes, stopLines, crosswalks, junctions } = map;
const index = new RoadIndex(map);
const spots = new FreeSpots(map, index);
const signals = planSignals(map);
const { masts, walkHeads, posts } = placeSignals(map, signals, spots);
const signs = placeRoadSigns(map, masts, spots);
const approaches = signals.flatMap((s) => s.approaches.map((a) => ({ ...a, junction: s.junction })));
const spotOf = (p: readonly number[]) => `(${Math.round(p[0])}, ${Math.round(p[1])})`;

/** 표지판을 보고 달리는 차로와 그 자리 */
function laneFor({ p, facing }: Sign): { lane: Lane; s: number } {
  let best = { d: Infinity, lane: lanes[0], s: 0 };
  for (const lane of lanes) {
    if (!lane.pts.some((q) => dist(q, p) < 260)) continue;
    const hit = nearest(lane.pts, [p[0], p[1]]);
    if (hit.d < best.d && Math.abs(wrapAngle(along(lane.pts, hit.s).heading + Math.PI - facing)) < 0.6) best = { d: hit.d, lane, s: hit.s };
  }
  expect(best.d, `${spotOf(p)} 옆에 차로가 있다`).toBeLessThan(6);
  return best;
}

describe('신호등', () => {
  it('신호를 받는 방향마다 정지선 건너편에 신호등이 있고, 등의 종류가 신호 순서와 맞는다', () => {
    for (const a of approaches) {
      const heads = masts.filter((m) => m.approach.id === a.id).flatMap((m) => m.heads);
      const label = `${roads[a.road].name} ${a.junction}`;
      expect(heads.length, label).toBeGreaterThan(0);
      const line = stopLines.find((l) => l.road === a.road && l.dir === a.dir && l.junction === a.junction && l.rule === 'signal')!;
      const { p, heading } = along(roads[a.road].pts, line.s);
      const way = a.dir === 1 ? heading : heading + Math.PI;
      for (const { lamps, p: q, facing } of heads) {
        expect(lamps, label).toEqual(['red', 'yellow', ...(a.arrow ? ['arrow'] : []), ...(a.go ? ['green'] : [])]);
        const ahead = (q[0] - p[0]) * Math.cos(way) + (q[1] - p[1]) * Math.sin(way);
        expect(ahead, label).toBeGreaterThan(8);
        expect(ahead, label).toBeLessThan(80);
        // 정지선에서 기다리는 차를 바라본다.
        const back = along(roads[a.road].pts, Math.max(0, Math.min(roads[a.road].length, line.s - a.dir * 12))).p;
        expect(Math.abs(wrapAngle(Math.atan2(back[1] - q[1], back[0] - q[0]) - facing)), label).toBeLessThan(0.45);
      }
    }
    expect(approaches.length).toBeGreaterThan(200);
  });

  it('정지선에서 기다리는 차에서 등 하나가 노트북 화면(가로 1366점)에 6점 이상으로 보인다', () => {
    for (const a of approaches) {
      const line = stopLines.find((l) => l.road === a.road && l.dir === a.dir && l.junction === a.junction && l.rule === 'signal')!;
      const eye = along(roads[a.road].pts, Math.max(0, Math.min(roads[a.road].length, line.s - a.dir * 2.5))).p;
      // 좌우 90도가 화면을 채우므로 화면 가운데에서 1라디안은 가로 점 수의 절반이다.
      const seen = masts.filter((m) => m.approach.id === a.id).flatMap((m) => m.heads).map(({ p, size }) => ((LENS.radius * 2 * size) / dist(p, eye)) * (1366 / 2));
      expect(Math.max(...seen), `${roads[a.road].name} ${spotOf(eye)}`).toBeGreaterThan(6);
    }
  });

  it('나란히 달린 신호등은 서로 닿지 않는다', () => {
    for (const { heads } of masts) {
      heads.slice(1).forEach(({ p, size, lamps }, i) => expect(dist(p, heads[i].p), spotOf(p)).toBeGreaterThan(lamps.length * LIGHT.step * size + 0.1));
    }
  });

  it('차로 위에 뻗은 팔과 등, 큰 판은 버스와 트럭이 지나가도 닿지 않을 만큼 높다', () => {
    for (const { p, size } of masts.flatMap((m) => m.heads)) expect(p[2] - (LIGHT.tall / 2) * size, spotOf(p)).toBeGreaterThan(4.5);
    expect(GUIDE.z - GUIDE.h / 2).toBeGreaterThan(4.5);
    for (const { p, face } of signs.signs) if (index.clearance(p[0], p[1], 1) <= 0) expect(p[2] - SIGNS[face].h / 2, spotOf(p)).toBeGreaterThan(4.5);
    for (const { p, kind } of signs.plates) if (kind === 'junction') expect(p[2] - 0.3, spotOf(p)).toBeGreaterThan(4.5);
  });

  it('횡단보도마다 양쪽 끝에 서로 마주 보는 보행 신호등이 있다', () => {
    for (const { walks } of signals) {
      for (const walk of walks) {
        const heads = walkHeads.filter((h) => h.walk === walk.id);
        const at = spotOf(heads[0].p);
        expect(heads.length, at).toBe(2);
        const [a, b] = heads;
        expect(Math.abs(wrapAngle(a.facing - b.facing)), at).toBeGreaterThan(Math.PI - 0.7);
        const width = Math.max(...walk.crosswalks.map((c) => c.width));
        const road = roads[walk.crosswalks[0].road];
        const { p } = along(road.pts, walk.crosswalks[0].s);
        for (const h of heads) expect(dist(h.p, a.p) + dist(h.p, b.p), at).toBeLessThan(80);
        expect(distToSegment([p[0], p[1]], [a.p[0], a.p[1]], [b.p[0], b.p[1]]), at).toBeLessThan(width / 2 + 3);
      }
    }
  });

  it('정지선 뒤 20m에서 신호등이 나무나 건물에 가리지 않는다', () => {
    const { plants } = buildShapes(map);
    const trees = [...plants.map.values()].flatMap(({ value }) => [...value.street, ...value.broad, ...value.pine]);
    const crosses = (a: Pt, b: Pt, c: Pt, d: Pt) => {
      const side = (p: Pt, q: Pt, r: Pt) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
      return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
    };
    const hidden: string[] = [];
    for (const a of approaches) {
      const line = stopLines.find((l) => l.road === a.road && l.dir === a.dir && l.junction === a.junction && l.rule === 'signal')!;
      const own = lanes.filter((l) => l.road === a.road && l.dir === a.dir);
      const from = along(roads[a.road].pts, Math.max(0, Math.min(roads[a.road].length, line.s - a.dir * 20))).p;
      const near = trees.filter((t) => Math.abs(t.x - from[0]) < 110 && Math.abs(t.y - from[1]) < 110);
      const walls = map.buildings.filter((b) => b.pts.some((q) => dist(q, from) < 160));
      for (const lane of own) {
        const { p: e } = along(lane.pts, nearest(lane.pts, [from[0], from[1]]).s);
        const eye: Pt = [e[0], e[1]];
        const open = masts.filter((m) => m.approach.id === a.id).flatMap((m) => m.heads).some(({ p }) => {
          const head: Pt = [p[0], p[1]];
          return near.every((t) => distToSegment([t.x, t.y], eye, head) > 2) && walls.every(({ pts }) => pts.every((q, i) => !crosses(eye, head, q, pts[(i + 1) % pts.length])));
        });
        if (!open) hidden.push(`${roads[a.road].name} ${spotOf(eye)}`);
      }
    }
    expect(hidden).toEqual([]);
  });
});

describe('표지판', () => {
  it('기둥은 모두 차도 밖, 건물 밖에 서 있다', () => {
    const all = [...masts, ...posts, ...signs.posts];
    expect(all.length).toBeGreaterThan(1000);
    for (const { p } of all) {
      expect(index.clearance(p[0], p[1], 1), spotOf(p)).toBeGreaterThan(0.3);
      expect(map.buildings.some((b) => dist(b.pts[0], p) < 300 && insidePolygon(p, b.pts)), spotOf(p)).toBe(false);
    }
  });

  it('제한속도 표지판의 숫자는 그 자리를 지난 뒤의 제한속도와 같다', () => {
    const limits = signs.signs.filter((s) => s.face.startsWith('speed'));
    expect(limits.length).toBeGreaterThan(150);
    for (const sign of limits) {
      const { lane } = laneFor(sign);
      const road = roads[lane.road];
      const s = nearest(road.pts, [sign.p[0], sign.p[1]]).s + lane.dir * 26;
      const speeds = speedParts(road).filter((p) => (lane.dir === 1 ? p.to > s - 26 : p.from < s + 26) && (lane.dir === 1 ? p.from <= s : p.to >= s)).map((p) => `speed${p.speed}`);
      expect(speeds, `${road.name} ${spotOf(sign.p)}`).toContain(sign.face);
    }
  });

  it('큰길에서 어린이보호구역에 들어서는 곳에는 시작을 알리는 표지판이 있다', () => {
    const boards = signs.signs.filter((s) => s.face === 'school');
    let entrances = 0;
    for (const road of roads) {
      if (road.link || road.cls === 'unclassified') continue;
      for (const [a, b] of road.zones) {
        for (const dir of [1, -1] as const) {
          const s = dir === 1 ? a : b;
          // 도로 중간에서 시작하는 곳
          if (!road.lanes[dir === 1 ? 0 : 1] || s < 40 || s > road.length - 40) continue;
          entrances++;
          const { p } = along(road.pts, s);
          expect(Math.min(...boards.map((q) => dist(q.p, p))), `${road.name} ${spotOf(p)}`).toBeLessThan(40);
        }
      }
    }
    expect(entrances).toBeGreaterThan(20);
    for (const sign of boards) {
      const { lane } = laneFor(sign);
      const s = nearest(roads[lane.road].pts, [sign.p[0], sign.p[1]]).s;
      expect(roads[lane.road].zones.some(([a, b]) => s > a - 30 && s < b + 30), spotOf(sign.p)).toBe(true);
    }
  });

  it('일시정지 정지선마다 오른쪽에 일시정지 표지판이 있다', () => {
    const boards = signs.signs.filter((s) => s.face === 'stop');
    const lines = stopLines.filter((l) => l.rule === 'stop');
    expect(boards.length).toBe(lines.length);
    for (const l of lines) {
      const { p, heading } = along(roads[l.road].pts, l.s);
      const way = l.dir === 1 ? heading : heading + Math.PI;
      const label = `${roads[l.road].name} ${spotOf(p)}`;
      const board = boards.find((b) => dist(b.p, p) < 14 && Math.abs(wrapAngle(b.facing - way - Math.PI)) < 0.5)!;
      expect(board, label).toBeDefined();
      expect((board.p[0] - p[0]) * Math.sin(way) - (board.p[1] - p[1]) * Math.cos(way), label).toBeGreaterThan(0);
    }
  });

  it('신호등이 없는 횡단보도에는 양쪽에서 보이는 표지판이 있다', () => {
    const boards = signs.signs.filter((s) => s.face === 'crosswalk');
    for (const c of crosswalks) {
      if (c.signal) continue;
      const { p } = along(roads[c.road].pts, c.s);
      const ways = roads[c.road].lanes.filter(Boolean).length;
      expect(boards.filter((b) => dist(b.p, p) < 16).length, `${roads[c.road].name} ${spotOf(p)}`).toBeGreaterThanOrEqual(ways);
    }
  });

  it('갈 방향을 알려 주는 큰 판은 실제로 그쪽으로 갈 수 있는 길 이름만 적는다', () => {
    expect(signs.guides.length).toBeGreaterThan(50);
    for (const { p, facing, junction, names } of signs.guides) {
      // 판을 보고 달리는 차로
      const arms = map.turns.filter((t) => t.junction === junction);
      const from = new Set(
        lanes.filter((l) => arms.some((t) => t.from === l.id) && l.pts.some((q) => dist(q, p) < 400) && nearest(l.pts, [p[0], p[1]]).d < 14 && Math.abs(wrapAngle(along(l.pts, nearest(l.pts, [p[0], p[1]]).s).heading + Math.PI - facing)) < 0.6).map((l) => l.id),
      );
      expect(from.size, junctions[junction].name).toBeGreaterThan(0);
      for (const kind of ['left', 'straight', 'right'] as const) {
        if (!names[kind]) continue;
        const to = arms.filter((t) => from.has(t.from) && t.kind === kind).map((t) => roads[lanes[t.to].road].name);
        expect(to, `${junctions[junction].name} ${kind}`).toContain(names[kind]);
      }
    }
  });
});

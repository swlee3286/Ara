/**
 * 1단계 완료 기준을 실제 지도에서 확인한다.
 * 변환기가 만든 중간 결과를 쓰지 않고, 원본 map.osm(과 extras.json에 적은 길)을 따로 계산한 값과 map.json을 견준다.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { convert } from '../scripts/map/convert';
import { addExtras, parseExtras } from '../scripts/map/extras';
import { parseOsm, projection, type OsmWay } from '../scripts/map/osm';
import { parseOverrides } from '../scripts/map/overrides';
import { along, bezier, dist, distToPolygon, intersect, lengthOf, nearest, wrapAngle } from '../src/map/geom';
import type { Junction, MapData, Pt, Road } from '../src/map/types';

const read = (name: string) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const osm = parseOsm(read('map.osm'));
const { project, locate, halfX, halfY } = projection(osm.bounds);
const at = (ref: string): Pt => {
  const { lat, lon } = osm.nodes.get(ref)!;
  return project(lat, lon);
};
const text = read('map.json');
const map = JSON.parse(text) as MapData;
const overrides = parseOverrides(read('overrides.json'));
const extras = parseExtras(read('extras.json'));
addExtras(osm, extras, at, locate);

const inside = ([x, y]: readonly number[], margin = 0) => Math.abs(x) < halfX - margin && Math.abs(y) < halfY - margin;
const drivable = [...osm.ways.values()].filter((w) => /^(secondary|tertiary|residential|unclassified)(_link)?$/.test(w.tags.highway ?? ''));
const halfWidth = ({ shared, lanes }: Road) => ((shared ? 1 : lanes[0] + lanes[1]) * map.laneWidth) / 2;
const at2 = (p: readonly number[]) => `(${Math.round(p[0])}, ${Math.round(p[1])})`;
const has = (road: Road, way: OsmWay) => road.spans.some((s) => s.way === way.id);
const roadsAt = map.junctions.map((j) => map.roads.filter((r) => r.from === j.id || r.to === j.id));

/** 원본 지도에서 이웃한 두 점을 잇는 토막 */
interface Piece {
  way: OsmWay;
  refs: [string, string];
  a: Pt;
  b: Pt;
}
const pieces: Piece[] = drivable.flatMap((way) =>
  way.refs.slice(1).map((ref, i): Piece => ({ way, refs: [way.refs[i], ref], a: at(way.refs[i]), b: at(ref) })),
);
/** 원본 지도의 점마다 붙은 토막 */
const touching = new Map<string, Piece[]>();
for (const piece of pieces) for (const ref of piece.refs) touching.set(ref, [...(touching.get(ref) ?? []), piece]);

/** 서로 이어진 것끼리 같은 번호를 갖게 묶는다. */
function groups() {
  const up = new Map<string, string>();
  const root = (k: string): string => {
    let r = k;
    while (up.has(r)) r = up.get(r)!;
    return r;
  };
  return { root, join: (a: string, b: string) => root(a) !== root(b) && up.set(root(b), root(a)) };
}

describe('기준 1: 도로가 끊기지 않는다', () => {
  it('원본의 주행 도로를 5m마다 짚어 보면 모두 이름이 같은 도로 위에 있거나 교차로 안에 있다', () => {
    const missing: string[] = [];
    let count = 0;
    for (const { way, a, b } of pieces) {
      const n = Math.max(1, Math.ceil(dist(a, b) / 5));
      for (let i = 0; i <= n; i++) {
        const p: Pt = [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n];
        if (!inside(p)) continue;
        count++;
        // 꺾인 곳을 둥글게 다듬은 만큼(5m 미만)은 벗어날 수 있다.
        if (map.roads.some((r) => r.name === (way.tags.name ?? '') && nearest(r.pts, p).d < 5)) continue;
        if (map.junctions.some((j) => j.polygon.length > 2 && distToPolygon(p, j.polygon) < 0.5)) continue;
        missing.push(`${way.tags.name ?? way.id} ${at2(p)}`);
      }
    }
    expect(count).toBeGreaterThan(20000);
    expect(missing).toEqual([]);
  });

  it('원본에서 이어진 도로는 map.json에서도 이어져 있고, 떨어진 도로가 새로 붙지도 않는다', () => {
    const raw = groups();
    for (const { refs, a, b } of pieces) if (inside(a) && inside(b)) raw.join(refs[0], refs[1]);
    const made = groups();
    for (const { from, to } of map.roads) made.join(`${from}`, `${to}`);

    // 원본 덩어리와 map.json 덩어리가 하나씩 짝지어져야 한다.
    const pairs = new Map<string, Set<string>>();
    const back = new Map<string, Set<string>>();
    for (const j of map.junctions) {
      for (const ref of j.osm) {
        const [r, m] = [raw.root(ref), made.root(`${j.id}`)];
        pairs.set(r, (pairs.get(r) ?? new Set()).add(m));
        back.set(m, (back.get(m) ?? new Set()).add(r));
      }
    }
    expect(pairs.size).toBeGreaterThan(0);
    expect([...pairs].filter(([, to]) => to.size > 1)).toEqual([]);
    expect([...back].filter(([, to]) => to.size > 1)).toEqual([]);
  });

  it('모든 갈림길과 막다른 길 끝이 정확히 한 교차로에 들어 있다', () => {
    const owners = new Map<string, number>();
    for (const j of map.junctions) for (const ref of j.osm) owners.set(ref, (owners.get(ref) ?? 0) + 1);
    const wrong = [...touching]
      .filter(([ref, list]) => inside(at(ref)) && list.length !== 2 && owners.get(ref) !== 1)
      .map(([ref]) => ref);
    expect(wrong).toEqual([]);
  });

  it('도로 끝과 교차로 노면이 맞닿아 있다', () => {
    const gaps: string[] = [];
    for (const road of map.roads) {
      for (const [id, s] of [[road.from, road.trim[0]], [road.to, road.length - road.trim[1]]]) {
        const { kind, polygon, name } = map.junctions[id];
        if (kind === 'end' || kind === 'edge') continue;
        const { p } = along(road.pts, s);
        if (polygon.length < 3 || distToPolygon(p, polygon) > 0.3) gaps.push(`${name} ${at2(p)}`);
      }
      expect(road.trim[0] + road.trim[1]).toBeLessThan(road.length);
    }
    expect(gaps).toEqual([]);
  });

  it('교차로로 들어온 차로는 모두 나갈 길이 있고, 나가는 도로는 모두 들어올 길이 있다', () => {
    const leaves = new Set(map.turns.map((t) => t.from));
    const enters = new Set(map.turns.map((t) => `${map.lanes[t.to].road}:${map.lanes[t.to].dir}`));
    const stuck: string[] = [];
    for (const { id, road, dir, pts } of map.lanes) {
      const { from, to } = map.roads[road];
      const [start, end] = (dir === 1 ? [from, to] : [to, from]).map((j) => map.junctions[j]);
      // 막다른 길과, 지도 밖에서 이어지는 경계 근처는 뺀다.
      const real = (j: Junction) => j.kind !== 'end' && j.kind !== 'edge' && inside(j.p, 30);
      if (real(end) && !leaves.has(id)) stuck.push(`나갈 길 없음 ${end.name} ${at2(pts[pts.length - 1])}`);
      if (real(start) && !enters.has(`${road}:${dir}`)) stuck.push(`들어올 길 없음 ${start.name} ${at2(pts[0])}`);
    }
    expect(stuck).toEqual([]);
  });
});

describe('기준 2: 큰 교차로가 하나로 묶인다', () => {
  /** 원본에서 이 점을 지나는, 방향별로 따로 그려진 도로 */
  const oneways = (ref: string) => touching.get(ref)!.filter((p) => p.way.tags.oneway === 'yes' && !p.way.tags.highway.endsWith('_link'));
  const heading = ({ a, b }: Piece) => Math.atan2(b[1] - a[1], b[0] - a[0]);
  const owner = new Map(map.junctions.flatMap((j) => j.osm.map((ref) => [ref, j] as const)));

  it('왕복 분리 도로를 가로지르는 30m 이내의 교차점들은 한 교차로다', () => {
    const crossings = [...touching.keys()].filter((ref) => {
      const list = touching.get(ref)!;
      const crossed = list.length > 3 || list.some((p) => p.way.tags.oneway !== 'yes');
      return inside(at(ref)) && list.length > 2 && crossed && oneways(ref).length > 0;
    });
    const split: string[] = [];
    let pairs = 0;
    for (const start of crossings) {
      // 도로를 따라 30m 안에 있는 다른 교차점을 찾는다.
      const reach = new Map([[start, 0]]);
      const queue = [start];
      for (let ref = queue.shift(); ref; ref = queue.shift()) {
        for (const { refs, a, b } of touching.get(ref)!) {
          const next = refs[0] === ref ? refs[1] : refs[0];
          const d = reach.get(ref)! + dist(a, b);
          if (d <= 30 && d < (reach.get(next) ?? Infinity)) {
            reach.set(next, d);
            queue.push(next);
          }
        }
      }
      for (const other of crossings) {
        if (other <= start || !reach.has(other)) continue;
        // 두 점이 같은 도로의 서로 반대 방향 차도 위에 있는지
        const opposite = oneways(start).some((p) =>
          oneways(other).some(
            (q) =>
              p.way !== q.way &&
              p.way.tags.name === q.way.tags.name &&
              p.way.tags.highway === q.way.tags.highway &&
              Math.abs(wrapAngle(heading(p) - heading(q))) > 2.6,
          ),
        );
        if (!opposite) continue;
        pairs++;
        if (owner.get(start) !== owner.get(other)) split.push(`${owner.get(start)?.name} ${at2(at(start))} ${at2(at(other))}`);
      }
    }
    expect(pairs).toBeGreaterThan(10);
    expect(split).toEqual([]);
  });

  it('신호 교차로끼리 30m 안에 붙어 있지 않다', () => {
    const lit = map.junctions.filter((j) => j.signal);
    const close = lit.flatMap((a) => lit.filter((b) => b.id > a.id && dist(a.p, b.p) < 30).map((b) => `${a.name} / ${b.name}`));
    expect(close).toEqual([]);
  });

  it('지도에 이름이 있는 교차로는 이름마다 하나씩만 있다', () => {
    const names = map.junctions.filter((j) => j.named && j.kind === 'cross').map((j) => j.name);
    expect(names.length).toBeGreaterThan(30);
    expect(names.length).toBe(new Set(names).size);
  });

  it('원본의 신호등은 모두 가까운 교차로 하나나 횡단보도 신호등 하나가 되었다', () => {
    const lost: string[] = [];
    const crosswalks = map.crosswalks.filter((c) => c.signal && c.junction < 0).map((c) => along(map.roads[c.road].pts, c.s).p);
    let count = 0;
    for (const { id, tags } of osm.nodes.values()) {
      if (tags.highway !== 'traffic_signals' || !inside(at(id)) || !touching.has(id)) continue;
      count++;
      const p = at(id);
      const near = map.junctions.some((j) => j.signal === 'osm' && dist(j.p, p) < 60);
      if (!near && !crosswalks.some((c) => dist(c, p) < 20)) lost.push(at2(p));
    }
    expect(count).toBeGreaterThan(40);
    expect(lost).toEqual([]);
  });
});

describe('기준 3: 고가도로와 지하차도가 교차로로 잡히지 않는다', () => {
  /** 원본에서 점을 함께 쓰지 않고 엇갈리는 두 토막 */
  const passes: { p: Pt; one: Piece; two: Piece }[] = [];
  pieces.forEach((one, i) => {
    for (const two of pieces.slice(i + 1)) {
      if (one.refs.some((r) => two.refs.includes(r))) continue;
      const hit = intersect(one.a, one.b, two.a, two.b);
      if (!hit) continue;
      const p: Pt = [one.a[0] + (one.b[0] - one.a[0]) * hit.t, one.a[1] + (one.b[1] - one.a[1]) * hit.t];
      if (inside(p)) passes.push({ p, one, two });
    }
  });

  it('원본에서 위아래로 엇갈리는 곳마다 두 도로가 한 교차로에서 만나지 않고 높이가 4.5m 넘게 다르다', () => {
    expect(passes.length).toBeGreaterThan(0);
    for (const { p, one, two } of passes) {
      const [upper, lower] = [one, two].map(({ way }) =>
        map.roads.filter((r) => has(r, way)).sort((a, b) => nearest(a.pts, p).d - nearest(b.pts, p).d)[0],
      );
      for (const j of map.junctions) {
        const meets = j.arms.flatMap((a) => [a.in, a.out]);
        // 엇갈리는 도로가 아예 교차로 안쪽 길이면 도로 목록에 없다.
        if (upper && lower) expect(meets.includes(upper.id) && meets.includes(lower.id)).toBe(false);
      }
      const height = (road: Road | undefined) => (road && nearest(road.pts, p).d < 3 ? along(road.pts, nearest(road.pts, p).s).p[2] : 0);
      expect(Math.abs(height(upper) - height(lower)), at2(p)).toBeGreaterThan(4.5);
    }
  });

  it('map.json에서 같은 높이로 엇갈리는 도로는 모두 교차로 노면 안에서만 엇갈린다', () => {
    const wrong: string[] = [];
    map.roads.forEach((r, i) => {
      for (const q of map.roads.slice(i + 1)) {
        for (let m = 1; m < r.pts.length; m++) {
          for (let n = 1; n < q.pts.length; n++) {
            const hit = intersect(r.pts[m - 1], r.pts[m], q.pts[n - 1], q.pts[n]);
            if (!hit) continue;
            const [a, b] = [r.pts[m - 1], r.pts[m]];
            const p: Pt = [a[0] + (b[0] - a[0]) * hit.t, a[1] + (b[1] - a[1]) * hit.t];
            const apart = Math.abs(along(r.pts, nearest(r.pts, p).s).p[2] - along(q.pts, nearest(q.pts, p).s).p[2]);
            const shared = [r.from, r.to].filter((j) => j === q.from || j === q.to).map((j) => map.junctions[j]);
            if (apart > 4.5 || shared.some((j) => dist(j.p, p) < 0.1 || (j.polygon.length > 2 && distToPolygon(p, j.polygon) < 0.1))) continue;
            wrong.push(`${r.name || r.id} × ${q.name || q.id} ${at2(p)}`);
          }
        }
      }
    });
    expect(wrong).toEqual([]);
  });

  it('고가도로와 지하차도의 오르막이 8%를 넘지 않고, 교차로에서 만나는 도로는 높이가 같다', () => {
    for (const { pts } of map.roads) {
      for (let i = 1; i < pts.length; i++) {
        const d = dist(pts[i - 1], pts[i]);
        if (d > 0.5) expect(Math.abs(pts[i][2] - pts[i - 1][2]) / d).toBeLessThan(0.08);
      }
    }
    for (const j of map.junctions) {
      const z = roadsAt[j.id].flatMap((r) => [
        ...(r.from === j.id ? [r.pts[0][2]] : []),
        ...(r.to === j.id ? [r.pts[r.pts.length - 1][2]] : []),
      ]);
      expect(Math.max(...z) - Math.min(...z)).toBeLessThan(0.05);
    }
  });
});

describe('차로와 회전 경로', () => {
  it('차로는 진행 방향의 오른쪽에 있고, 왕복 분리 도로의 반대쪽 차도는 왼쪽에 있다', () => {
    for (const { road, dir, pts } of map.lanes) {
      const r = map.roads[road];
      if (r.shared || r.oneway) continue;
      const { side, d } = nearest(r.pts, along(pts, lengthOf(pts) / 2).p);
      const center = ((r.lanes[1] - r.lanes[0]) / 2) * map.laneWidth;
      expect(side * d * dir, `${r.name} ${road}`).toBeGreaterThan(center * dir);
    }
    const duals = map.roads.filter((r) => r.dual > 0);
    let pairs = 0;
    for (const r of duals) {
      const { p, heading } = along(r.pts, r.length / 2);
      const [mate] = duals
        .filter((q) => q.name === r.name && q.cls === r.cls)
        .map((q) => ({ q, ...nearest(q.pts, p) }))
        .filter(({ q, s, d }) => d < 45 && Math.abs(wrapAngle(along(q.pts, s).heading - heading)) > 2.4)
        .sort((a, b) => a.d - b.d);
      if (!mate) continue;
      pairs++;
      expect(mate.side, `${r.name} ${r.id}`).toBe(-1);
    }
    expect(pairs).toBeGreaterThan(duals.length * 0.9);
  });

  it('교차로 안의 회전 경로가 노면을 벗어나지 않는다', () => {
    const off: string[] = [];
    for (const { junction, from, to, ctrl, kind } of map.turns) {
      const j = map.junctions[junction];
      if (!inside(j.p, 40)) continue;
      const a = map.lanes[from].pts;
      const curve = bezier(a[a.length - 1], ctrl, map.lanes[to].pts[0], 16);
      const worst = Math.max(
        ...curve.map((p) => {
          const onRoad = Math.min(...roadsAt[junction].map((r) => nearest(r.pts, p).d - halfWidth(r)));
          return Math.min(onRoad, j.polygon.length > 2 ? distToPolygon(p, j.polygon) : Infinity);
        }),
      );
      if (worst > 0.1) off.push(`${j.name} ${kind} ${at2(j.p)} ${worst.toFixed(1)}m`);
    }
    expect(off).toEqual([]);
  });

  it('원본의 회전 제한에 어긋나는 경로가 없다', () => {
    /** 차로의 처음이나 끝이 놓인 구간 번호 */
    const wayOf = (lane: number, last: boolean) => {
      const { road, dir } = map.lanes[lane];
      const { spans } = map.roads[road];
      return spans[(dir === 1) === last ? spans.length - 1 : 0].way;
    };
    let count = 0;
    for (const { members, tags } of osm.relations.values()) {
      if (tags.type !== 'restriction') continue;
      const ref = (role: string) => members.find((m) => m.role === role)?.ref;
      const j = map.junctions.find((x) => x.osm.includes(ref('via') ?? ''));
      if (!j) continue;
      count++;
      const ways = map.turns
        .filter((t) => t.junction === j.id && wayOf(t.from, true) === ref('from'))
        .map((t) => wayOf(t.to, false));
      const only = tags.restriction.startsWith('only_');
      expect(ways.filter((way) => (way === ref('to')) !== only), `${j.name} ${tags.restriction}`).toEqual([]);
    }
    expect(count).toBeGreaterThan(40);
  });
});

describe('파일', () => {
  it('map.json은 지금의 map.osm, overrides.json, extras.json으로 만든 것이다', () => {
    const made = convert(read('map.osm'), overrides, extras);
    expect(JSON.stringify(made.map) === text).toBe(true);
    expect(JSON.stringify(made.review) === read('map-review.json')).toBe(true);
  });

  it('위도와 경도가 들어 있지 않고 지도 출처가 적혀 있다', () => {
    for (const file of [text, read('map-review.json')]) {
      expect(file).not.toMatch(/"(lat|lon)"/);
      // 미터 좌표는 소수점 아래 두 자리까지만 쓴다.
      expect(file).not.toMatch(/\d\.\d{3,}/);
    }
    expect(map.attribution).toBe('© OpenStreetMap contributors');
  });

  it('지도 경계에서 잘린 도로와 공사 중인 도로는 코스에 쓰지 않는다', () => {
    const cut = map.roads.filter((r) => [r.from, r.to].some((j) => map.junctions[j].kind === 'edge'));
    expect(cut.length).toBeGreaterThan(50);
    expect(cut.filter((r) => r.course)).toEqual([]);
    const building = new Set([...osm.ways.values()].filter((w) => w.tags.highway === 'construction').map((w) => w.id));
    expect(map.roads.filter((r) => r.spans.some((s) => building.has(s.way)))).toEqual([]);
  });
});

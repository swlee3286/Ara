/** 2단계: 실제 지도로 만든 3D 동네를 차로 달릴 수 있는지, 동네 모양이 온전한지 확인한다. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BODY } from '../src/car/car';
import { Starts } from '../src/car/start';
import { Surface } from '../src/car/surface';
import { along, dist, lengthOf, nearest, wrapAngle } from '../src/map/geom';
import { buildShapes } from '../src/map/shapes';
import type { MapData, Pt } from '../src/map/types';
import { drive, routeFrom } from './robot';

const map = JSON.parse(readFileSync(new URL('../map.json', import.meta.url), 'utf8')) as MapData;
const shapes = buildShapes(map);
const { roads, terrain, walls, writings } = shapes;
const ground = new Surface(roads, terrain, walls);
const starts = new Starts(map);
const [, , east, north] = map.bounds;
const inside = ([x, y]: readonly number[], margin: number) => Math.abs(x) < east - margin && Math.abs(y) < north - margin;
const spotOf = (p: readonly number[]) => `(${Math.round(p[0])}, ${Math.round(p[1])})`;
/** 온 동네에 고르게 흩어 둔 자리 */
const everywhere = Array.from({ length: 81 }, (_, i): Pt => [((i % 9) - 4) * 450, (Math.floor(i / 9) - 4) * 470]);

describe('동네를 달릴 수 있다', () => {
  it('모든 차로에 차가 지나갈 자리가 비어 있다', () => {
    const blocked: string[] = [];
    let count = 0;
    for (const { pts, road } of map.lanes) {
      const length = lengthOf(pts);
      for (let s = 4; s < length - 4; s += 2) {
        const { p, heading } = along(pts, s);
        // 지도 끝에는 가림대가 서 있다.
        if (!inside(p, 14)) continue;
        count++;
        const what = ground.blocked({ x: p[0], y: p[1], z: p[2], heading, ...BODY });
        if (what) blocked.push(`${map.roads[road].name} ${spotOf(p)} ${what}`);
      }
    }
    expect(count).toBeGreaterThan(100000);
    expect(blocked).toEqual([]);
  });

  it('지도 어디를 골라도 맨 오른쪽 차로 위에서 차로를 따라 출발하고, 방향을 돌릴 수 있다', () => {
    for (const p of everywhere) {
      const start = starts.near(p)!;
      const lane = map.lanes[start.lane];
      const label = `${spotOf(p)} → ${map.roads[start.road].name} ${spotOf([start.x, start.y])}`;
      expect(nearest(lane.pts, [start.x, start.y]).d, label).toBeLessThan(0.1);
      expect(map.lanes.some((l) => l.road === lane.road && l.dir === lane.dir && l.index > lane.index), label).toBe(false);
      expect(ground.blocked({ x: start.x, y: start.y, z: start.z, heading: start.heading, ...BODY }), label).toBeNull();
      const back = starts.opposite(start);
      if (back) expect(Math.abs(wrapAngle(back.heading - start.heading)), label).toBeGreaterThan(Math.PI / 2);
    }
  });

  it('키보드만 누르는 로봇이 회전하며 달려도 부딪히지 않고 차로 가운데에서 1m 넘게 벗어나지 않는다', () => {
    let total = 0;
    for (const [i, p] of everywhere.entries()) {
      if (i % 4) continue;
      const start = starts.near(p)!;
      const whole = routeFrom(map, start, i % 8 ? ['left', 'right', 'straight'] : ['right', 'straight', 'left'], 1200);
      const end = whole.findIndex((q) => !inside(q, 30));
      const path = end < 0 ? whole : whole.slice(0, end);
      if (path.length < 2) continue;
      const trip = drive(ground, start, path, { top: 45 / 3.6 });
      const label = `${spotOf(p)}에서 출발, 가장 벗어난 곳 ${trip.worst}`;
      expect(trip.bump, label).toBeNull();
      expect(trip.off, label).toBeLessThan(1);
      total += trip.distance;
    }
    expect(total).toBeGreaterThan(12000);
  });

  it('지하차도로 내려가고, 그 위의 도로로는 떨어지지 않는다', () => {
    const under = map.roads.find((r) => r.name === '사우지하차도')!;
    const { p } = along(under.pts, under.length / 2);
    expect(p[2]).toBeLessThan(-4.5);
    expect(ground.height(p[0], p[1], p[2] + 0.3)).toBeCloseTo(p[2], 1);
    expect(ground.height(p[0], p[1], 0)).toBe(0);
  });

  it('산비탈과 지도 끝에서는 막힌다', () => {
    const peak = map.labels.find((l) => l.kind === 'peak' && terrain.at(l.p[0], l.p[1]) > 10)!;
    const at = (x: number, y: number) => ground.blocked({ x, y, z: 0, heading: 0, ...BODY });
    expect(at(peak.p[0], peak.p[1])).toBe('hill');
    expect(at(east + 1, 0)).toBe('edge');
  });
});

describe('동네 모양이 온전하다', () => {
  it('지도에 이름이 있는 가게와 공공기관은 모두 간판이나 이름표가 있다', () => {
    const plain = (s: string) => s.replace(/\s+/g, '');
    const shown = writings.map(({ text }) => plain(text));
    const missing = map.places.filter(({ name }) => !shown.some((text) => text.includes(plain(name)) || (text.length > 2 && plain(name).includes(text))));
    expect(map.places.length).toBeGreaterThan(200);
    expect(missing.map((m) => m.name)).toEqual([]);
  });

  it('버스정류장 이름표가 차도 밖에 서 있다', () => {
    for (const { name, p } of map.busStops) {
      const plates = writings.filter((w) => w.text === (name || '버스정류장') && dist(w.p, p) < 60);
      expect(plates.length, `${name} ${spotOf(p)}`).toBeGreaterThan(0);
      const near = plates.sort((a, b) => dist(a.p, p) - dist(b.p, p))[0];
      expect(roads.clearance(near.p[0], near.p[1], 5), `${name} ${spotOf(near.p)}`).toBeGreaterThan(0);
    }
  });

  it('건물이 노면을 덮지 않는다', () => {
    const over = map.buildings.filter(({ pts }) =>
      pts.some((a, i) => {
        const b = pts[(i + 1) % pts.length];
        return [0, 0.25, 0.5, 0.75].some((t) => roads.clearance(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 3) < 0);
      }),
    );
    expect(over.map((b) => `${b.kind} ${b.name} ${spotOf(b.pts[0])}`)).toEqual([]);
  });

  it('글자와 점의 자리가 모두 숫자이고, 면이 보는 방향의 길이가 1이다', () => {
    expect(writings.filter((w) => !w.text.trim() || ![...w.p, w.right, w.size, w.width].every(Number.isFinite))).toEqual([]);
    let triangles = 0;
    let broken = 0;
    for (const cells of [shapes.cells, shapes.small, shapes.boards, shapes.hills, shapes.stains]) {
      for (const { value } of cells.map.values()) {
        triangles += value.triangles;
        const shape = value.build();
        const [position, normal] = [shape.getAttribute('position'), shape.getAttribute('normal')];
        for (let i = 0; i < position.count; i++) {
          const fine = Number.isFinite(position.getX(i) + position.getY(i) + position.getZ(i));
          if (!fine || Math.abs(Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i)) - 1) > 0.02) broken++;
        }
      }
    }
    expect(broken).toBe(0);
    // 노트북에서 가볍게 돌아가게 전체 삼각형 수를 묶어 둔다.
    expect(triangles).toBeGreaterThan(500000);
    expect(triangles).toBeLessThan(1500000);
  });
});

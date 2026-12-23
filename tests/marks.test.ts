import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { laneArrows, paintLines, uturnZones, widthOf } from '../src/map/marks';
import { MeshBuilder } from '../src/map/mesh';
import { arrowParts, paintMarks, redPatches } from '../src/map/roadmarks';
import type { MapData, TurnKind } from '../src/map/types';

const map: MapData = JSON.parse(readFileSync(new URL('../map.json', import.meta.url), 'utf8'));
const { roads, crosswalks, stopLines, junctions, lanes, turns } = map;
const patches = redPatches(map);
const lines = paintLines(map);
const where = (road: number, s: number) => `${roads[road].name || '이름 없는 길'} ${road}번 ${s}m`;

describe('정지선과 횡단보도', () => {
  it('횡단보도는 차로가 많은 길일수록 넓다', () => {
    for (const c of crosswalks) {
      const road = roads[c.road];
      const count = (road.lanes[0] + road.lanes[1]) * (road.dual ? 2 : 1);
      expect(c.width, where(c.road, c.s)).toBeLessThanOrEqual(count >= 6 ? 8 : count >= 4 ? 6 : 4);
    }
    const big = crosswalks.filter((c) => roads[c.road].lanes[0] + roads[c.road].lanes[1] >= 6);
    expect(big.filter((c) => c.width === 8).length).toBeGreaterThan(big.length * 0.7);
  });

  it('정지선은 횡단보도보다 2~3m 앞에 있다', () => {
    let checked = 0;
    for (const l of stopLines) {
      for (const c of crosswalks) {
        if (c.road !== l.road || c.junction !== l.junction || (l.junction < 0 && Math.abs(c.s - l.s) > 12)) continue;
        // 짧은 순환 도로는 양 끝이 같은 교차로에 닿는다.
        if (Math.abs(c.s - l.s) > 60) continue;
        const gap = (c.s - l.s) * l.dir - c.width / 2;
        expect(gap, where(l.road, l.s)).toBeGreaterThan(1.9);
        expect(gap, where(l.road, l.s)).toBeLessThan(3.1);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(200);
  });

  it('작은 길에서 신호등 없는 큰길로 나올 때는 일시정지, 큰길 쪽은 그대로 지나간다', () => {
    const major = (cls: string) => cls === 'secondary' || cls === 'tertiary';
    let stops = 0;
    for (const j of junctions) {
      if (j.kind !== 'cross' || j.signal) continue;
      const rings = turns.some((t) => t.junction === j.id && t.from === t.to);
      const classes = j.arms.map((a) => a.cls);
      if (rings || !classes.some(major) || classes.every(major)) continue;
      for (const arm of j.arms) {
        if (arm.in < 0 || roads[arm.in].link) continue;
        const found = stopLines.some((l) => l.junction === j.id && l.road === arm.in && l.rule === 'stop');
        if (!major(arm.cls)) {
          expect(found, `${j.name} ${j.id}번 ${arm.name}`).toBe(true);
          stops++;
        }
      }
    }
    expect(stops).toBeGreaterThan(60);
  });

  it('어린이보호구역에서는 신호등 없는 횡단보도 앞에서 늘 멈춘다', () => {
    for (const l of stopLines) if (l.rule === 'yield') expect(roads[l.road].zones.some(([a, b]) => l.s > a && l.s < b)).toBe(false);
  });
});

describe('차선과 화살표', () => {
  it('정지선 앞에서는 차로 사이가 실선이다', () => {
    for (const l of stopLines) {
      const road = roads[l.road];
      const own = road.lanes[l.dir === 1 ? 0 : 1];
      if (own < 2 || l.junction < 0) continue;
      const solid = lines.filter((x) => x.road === l.road && x.kind === 'solid' && Math.abs((l.dir === 1 ? x.to : x.from) - l.s) < 0.4);
      expect(solid.length, where(l.road, l.s)).toBe(own - 1);
    }
  });

  it('선은 도로 안에만 있고, 횡단보도를 가로지르지 않는다', () => {
    for (const { road, side, from, to, kind } of lines) {
      expect(Math.abs(side)).toBeLessThan(widthOf(roads[road], map.laneWidth) / 2);
      for (const c of crosswalks) {
        if (c.road !== road) continue;
        const inside = Math.min(to, c.s + c.width / 2) - Math.max(from, c.s - c.width / 2);
        expect(inside, `${where(road, c.s)} ${kind}`).toBeLessThan(0.05);
      }
    }
  });

  it('노면 화살표는 그 차로에서 갈 수 있는 방향과 같다', () => {
    const arrows = laneArrows(map);
    expect(arrows.length).toBeGreaterThan(400);
    for (const a of arrows) {
      const lane = lanes.filter((l) => l.road === a.road && l.dir === a.dir);
      const possible = new Set(turns.filter((t) => lane.some((l) => l.id === t.from)).map((t) => t.kind));
      for (const kind of a.kinds) expect(possible.has(kind)).toBe(true);
    }
    // 여러 방향을 담은 화살표가 한 방향짜리보다 조각이 많다.
    const parts = (...kinds: TurnKind[]) => arrowParts(new Set(kinds)).length;
    expect(parts('straight', 'left')).toBeGreaterThan(parts('straight'));
    expect(parts('straight', 'left', 'right')).toBeGreaterThan(parts('straight', 'left'));
    expect(parts('uturn')).toBeGreaterThan(0);
  });

  it('유턴할 수 있는 곳에서만 중앙선이 열린다', () => {
    const zones = uturnZones(map);
    const allowed = new Set(turns.filter((t) => t.kind === 'uturn').map((t) => `${lanes[t.from].road}:${lanes[t.from].dir}`));
    expect(zones.length).toBeGreaterThan(10);
    for (const z of zones) {
      expect(allowed.has(`${z.road}:${z.dir}`)).toBe(true);
      const closed = lines.filter((l) => l.kind === 'center' && l.road === z.road && Math.min(l.to, z.to) - Math.max(l.from, z.from) > 0.1);
      expect(closed, where(z.road, z.from)).toEqual([]);
    }
  });
});

describe('어린이보호구역', () => {
  it('붉은 노면은 보호구역 안에만 있고, 긴 구역에는 빠짐없이 있다', () => {
    for (const p of patches) {
      expect(roads[p.road].zones.some(([a, b]) => p.from > a - 0.2 && p.to < b + 0.2), where(p.road, p.from)).toBe(true);
      for (const c of crosswalks) {
        if (c.road === p.road) expect(Math.min(p.to, c.s + c.width / 2) - Math.max(p.from, c.s - c.width / 2)).toBeLessThan(0.05);
      }
    }
    for (const road of roads) {
      for (const [a, b] of road.zones) {
        const [x, y] = [Math.max(a, road.trim[0]), Math.min(b, road.length - road.trim[1])];
        if (y - x < 70 || road.pts.some((p) => Math.abs(p[2]) > 0.02)) continue;
        for (const dir of [1, -1] as const) {
          if (road.lanes[dir === 1 ? 0 : 1]) expect(patches.some((p) => p.road === road.id && p.dir === dir), where(road.id, a)).toBe(true);
        }
      }
    }
  });

  it('노면 글자는 눕혀 쓰고 보호구역, 일시정지, 지도가 끝나는 자리에만 있다', () => {
    const texts = paintMarks(new MeshBuilder(), map);
    expect(texts.every((t) => t.flat && t.p[2] === 0)).toBe(true);
    expect(new Set(texts.map((t) => t.text))).toEqual(new Set(['정지', '어린이', '보호구역', '30', '지도 끝']));
    const [, , east, north] = map.bounds;
    for (const { text, p } of texts) if (text === '지도 끝') expect(Math.min(east - Math.abs(p[0]), north - Math.abs(p[1]))).toBeLessThan(60);
  });
});

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BODY, Car, type Pedals } from '../src/car/car';
import { Surface } from '../src/car/surface';
import { distToPolygon } from '../src/map/geom';
import { BAYS, BLOCK, besides, GATE, laneOf, spotIn, YARD, type Bay } from '../src/map/lot';
import { buildShapes } from '../src/map/shapes';
import type { MapData, Pt } from '../src/map/types';
import type { Box } from '../src/map/walls';
import { between, overlap } from '../src/traffic/cars';
import { fillLot } from '../src/traffic/parked';

const map = JSON.parse(readFileSync(new URL('../map.json', import.meta.url), 'utf8')) as MapData;
const shapes = buildShapes(map);
const ground = (seed: number, target: Bay | null = null) => {
  const cars = fillLot(seed, target);
  return new Surface(shapes.roads, shapes.terrain, shapes.walls, { hit: (box) => (cars.some((car) => overlap(car.box, box)) ? 'car' : null) }, shapes.stops);
};
/** 칸이나 길처럼 가운데를 기준으로 잡은 네모 */
const boxAt = ([x, y]: Pt, heading: number, long: number, wide: number): Box => ({ x, y, z: 0, heading, front: long / 2, back: long / 2, side: wide / 2 });
const boxOf = (bay: Bay): Box => boxAt(bay.p, bay.heading, bay.long, bay.wide);
const corners = (bay: Bay): Pt[] => [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([f, s]) => spotIn(bay, (f * bay.long) / 2, (s * bay.wide) / 2));
const still: Pedals = { gas: false, brake: false, left: false, right: false };

describe('마트 주차장', () => {
  it('칸의 크기가 주차장법에서 정한 것보다 작지 않다', () => {
    for (const { kind, long, wide, blue } of BAYS) {
      const [w, l] = blue ? [3.3, 5] : kind === 'parallel' ? [2, 6] : [2.5, 5];
      expect(wide).toBeGreaterThanOrEqual(w);
      expect(long).toBeGreaterThanOrEqual(l);
    }
    expect(BAYS.filter(({ blue }) => blue)).toHaveLength(2);
  });

  it('칸이 지도의 주차장 안에 있고 서로 겹치지 않는다', () => {
    const area = map.areas.find(({ kind, pts }) => kind === 'parking' && distToPolygon(BAYS[0].p, pts) === 0)!;
    for (const bay of BAYS) for (const p of corners(bay)) expect(distToPolygon(p, area.pts)).toBeLessThan(0.6);
    BAYS.forEach((a, i) => BAYS.slice(i + 1).forEach((b) => expect(between(boxOf(a), boxOf(b))).toBeGreaterThan(-1e-6)));
  });

  it('줄 앞의 길이 6m보다 넓고 비어 있다', () => {
    for (const bay of BAYS) {
      const [a, b] = laneOf(bay);
      const lane = boxAt([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], Math.atan2(b[1] - a[1], b[0] - a[0]), Math.hypot(b[0] - a[0], b[1] - a[1]), 6);
      for (const other of BAYS) expect(between(lane, boxOf(other))).toBeGreaterThan(0);
      expect(between(lane, boxOf(bay))).toBeLessThan(0.3);
    }
  });

  it('도로에서 연석이나 나무에 걸리지 않고 들어온다', () => {
    const [inside, outside] = GATE;
    const surface = ground(1);
    expect(shapes.roads.clearance(outside[0], outside[1], 5)).toBeLessThanOrEqual(0);
    for (let x = outside[0] + 2; x > YARD[0] + 4; x -= 0.25) {
      for (const y of [-1.6, 1.6]) expect(surface.blocked({ x, y: inside[1] + y, z: 0, heading: Math.PI, ...BODY }), `${x}`).toBeNull();
    }
  });

  it('세워 둔 차가 칸을 벗어나지 않고, 연습할 칸은 비고 그 옆은 찬다', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const target = BAYS[(seed * 7) % BAYS.length];
      const cars = fillLot(seed, target);
      expect(cars.length).toBeGreaterThan(24);
      for (const car of cars) {
        const bay = BAYS.find((b) => between(boxOf(b), car.box) < -0.5)!;
        expect(bay).not.toBe(target);
        for (const other of BAYS) if (other !== bay) expect(between(boxOf(other), car.box)).toBeGreaterThan(0);
        // 고임목을 밟고 서 있지 않다.
        expect(new Surface(shapes.roads, shapes.terrain, shapes.walls).blocked(car.box)).toBeNull();
      }
      for (const near of besides(target)) expect(cars.some((car) => between(boxOf(near), car.box) < -0.5)).toBe(true);
    }
    expect(fillLot(3).map(({ x, y, make }) => [x, y, make])).toEqual(fillLot(3).map(({ x, y, make }) => [x, y, make]));
  });

  it('뒤로 들어가면 고임목에 뒷바퀴가 걸려 칸 안에 선다', () => {
    const bay = BAYS.find(({ kind, at }) => kind === 'reverse' && at === 5)!;
    const car = new Car(ground(1, bay));
    const [x, y] = spotIn(bay, 3, 0);
    car.place({ x, y, z: 0, heading: bay.heading }, true);
    Object.assign(car, { engine: true, belt: true, parking: false, gear: 'R' });
    let bump = null;
    for (let i = 0; i < 60 * 12 && !bump; i++) bump = car.advance(1 / 60, still);
    expect(bump).toMatchObject({ what: 'curb' });
    const deep = (car.x - bay.p[0]) * Math.cos(bay.heading) + (car.y - bay.p[1]) * Math.sin(bay.heading);
    expect(deep).toBeCloseTo(-bay.long / 2 + BLOCK.from + 0.24, 1);
    expect(deep + BODY.front).toBeLessThan(bay.long / 2);
    expect(deep - BODY.back).toBeGreaterThan(-bay.long / 2);
  });
});

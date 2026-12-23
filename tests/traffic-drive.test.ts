/**
 * 다른 차와 사람들 사이에서 코스를 달린다. 신호와 제한속도를 지키고 앞을 살피는 운전자라면
 * 아무와도 닿지 않고, 길이 막혀 갇히는 일도 없이 도착해야 한다.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BODY, Car, type Bump, type Pedals } from '../src/car/car';
import { Starts } from '../src/car/start';
import { Surface } from '../src/car/surface';
import { Courses } from '../src/course/course';
import { Router } from '../src/course/route';
import { along } from '../src/map/geom';
import { random } from '../src/map/random';
import { buildShapes } from '../src/map/shapes';
import type { MapData } from '../src/map/types';
import { overlap, type Driver } from '../src/traffic/cars';
import { Crowd } from '../src/traffic/crowd';
import { ride } from './among';
import { hundred } from './hundred';

const map: MapData = JSON.parse(readFileSync(new URL('../map.json', import.meta.url), 'utf8'));
const shapes = buildShapes(map);
const starts = new Starts(map);
const { list } = hundred(new Courses(new Router(map), starts), starts);
const cycle = Math.max(...shapes.signals.map((s) => s.cycle));

describe('다른 차와 사람들 사이에서 코스 달리기', () => {
  const ground = new Surface(shapes.roads, shapes.terrain, shapes.walls);

  it.each([10, 13, 27, 33, 40, 43])('%i번째 코스를 아무와도 닿지 않고 끝까지 간다', (k) => {
    const { trip, touched, clashes, still, others, broken, around } = ride(map, shapes, ground, list[k], k * 17, k + 1);
    expect({ touched, clashes: clashes.slice(0, 5), broken, bump: trip.bump, parked: trip.parked }).toEqual({ touched: [], clashes: [], broken: [], bump: null, parked: true });
    // 막혀서 신호 한 바퀴보다 오래 서 있는 차가 없다.
    expect(still).toBeLessThan(cycle);
    expect(others).toBeLessThan(cycle);
    // 둘레에 늘 차와 사람이 있다. 벌판을 지나는 코스는 사람이 조금 적다.
    expect(around[0]).toBeGreaterThan(17);
    expect(around[1]).toBeGreaterThan(70);
  });
});

describe('앞을 보지 않고 달려들면', () => {
  const start = starts.at(Math.floor(((6 * 0.6180339887 + 0.11) % 1) * starts.count))!;
  const parked: Driver = { box: { x: start.x, y: start.y, z: start.z, heading: start.heading, ...BODY }, speed: 0, signal: null, idle: true };
  const GAS: Pedals = { gas: true, brake: false, left: false, right: false };

  /** 조건에 맞는 것이 나올 때까지 둘레를 움직인 뒤, 그 뒤쪽 far미터에서 곧장 달려든다. */
  function rush(far: number, find: (crowd: Crowd) => { x: number; y: number; heading: number } | undefined) {
    const crowd = new Crowd(shapes, random(77));
    let time = 0;
    crowd.reset(parked, time);
    let target = find(crowd);
    for (; !target && time < 200; time += 0.1) {
      crowd.advance(0.1, time, parked);
      target = find(crowd);
    }
    const { x, y, heading } = target!;
    const car = new Car(new Surface(shapes.roads, shapes.terrain, shapes.walls, crowd));
    car.place({ x: x - Math.cos(heading) * far, y: y - Math.sin(heading) * far, z: 0, heading }, true);
    car.toggleEngine();
    car.advance(0.3, { ...GAS, gas: false, brake: true });
    car.shift('D');
    car.parking = false;
    return { crowd, car, time };
  }
  const roomy = ({ x, y, heading }: { x: number; y: number; heading: number }, far: number) =>
    [...Array(Math.ceil(far) + 5).keys()].every((d) => shapes.roads.clearance(x - Math.cos(heading) * d, y - Math.sin(heading) * d, 0.5) < -1.2);

  it('사람에게 닿기 전에 멈추고, 놀란 사람이 비켜선 뒤 다시 갈 수 있다', () => {
    const { crowd, car, time } = rush(11, ({ people, cars }) => {
      for (const { x, y, mode } of people.list) {
        const spot = mode === 'cross' && shapes.roads.clearance(x, y, 0.5) < -2 ? shapes.roads.at(x, y, 0) : null;
        if (!spot) continue;
        const { heading } = along(spot.road.pts, spot.s);
        const here = { x, y, heading: spot.side < 0 ? heading + Math.PI : heading };
        if (roomy(here, 14) && cars.list.every((c) => Math.hypot(c.x - x, c.y - y) > 25)) return here;
      }
    });
    let bump: Bump | null = null;
    for (let i = 0; i < 200 && !bump; i++) bump = car.advance(0.05, GAS);
    expect(bump?.what).toBe('person');
    expect(car.speed).toBeLessThan(0.2);
    expect(crowd.people.hit(car.box)).toBeNull();

    crowd.people.startle(car.box);
    expect(crowd.people.list.some((p) => p.shock > 0)).toBe(true);
    // 페달을 떼고 기다리면 사람이 지나간 뒤 스르르 나아간다.
    const from = car.distance;
    for (let now = time; now < time + 40 && car.distance < from + 3; now += 0.05) {
      car.advance(0.05, { ...GAS, gas: false });
      crowd.advance(0.05, now, { box: car.box, speed: car.speed, signal: null, idle: false });
    }
    expect(car.distance).toBeGreaterThan(from + 3);
  });

  it('서 있는 다른 차에 닿으면 겹치지 않고 그 자리에 선다', () => {
    const { crowd, car } = rush(16, ({ cars }) => cars.list.find((c) => c.still > 3 && Math.abs(c.z) < 0.1 && roomy(c, 20) && cars.list.every((o) => o === c || Math.hypot(o.x - c.x + Math.cos(c.heading) * 14, o.y - c.y + Math.sin(c.heading) * 14) > 9)));
    let bump: Bump | null = null;
    for (let i = 0; i < 200 && !bump; i++) bump = car.advance(0.05, GAS);
    expect(bump?.what).toBe('car');
    // 페달을 계속 밟고 있어도 파고들지 않는다.
    car.advance(2, GAS);
    expect(car.speed).toBeLessThan(0.2);
    expect(crowd.cars.list.some((c) => overlap(c.box, car.box))).toBe(false);
  });
});

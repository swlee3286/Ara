/**
 * 6단계 완료 기준: 10분 동안 차가 서로 겹치거나 멈춰 서지 않음.
 * 그동안 차는 신호와 제한속도를 지키고, 사람은 보행 신호에 횡단보도로만 건너는지도 함께 본다.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { poseOf } from '../src/actors/gait';
import { JOINT, TALL } from '../src/actors/person-shape';
import { BODY } from '../src/car/car';
import { Starts } from '../src/car/start';
import { random } from '../src/map/random';
import { buildShapes } from '../src/map/shapes';
import type { MapData, Pt3, Turn } from '../src/map/types';
import { Cars, CROWD, overlap, Vehicle, type Driver } from '../src/traffic/cars';
import { Crowd } from '../src/traffic/crowd';
import { People, Person } from '../src/traffic/people';
import { Net } from '../src/traffic/strips';
import { Walks } from '../src/traffic/walks';
import { clashesIn } from './among';
import { Watcher } from './street';

const map: MapData = JSON.parse(readFileSync(new URL('../map.json', import.meta.url), 'utf8'));
const shapes = buildShapes(map);
const starts = new Starts(map);

/** 10분을 이만큼씩(초) 나아가며 본다. */
const TICK = 0.1;
const MINUTES = 10;
/** 가장 긴 신호를 한 바퀴 기다리고도 남는 시간(초). 이보다 오래 서 있으면 멈춰 선 것이다. */
const STUCK = Math.max(...shapes.signals.map((s) => s.cycle)) + 15;

/** 동네에 고루 흩어진 곳 가운데 k번째에 차를 세워 두고 둘레를 지켜본다. askew만큼 비뚤게(라디안) 세워 길을 막을 수도 있다. */
function watch(k: number, askew = 0) {
  const { x, y, z, heading } = starts.at(Math.floor(((k * 0.6180339887 + 0.11) % 1) * starts.count))!;
  const driver: Driver = { box: { x, y, z, heading: heading + askew, ...BODY }, speed: 0, signal: null, idle: true };
  const crowd = new Crowd(shapes, random(k + 500));
  const eye = new Watcher(map, shapes);
  const start = k * 23;
  crowd.reset(driver, start);
  const seen = { wrong: eye.wrong, still: 0, cars: 0, far: 0, people: 0, crossed: 0, passed: 0, strays: 0 };
  const steps = Math.round((MINUTES * 60) / TICK);
  for (let i = 0; i < steps; i++) {
    const time = i * TICK;
    crowd.advance(TICK, start + time, driver);
    eye.look(crowd, TICK, start + time, time);
    if (i % 2 === 0) eye.wrong.push(...clashesIn(crowd, map.bounds, time));
    if (crowd.cars.hit(driver.box)) eye.wrong.push(`${Math.round(time)}초 세워 둔 내 차에 다른 차가 닿음`);
    if (i % 10 === 0) seen.strays += eye.strays(crowd);
    for (const car of crowd.cars.list) {
      seen.still = Math.max(seen.still, car.still);
      seen.far = Math.max(seen.far, Math.hypot(car.x - x, car.y - y));
    }
    seen.cars = Math.max(seen.cars, crowd.cars.list.length);
    seen.people += crowd.people.list.length / steps;
  }
  return Object.assign(seen, { crossed: eye.crossed, passed: eye.passed });
}

describe('10분 동안 지켜본 다른 차와 사람', () => {
  // 교차로가 몰린 곳, 신호 없는 갈림길, 지도 끝, 시골길이 섞여 있다.
  it.each([3, 11, 26, 48, 57])('%i번째 곳에서 겹치지도, 멈춰 서지도, 규칙을 어기지도 않는다', (k) => {
    const seen = watch(k);
    expect(seen.wrong.slice(0, 8)).toEqual([]);
    expect(seen.strays).toBe(0);
    expect(seen.still).toBeLessThan(STUCK);
    expect(seen.cars).toBeLessThanOrEqual(CROWD.most);
    expect(seen.far).toBeLessThan(CROWD.reach + 40);
  });

  it('횡단보도가 있는 곳은 사람들로 북적이고, 많은 사람이 건넌다', () => {
    const { people, crossed, passed } = watch(6);
    expect(people).toBeGreaterThan(130);
    expect(crossed).toBeGreaterThan(200);
    expect(passed).toBeGreaterThan(80);
  });

  it('내 차가 길을 비스듬히 막고 서 있어도 부딪히지 않고 기다리거나 비켜 간다', () => {
    expect(watch(31, 0.7).wrong.slice(0, 8)).toEqual([]);
  });
});

describe('사람이 모이는 곳', () => {
  /** 둘레 60m의 건물이 fit에 맞는 곳 열두 군데에서, 60m 안에 있는 사람 수의 평균 */
  function around(fit: (kinds: string[]) => boolean): number {
    const spots: number[] = [];
    for (let k = 0; spots.length < 12; k++) {
      const { x, y, z, heading } = starts.at(Math.floor(((k * 0.6180339887 + 0.31) % 1) * starts.count))!;
      if (!fit(map.buildings.filter(({ pts }) => pts.some((p) => Math.hypot(p[0] - x, p[1] - y) < 60)).map(({ kind }) => kind))) continue;
      const crowd = new Crowd(shapes, random(k));
      crowd.reset({ box: { x, y, z, heading, ...BODY }, speed: 0, signal: null, idle: true }, 0);
      spots.push(crowd.people.list.filter((p) => Math.hypot(p.x - x, p.y - y) < 60).length);
    }
    return spots.reduce((a, b) => a + b, 0) / spots.length;
  }

  it('가게가 늘어선 길은 북적이고 벌판 길은 한산하다', () => {
    const [shops, fields] = [around((kinds) => kinds.filter((kind) => kind === 'shop').length > 2), around((kinds) => !kinds.length)];
    expect(shops).toBeGreaterThan(20);
    expect(fields).toBeLessThan(shops / 2);
  });
});

describe('교차로 안에 서 있는 내 차 옆을 지날 때', () => {
  /** 곧 교차로를 지나갈 차 하나를 골라, 그 차가 갈 길 옆에 gap만큼만 틈을 두고 내 차를 세운다. 그 차가 빠져나가기까지 걸린 시간(초)을 잰다. */
  function squeeze(k: number, gap: number): number {
    const { x, y, z, heading } = starts.at(Math.floor(((k * 0.6180339887 + 0.11) % 1) * starts.count))!;
    const driver: { -readonly [K in keyof Driver]: Driver[K] } = { box: { x, y, z, heading, ...BODY }, speed: 0, signal: null, idle: false };
    const crowd = new Crowd(shapes, random(k));
    crowd.people.most = 0;
    crowd.reset(driver, 0);
    const [p, q]: Pt3[] = [[0, 0, 0], [0, 0, 0]];
    let picked: { car: Vehicle; end: number; since: number } | null = null;
    for (let time = 0; time < 400; time += TICK) {
      crowd.advance(TICK, time, driver);
      if (!picked) {
        for (const car of crowd.cars.list) {
          const turn = car.chain.find((piece) => piece.turn && piece.turn.turn.kind === 'straight' && piece.from > car.head + 12 && piece.from < car.head + 26 && piece.turn.strip.length > 14);
          if (!turn || car.make === 'bus' || Math.hypot(car.x - x, car.y - y) < 40) continue;
          const middle = turn.from + turn.turn!.strip.length / 2;
          car.place(middle - 0.5, p);
          car.place(middle + 0.5, q);
          const way = Math.atan2(q[1] - p[1], q[0] - p[0]);
          const off = BODY.side + car.size.side + gap;
          driver.box = { x: (p[0] + q[0]) / 2 + Math.sin(way) * off, y: (p[1] + q[1]) / 2 - Math.cos(way) * off, z: p[2], heading: way, ...BODY };
          if (crowd.cars.hit(driver.box)) continue;
          picked = { car, end: turn.from + turn.turn!.strip.length + 6, since: time };
          break;
        }
        continue;
      }
      expect(crowd.cars.hit(driver.box), `${k}번째: 내 차에 닿음`).toBeNull();
      if (picked.car.tail > picked.end || !crowd.cars.list.includes(picked.car)) return time - picked.since;
    }
    return Infinity;
  }

  it.each([4, 9, 21])('틈이 좁아도 오래 서 있지 않고 천천히 지나간다 (%i)', (k) => {
    expect(squeeze(k, 0.14)).toBeLessThan(STUCK);
  });
});

describe('두 길이 한 차로로 모이는 곳', () => {
  const net = new Net(map, shapes.signals);
  const parted = (a: Turn, b: Turn) => map.lanes[a.from].road !== map.lanes[b.from].road;
  /** 정지선 없이 다른 도로에서 와서 같은 차로로 들어가는 회전의 짝 */
  const pairs = net.turnsAt.flatMap((turns) => {
    const open = turns.filter((t) => net.exits[t.from].includes(t) && !net.lane(t.from).lines.length && net.lane(t.from).strip.length > 45 && net.lane(t.to).strip.length > 30);
    return open.flatMap((a) => open.filter((b) => a !== b && a.to === b.to && parted(a, b)).map((b) => [a, b] as const));
  });

  /** 차로 끝에서 back만큼 앞에서 v로 달리는 차 */
  function put(cars: Cars, turn: Turn, v: number, back: number, claimed: boolean): Vehicle {
    const [lane, way, to] = [net.lane(turn.from), net.turn(turn.id), net.lane(turn.to)];
    const car = new Vehicle('sedan', '#ffffff', cars.list.length, 0.5);
    const base = { claimed: false, alone: false };
    const [a, b] = [lane.strip.length, lane.strip.length + way.strip.length];
    car.chain.push({ ...base, strip: lane.strip, from: 0, lane, turn: null }, { ...base, strip: way.strip, from: a, lane: null, turn: way, claimed }, { ...base, strip: to.strip, from: b, lane: to, turn: null });
    car.s = Math.max(1.5, a - back - car.size.front);
    car.speed = v;
    car.settle();
    cars.list.push(car);
    return car;
  }

  it('차례를 먼저 얻고 멀리서 출발하는 차와 그사이 다가온 차가 부딪히지 않는다', () => {
    const wrong: string[] = [];
    for (const [first, second] of pairs.filter((_, i) => i % 5 === 0)) {
      for (const [v, back] of [[7.6, 27], [9, 34]]) {
        const cars = new Cars(net, shapes.roads, shapes.walls, random(1));
        cars.most = 0;
        const [a, b] = [put(cars, first, 4, 30, true), put(cars, second, v, back, false)];
        const driver: Driver = { box: { x: a.x + 150, y: a.y, z: -50, heading: 0, ...BODY }, speed: 0, signal: null, idle: true };
        for (let time = 0; time < 14 && cars.list.length === 2; time += 0.05) {
          cars.advance(0.05, time, driver, { crossing: () => false });
          if (!overlap(a.box, b.box)) continue;
          wrong.push(`${first.id}번 회전과 ${second.id}번 회전, ${v}m/s`);
          break;
        }
      }
    }
    expect(wrong).toEqual([]);
  });
});

describe('내 차와 맞닿을 듯 가까운 다른 차', () => {
  /** 곧은 길을 달리거나 왼쪽으로 도는(turning) 차 하나를 골라, 그 옆 spot에 내 차를 세우고 seconds초 지켜본다. */
  function beside(k: number, turning: boolean, seconds: number, spot: (car: Vehicle) => Driver['box'] | null) {
    const { x, y, z, heading } = starts.at(Math.floor(((k * 0.6180339887 + 0.11) % 1) * starts.count))!;
    const driver: { -readonly [K in keyof Driver]: Driver[K] } = { box: { x, y, z, heading, ...BODY }, speed: 0, signal: null, idle: false };
    const crowd = new Crowd(shapes, random(k));
    crowd.people.most = 0;
    crowd.reset(driver, 0);
    for (let time = 0; time < 300; time += TICK) {
      crowd.advance(TICK, time, driver);
      for (const car of crowd.cars.list) {
        const on = car.chain.find((piece) => piece.from < car.s && piece.from + piece.strip.length > car.s)!;
        if (car.make === 'bus' || Math.hypot(car.x - x, car.y - y) < 40 || turning !== (on.turn?.turn.kind === 'left') || (!turning && (on.from > car.tail - 12 || car.speed < 3))) continue;
        const box = spot(car);
        if (!box || crowd.cars.list.some((other) => other !== car && overlap(other.box, box, 4))) continue;
        driver.box = box;
        const seen = { touched: 0, apart: 0 };
        for (let t = 0; t < seconds; t += TICK) {
          crowd.advance(TICK, time + t, driver);
          if (overlap(car.box, box)) seen.touched++;
          seen.apart = Math.hypot(car.x - box.x, car.y - box.y);
        }
        return seen;
      }
    }
    return null;
  }

  it.each([2, 5, 14])('차로를 옮기다 나란히 닿으면, 다른 차가 뒤로 물러나 길을 터 준다 (%i)', (k) => {
    const seen = beside(k, false, 25, (car) => {
      // 옆 차로에서 조금 앞서 비스듬히 들어와 모서리가 닿은 내 차
      car.speed = 0;
      const [cos, sin] = [Math.cos(car.heading), Math.sin(car.heading)];
      const off = BODY.side + car.size.side + 0.12;
      return { x: car.x + cos * 1.6 - sin * off, y: car.y + sin * 1.6 + cos * off, z: car.z, heading: car.heading - 0.12, ...BODY };
    });
    expect(seen).not.toBeNull();
    expect(seen!.apart).toBeGreaterThan(5);
  });

  /** 차가 길을 따라 d만큼 더 갔을 때의 네모 */
  function later(car: Vehicle, d: number): Driver['box'] {
    const { s } = car;
    car.s = s + d;
    car.settle();
    const { box } = car;
    car.s = s;
    car.settle();
    return box;
  }

  it.each([1, 3, 7])('돌다가 선 차의 옆구리에 내 차가 붙어 있으면 그대로 밀고 돌지 않는다 (%i)', (k) => {
    const seen = beside(k, true, 20, (car) => {
      car.speed = 0;
      const c = Math.cos(car.heading);
      const s = Math.sin(car.heading);
      // 앞 범퍼 앞길은 비어 있지만, 돌다 보면 옆구리로 쓸고 가게 되는 자리
      for (let along = 0.4; along < car.size.front; along += 0.4) {
        for (let turn = -1.5; turn <= 1.5; turn += 0.3) {
          for (let off = 1.4; off < 3.4; off += 0.1) {
            const box = { x: car.x + c * along - s * off, y: car.y + s * along + c * off, z: car.z, heading: car.heading + turn, ...BODY };
            const nose = [0.3, 1.5, 3, 4.5, 6, 8, 10].some((d) => overlap({ ...later(car, d), back: -car.size.front + 0.2 }, box, 0.5));
            if (!nose && !overlap(car.box, box, 0.06) && [0.5, 1, 1.5, 2, 3, 4].some((d) => overlap(later(car, d), box))) return box;
          }
        }
      }
      return null;
    });
    expect(seen).not.toBeNull();
    expect(seen!.touched).toBe(0);
  });
});

describe('막 건너려고 연석에 선 사람', () => {
  it('바짝 스쳐 도는 버스에서 물러선다', () => {
    const walks = new Walks(shapes.roads, shapes.signals, shapes.walls, shapes.terrain);
    const bad: number[] = [];
    const some = walks.crossings.filter((c, i) => i % 9 === 0 && c.length > 9 && walks.usable(c)).slice(0, 12);
    for (const crossing of some) {
      const people = new People(walks, shapes.walls, random(3));
      people.most = 0;
      const [gate] = crossing.gates;
      const [a, b] = [crossing.line[0], crossing.line[crossing.line.length - 1]];
      const way = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const [cos, sin] = [Math.cos(way), Math.sin(way)];
      const bus = { front: 8.2, back: 3, side: 1.25 };
      // 버스의 옆면이 연석을 따라, 서 있는 사람의 몸에 닿을 만큼 붙어 지나간다.
      const edge = -0.2 + 0.1 + bus.side;
      const at = (d: number) => ({ x: a[0] + cos * edge + sin * d, y: a[1] + sin * edge - cos * d, z: a[2], heading: way - Math.PI / 2, ...bus });
      const person = Object.assign(new Person('adult', 0, 1.7, 5), { mode: 'cross', gate, side: gate.side, t: -0.2, e: 0, aim: 0, x: a[0] - cos * 0.2, y: a[1] - sin * 0.2, heading: way });
      people.list.push(person);
      let hit = 0;
      for (let d = -14; d < 8; d += 3.5 * 0.05) {
        people.advance(0.05, 0, { box: at(d), speed: 3.5, signal: null, idle: false }, []);
        if (people.hit(at(d))) hit++;
      }
      bad.push(hit);
    }
    expect(some.length).toBeGreaterThan(5);
    // 앞 모서리가 갑자기 들이닥치는 한순간 말고는 닿은 채로 있지 않는다.
    expect(Math.max(...bad)).toBeLessThan(3);
  });
});

describe('걸음', () => {
  /** 한 바퀴의 t에서 왼발 뒤꿈치와 앞꿈치의 자리. 엉덩이 바로 아래 땅이 0이다. */
  const foot = (phase: number) => {
    const { hip, knee, ankle, lift } = poseOf({ phase, speed: 1.3, look: 1, age: 'adult', shock: 0 }, 0, false);
    const [thigh, shin] = [hip[0], hip[0] - knee[0]];
    const x = Math.sin(thigh) * (JOINT.hip - JOINT.knee) + Math.sin(shin) * (JOINT.knee - JOINT.ankle);
    const z = JOINT.hip + lift - Math.cos(thigh) * (JOINT.hip - JOINT.knee) - Math.cos(shin) * (JOINT.knee - JOINT.ankle);
    const turn = shin + ankle[0];
    return [-0.07, 0.13].map((along) => [x + Math.cos(turn) * along + Math.sin(turn) * JOINT.ankle, z + Math.sin(turn) * along - Math.cos(turn) * JOINT.ankle]);
  };
  const phases = Array.from({ length: 60 }, (_, i) => i / 60);

  it('디딘 발은 땅에서 미끄러지지 않고, 발이 땅에 박히거나 떠다니지 않는다', () => {
    // 한 바퀴에 키의 0.82배를 나아간다.
    const planted = phases.filter((t) => t > 0.1 && t < 0.35).map((t) => foot(t)[0][0] + 0.82 * TALL * t);
    expect(Math.max(...planted) - Math.min(...planted)).toBeLessThan(0.01);
    for (const t of phases) {
      const low = [t, (t + 0.5) % 1].map((phase) => Math.min(...foot(phase).map(([, z]) => z)));
      expect(Math.min(...low)).toBeGreaterThan(-0.02);
      expect(Math.min(...low)).toBeLessThan(0.015);
    }
  });
});

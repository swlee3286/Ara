/**
 * 6단계 완료 기준: 10분 동안 차가 서로 겹치거나 멈춰 서지 않음.
 * 그동안 차는 신호와 제한속도를 지키고, 사람은 보행 신호에 횡단보도로만 건너는지도 함께 본다.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { poseOf } from '../src/actors/gait';
import { JOINT, TALL } from '../src/actors/person-shape';
import { BODY, WHEELBASE } from '../src/car/car';
import { Starts } from '../src/car/start';
import { intersect } from '../src/map/geom';
import { random } from '../src/map/random';
import { buildShapes } from '../src/map/shapes';
import type { MapData, Pt3, Turn } from '../src/map/types';
import { between, Cars, CROWD, overlap, Vehicle, type Driver, type Walkers } from '../src/traffic/cars';
import { Crowd } from '../src/traffic/crowd';
import type { Make } from '../src/traffic/makes';
import { People, Person } from '../src/traffic/people';
import { Net } from '../src/traffic/strips';
import { Walks } from '../src/traffic/walks';
import { clashesIn } from './among';
import { Watcher } from './street';

const map: MapData = JSON.parse(readFileSync(new URL('../map.json', import.meta.url), 'utf8'));
const shapes = buildShapes(map);
const starts = new Starts(map);
const net = new Net(map, shapes.signals);

/** 횡단보도에 아무도 없다. */
const NOBODY: Walkers = { crossing: () => false, inFront: () => false };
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

/** 이 차만 남기고 치운다. 앞에서 먼저 길이 막히거나 바로 뒤에 붙은 차가 있으면 이 차가 어떻게 하는지 볼 수 없다. */
function leave({ cars }: Crowd, car: Vehicle): void {
  cars.list.splice(0, Infinity, car);
  cars.most = 1;
}

describe('교차로 안에 서 있는 내 차 옆을 지날 때', () => {
  /** 곧 교차로를 곧게 지나갈 차 하나를 골라, 그 차가 갈 길 옆에 gap만큼만 틈을 두고 내 차를 세운다. 그 차가 빠져나가기까지 걸린 시간(초)을 잰다. */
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
          const bearing = (s: number) => {
            car.place(s - 0.5, p);
            car.place(s + 0.5, q);
            return Math.atan2(q[1] - p[1], q[0] - p[0]);
          };
          // 굽은 길에서는 옆에 세운 내 차와의 틈이 앞뒤로 고르지 않다.
          if (Math.cos(bearing(turn.from + 1) - bearing(turn.from + turn.turn!.strip.length - 1)) < Math.cos(0.05)) continue;
          const way = bearing(turn.from + turn.turn!.strip.length / 2);
          const off = BODY.side + car.size.side + gap;
          driver.box = { x: (p[0] + q[0]) / 2 + Math.sin(way) * off, y: (p[1] + q[1]) / 2 - Math.cos(way) * off, z: p[2], heading: way, ...BODY };
          if (crowd.cars.hit(driver.box)) continue;
          leave(crowd, car);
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

const parted = (a: Turn, b: Turn): boolean => map.lanes[a.from].road !== map.lanes[b.from].road;

/** turn으로 갈 차를 차로 끝에서 back만큼 앞에 두고 v로 달리게 한다. */
function put(cars: Cars, turn: Turn, v: number, back: number, claimed: boolean, make: Make = 'sedan'): Vehicle {
  const [lane, way, to] = [net.lane(turn.from), net.turn(turn.id), net.lane(turn.to)];
  const car = new Vehicle(make, '#ffffff', cars.list.length, 0.5);
  const base = { claimed: false, alone: false };
  const [a, b] = [lane.strip.length, lane.strip.length + way.strip.length];
  car.chain.push({ ...base, strip: lane.strip, from: 0, lane, turn: null }, { ...base, strip: way.strip, from: a, lane: null, turn: way, claimed }, { ...base, strip: to.strip, from: b, lane: to, turn: null });
  car.s = Math.max(1.5, a - back - car.size.front);
  car.speed = v;
  car.settle();
  cars.list.push(car);
  return car;
}

describe('두 길이 한 차로로 모이는 곳', () => {
  /** 정지선 없이 다른 도로에서 와서 같은 차로로 들어가는 회전의 짝 */
  const pairs = net.turnsAt.flatMap((turns) => {
    const open = turns.filter((t) => net.exits[t.from].includes(t) && !net.lane(t.from).lines.length && net.lane(t.from).strip.length > 45 && net.lane(t.to).strip.length > 30);
    return open.flatMap((a) => open.filter((b) => a !== b && a.to === b.to && parted(a, b)).map((b) => [a, b] as const));
  });

  it('차례를 먼저 얻고 멀리서 출발하는 차와 그사이 다가온 차가 부딪히지 않는다', () => {
    const wrong: string[] = [];
    for (const [first, second] of pairs.filter((_, i) => i % 5 === 0)) {
      for (const [v, back] of [[7.6, 27], [9, 34]]) {
        const cars = new Cars(net, shapes.roads, shapes.walls, random(1));
        cars.most = 0;
        const [a, b] = [put(cars, first, 4, 30, true), put(cars, second, v, back, false)];
        const driver: Driver = { box: { x: a.x + 150, y: a.y, z: -50, heading: 0, ...BODY }, speed: 0, signal: null, idle: true };
        for (let time = 0; time < 14 && cars.list.length === 2; time += 0.05) {
          cars.advance(0.05, time, driver, NOBODY);
          if (!overlap(a.box, b.box)) continue;
          wrong.push(`${first.id}번 회전과 ${second.id}번 회전, ${v}m/s`);
          break;
        }
      }
    }
    expect(wrong).toEqual([]);
  });
});

describe('신호 없는 교차로', () => {
  /** 작은 길에서 들어서는 내 회전과, 그 앞을 가로지르는 큰길의 직진 */
  const scenes = net.turnsAt.flatMap((turns) => {
    if (turns.some((t) => net.lane(t.from).lines.some((l) => l.ask))) return [];
    const mine = turns.filter((t) => (t.kind === 'left' || t.kind === 'straight') && net.lane(t.from).strip.length > 20 && net.lane(t.from).lines.some((l) => l.rule === 'stop'));
    const theirs = turns.filter((t) => t.kind === 'straight' && net.exits[t.from].includes(t) && net.lane(t.from).strip.length > 60 && !net.lane(t.from).lines.length);
    return mine.flatMap((a) => theirs.filter((b) => parted(a, b) && net.clash(b, a)).map((b) => [a, b] as const));
  });

  it.each([[0.9, 21], [0.9, 15], [0.5, 24]])('정지선에 서지 않고 %fm/s로 굴러와 들어서는 내 차 앞을 %fm 밖의 차가 가로지르지 않는다', (rolling, back) => {
    const wrong: string[] = [];
    for (const [mine, theirs] of scenes) {
      const cars = new Cars(net, shapes.roads, shapes.walls, random(1));
      cars.most = 0;
      const other = put(cars, theirs, 8, back, false);
      const from = net.lane(mine.from);
      const strips = [from.strip, net.turn(mine.id).strip, net.lane(mine.to).strip];
      const at = (s: number): Pt3 => {
        const p: Pt3 = [0, 0, 0];
        for (const strip of strips) {
          if (s < strip.length || strip === strips[2]) strip.spot(Math.min(s, strip.length), p);
          if (s < strip.length) break;
          s -= strip.length;
        }
        return p;
      };
      let [s, v] = [from.lines.find((l) => l.rule === 'stop')!.s - BODY.front - 1.5, rolling];
      for (let time = 0; time < 6; time += 0.05) {
        if (time > 0.4) v = Math.min(5.5, v + 0.13);
        s += v * 0.05;
        const [[x, y, z], [ax, ay]] = [at(s), at(s + WHEELBASE)];
        const box = { x, y, z, heading: Math.atan2(ay - y, ax - x), ...BODY };
        cars.advance(0.05, time, { box, speed: v, signal: mine.kind === 'left' ? 'left' : null, idle: false }, NOBODY);
        if (!overlap(other.box, box)) continue;
        wrong.push(`내 ${mine.id}번 회전과 ${theirs.id}번 회전, ${time.toFixed(1)}초`);
        break;
      }
    }
    expect(scenes.length).toBeGreaterThan(30);
    expect(wrong).toEqual([]);
  });
});

describe('교차로 둘이 바짝 붙어 있는 곳', () => {
  /** 앞 교차로를 막 나온 차가 짧은 차로를 지나, 옆 차로와 하나로 모이는 다음 교차로로 들어가는 곳. 나란한 두 차로의 회전 짝이다. */
  const pairs = net.turnsAt.flatMap((turns) =>
    turns.flatMap((a) => turns.filter((b) => a.from < b.from && a.to === b.to && map.lanes[a.from].road === map.lanes[b.from].road && net.lane(a.from).strip.length < BODY.front + BODY.back + 2).map((b) => [a, b] as const)),
  );

  /** 앞 교차로에 들어서기 전부터 turn까지 지나는 차. 앞 범퍼는 앞 교차로가 시작하는 곳에서 at만큼 간 자리이다. */
  function through(turn: Turn, at: number, front: number): Vehicle | null {
    const before = net.turnsAt.flat().find(({ to, kind }) => to === turn.from && kind === 'straight');
    if (!before) return null;
    const car = new Vehicle('sedan', '#ffffff', 1, 0.5);
    let from = 0;
    for (const [lane, way] of [[net.lane(before.from), null], [null, net.turn(before.id)], [net.lane(turn.from), null], [null, net.turn(turn.id)], [net.lane(turn.to), null]] as const) {
      const { strip } = lane ?? way!;
      car.chain.push({ strip, from, lane, turn: way, claimed: way !== null, alone: false });
      from += strip.length;
    }
    car.s = car.chain[1].from + at - front;
    car.settle();
    return car;
  }

  it('천천히 지나가는 내 차 옆으로 나란히 오던 다른 차가 파고들지 않고 뒤로 물러선다', () => {
    expect(pairs.length).toBeGreaterThan(0);
    const pace = 2;
    for (const [mine, theirs] of [...pairs, ...pairs.map(([a, b]) => [b, a] as const)]) {
      const me = through(mine, -5, BODY.front);
      const other = through(theirs, -5, 3.6);
      if (!me || !other) continue;
      const cars = new Cars(net, shapes.roads, shapes.walls, random(1));
      cars.most = 0;
      cars.list.push(other);
      other.speed = pace;
      let near = Infinity;
      for (let time = 0; time < 25; time += 0.05) {
        me.s += pace * 0.05;
        me.settle();
        const { x, y, z, heading } = me;
        const box = { x, y, z, heading, ...BODY };
        cars.advance(0.05, time, { box, speed: pace, signal: null, idle: false }, NOBODY);
        near = Math.min(near, between(other.box, box));
      }
      expect(near, `${mine.id}번 회전으로 가는 내 차와 ${theirs.id}번 회전으로 가는 차 사이의 틈`).toBeGreaterThan(0.8);
      expect(other.head).toBeLessThan(me.s);
    }
  });
});

it('지도 밖으로 나가는 다른 차들의 길은 서로 엇갈리지 않는다', () => {
  const ways = map.lanes
    .filter(({ id }) => net.open[id] && net.lane(id).end.kind === 'edge')
    .map(({ id, road }) => {
      const strip = net.outside(net.lane(id));
      return { road, line: [strip.spot(0, [0, 0, 0]), strip.spot(strip.length, [0, 0, 0])] as const };
    });
  expect(ways.length).toBeGreaterThan(50);
  const crossed = ways.flatMap((a, i) => ways.slice(i + 1).filter((b) => a.road !== b.road && intersect(...a.line, ...b.line)).map((b) => [a.road, b.road]));
  expect(crossed).toEqual([]);
});

describe('횡단보도를 밟고 선 다른 차', () => {
  /** 횡단보도를 지난 뒤로 한참 더 이어지는 차로 */
  const lanes = map.lanes.map(({ id }) => net.lane(id)).filter(({ lines, zebras: [zebra], strip }) => zebra?.from > 4 && zebra.to < strip.length - 30 && lines.every((l) => l.s < zebra.from || l.s > zebra.to + 20));

  /** 앞 범퍼가 횡단보도의 at에 있고 v로 굴러가는 차가 6초 동안 나아간 거리. 처음 3초 동안은 사람이 있다. */
  function roll(at: (zebra: { from: number; to: number }) => number, v: number, walkers: (busy: () => boolean) => Partial<Walkers>): [busy: number, free: number][] {
    return lanes.slice(0, 12).map((lane) => {
      const cars = new Cars(net, shapes.roads, shapes.walls, random(1));
      cars.most = 0;
      const car = new Vehicle('sedan', '#ffffff', 1, 0.5);
      car.chain.push({ strip: lane.strip, from: 0, lane, turn: null, claimed: false, alone: false });
      car.s = at(lane.zebras[0]) - car.size.front;
      car.speed = v;
      car.settle();
      cars.list.push(car);
      const driver: Driver = { box: { x: car.x + 150, y: car.y, z: -50, heading: 0, ...BODY }, speed: 0, signal: null, idle: true };
      const from = car.s;
      let [time, busy] = [0, 0];
      for (; time < 6; time += 0.05) {
        cars.advance(0.05, time, driver, { ...NOBODY, ...walkers(() => time < 3) });
        if (time < 3) busy = car.s - from;
      }
      return [busy, car.s - from];
    });
  }

  it('조금 밟고 섰으면 건너는 사람을 마저 보내고 간다', () => {
    const moved = roll(({ from }) => from + 0.3, 1.5, (busy) => ({ crossing: busy }));
    expect(moved.length).toBeGreaterThan(5);
    expect(Math.max(...moved.map(([busy]) => busy))).toBeLessThan(0.4);
    expect(Math.min(...moved.map(([, free]) => free))).toBeGreaterThan(3);
  });

  it('많이 들어가 섰으면 지나가되, 바로 앞에 사람이 있는 동안은 기다린다', () => {
    const past = roll(({ from }) => from + 3.2, 0, (busy) => ({ crossing: busy }));
    expect(Math.min(...past.map(([busy]) => busy))).toBeGreaterThan(3);
    // 앞 범퍼가 횡단보도를 막 벗어났어도, 사람들은 그 앞으로 돌아 건넌다.
    for (const at of [({ from }: { from: number }) => from + 3.2, ({ to }: { to: number }) => to + 0.2, ({ to }: { to: number }) => to + 2.4]) {
      const held = roll(at, 0, (busy) => ({ crossing: busy, inFront: busy }));
      expect(Math.max(...held.map(([busy]) => busy))).toBeLessThan(0.1);
      expect(Math.min(...held.map(([, free]) => free))).toBeGreaterThan(3);
    }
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
        if (car.make === 'bus' || Math.hypot(car.x - x, car.y - y) < 40 || turning !== (on.turn?.turn.kind === 'left') || (!turning && (on.from > car.tail - 12 || on.from + on.strip.length < car.head + 50 || car.speed < 3))) continue;
        const box = spot(car);
        if (!box || crowd.cars.list.some((other) => other !== car && overlap(other.box, box, 4))) continue;
        driver.box = box;
        leave(crowd, car);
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

describe('세워 둔 내 차를 비켜 가는 버스', () => {
  /** 양옆에 같은 쪽 차로가 있고 끝에서 신호를 기다리는 가운데 차로와, 빨간불이 오래 남은 때 */
  const scenes = map.lanes.flatMap(({ id, road, dir, index }) => {
    const side = (d: number) => map.lanes.find((l) => l.road === road && l.dir === dir && l.index === index + d && net.open[l.id])?.id;
    const [left, right] = [side(-1), side(1)];
    const [line, last] = [net.lane(id).lines.at(-1), right !== undefined && net.lane(right).lines.at(-1)];
    if (left === undefined || right === undefined || !last || !line?.ask || !last.ask || !net.forBus.open[id] || !net.forBus.open[left] || line.s < 60) return [];
    const red = (time: number) => [0, 8, 16, 24, 32].every((t) => (['straight', 'left', 'right'] as const).every((kind) => line.ask!(kind, time + t) !== 'go' && last.ask!(kind, time + t) !== 'go'));
    const time = Array.from({ length: 90 }, (_, t) => t * 2).find(red);
    return time === undefined ? [] : [{ id, right, line: line.s, last: last.s, time }];
  });

  /** lane의 정지선 back미터 앞에 앞 범퍼를 두고 서 있는 차 */
  function stand(cars: Cars, make: Make, lane: number, back: number): Vehicle {
    const way = net.exits[lane].find((t) => t.kind === 'straight') ?? net.exits[lane][0];
    const car = put(cars, way, 0, 0, false, make);
    car.s = net.lane(lane).lines.at(-1)!.s - back - car.size.front;
    car.settle();
    return car;
  }

  // 옆 차로에 늘어선 차의 종류와 간격, 내 차와 버스 사이의 거리(m)
  it.each([['truck', 7, 6.5], ['truck', 7, 7.5], ['bus', 13, 6.5], ['bus', 13, 8.5]] as const)('꺾어 나갈 때 밀려 나오는 꼬리가 옆 차로에 선 %s에 닿지 않고, 줄이 빠지면 지나간다 (%dm마다, 내 뒤 %fm)', (make, every, gap) => {
    expect(scenes.length).toBeGreaterThan(5);
    const wrong: string[] = [];
    for (const { id, right, line, time: start } of scenes) {
      const cars = new Cars(net, shapes.roads, shapes.walls, random(1));
      cars.most = 0;
      const [x, y, z] = net.lane(id).strip.spot(line - 1 - BODY.front, [0, 0, 0]);
      const [ax, ay] = net.lane(id).strip.spot(line - 1 - BODY.front + WHEELBASE, [0, 0, 0]);
      const driver: Driver = { box: { x, y, z, heading: Math.atan2(ay - y, ax - x), ...BODY }, speed: 0, signal: null, idle: true };
      for (let back = 1; back < 34; back += every) stand(cars, make, right, back);
      const bus = stand(cars, 'bus', id, 1 + BODY.front + BODY.back + gap);
      let past = false;
      for (let time = 0; time < STUCK && !past; time += 0.05) {
        cars.advance(0.05, start + time, driver, NOBODY);
        const other = cars.list.find((car) => car !== bus && overlap(car.box, bus.box));
        if (other || cars.hit(driver.box)) wrong.push(`${id}번 차로 ${time.toFixed(0)}초, ${other?.make ?? '내 차'}`);
        if (other || cars.hit(driver.box)) break;
        past = !cars.list.includes(bus) || (bus.x - x) * Math.cos(bus.heading) + (bus.y - y) * Math.sin(bus.heading) > BODY.front + bus.size.back;
      }
      if (!past && !wrong.at(-1)?.startsWith(`${id}번`)) wrong.push(`${id}번 차로에서 지나가지 못함`);
    }
    expect(wrong).toEqual([]);
  });
});

describe('횡단보도를 조금 밟고 선 차 앞을 지나는 사람', () => {
  it.each([0.4, 1.1, 2])('앞 범퍼가 %fm 들어와 있어도 닿지 않게 비켜 건넌다', (over) => {
    const walks = new Walks(shapes.roads, shapes.signals, shapes.walls, shapes.terrain);
    const some = walks.crossings.filter((c, i) => i % 7 === 0 && c.length > 9 && c.width > 3.5 && walks.usable(c)).slice(0, 14);
    expect(some.length).toBeGreaterThan(8);
    for (const crossing of some) {
      for (const gate of crossing.gates) {
        const people = new People(walks, shapes.walls, random(3));
        people.most = 0;
        const { line, length, width } = crossing;
        const [a, b] = gate.end === 0 ? [line[0], line[line.length - 1]] : [line[line.length - 1], line[0]];
        const way = Math.atan2(b[1] - a[1], b[0] - a[0]);
        const [cos, sin] = [Math.cos(way), Math.sin(way)];
        // 건너는 쪽의 오른쪽에서 와서 횡단보도 가장자리를 밟고 선 차
        const off = width / 2 - over + BODY.front;
        const box = { x: a[0] + cos * length * 0.4 + sin * off, y: a[1] + sin * length * 0.4 - cos * off, z: 0, heading: way + Math.PI / 2, ...BODY };
        const done = new Set<Person>();
        let [touched, sent] = [0, 0];
        for (let time = 0; time < 45; time += 0.05) {
          if (time > sent * 0.9 && sent < 12) {
            const e = ((sent * 0.37) % 1) * (width - 1) - (width - 1) / 2;
            const aim = 0.25 + ((sent * 0.61) % 1) * (width / 2 - 0.65);
            people.list.push(Object.assign(new Person('adult', 1.1 + (sent % 4) * 0.12, 1.7, sent), { mode: 'cross', gate, side: gate.side, t: 0, e, aim, x: a[0] + sin * e, y: a[1] - cos * e, heading: way }));
            sent++;
          }
          people.advance(0.05, 0, { box, speed: 0, signal: null, idle: false }, []);
          if (people.hit(box)) touched++;
          for (const person of people.list) if (person.mode !== 'cross') done.add(person);
        }
        expect(touched).toBe(0);
        expect(done.size).toBe(sent);
      }
    }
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

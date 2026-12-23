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
import type { MapData } from '../src/map/types';
import { CROWD, type Driver } from '../src/traffic/cars';
import { Crowd } from '../src/traffic/crowd';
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

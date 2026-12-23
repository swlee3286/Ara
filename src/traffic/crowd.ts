/** 동네를 오가는 다른 차와 사람을 한 묶음으로 움직인다. */
import type { Bay } from '../map/lot';
import type { Shapes } from '../map/shapes';
import type { Box } from '../map/walls';
import { Cars, touching, type Driver, type Vehicle } from './cars';
import { fillLot } from './parked';
import { People } from './people';
import { Net } from './strips';
import { Walks } from './walks';

/** 한 번에 이보다 길게 움직이지 않는다(초). */
const STEP = 0.05;

export class Crowd {
  readonly cars: Cars;
  readonly people: People;
  /** 마트 주차장에 세워 둔 차 */
  parked: readonly Vehicle[] = fillLot(1);

  constructor({ roads, signals, walls, terrain }: Pick<Shapes, 'roads' | 'signals' | 'walls' | 'terrain'>, random: () => number = Math.random) {
    this.cars = new Cars(new Net(roads.map, signals), roads, walls, random);
    this.people = new People(new Walks(roads, signals, walls, terrain), walls, random);
  }

  /** 운전자가 새 자리로 옮겨 가면 그 둘레를 채운다. time은 신호 시계(초) */
  reset(driver: Driver, time: number): void {
    this.cars.reset(driver);
    this.people.reset(driver, time);
  }

  /** time부터 dt초 동안 움직인다. */
  advance(dt: number, time: number, driver: Driver): void {
    const steps = Math.max(1, Math.ceil(dt / STEP - 1e-6));
    for (let i = 0; i < steps; i++) {
      const now = time + (dt * i) / steps;
      this.cars.advance(dt / steps, now, driver, this.people);
      this.people.advance(dt / steps, now, driver, this.cars.list);
    }
  }

  /** 주차장에 세워 둔 차를 바꾼다. 연습할 칸은 비워 둔다. */
  fill(seed: number, target: Bay | null = null): void {
    this.parked = fillLot(seed, target);
  }

  /** 달리는 차와 세워 둔 차 */
  get vehicles(): readonly Vehicle[] {
    return [...this.cars.list, ...this.parked];
  }

  /** 네모난 차에 닿는 것 */
  hit(box: Box): 'car' | 'person' | null {
    return this.cars.hit(box) || touching(this.parked, box) ? 'car' : this.people.hit(box) ? 'person' : null;
  }
}

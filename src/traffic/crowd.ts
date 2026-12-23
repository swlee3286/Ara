/** 동네를 오가는 다른 차와 사람을 한 묶음으로 움직인다. */
import type { Shapes } from '../map/shapes';
import type { Box } from '../map/walls';
import { Cars, type Driver } from './cars';
import { People } from './people';
import { Net } from './strips';
import { Walks } from './walks';

/** 한 번에 이보다 길게 움직이지 않는다(초). */
const STEP = 0.05;

export class Crowd {
  readonly cars: Cars;
  readonly people: People;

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

  /** 네모난 차에 닿는 것 */
  hit(box: Box): 'car' | 'person' | null {
    return this.cars.hit(box) ? 'car' : this.people.hit(box) ? 'person' : null;
  }
}

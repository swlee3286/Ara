/** 선생님이 시키는 대로만 키를 누르는 운전자. 시범을 보일 때와 자동 시험에서 쓴다. */
import type { Car, Pedals } from '../car/car';
import { nameOf, type Task } from './coach';

export class Pupil {
  private clock = 0;
  private last = '';
  /** 들었지만 아직 하지 않은 말 */
  private readonly heard: { at: number; task: Task }[] = [];
  private doing: Task | null = null;

  /** delay는 말을 듣고 움직이기까지 걸리는 시간(초) */
  constructor(public delay = 0.25) {}

  /** 지금 누르고 있을 키. 들은 차례대로 하고, 기어와 시동은 바로 바꾼다. */
  follow(task: Task, car: Car, dt: number): Pedals {
    this.clock += dt;
    const name = nameOf(task);
    if (name !== this.last) this.heard.push({ at: this.clock, task });
    this.last = name;
    while (this.heard.length && this.heard[0].at <= this.clock - this.delay) this.doing = this.heard.shift()!.task;
    return this.hands(car);
  }

  private hands(car: Car): Pedals {
    const { doing } = this;
    const keys = (brake: boolean, wheel = 0): Pedals => ({ gas: false, brake, left: wheel > 0, right: wheel < 0 });
    if (!doing) return keys(true);
    const { act, gear, wheel } = doing;
    const standing = car.speed === 0;
    switch (act) {
      case 'start':
        if (!car.engine) car.toggleEngine();
        return keys(true);
      case 'gear':
        car.shift(gear > 0 ? 'D' : 'R');
        return keys(true);
      case 'free':
        car.parking = false;
        return keys(true);
      case 'stop':
      case 'turn':
        return keys(true, wheel);
      case 'release':
        return keys(standing, 0);
      case 'go':
      case 'keep':
      case 'touch':
        return keys(false, wheel);
      case 'lock':
        car.parking = true;
        return keys(true);
      case 'park':
        car.shift('P');
        return keys(true);
      case 'off':
        if (car.engine) car.toggleEngine();
        return keys(true);
      default:
        return keys(true);
    }
  }
}

/** 선생님이 시키는 대로만 키를 누르는 운전자. 시범을 보일 때와 자동 시험에서 쓴다. */
import type { Car, Pedals } from '../car/car';
import type { Task } from './coach';

export class Pupil {
  private seen = '';
  private waited = 0;
  private doing: Task | null = null;

  /** delay는 말을 듣고 움직이기까지 걸리는 시간(초) */
  constructor(private readonly delay = 0.25) {}

  /** 지금 누르고 있을 키. 기어와 시동은 바로 바꾼다. */
  follow(task: Task, car: Car, dt: number): Pedals {
    const name = `${task.act} ${task.gear} ${task.wheel}`;
    if (name !== this.seen) Object.assign(this, { seen: name, waited: 0 });
    this.waited += dt;
    if (this.waited >= this.delay) this.doing = task;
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

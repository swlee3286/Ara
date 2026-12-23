/** 도착해서 차를 세운 뒤: 주차 브레이크, 기어 P, 시동 끄기 */
import type { Car } from '../car/car';
import type { Mark, Moment, Rule } from './moment';

/** 시동을 끄고 이만큼(초) 지나면 시험을 마친다. 아무것도 하지 않으면 이만큼 기다렸다가 마친다. */
const REST = { off: 1.5, idle: 20 };

export class Finish implements Rule {
  /** 시험을 마쳤는지 */
  done = false;
  /** 멈춘 뒤 마지막으로 무엇인가 바꾸고 지난 시간(초) */
  rest = 0;
  private last = '';

  watch({ plan, v, car, dt }: Moment, mark: Mark): void {
    if (this.done) return;
    if (!plan.arrived || v !== 0) {
      this.rest = 0;
      return;
    }
    const state = this.stateOf(car);
    this.rest = state === this.last ? this.rest + dt : 0;
    this.last = state;
    if (this.rest < (car.engine ? REST.idle : REST.off)) return;
    this.done = true;
    if (!car.parking) mark('endBrake', '도착해서 차를 세운 뒤 주차 브레이크(Space)를 걸지 않았어요.');
    if (car.gear !== 'P') mark('endGear', '도착해서 차를 세운 뒤 기어를 P(1)에 두지 않았어요.');
    if (car.engine) mark('endEngine', '도착해서 차를 세운 뒤 시동(Enter)을 끄지 않았어요.');
  }

  private stateOf({ parking, gear, engine, signal, belt }: Car): string {
    return [parking, gear, engine, signal, belt].join();
  }
}

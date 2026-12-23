/** 출발하기 전과 출발하는 순간: 좌우 살피기, 방향지시등, 안전벨트, 주차 브레이크 */
import type { Side } from '../car/car';
import type { Mark, Moment, Rule } from './moment';

/** 이만큼(m) 움직이면 출발한 것으로 본다. */
const MOVED = 0.3;
/** 주차 브레이크를 건 채 이만큼(m) 가면 감점한다. */
const DRAG = 0.5;
/** 달리는 동안 안전벨트를 이만큼(초) 풀고 있으면 실격이다. */
const LOOSE = 2;

export class Start implements Rule {
  /** 출발하기 전에 본 쪽 */
  readonly seen = new Set<Side>();
  private loose = 0;
  /** 주차 브레이크를 건 채 멈춰 있다가 그대로 움직인 거리(m) */
  private drag = 0;
  private held = false;

  /** gone은 이미 출발했는지 */
  constructor(private gone = false) {}

  watch(now: Moment, mark: Mark): void {
    const { car, looks, v, dt } = now;
    if (!this.gone) {
      for (const side of looks) this.seen.add(side);
      if (Math.abs(now.run) > MOVED) this.go(now, mark);
    }

    if (car.belt || Math.abs(v) < 0.3) this.loose = car.belt ? 0 : this.loose;
    else if ((this.loose += dt) >= LOOSE && this.loose - dt < LOOSE) mark('belt', '안전벨트를 풀고 달렸어요. B를 눌러 매세요.');

    if (v === 0) this.held = car.parking;
    if (!car.parking) this.held = false;
    const before = this.drag;
    this.drag = this.held ? before + Math.abs(v) * dt : 0;
    if (before < DRAG && this.drag >= DRAG) mark('parking', '주차 브레이크를 풀지 않고 출발했어요. Space를 눌러 푸세요.');
  }

  private go({ car }: Moment, mark: Mark): void {
    this.gone = true;
    const left = this.seen.has('left');
    if (!left || !this.seen.has('right')) {
      mark('unready', `출발하기 전에 ${this.seen.size ? `${left ? '오른쪽(E)' : '왼쪽(Q)'}을` : '왼쪽(Q)과 오른쪽(E)을'} 보지 않았어요.`);
    }
    if (car.signal !== 'left') mark('mute', '길가에서 출발할 때 왼쪽 방향지시등(Z)을 켜지 않았어요.');
    if (!car.belt) {
      this.loose = Infinity;
      mark('belt', '안전벨트(B)를 매지 않고 출발했어요.');
    }
  }
}

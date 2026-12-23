/** 둘레와의 거리: 사고, 앞차에 바짝 붙기, 뒤로 밀리기, 옆 차나 장애물에 붙기, 횡단보도를 건너는 사람 */
import { BODY, type Obstacle } from '../car/car';
import { crossingEnds } from '../map/marks';
import type { Pt3 } from '../map/types';
import type { Box } from '../map/walls';
import { between } from '../traffic/cars';
import type { Mark, Moment, Rule } from './moment';
import type { Ways } from './ways';

/** 부딪힌 뒤 이만큼(초)은 한 번으로 센다. */
const SAME = 3;
/** 앞차와의 거리를 이만큼(초)에 지나갈 만큼 바짝 붙어 이만큼(초) 달리면 위험하다. 이보다(m/s) 빠를 때만 본다. */
const TAIL = { gap: 0.35, seconds: 2, speed: 5.5 };
/** 전진하려다 뒤로 이만큼(m) 밀리면 실격이다. */
const BACK = 1;
/**
 * 옆으로 gap(m) 안에 seconds초 붙어 있으면 감점한다. 차로 가운데에서 그쪽으로 off(m)보다 덜 치우쳤으면 길이 좁은 탓이라 봐준다.
 * 교차로를 나와 settle(m) 가는 동안은 자세를 바로잡는 중이고, 줄지어 선 차 옆은 calm초 떨어져 있어야 새로 센다.
 */
const SIDE = { gap: 1, seconds: 0.5, off: 0.6, speed: 1.5, settle: 25, calm: 3 };
/**
 * 건너는 사람: 내 앞을 지나간 뒤 past(m)까지, 다가오는 near(m) 안에 있으면 멈춰야 한다.
 * 그렇게 된 것을 보고도 멈출 수 없을 만큼 가까웠으면 봐준다: 알아채는 시간(초), 멈추는 세기(m/s²), 봐주는 거리(m)
 */
const WALK = { past: 1.7, near: 5, react: 1, brake: 4.5, spare: 0.5, speed: 0.6 };

const HIT: Record<Exclude<Obstacle, 'edge' | 'curb'>, string> = {
  car: '다른 차와 부딪혔어요.',
  person: '사람과 부딪혔어요.',
  wall: '시설물이나 건물에 부딪혔어요.',
  hill: '길을 벗어나 산비탈에 부딪혔어요.',
};

/** 횡단보도의 자리 */
interface Zebra {
  id: number;
  a: Pt3;
  /** a에서 건너가는 방향과 길이 */
  dir: [number, number];
  length: number;
  half: number;
}

export class Space implements Rule {
  private readonly zebras: Zebra[];
  private hit = -Infinity;
  private tail = 0;
  private slid = 0;
  /** 옆에 붙어 있던 시간과 떨어져 있던 시간(초) */
  private side = 0;
  private clear = 0;
  /** 지금 지나고 있는, 이미 판정한 횡단보도 */
  private crossed = -1;
  /** 앞 범퍼가 올라선 채로 멈춘 적이 있는, 지금 지나고 있는 횡단보도 */
  private caught = -1;

  constructor({ map }: Ways) {
    this.zebras = map.crosswalks.map((c, id) => {
      const [a, b] = crossingEnds(map, c);
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      const length = Math.hypot(dx, dy);
      return { id, a, dir: [dx / length, dy / length], length, half: c.width / 2 };
    });
  }

  watch(now: Moment, mark: Mark): void {
    this.crash(now, mark);
    this.follow(now, mark);
    this.slide(now, mark);
    this.beside(now, mark);
    this.walkers(now, mark);
  }

  private crash({ bump, seconds }: Moment, mark: Mark): void {
    if (!bump || bump.what === 'edge' || bump.what === 'curb') return;
    const again = seconds - this.hit < SAME;
    this.hit = seconds;
    if (!again) mark('crash', HIT[bump.what]);
  }

  /** 앞차에 바짝 붙어 달린다. */
  private follow({ ahead, v, dt }: Moment, mark: Mark): void {
    const close = ahead?.what === 'car' && v > TAIL.speed && ahead.speed > 1 && ahead.gap < v * TAIL.gap;
    const before = this.tail;
    this.tail = close ? before + dt : 0;
    if (before < TAIL.seconds && this.tail >= TAIL.seconds) mark('crash', `시속 ${Math.round(v * 3.6)}km로 달리면서 앞차에 ${Math.max(0, ahead!.gap).toFixed(1)}m까지 붙었어요. 사고가 날 뻔했어요.`);
  }

  /** 앞으로 가려는데 비탈에서 뒤로 밀린다. */
  private slide({ car, v, dt }: Moment, mark: Mark): void {
    const before = this.slid;
    this.slid = v < 0 && (car.gear === 'D' || car.gear === 'N') ? before - v * dt : v > 0 || car.parking ? 0 : before;
    if (before < BACK && this.slid >= BACK) mark('crash', '비탈길에서 차가 뒤로 1m 넘게 밀렸어요.');
  }

  /** 옆의 차, 사람, 장애물에 붙어 지나간다. */
  private beside(now: Moment, mark: Mark): void {
    const { dt, since } = now;
    const what = since < SIDE.settle ? null : this.touching(now);
    if (!what) {
      this.clear += dt;
      if (this.side < SIDE.seconds || this.clear > SIDE.calm) this.side = 0;
      return;
    }
    this.clear = 0;
    const before = this.side;
    this.side += dt;
    if (before < SIDE.seconds && this.side >= SIDE.seconds) mark('gap', `${what}에 1m보다 가까이 붙어 지나갔어요.`);
  }

  /** 1m 안에 있는 옆의 것. 없으면 null */
  private touching({ v, way, u, car, around }: Moment): string | null {
    if (!way || !way.lanes.length || v < SIDE.speed) return null;
    // 차로 가운데로 달리는데 옆 차가 붙어 오는 것은 내 잘못이 아니다.
    const middle = way.road.shared ? way.laneWidth / 2 : way.middleOf(way.laneAt(u));
    const off = u - middle;
    if (Math.abs(off) < SIDE.off) return null;
    const right = off > 0;
    // 그쪽 옆으로 1m 폭의 띠를 두고 닿는 것이 있는지 본다.
    const shift = (right ? 1 : -1) * (BODY.side + SIDE.gap / 2);
    const strip: Box = { ...car.box, x: car.x + Math.sin(car.heading) * shift, y: car.y - Math.cos(car.heading) * shift, side: SIDE.gap / 2, front: BODY.front - 0.3, back: BODY.back - 0.3 };
    const cars = around.cars.some((c) => Math.abs(c.x - car.x) < 14 && Math.abs(c.y - car.y) < 14 && Math.abs(c.z - car.z) < 2.5 && between(c.box, strip) < 0);
    return cars || around.wall(strip) ? `${right ? '오른쪽' : '왼쪽'} ${cars ? '차' : '장애물'}` : null;
  }

  /** 사람이 건너고 있는 횡단보도에 들어선다. */
  private walkers(now: Moment, mark: Mark): void {
    const { front, v, run, around, car } = now;
    const zebra = this.zebras.find(({ a, dir, length, half }) => {
      const [x, y] = [front.x - a[0], front.y - a[1]];
      if (Math.abs(x) > 60 || Math.abs(y) > 60 || Math.abs(car.z - a[2]) > 2) return false;
      const t = x * dir[0] + y * dir[1];
      return t > -0.5 && t < length + 0.5 && Math.abs(x * dir[1] - y * dir[0]) < half;
    });
    if (!zebra) {
      this.crossed = this.caught = -1;
      return;
    }
    if (v === 0) this.caught = zebra.id;
    if (this.crossed === zebra.id || v < WALK.speed) return;
    const near = around.passing(zebra.id, front.x, front.y, WALK.near).filter(({ gap }) => gap >= -WALK.past && gap <= WALK.near);
    // 횡단보도 위에서 멈췄으면, 사람들이 서서 기다려 줄 때 빠져나가면 된다.
    if (this.caught === zebra.id && near.every(({ still }) => still)) {
      this.crossed = zebra.id;
      return;
    }
    const met = near.some(({ since }) => {
      const then = now.ago(since);
      return run - then.run > WALK.react * then.v + then.v ** 2 / (2 * WALK.brake) + WALK.spare;
    });
    if (!met) return;
    this.crossed = zebra.id;
    mark('walker', '사람이 건너고 있는 횡단보도를 멈추지 않고 지나갔어요.');
  }
}

/**
 * 차의 상태와 움직임.
 *
 * 화면도 키보드도 모른다. 무엇을 누르고 있는지만 받아 아주 짧은 시간씩 움직인다.
 * 기준점은 뒷바퀴 축 가운데이고 길이는 m, 시간은 초, 각도는 라디안이다.
 */
import type { Box } from '../map/walls';

export type Gear = 'P' | 'R' | 'N' | 'D';
export type Side = 'left' | 'right';

/** 지금 누르고 있는 것 */
export interface Pedals {
  gas: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
}

/** wall: 건물, 난간, 나무 같은 것, hill: 산비탈, edge: 지도 끝, car: 다른 차, person: 걷는 사람, curb: 바퀴만 걸리는 고임목과 낮은 턱 */
export type Obstacle = 'wall' | 'hill' | 'edge' | 'car' | 'person' | 'curb';

/** 차가 달리는 땅 */
export interface Ground {
  /** 지금 높이가 z인 바퀴가 (x, y)로 가면 닿는 바닥 높이 */
  height(x: number, y: number, z: number): number;
  /** 그 자리에 차가 있을 수 없으면 무엇 때문인지 */
  blocked(box: Box): Obstacle | null;
}

export interface Bump {
  what: Obstacle;
  /** 부딪힌 순간의 빠르기(m/s) */
  speed: number;
}

export interface Pose {
  x: number;
  y: number;
  z: number;
  heading: number;
}

/** 바로 할 수 없는 까닭. engine: 시동이 꺼짐, brake: 브레이크를 안 밟음, moving: 달리는 중, gear: P나 N이 아님 */
export type Refusal = 'engine' | 'brake' | 'moving' | 'gear';

const STEP = 1 / 120;
export const WHEELBASE = 2.7;
/** 뒷바퀴 축에서 앞 범퍼와 뒤 범퍼까지, 그리고 반쪽 폭 */
export const BODY = { front: 3.6, back: 1, side: 0.92 };
/** 가운데 선에서 바퀴 가운데까지, 바퀴의 반쪽 폭, 턱에 닿을 때 축에서 턱까지의 거리 */
export const TYRE = { track: 0.78, half: 0.1, reach: 0.24 };

/** 앞바퀴가 가장 많이 꺾이는 각도 */
const LOCK = 0.61;
/** 핸들을 끝까지 돌리고 천천히 갈 때 1m마다 도는 각도(라디안) */
export const TIGHT_TURN = Math.tan(LOCK) / WHEELBASE;
/** 핸들을 끝까지 돌렸을 때 옆으로 쏠리는 세기(m/s²). 빠를수록 핸들이 덜 꺾이게 한다. */
const GRIP = 4.2;
/** 멈춰 있을 때 가속 페달을 끝까지 밟은 힘(m/s²) */
const PULL = 4.1;
const REVERSE_PULL = 2.4;
const REVERSE_LIMIT = 5.5;
/** 브레이크를 끝까지 밟은 힘(m/s²) */
const BRAKES = 8.2;
const PARKING_BRAKE = 3;
/** 페달을 떼도 기어가 들어가 있으면 천천히 가는 힘과 그 빠르기 */
export const CREEP = { pull: 1, speed: 1.85 };
const ROLLING = 0.12;
const AIR = 0.0004;
/** 가속 페달을 뗐을 때 엔진이 붙잡는 힘 */
const ENGINE_BRAKE = 0.35;
const GRAVITY = 9.8;
/**
 * 방향지시등을 켠 쪽으로 크게 돌고 나서 핸들을 풀면 저절로 꺼진다. 차로를 바꿀 때는 조금밖에 돌지 않아 손으로 꺼야 한다.
 * bend보다 크게 꺾은 채 turn만큼 돌고, 핸들을 straight보다 덜 꺾은 채 seconds초 가면 꺼진다(라디안).
 */
const CANCEL = { bend: 0.06, turn: 0.87, straight: 0.03, seconds: 0.2 };

const clamp = (v: number, low: number, high: number): number => Math.min(high, Math.max(low, v));
const toward = (v: number, goal: number, by: number): number => (v < goal ? Math.min(goal, v + by) : Math.max(goal, v - by));

/** 그 빠르기에서 핸들을 끝까지 돌렸을 때 앞바퀴 각도 */
export const steerLimit = (speed: number): number => Math.min(LOCK, Math.atan((WHEELBASE * GRIP) / Math.max(0.1, speed * speed)));

export class Car {
  x = 0;
  y = 0;
  z = 0;
  heading = 0;
  /** 앞으로 가면 +, 뒤로 가면 -(m/s) */
  speed = 0;
  /** 방금 낸 가속도(m/s²). 앞으로 밀리면 + */
  accel = 0;
  /** 앞바퀴가 꺾인 각도. 왼쪽이 + */
  steer = 0;
  /** 페달을 밟은 깊이(0~1) */
  gas = 0;
  brake = 0;
  gear: Gear = 'P';
  engine = false;
  belt = false;
  parking = true;
  signal: Side | null = null;
  /** 앞뒤 기울기. 오르막에서 + */
  pitch = 0;
  /** 달린 거리(m) */
  distance = 0;
  /** 핸들을 돌린 정도(-1~1). 왼쪽이 + */
  wheel = 0;
  /** 페달을 모두 떼었을 때 저절로 굴러가는 빠르기(m/s). 앞으로 갈 때와 뒤로 갈 때 */
  creep: Readonly<Record<'D' | 'R', number>> = { D: CREEP.speed, R: CREEP.speed };

  private held = 0;
  private frontZ = 0;
  private rest = 0;
  /** 켜 둔 방향지시등과, 그쪽으로 크게 돈 각도, 핸들을 풀고 있던 시간 */
  private lamp: Side | null = null;
  private swung = 0;
  private eased = 0;

  constructor(private readonly ground: Ground) {}

  /** 차를 세워 둔 상태로 옮긴다. ready가 아니면 안전벨트와 시동도 처음으로 돌아간다. */
  place({ x, y, z, heading }: Pose, ready = false): void {
    Object.assign(this, { x, y, z, heading, frontZ: z });
    Object.assign(this, { speed: 0, accel: 0, steer: 0, gas: 0, brake: 0, pitch: 0, distance: 0, wheel: 0, held: 0, rest: 0 });
    Object.assign(this, { gear: 'P', parking: true, signal: null });
    if (!ready) Object.assign(this, { engine: false, belt: false });
  }

  get box(): Box {
    return { x: this.x, y: this.y, z: this.z, heading: this.heading, ...BODY };
  }

  /** 멈춰서 주차 브레이크를 걸고, 기어를 P에 두고, 시동을 껐는지 */
  get parked(): boolean {
    return this.speed === 0 && this.parking && this.gear === 'P' && !this.engine;
  }

  toggleEngine(): Refusal | null {
    if (this.engine) {
      if (Math.abs(this.speed) > 0.3) return 'moving';
      this.engine = false;
      return null;
    }
    if (this.gear !== 'P' && this.gear !== 'N') return 'gear';
    this.engine = true;
    return null;
  }

  /** 기어를 바꾼다. 화면이 느리면 방금 밟은 브레이크가 아직 차에 전해지지 않았을 수 있어, 지금 밟고 있는지(braking)를 함께 받는다. */
  shift(gear: Gear, braking = false): Refusal | null {
    if (gear === this.gear) return null;
    // 시동이 꺼져 있어도 P와 N에는 넣을 수 있다. 그래야 D에 둔 채 끈 시동을 다시 걸 수 있다.
    if (!this.engine && gear !== 'P' && gear !== 'N') return 'engine';
    if (!braking && this.brake < 0.1) return 'brake';
    const wrongWay = gear === 'P' ? Math.abs(this.speed) > 0.3 : gear === 'R' ? this.speed > 0.6 : gear === 'D' && this.speed < -0.6;
    if (wrongWay) return 'moving';
    this.gear = gear;
    return null;
  }

  toggleSignal(side: Side): void {
    this.signal = this.signal === side ? null : side;
  }

  /** turned는 방금 돈 각도 */
  private cancelSignal(turned: number): void {
    if (this.signal !== this.lamp) Object.assign(this, { lamp: this.signal, swung: 0, eased: 0 });
    if (!this.signal) return;
    const way = this.signal === 'left' ? 1 : -1;
    const bent = this.steer * way;
    if (bent > CANCEL.bend) this.swung += turned * way;
    this.eased = bent < CANCEL.straight ? this.eased + STEP : 0;
    if (this.swung > CANCEL.turn && this.eased > CANCEL.seconds) this.signal = null;
  }

  /** seconds만큼 움직인다. 부딪혔으면 가장 세게 부딪힌 것을 돌려준다. */
  advance(seconds: number, pedals: Pedals): Bump | null {
    let worst: Bump | null = null;
    this.rest += seconds;
    while (this.rest >= STEP) {
      this.rest -= STEP;
      const bump = this.step(pedals);
      if (bump && bump.speed > (worst?.speed ?? -1)) worst = bump;
    }
    return worst;
  }

  private step(pedals: Pedals): Bump | null {
    this.press(pedals);
    this.turn(pedals);
    const before = this.speed;
    this.speed = this.nextSpeed();
    this.accel = (this.speed - before) / STEP;
    if (this.speed === 0) return null;
    return this.move(this.speed * STEP);
  }

  /** 누르고 있는 시간에 따라 페달이 서서히 들어간다. */
  private press({ gas, brake }: Pedals): void {
    this.gas = gas ? Math.max(0.1, this.gas + ((1 - this.gas) * STEP) / 0.9) : Math.max(0, this.gas - STEP / 0.22);
    // 브레이크는 절반까지 빠르게, 그다음은 천천히 깊어진다. 보통 빠르기에서는 계속 눌러도 급브레이크가 되지 않는다.
    const rate = this.brake < 0.48 ? 1.1 : this.brake < 0.64 ? 0.05 : 0.35;
    this.brake = brake ? Math.min(1, Math.max(0.1, this.brake) + rate * STEP) : Math.max(0, this.brake - STEP / 0.18);
  }

  private turn({ left, right }: Pedals): void {
    const goal = left === right ? 0 : left ? 1 : -1;
    const limit = steerLimit(this.speed);
    if (goal === 0) {
      this.held = 0;
      this.wheel = toward(this.wheel, 0, STEP / 0.5);
    } else {
      // 톡 치면 조금만, 길게 누르면 빠르게 돌아간다.
      this.held += STEP;
      const pace = 0.3 + 0.7 * Math.min(1, this.held / 0.35);
      const back = this.wheel * goal < 0 ? 2.2 : 1;
      const full = limit > 0.3 ? 1.05 : 0.8;
      this.wheel = clamp(this.wheel + (goal * pace * back * STEP) / full, -1, 1);
    }
    this.steer = this.wheel * limit;
  }

  private nextSpeed(): number {
    const v = this.speed;
    const { gear, engine } = this;
    const way = gear === 'D' ? 1 : gear === 'R' ? -1 : 0;
    // 기어 방향으로 얼마나 빨리 가고 있는지
    const along = v * way;
    const slow = this.creep[gear === 'R' ? 'R' : 'D'];
    let drive = -GRAVITY * Math.sin(this.pitch);
    if (engine && way) {
      const pull = way > 0 ? PULL / (1 + (v / 10) ** 2) : REVERSE_PULL * clamp((REVERSE_LIMIT - along) / 1.5, 0, 1);
      const creep = CREEP.pull * clamp(1 - along / slow, 0, 1);
      // 브레이크를 밟는 동안에는 천천히 가려는 힘을 뺀다.
      drive += way * (pull * this.gas + creep * (1 - clamp(this.brake * 4, 0, 1)));
    }
    let hold = ROLLING + this.brake * BRAKES + (this.parking ? PARKING_BRAKE : 0) + (gear === 'P' ? 12 : 0);
    if (engine && way && this.gas < 0.02 && along > slow) hold += ENGINE_BRAKE;
    if (Math.abs(v) < 1e-6) {
      if (Math.abs(drive) <= hold) return 0;
      return (drive - Math.sign(drive) * hold) * STEP;
    }
    const next = v + (drive - Math.sign(v) * (hold + AIR * v * v)) * STEP;
    // 서로 미는 힘보다 붙잡는 힘이 크면 뒤로 튀지 않고 그 자리에 선다.
    return next * v < 0 && Math.abs(drive) <= hold ? 0 : next;
  }

  private move(d: number): Bump | null {
    const heading = this.heading + (d / WHEELBASE) * Math.tan(this.steer);
    const middle = (this.heading + heading) / 2;
    const x = this.x + Math.cos(middle) * d;
    const y = this.y + Math.sin(middle) * d;
    const what = this.ground.blocked({ ...this.box, x, y, heading });
    // 이미 겹쳐 있으면 빠져나올 수 있게 막지 않는다.
    if (what && !this.ground.blocked(this.box)) {
      const bump = { what, speed: Math.abs(this.speed) };
      this.speed = 0;
      return bump;
    }
    this.cancelSignal(heading - this.heading);
    Object.assign(this, { x, y, heading });
    this.distance += Math.abs(d);
    this.z = this.ground.height(x, y, this.z);
    this.frontZ = this.ground.height(x + Math.cos(heading) * WHEELBASE, y + Math.sin(heading) * WHEELBASE, this.frontZ);
    this.pitch = Math.atan2(this.frontZ - this.z, WHEELBASE);
    return null;
  }
}

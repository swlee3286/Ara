/**
 * 옆에 앉은 선생님. 지금 자리에서 칸에 들어가는 길을 찾아, 바로 다음에 할 일을 한 가지씩 알려 준다.
 *
 * 알려 준 대로 하지 못해도 그 자리에서 다시 길을 찾아 이어서 알려 준다.
 */
import { CREEP, TIGHT_TURN, WHEELBASE, type Gear, type Pose } from '../car/car';
import { fitOf, LIMIT } from './judge';
import { Planner, type Hands, type Plan } from './plan';
import { follow, spotOf, type Leg, type Room, type Spot, type Wheel } from './path';

/**
 * 다음에 할 일.
 * start: 시동 켜기, stop: 멈추기, gear: 기어 바꾸기, free: 주차 브레이크 풀기, turn: 멈춘 채 핸들 끝까지 돌리기,
 * release: 핸들 놓기, go: 브레이크를 놓고 출발하기, keep: 그대로 가기, touch: 가면서 핸들을 살짝 돌려 바로잡기,
 * lock: 주차 브레이크 걸기, park: 기어를 P에 두기, off: 시동 끄기, done: 다 했음, lost: 길을 찾지 못함
 */
export type Act = 'start' | 'stop' | 'gear' | 'free' | 'turn' | 'release' | 'go' | 'keep' | 'touch' | 'lock' | 'park' | 'off' | 'done' | 'lost';

export interface Task {
  act: Act;
  /** 가야 하는 쪽과, 그러는 동안 눌러야 하는 핸들 */
  gear: Leg['gear'];
  wheel: Wheel;
  /** 지금 토막에서 더 가야 하는 거리(m) */
  left: number;
  /** 그대로 가면 부딪히는지 */
  danger: boolean;
  /** 이 토막이 끝나면 멈추는지, 가면서 핸들을 놓는지 */
  then: 'stop' | 'release';
}

/** 선생님이 보는 차 */
export interface Driven extends Pose {
  speed: number;
  gear: Gear;
  wheel: number;
  brake: number;
  creep: Readonly<Record<'D' | 'R', number>>;
  engine: boolean;
  parking: boolean;
}

/** 같은 일을 시키는 말이면 같은 글자 */
export const nameOf = ({ act, gear, wheel, danger }: Task): string => [act, act === 'gear' || act === 'go' || act === 'keep' ? gear : 0, wheel, danger].join();

/** 이보다 느리면 멈춘 것으로 본다(m/s). */
const STILL = 0.04;
/**
 * 말을 듣고 움직이기까지 걸리는 시간(초). 사람마다 달라서, 멈추라거나 핸들을 놓으라고 할 때마다 재어 mix만큼 고쳐 나간다.
 * 그만큼 미리 말해 주면 제자리에 멈출 수 있다.
 */
const REACT = { first: 0.35, sooner: 0.1, least: 0.15, most: 0.8, mix: 0.6 };
/** 핸들이 다 돌아간 것으로 보는 차이와, 돌리지 않은 것으로 보는 크기 */
const TURNED = 0.12;
const STRAIGHT = 0.12;
/** 가는 동안 핸들이 이만큼(초) 틀려 있으면 멈추라고 한다. */
const WRONG = 0.45;
/** 길을 다시 살피는 간격과, 새로 찾는 가장 짧은 간격(초) */
const AGAIN = { keep: 0.1, find: 0.5 };
/** 새로 찾은 길이 이만큼(초) 넘게 빨라야 바꾼다. */
const BETTER = 1.5;
/** 이보다 가까이 다가가게 되면 멈추라고 한다(m). */
const TOUCH = 0.05;
/**
 * 뒤로 곧게 들어가며 바로잡기: 옆으로 dead(m) 넘게 치우치면 그 1m마다 rate만큼, 많아야 most까지 비스듬하게(라디안) 하고, 끝에서 end(m)는 나란히만 맞춘다.
 * 틀어진 각도가 on을 넘으면 핸들을 돌리고, 핸들을 놓았을 때 off 안으로 들어올 만큼이면 놓는다.
 * 옆으로 side(m), 각도로 turn(라디안) 넘게 벗어나면 그만두고 길을 새로 찾는다.
 */
const TRIM = { rate: 0.5, dead: 0.1, most: 0.13, end: 0.9, on: 0.035, off: 0.008, settled: 0.3, reach: 0.55, side: 0.42, turn: 0.14 };
/**
 * 이만하면 잘 세운 것으로 보는 자리. 세울 자리보다 앞으로 short, 뒤로 over만큼(m) 벗어나도 되고, 옆과 각도는 깎이지 않을 만큼이면 된다.
 * 여러 번 고쳐도 잘 안 되면 한 번에 step만큼 더 봐주고, 가장 많이 봐줄 때 more만큼 더한다.
 */
const FINE = { reverse: { short: 0.3, over: 0.14 }, parallel: { short: 0.95, over: 0.32 }, side: LIMIT.side - 0.02, turn: 0.052, step: 0.25, more: { side: 0.12, out: 0.1, turn: 0.055 } };

/** 브레이크를 밟기 시작해서 멈출 때까지 가는 거리(m) */
export const stopping = (speed: number): number => speed * (0.15 + 0.1 * speed);
/** 핸들을 놓으면 0.5초에 걸쳐 풀린다. 그동안 더 도는 각도(라디안) */
const coast = (speed: number, wheel: number): number => speed * 0.3036 * -Math.log(Math.cos(0.61 * wheel));

export class Coach {
  plan: Plan | null = null;
  spot: Spot = { u: 0, v: 0, turn: 0 };
  private readonly planner: Planner;
  private checked = Infinity;
  private searched = Infinity;
  private moving = false;
  /** 멈추라고 한 뒤 아직 멈추지 않았는지와, 그동안 잡고 있을 핸들 */
  private halting = false;
  private held: Wheel = 0;
  private danger = false;
  private wrong = 0;
  /** 다 돌고 곧게 들어가는 중인지와, 바로잡느라 돌리고 있는 핸들 */
  private final = false;
  private trim: Wheel = 0;
  /** 앞서 가던 쪽과, 가는 쪽을 바꾼 횟수 */
  private way = 0;
  private turns = 0;
  /** 이만하면 됐다고 한 자리. 거기서 움직이지 않으면 말을 바꾸지 않는다. */
  private settled: Spot | null = null;
  /** 핸들을 놓으라고 해서 풀리고 있는지 */
  private easing = false;
  /** 방금 시킨 일과, 멈추라거나 핸들을 놓으라고 한 뒤 지난 시간, 그때 돌아가 있던 핸들 */
  private act: Act | null = null;
  private asked: { time: number; wheel: number } | null = null;
  /** 이 사람이 말을 듣고 움직이기까지 걸리는 시간(초) */
  react = REACT.first;

  constructor(readonly room: Room) {
    this.planner = new Planner(room);
  }

  /** 칸 안에 바르게 들어와 있는지 */
  get inside(): boolean {
    const { u, v, turn } = this.spot;
    const { settled } = this;
    if (settled && Math.hypot(u - settled.u, v - settled.v) < 0.08) return true;
    const { bay } = this.room;
    const { short, over } = FINE[bay.kind];
    if (u > short || u < -over) return false;
    const { left, right } = fitOf(bay, this.spot);
    const kind = Math.min(1, Math.max(0, this.turns - 1) * FINE.step);
    return Math.min(left, right) > -LIMIT.out - kind * FINE.more.out && Math.abs(v) < FINE.side + kind * FINE.more.side && Math.abs(turn) < FINE.turn + kind * FINE.more.turn;
  }

  update(car: Driven, dt: number): Task {
    this.spot = spotOf(this.room.bay, car);
    const speed = Math.abs(car.speed);
    const moving = speed > STILL;
    const halted = this.moving && !moving;
    this.moving = moving;
    this.checked += dt;
    this.searched += dt;
    this.listen(car, dt);
    if (moving) {
      const way = Math.sign(car.speed);
      if (this.way && way !== this.way) this.turns++;
      this.way = way;
    } else this.halting = this.danger = this.final = false;
    const gear = car.gear === 'D' ? 1 : car.gear === 'R' ? -1 : 0;
    const hands: Hands = { gear, wheel: Math.abs(car.wheel) > 0.6 ? (Math.sign(car.wheel) as Wheel) : 0, still: !moving };
    this.look(hands, halted);
    const next = this.next(car, speed, gear, dt);
    this.easing = next.act === 'release' || (next.act === 'keep' && !next.wheel);
    if (next.act !== 'stop') this.halting = false;
    else if (!this.halting) Object.assign(this, { halting: true, held: next.wheel });
    this.ask(next.act, car);
    return next;
  }

  /** 굴러가는 중에 새로 시킨 일이면 얼마 만에 하는지 재기 시작한다. */
  private ask(act: Act, { brake, wheel }: Driven): void {
    if (act === this.act) return;
    this.act = act;
    const fair = this.moving && ((act === 'stop' && brake === 0) || (act === 'release' && Math.abs(wheel) > 0.5));
    this.asked = fair ? { time: 0, wheel: Math.abs(wheel) } : null;
  }
  private listen({ brake, wheel }: Driven, dt: number): void {
    const { asked, act, react } = this;
    if (!asked) return;
    asked.time += dt;
    asked.wheel = Math.max(asked.wheel, Math.abs(wheel));
    if (act === 'stop' ? brake === 0 : Math.abs(wheel) > asked.wheel - 0.02) return;
    this.asked = null;
    // 말하자마자 한 것은 이미 하려던 것일 수 있으니 조금만 고친다.
    const mix = REACT.mix * Math.min(1, asked.time / REACT.sooner);
    this.react = Math.min(REACT.most, Math.max(REACT.least, react + (asked.time - react) * mix));
  }

  /** 하던 길을 지금 자리에 맞게 고치고, 맞지 않거나 막 멈췄으면 새로 찾는다. */
  private look(hands: Hands, halted: boolean): void {
    if (this.checked < AGAIN.keep && !halted && this.plan) return;
    this.checked = 0;
    const kept = this.plan && this.planner.keep(this.plan, this.spot, hands);
    if (kept && !halted) {
      this.plan = kept;
      return;
    }
    if (!halted && this.searched < AGAIN.find) {
      this.plan = kept;
      return;
    }
    this.searched = 0;
    const fresh = this.planner.find(this.spot, hands);
    this.plan = kept && (!fresh || fresh.cost > kept.cost - BETTER) ? kept : fresh;
  }

  private next(car: Driven, speed: number, gear: Hands['gear'], dt: number): Task {
    const { moving, plan } = this;
    const [leg, after] = plan?.legs ?? [];
    const halt = this.halt(car, speed);
    const task = (act: Act, more: Partial<Task> = {}): Task => ({ act, gear: leg?.gear ?? 1, wheel: leg?.wheel ?? 0, left: leg?.length ?? 0, danger: this.danger, then: 'stop', ...more });
    if (!car.engine) return task(this.inside && !moving ? 'done' : 'start');
    if (moving && this.halting) return task('stop', { wheel: this.held });
    if (moving && this.closing(car, speed, halt)) return task('stop', { wheel: !this.easing && Math.abs(car.wheel) > 0.5 ? (Math.sign(car.wheel) as Wheel) : 0 });
    // 다 들어왔으면 세워 두는 일을 한다.
    this.settled = !moving && this.inside ? (this.settled ?? this.spot) : null;
    if (this.settled) return task(!car.parking ? 'lock' : car.gear !== 'P' ? 'park' : 'off');
    if (this.inside && !this.final && (!leg || leg.length < TOUCH)) return task('stop', { left: 0 });
    this.final = moving && gear < 0 && this.ending(car);
    if (this.final) {
      const { u } = this.spot;
      if (u <= halt) return task('stop', { wheel: 0, left: 0 });
      this.trim = this.straighten(car, speed, u);
      return task(this.trim ? 'touch' : Math.abs(car.wheel) > STRAIGHT ? 'release' : 'keep', { gear: -1, wheel: this.trim, left: u - halt });
    }
    this.trim = 0;
    if (!leg) return task(moving ? 'stop' : 'lost');
    if (leg.gear !== gear) return task(moving ? 'stop' : 'gear');
    if (car.parking) return task(moving ? 'stop' : 'free');
    // 핸들이 아직 맞지 않으면 멈춰서 맞춘다.
    const off = leg.wheel ? Math.abs(car.wheel - leg.wheel) > TURNED : Math.abs(car.wheel) > STRAIGHT;
    this.wrong = off && moving ? this.wrong + dt : 0;
    if (off && !moving) return leg.wheel ? task('turn') : task('release', { wheel: 0 });
    if (!moving) return task('go');
    if (this.wrong > WRONG && leg.wheel) return task('stop');
    // 돌다가 곧게 갈 때는 가면서 핸들을 놓고, 나머지는 멈춘다.
    const easy = leg.wheel !== 0 && after?.gear === leg.gear && !after.wheel;
    const left = leg.length - (easy ? coast(speed, car.wheel) / TIGHT_TURN + speed * this.react : halt);
    if (left > 0) return task('keep', { then: easy ? 'release' : 'stop', left });
    return easy ? task('release', { then: 'release', wheel: 0, left: 0 }) : task('stop', { left: 0 });
  }

  /** 다 돌고 곧게 들어가는 중인지. 그러면 핸들을 살짝살짝 돌려 바로잡는다. 한번 들어서면 많이 벗어나지 않는 한 이어 간다. */
  private ending({ wheel }: Driven): boolean {
    const { v, turn } = this.spot;
    if (this.final) return Math.abs(v) < TRIM.side && Math.abs(turn) < TRIM.turn;
    const [leg, after, more] = this.plan?.legs ?? [];
    if (!leg || leg.gear > 0 || more) return false;
    return leg.wheel === 0 ? !after : after?.wheel === 0 && leg.length < TRIM.reach && Math.abs(wheel) < 0.6;
  }

  /** 지금 멈추라고 하면 다 멈출 때까지 가는 거리(m). 알아듣는 동안에는 조금 더 빨라질 수 있다. */
  private halt({ gear, creep }: Driven, speed: number): number {
    const top = creep[gear === 'R' ? 'R' : 'D'];
    const then = speed < top ? top - (top - speed) * Math.exp((-CREEP.pull * this.react) / top) : speed;
    return ((speed + then) / 2) * this.react + stopping(then);
  }

  /** 칸과 나란해지려면 핸들을 어느 쪽으로 돌려야 하는지. 바르면 0 */
  private straighten({ wheel }: Driven, speed: number, left: number): Wheel {
    const { v, turn } = this.spot;
    // 늦게 알아듣는 사람에게는 조금만 비스듬하게 한다.
    const most = TRIM.most * Math.min(1, Math.max(0.3, (0.8 - this.react) / 0.45));
    const wish = left < TRIM.end ? 0 : Math.sign(v) * Math.min(most, Math.max(0, Math.abs(v) - TRIM.dead) * TRIM.rate);
    // 핸들을 놓으면 더 돌고 나서 틀어져 있을 각도. 뒤로 갈 때 왼쪽으로 돌리면 차는 오른쪽으로 돈다.
    const now = Math.abs(wheel);
    const error = turn - Math.sign(wheel) * (this.trim ? this.nudge(speed, now) : coast(speed, now)) - wish;
    if (this.trim) return error * this.trim > TRIM.off ? this.trim : 0;
    // 놓은 핸들이 다 풀린 다음에 다시 본다. 아무리 짧게 돌려도 더 많이 틀어질 만큼이면 그대로 둔다.
    return now < TRIM.settled && Math.abs(error) > Math.max(TRIM.on, this.nudge(speed, 0) * 0.65) ? (Math.sign(error) as Wheel) : 0;
  }

  /** 핸들을 now만큼 돌린 채 놓으라는 말을 들으면, 알아듣고 놓아서 다 풀릴 때까지 도는 각도(라디안) */
  private nudge(speed: number, now: number): number {
    const grown = Math.min(1, now + Math.max(this.react * 0.6, this.react - 0.14));
    return (speed * this.react * Math.tan(0.305 * (now + grown))) / WHEELBASE + coast(speed, grown);
  }

  /** 이대로 가면 멈추기 전에 부딪히는지. halt는 멈출 때까지 가는 거리 */
  private closing({ speed: v, wheel }: Driven, speed: number, halt: number): boolean {
    const way = v > 0 ? 1 : -1;
    const now = this.room.gap(this.spot, 1);
    let { u, v: side, turn } = this.spot;
    for (let gone = 0; gone < halt; gone += 0.1) {
      // 놓은 핸들은 0.5초에 걸쳐 풀린다.
      const held = this.easing ? Math.sign(wheel) * Math.max(0, Math.abs(wheel) - (gone / speed) * 2) : wheel;
      turn += (Math.tan(0.61 * held) / WHEELBASE) * way * 0.1;
      u += Math.cos(turn) * way * 0.1;
      side += Math.sin(turn) * way * 0.1;
      const gap = this.room.gap({ u, v: side, turn }, 1);
      if (gap < TOUCH && gap < now - 0.02) return (this.danger = true);
    }
    return false;
  }

  /** 앞으로 지나갈 자리들. 그림에 쓴다. */
  path(step = 0.4): Spot[] {
    const out: Spot[] = [this.spot];
    let at = this.spot;
    for (const leg of this.plan?.legs ?? []) {
      const count = Math.max(1, Math.ceil(leg.length / step));
      for (let i = 1; i <= count; i++) out.push(follow(at, leg, (leg.length * i) / count));
      at = out[out.length - 1];
    }
    return out;
  }
}

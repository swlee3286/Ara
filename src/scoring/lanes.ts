/**
 * 차로: 옮겨 가기(살피기, 방향지시등, 옮기면 안 되는 곳), 차로 지키기, 중앙선.
 *
 * 바퀴가 차선에 닿은 때부터 다시 한 차로 안에 다 들어올 때까지를 한 번으로 센다.
 * 처음 있던 차로로 돌아오면 차선을 밟은 것이고, 다른 차로에 들어가면 차로를 바꾼 것이다.
 */
import type { Side } from '../car/car';
import type { Junction, Turn } from '../map/types';
import type { Mark, Moment, Rule } from './moment';
import type { Passage } from './track';
import type { Way } from './ways';

/** 이만큼(초) 안에 그쪽을 보았으면 살핀 것이다. */
const LOOK = 5;
/** 방향지시등을 켜고 가야 하는 거리(m)와 봐주는 거리 */
export const SIGNAL = { before: 30, spare: 2 };
/** 차로를 바꾼 뒤 방향지시등을 끌 때까지 봐주는 거리(m)와 시간(초). 바꿀 차로가 더 있으면 room까지 기다려 본다. */
const OFF = { run: 10, seconds: 2, room: 100 };
/** 앞쪽 교차로에서 돌려고 켜 둔 것으로 보는 거리(m) */
const TURN = 150;
/** 한 차로에 들어온 뒤 이만큼(m)도, 이만큼(초)도 지나지 않아 같은 쪽 차선에 또 닿으면 연달아 바꾼 것이다. */
const AGAIN = { run: 40, seconds: 5 };
/** 흰 실선에 이만큼(m) 넘게 들어가서 넘으면 감점한다. */
const SOLID = 3;
/** 차선을 밟고 있어도 되는 시간(초). 방향지시등 없이 물고 있거나, 켠 채로 물고 있거나 */
const TOUCH = { least: 1, most: 4, lit: 7 };
/** 중앙선을 이만큼(m) 넘어 이만큼(초) 있으면 실격이다. 거꾸로 달리는 것은 back초까지 봐준다. */
const OVER = { far: 0.3, seconds: 0.3, back: 1 };
/**
 * 교차로를 나와 run(m) 가는 동안과, 앞뒤 span(m) 안에서 bend(라디안) 넘게 꺾이는 굽이에서는 자세를 잡느라 선을 조금 밟을 수 있다.
 * 거기서는 중앙선을 far(m) 넘어가야 실격이다.
 */
const SWING = { run: 15, span: 10, bend: 0.5, far: 1 };
/** 칠한 선의 폭(m) */
const LINE = 0.15;
/** 막다른 길에서는 이만큼(m) 안에서 차를 돌릴 수 있다. 유턴 구간에서는 이만큼 벗어난 것까지 유턴으로 본다. */
const ROOM = { end: 40, uturn: 15 };
/** 교차로를 나온 뒤 이만큼(m) 안에 차로에 들어가면 된다. */
const SETTLE = 25;
/** 교차로를 나와 after(m) 가는 동안과 다음 교차로 before(m) 앞부터는 옆길로 빠지는 중일 수 있어, 길 오른쪽을 벗어나도 봐준다. */
const BRANCH = { after: 45, before: 12 };

const sign = (side: Side): 1 | -1 => (side === 'left' ? -1 : 1);
const NAME = { left: '왼쪽', right: '오른쪽' } as const;
const KEY = { left: { look: 'Q', lamp: 'Z' }, right: { look: 'E', lamp: 'C' } } as const;

/** 차선에 닿은 때부터 한 차로 안에 다 들어올 때까지 */
interface Shift {
  side: Side;
  from: number;
  seconds: number;
  run: number;
  /** 차선을 물고 달린 시간. 멈춰 있던 시간은 빼고 잰다. */
  age: number;
  /** 닿을 때까지 그쪽 방향지시등을 켜고 온 거리. 꺼져 있었으면 -1 */
  lit: number;
  /** 넘은 차선의 수 */
  over: number;
  /** 방향지시등에 관한 감점을 이미 했는지 */
  told: boolean;
  /** 차선을 물고 달려서 이미 감점했는지 */
  drifted: boolean;
}

/** 차로를 다 바꾼 때 */
interface Done {
  side: Side;
  seconds: number;
  run: number;
}

export class Lanes implements Rule {
  /** 달리고 있는 차로. 교차로를 막 나와 아직 들어가지 않았으면 null */
  private home: number | null = null;
  private shift: Shift | null = null;
  /** 마지막으로 바꾼 일. 방향지시등이 켜져 있는 동안에는 lit에도 둔다. */
  private last: Done | null = null;
  private lit: Done | null = null;
  /** 연달아 바꾼 것을 이미 감점했는지 */
  private doubled = false;
  /** 교차로를 막 나왔을 때, 들어온 차로에서 갈 수 있는 차로들 */
  private lanes: number[] | null = null;
  /** 교차로에 들어올 때의 차로. 갈라지는 곳에서 어느 길로 갔는지 고쳐 보게 되면 다시 쓴다. */
  private came: { from: Way; junction: Junction; home: number | null; shift: Shift | null } | null = null;
  /** 길 밖으로 나가 있거나, 중앙선을 밟거나, 넘어가 있거나, 거꾸로 달린 시간(초) */
  private edge = 0;
  private near = 0;
  private over = 0;
  private wrong = 0;
  /** 중앙선이 그려진 곳에서 차를 돌리고 있는지 */
  private swung = false;

  watch(now: Moment, mark: Mark): void {
    const { way, passage } = now;
    if (passage) this.pass(now, passage, mark);
    if (!way) return this.drop(way);
    this.backward(now, way, mark);
    if (way.road.shared || !way.lanes.length) return this.drop(way);
    this.center(now, way, mark);
    this.outside(now, way, mark);
    this.keep(now, way, mark);
    this.putOut(now, way, mark);
  }

  /** 차선이 없는 곳에 있다. 교차로를 지나는 동안에는 어느 차로에서 왔는지 기억해 둔다. */
  private drop(way: Way | null): void {
    if (way) this.home = this.shift = null;
    this.edge = this.near = this.over = 0;
  }

  /** 다른 길로 옮겨 갔다. 옆길이 붙기만 하는 곳에서는 차선이 이어지므로 하던 것을 이어서 본다. */
  private pass({ ways }: Moment, { from, to, junction }: Passage, mark: Mark): void {
    this.lanes = null;
    if (!from || !junction) {
      if (from && this.swung) mark('place', '유턴 구역(흰 점선)을 벗어난 곳에서 유턴했어요.');
      this.home = this.shift = this.came = null;
      this.swung = false;
      return;
    }
    if (this.came?.from !== from || this.came.junction !== junction) this.came = { from, junction, home: this.home, shift: this.shift };
    const { home, shift } = this.came;
    this.home = this.shift = null;
    const lane = shift?.over ? shift.from + sign(shift.side) * shift.over : home;
    if (lane === null) return;
    const straight = ways.between(from, to).filter((t) => t.kind === 'straight');
    const lanes = straight.filter((t) => ways.map.lanes[t.from].index === lane).map((t) => ways.map.lanes[t.to].index);
    if (!lanes.length) return;
    if (from.through && to.begun) {
      const moved = lanes[0] - lane;
      this.home = (home ?? lane) + moved;
      this.shift = shift && { ...shift, from: shift.from + moved };
    } else {
      this.lanes = [...lanes, natural(from, to, lane)];
    }
  }

  /** 일방통행 길을 거꾸로 달린다. */
  private backward({ v, dt }: Moment, way: Way, mark: Mark): void {
    const before = this.wrong;
    this.wrong = way.lanes.length ? 0 : v > 0.5 ? before + dt : before;
    if (before < OVER.back && this.wrong >= OVER.back) mark('center', '일방통행 길을 거꾸로 달렸어요.');
  }

  /** 중앙선을 밟거나 넘는다. 유턴 구역과 막다른 길에서 차를 돌리는 것은 괜찮다. */
  private center(now: Moment, way: Way, mark: Mark): void {
    const { q, lo, askew, dt, plan, since } = now;
    const edge = way.centerAt(q);
    const turning = askew > 0.4;
    if (!turning) this.swung = false;
    const deadEnd = ['end', 'edge'].includes(way.after.kind) ? way.to - q < ROOM.end : ['end', 'edge'].includes(way.before.kind) && q - way.from < ROOM.end;
    if (edge === null || deadEnd || plan.back) {
      this.over = this.near = 0;
      return;
    }
    const far = edge - lo;
    const settled = far <= 0 || this.settled(now, way, since);
    if (turning && far > 0 && way.openings.some(([a, b]) => q > a - ROOM.uturn && q < b + ROOM.uturn)) {
      if (far > OVER.far) this.swung = true;
      return;
    }
    const over = this.over;
    this.over = far > (settled ? OVER : SWING).far + LINE ? over + dt : far > 0 ? Math.min(over, OVER.seconds) : 0;
    if (over < OVER.seconds && this.over >= OVER.seconds) mark('center', '중앙선(노란 선)을 넘어갔어요.');
    const near = this.near;
    this.near = far > LINE / 2 && now.v > 0.5 && settled ? near + dt : far > 0 ? near : 0;
    if (near < TOUCH.least && this.near >= TOUCH.least && this.over < OVER.seconds) mark('drift', '중앙선(노란 선)을 밟고 달렸어요.');
  }

  /** 길을 따라 똑바로 달리고 있어야 할 때인지. since는 이 길에 들어서서 선에 닿을 때까지 달린 거리 */
  private settled({ q }: Moment, way: Way, since: number): boolean {
    return since > SWING.run && way.bendAt(q, SWING.span) < SWING.bend;
  }

  /** 오른쪽 길가로 벗어난다. 길가에 차를 세우러 갈 때와 교차로 앞뒤에서는 괜찮다. */
  private outside({ q, hi, v, dt, plan, run, since }: Moment, way: Way, mark: Mark): void {
    const before = this.edge;
    const out = hi > way.width + 0.15;
    const fine = plan.arrived || plan.left < 80 || run < 30 || since < BRANCH.after || q > way.to - BRANCH.before;
    this.edge = !out ? 0 : fine || v < 0.5 ? before : before + dt;
    if (before < TOUCH.least && this.edge >= TOUCH.least) mark('drift', '길 오른쪽 가장자리를 벗어나 달렸어요.');
  }

  /** 차선에 닿고, 넘고, 다시 한 차로에 들어가는 것을 지켜본다. */
  private keep(now: Moment, way: Way, mark: Mark): void {
    const { lo, hi, u, run, seconds, lamp, v } = now;
    const w = way.laneWidth;
    const at = way.laneAt(u);
    const inside = lo >= at * w + 0.03 && hi <= (at + 1) * w - 0.03;
    const { shift } = this;
    if (shift) {
      const over = Math.max(0, (at - shift.from) * sign(shift.side));
      while (shift.over < over) this.cross(now, way, shift, mark);
      if (v > 0.5) shift.age += now.dt;
      if (inside) this.finish(now, shift, at, mark);
      else this.linger(now, shift, mark);
      return;
    }
    if (this.home === null) {
      if (inside) this.settle(at, mark);
      else if (now.since > SETTLE) this.home = at;
      return;
    }
    if (v < 0.3) return;
    const side = lo < this.home * w && this.home > 0 ? 'left' : hi > (this.home + 1) * w && this.home < way.lanes.length - 1 ? 'right' : null;
    // 정지선을 지난 뒤에는 차선이 없다.
    if (!side || now.nose > way.painted[1] + 1) return;
    this.shift = { side, from: this.home, seconds, run, age: 0, lit: lamp?.side === side ? run - lamp.run : -1, over: 0, told: false, drifted: false };
  }

  /** 교차로를 나와 한 차로에 다 들어갔다. */
  private settle(lane: number, mark: Mark): void {
    const { lanes } = this;
    this.home = lane;
    this.lanes = null;
    if (lanes && !lanes.includes(lane)) mark('place', '교차로 안에서 차로를 바꿨어요.');
  }

  /** 차 가운데가 차선 하나를 넘었다. */
  private cross(now: Moment, way: Way, shift: Shift, mark: Mark): void {
    const { side, from } = shift;
    const line = side === 'left' ? from - shift.over : from + shift.over + 1;
    const { last } = this;
    const again = shift.over > 0 || (last?.side === side && shift.run - last.run < AGAIN.run && shift.seconds - last.seconds < AGAIN.seconds);
    shift.over++;
    this.lit = null;
    if (again) {
      if (!this.doubled) mark('double', '한 차로를 바꾼 뒤 똑바로 달리지 않고 바로 또 바꿨어요.');
      this.doubled = shift.told = true;
    } else {
      this.doubled = false;
      if (now.sinceLook(side) > now.seconds - shift.seconds + LOOK) mark('blind', `차로를 바꾸기 전에 ${NAME[side]}(${KEY[side].look})을 보지 않았어요.`);
      this.blame(now, shift, mark);
    }

    const paint = way.lineAt(line, now.q);
    if (paint === 'solid' && now.q - way.solidFrom(line, now.q) > SOLID) mark('place', '흰 실선에서 차로를 바꿨어요. 흰 점선에서만 바꿀 수 있어요.');
    else if (paint === 'bare' && now.q > way.painted[0] + SOLID) mark('place', '횡단보도나 교차로 바로 앞에서 차로를 바꿨어요.');
  }

  /** 방향지시등을 제대로 켜고 왔는지 */
  private blame({ lamp, gone, run }: Moment, shift: Shift, mark: Mark): void {
    const { side, lit } = shift;
    const on = lamp?.side === side;
    const enough = SIGNAL.before - SIGNAL.spare;
    const before = gone?.side === side && run - gone.off.run < 40 ? gone.off.run - gone.run : -1;
    shift.told = true;
    if (!on && lit < enough && before < enough) mark('silent', `${NAME[side]} 방향지시등(${KEY[side].lamp})을 켜지 않고 차로를 바꿨어요.`);
    else if (!on) mark('brief', '차로를 다 바꾸기 전에 방향지시등을 껐어요.');
    else if (lit < enough) mark('tardy', `차로를 바꾸기 ${Math.max(0, Math.round(lit))}m 전에야 방향지시등을 켰어요. 30m 전에는 켜야 해요.`);
    else shift.told = false;
  }

  /** 차선을 물고 있는 동안 */
  private linger(now: Moment, shift: Shift, mark: Mark): void {
    const { lamp, lo, hi } = now;
    const { side } = shift;
    const on = lamp?.side === side;
    if (shift.over > 0) {
      // 거의 다 들어온 뒤에 끄는 것은 괜찮다.
      const w = now.way!.laneWidth;
      const line = (side === 'left' ? shift.from - shift.over + 1 : shift.from + shift.over) * w;
      const left = side === 'left' ? hi - line : line - lo;
      if (!on && !shift.told && left > 0.3) {
        shift.told = true;
        mark('brief', '차로를 다 바꾸기 전에 방향지시등을 껐어요.');
      }
    }
    if (!shift.drifted && !now.leaving && shift.age > (on ? TOUCH.lit : TOUCH.most) && !now.slipping) {
      shift.drifted = true;
      mark('drift', '두 차로에 걸친 채 달렸어요.');
    }
  }

  /** 다시 한 차로 안에 다 들어왔다. */
  private finish(now: Moment, shift: Shift, lane: number, mark: Mark): void {
    const { lamp, seconds, run, way, since, leaving } = now;
    const { side, over, drifted, from, age } = shift;
    this.home = lane;
    this.shift = null;
    if (over && lane !== from) {
      this.last = { side, seconds, run };
      this.lit = lamp?.side === side ? this.last : null;
    } else if (!drifted && !leaving && lamp?.side !== side && age >= TOUCH.least && this.settled(now, way!, since - (run - shift.run)) && !now.slipping) {
      mark('drift', '차로를 바꾸지 않으면서 차선을 밟고 달렸어요.');
    }
  }

  /** 차로를 바꾼 뒤 방향지시등을 껐는지 */
  private putOut(now: Moment, way: Way, mark: Mark): void {
    const { lit } = this;
    if (!lit) return;
    const { lamp, seconds, run, ways, q } = now;
    const { side } = lit;
    if (this.shift?.side === side) return;
    const on = lamp?.side === side;
    const long = run - lit.run > OFF.run && seconds - lit.seconds > OFF.seconds;
    if (on && !long) return;
    const { lanes } = ways.map;
    const goes = ({ kind, from }: Turn) => (side === 'left' ? kind === 'left' || kind === 'uturn' : kind === 'right') && (this.home === null || (lanes[from].index - this.home) * sign(side) >= 0);
    if (way.to - q < TURN && ways.from(way).some(goes)) {
      this.lit = null;
      return;
    }
    const more = this.home !== null && (side === 'left' ? this.home > 0 : this.home < way.lanes.length - 1);
    if (on && more && run - lit.run < OFF.room) return;
    this.lit = null;
    if (long) mark('stuck', `차로를 바꾼 뒤 방향지시등을 ${Math.round(run - lit.run)}m나 더 켜 두었어요. 바꾸고 나면 바로 끄세요.`);
  }
}

/** 차로를 곧게 이었을 때 건너편에서 만나는 차로 */
function natural(from: Way, to: Way, lane: number): number {
  const { pts } = from.lanes[lane];
  const [a, b] = [pts[pts.length - 2], pts[pts.length - 1]];
  const start = to.lanes[0].pts[0];
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const long = Math.hypot(dx, dy) || 1;
  const reach = ((start[0] - b[0]) * dx + (start[1] - b[1]) * dy) / long;
  const spot = to.at(b[0] + (dx / long) * reach, b[1] + (dy / long) * reach, start[2], 20);
  return spot ? to.laneAt(spot.u) : lane;
}

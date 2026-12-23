/** 빠르기: 제한속도, 너무 느리게 달리기, 급출발과 급브레이크 */
import type { Mark, Moment, Rule } from './moment';
import type { Way } from './ways';

/** 제한속도를 이보다(km/h) 넘으면 실격이다. 어린이보호구역에서는 조금만 넘어도 실격이다. */
const OVER = 10;
/** 이만큼(초) 이어지면 넘은 것이고, 제한속도가 낮아진 곳에서는 이만큼 기다려 준다. */
const FAST = { seconds: 0.5, grace: 1.5 };
/** 제한속도에 맞춰 이만큼(초) 달려야 다시 넘은 것을 새로 센다. */
const CALM = 1;
/** 제한속도의 이만큼도 안 되게 이만큼(초) 달리면 너무 느린 것이다. */
const SLOW = { share: 0.5, seconds: 10 };
/** 앞의 차, 정지선, 교차로, 도착 지점이 이만큼(m) 안에 있으면 천천히 가도 된다. 막 출발했을 때도 그렇다. */
const EASY = { ahead: 45, line: 120, turn: 100, goal: 200, start: 80 };
/** 이만큼(초) 동안의 빠르기 변화로 잰 가속도와 감속도의 한계(m/s²) */
const ROUGH = { seconds: 0.3, launch: 3.5, brake: 6 };
/** 부딪힌 뒤 이만큼(초)은 재지 않는다. 앞이 위험했으면 이만큼은 급브레이크를 봐준다. */
const AFTER = { bump: 1, danger: 1.5 };
const GRAVITY = 9.8;

export class Pace implements Rule {
  private limit = Infinity;
  /** 제한속도가 낮아진 뒤 지난 시간, 넘긴 시간, 지킨 시간(초) */
  private lowered = Infinity;
  private fast = 0;
  private calm = Infinity;
  private slow = 0;
  private trail: { seconds: number; v: number }[] = [];
  private bumped = -Infinity;
  private danger = -Infinity;
  /** 지금 급하게 다루는 중이라 이미 감점했는지 */
  private rough = false;

  watch(now: Moment, mark: Mark): void {
    const { way } = now;
    if (way) {
      this.keep(now, way, mark);
      this.dawdle(now, way, mark);
    } else this.slow = 0;
    this.jerk(now, mark);
  }

  /** 제한속도 */
  private keep({ q, v, dt }: Moment, way: Way, mark: Mark): void {
    const limit = way.limitAt(q);
    const school = way.schoolAt(q);
    this.lowered = limit < this.limit ? 0 : this.lowered + dt;
    this.limit = limit;
    const speed = Math.round(Math.abs(v) * 3.6);
    const over = speed > limit + (school ? 0 : OVER);
    if (!over) {
      this.calm += dt;
      if (this.calm > CALM) this.fast = 0;
      return;
    }
    if (this.lowered < FAST.grace) return;
    this.calm = 0;
    const before = this.fast;
    this.fast += dt;
    if (before >= FAST.seconds || this.fast < FAST.seconds) return;
    if (school) mark('school', `어린이보호구역에서 시속 ${speed}km로 달렸어요. 제한속도는 시속 ${limit}km예요.`);
    else mark('speed', `제한속도가 시속 ${limit}km인데 시속 ${speed}km로 달렸어요.`);
  }

  /** 까닭 없이 너무 느리게 달린다. */
  private dawdle(now: Moment, way: Way, mark: Mark): void {
    const { v, q, nose, dt, clock, plan, run, ahead } = now;
    const limit = way.limitAt(q);
    const speed = v * 3.6;
    const line = way.stops.find((s) => s.q > nose - 1);
    // 정지선이 가까우면 녹색이라 그대로 지나가도 될 때만 느린 것을 따진다.
    const wait = line && line.q - nose < EASY.line && line.ask?.('straight', clock) !== 'go';
    const bend = Math.abs(way.heading(Math.min(way.to, q + 30)) - way.heading(q)) > 0.15;
    const busy =
      way.road.shared || way.road.link || run < EASY.start || plan.arrived || plan.left < EASY.goal || (ahead && ahead.gap < EASY.ahead) || wait || way.to - q < EASY.turn || q - way.from < 30 || bend;
    if (busy || speed >= limit * SLOW.share) {
      this.slow = 0;
      return;
    }
    const before = this.slow;
    if (v > 0.5) this.slow += dt;
    if (before < SLOW.seconds && this.slow >= SLOW.seconds) mark('slow', `앞이 비었는데 시속 ${Math.round(speed)}km로 달렸어요. 제한속도가 시속 ${limit}km인 길이에요.`);
  }

  /** 급출발과 급브레이크 */
  private jerk(now: Moment, mark: Mark): void {
    const { seconds, v, bump, car, ahead, way, clock, nose } = now;
    const { trail } = this;
    if (bump) {
      this.bumped = seconds;
      this.trail = [];
      return;
    }
    // 앞 차나 사람 때문에, 또는 황색 신호 때문에 세게 밟은 것은 봐준다.
    if (ahead && v - ahead.speed > 0 && (v - ahead.speed) ** 2 / (2 * Math.max(0.5, ahead.gap - 1)) > 3) this.danger = seconds;
    const line = way?.stops.find((s) => s.q > nose);
    if (line?.ask && line.q - nose < 60 && line.ask('straight', clock) === 'yellow') this.danger = seconds;

    trail.push({ seconds, v });
    while (trail.length > 2 && trail[1].seconds <= seconds - ROUGH.seconds + 1e-6) trail.shift();
    const { seconds: from, v: was } = trail[0];
    if (seconds - from < ROUGH.seconds - 1e-6 || seconds - this.bumped < AFTER.bump) return;
    // 비탈길에서 저절로 빨라지고 느려지는 몫은 뺀다.
    const pull = (v - was) / (seconds - from) + GRAVITY * Math.sin(car.pitch);
    if (pull < ROUGH.launch - 0.5 && pull > -ROUGH.brake + 1) this.rough = false;
    if (this.rough || v < 0 || was < 0) return;
    if (pull > ROUGH.launch && v > was) {
      this.rough = true;
      mark('launch', `너무 급하게 속도를 올렸어요(${pull.toFixed(1)}m/s²). 브레이크(↓)를 다 뗀 뒤에 가속 페달(↑)을 밟으세요.`);
    } else if (pull < -ROUGH.brake) {
      this.rough = true;
      if (seconds - this.danger > AFTER.danger) mark('jolt', `위험하지 않은데 브레이크를 세게 밟았어요(${(-pull).toFixed(1)}m/s²). 조금 일찍부터 나눠서 밟으세요.`);
    }
  }
}

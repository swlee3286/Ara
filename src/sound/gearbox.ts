/**
 * 자동변속기와 엔진의 회전수. 차의 움직임에는 끼어들지 않고, 엔진 소리의 높낮이와 크기를 정하는 데만 쓴다.
 */
import type { Gear } from '../car/car';

/** 1초에 1m로 달릴 때 단마다의 엔진 회전수(rpm). 후진은 1단과 비슷하다. */
const RATIOS = [426, 253, 162, 117, 88, 68];
const REVERSE = 400;
const IDLE = 760;
/** 올리는 회전수와 내리는 회전수. 페달을 깊이 밟을수록(1까지) 둘째 값만큼 늦게 바꾼다. */
const UP = [1700, 1100] as const;
const DOWN = [900, 500] as const;
/** 한 번 바꾸면 이만큼은 그대로 둔다(초). 자판의 페달은 밟거나 떼거나 둘뿐이라, 톡톡 칠 때마다 단이 오르내리지 않게 한다. */
const CALM = 1.3;
/** 멈춰 있다가 밟으면 바퀴보다 엔진이 먼저 돈다: 더 도는 회전수와, 바퀴가 따라잡는 빠르기(m/s) */
const SLIP = { rpm: 950, until: 7 };
/** P와 N에서 밟으면 헛도는 회전수 */
const FREE = 2900;
/** 시동을 걸 때: 시동 모터가 도는 시간(초)과 회전수, 걸리는 순간 치솟는 회전수 */
export const START = { crank: 0.62, turning: 230, flare: 1350 };

export interface Motion {
  speed: number;
  /** 가속 페달을 밟은 깊이(0~1) */
  gas: number;
  gear: Gear;
  engine: boolean;
}

export class Gearbox {
  /** 엔진 회전수 */
  rpm = 0;
  /** 엔진이 힘쓰는 정도(0~1) */
  load = 0;
  /** 몇 단인지. 1단이 0이다. */
  step = 0;
  /** 시동 모터가 앞으로 도는 시간(초) */
  crank = 0;
  private running = false;
  private kept = 0;
  /** 변속할 때 보는 페달의 깊이. 톡톡 치는 것을 고르게 다듬은 값 */
  private intent = 0;

  /** 소리 없이 지금 모습에 맞춘다. 차를 새 자리에 놓았을 때 쓴다. */
  settle({ speed, engine, gear }: Motion): void {
    Object.assign(this, { crank: 0, load: 0, intent: 0, kept: 0, running: engine, step: 0 });
    while (gear === 'D' && this.step < RATIOS.length - 1 && speed * RATIOS[this.step] > UP[0]) this.step++;
    this.rpm = engine ? Math.max(IDLE, speed * RATIOS[this.step]) : 0;
  }

  advance(dt: number, { speed, gas, gear, engine }: Motion): void {
    if (engine !== this.running) {
      this.running = engine;
      this.crank = engine ? START.crank : 0;
    }
    this.crank = Math.max(0, this.crank - dt);
    this.kept += dt;
    this.intent += (gas - this.intent) * (1 - Math.exp(-dt / 0.9));
    this.load += ((engine && !this.crank ? gas : 0) - this.load) * (1 - Math.exp(-dt / 0.09));
    const v = Math.abs(speed);
    if (gear === 'D') this.change(v);
    else this.step = 0;

    const { rpm } = this;
    let [goal, time] = [this.goal(v, gas, gear), rpm > IDLE && this.kept < 0.35 ? 0.13 : 0.07];
    if (!engine) [goal, time] = [0, 0.2];
    else if (this.crank > 0) [goal, time] = [START.turning, 0.04];
    // 시동 모터가 멈추는 순간 엔진이 걸려 한 번 치솟았다가 가라앉는다.
    else if (rpm < START.turning * 1.3) this.rpm = START.flare;
    else if (rpm > goal && gear !== 'D') time = 0.45;
    this.rpm += (goal - this.rpm) * (1 - Math.exp(-dt / time));
  }

  /** 단을 올리거나 내린다. */
  private change(v: number): void {
    if (v < 0.5) this.step = 0;
    if (this.kept < CALM) return;
    const rpm = v * RATIOS[this.step];
    const way = rpm > UP[0] + UP[1] * this.intent ? 1 : rpm < DOWN[0] + DOWN[1] * this.intent ? -1 : 0;
    const next = Math.min(RATIOS.length - 1, Math.max(0, this.step + way));
    if (next === this.step) return;
    this.step = next;
    this.kept = 0;
  }

  /** 지금 빠르기와 페달에 맞는 회전수 */
  private goal(v: number, gas: number, gear: Gear): number {
    if (gear === 'P' || gear === 'N') return IDLE + FREE * gas;
    const slip = SLIP.rpm * gas * Math.max(0, 1 - v / SLIP.until);
    return Math.max(IDLE + slip, v * (gear === 'R' ? REVERSE : RATIOS[this.step]) + slip * 0.5);
  }
}

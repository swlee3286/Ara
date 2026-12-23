/** 그림을 얼마나 곱게 그릴지. 자동이면 이 컴퓨터가 끊기지 않고 그릴 수 있는 만큼으로 맞춘다. */
import type { Detail } from '../map/world';

export type Picture = 'auto' | 'high' | 'middle' | 'low';

/** 고른 것과 지난번에 맞춘 단계는 이 컴퓨터의 브라우저에만 저장한다. */
const SAVED = 'ara.picture';
/** 화면 한 장에 걸리는 시간이 이보다 길면 낮추고, 짧으면 다시 높인다(1000분의 1초). */
const SLOW = 27;
const FAST = 18.5;
/** 달리기 전에 고르는 첫 단계는 한 장을 이 안에 그릴 수 있는 단계 */
const FIT = 16;
/** 화면 40장마다 한 번씩 판단한다. 단계를 바꾼 바로 뒤의 몇 장은 준비하느라 느리므로 세지 않는다. */
const WINDOW = 40;
const SETTLE = 6;

/** 단계마다의 해상도(화면 크기의 배)와 얼마나 자세히 그릴지. load는 첫 단계에 견준 일거리 */
const LEVELS: ({ scale: number; load: number } & Detail)[] = [
  { scale: 1, load: 1, range: 1, leaves: 1, shadow: 4096 },
  { scale: 0.88, load: 0.78, range: 1, leaves: 0.7, shadow: 2048 },
  { scale: 0.76, load: 0.6, range: 0.85, leaves: 0.5, shadow: 2048 },
  { scale: 0.64, load: 0.45, range: 0.7, leaves: 0.3, shadow: 2048 },
  { scale: 0.5, load: 0.3, range: 0.55, leaves: 0.2, shadow: 1024 },
];
const FIXED: Record<Exclude<Picture, 'auto'>, number> = { high: 0, middle: 2, low: 4 };

export class Quality {
  private chosen: Picture = 'auto';
  private level = 0;
  /** 이 컴퓨터에 알맞은 단계를 찾아본 적이 있는지 */
  private tried = false;
  private times: number[] = [];
  private skip = SETTLE;
  private calm = 0;
  /** 단계를 올렸다가 느려진 적이 있으면 갈수록 더 오래 지켜본 뒤에 올린다. */
  private patience = 6;

  constructor() {
    try {
      // 전에 level로 저장한 단계는 게임이 느릴 때 잰 것이라 쓰지 않고 새로 잰다.
      const { picture, fit } = JSON.parse(localStorage.getItem(SAVED) ?? '{}') as { picture?: Picture; fit?: number };
      if (picture === 'auto' || (picture && picture in FIXED)) this.chosen = picture;
      if (fit !== undefined && fit in LEVELS) Object.assign(this, { level: fit, tried: true });
    } catch {
      // 저장한 것이 없거나 읽을 수 없으면 처음부터 맞춘다.
    }
  }

  get now(): (typeof LEVELS)[number] {
    return LEVELS[this.chosen === 'auto' ? this.level : FIXED[this.chosen]];
  }

  /** 지금 몇 번째로 고운 단계인지. 예: 1/5 */
  get step(): string {
    return `${LEVELS.indexOf(this.now) + 1}/${LEVELS.length}`;
  }

  get picture(): Picture {
    return this.chosen;
  }

  set picture(picture: Picture) {
    this.chosen = picture;
    this.save();
  }

  /** 달리기 전에 한 장 그리는 시간을 재어 볼 필요가 있는지 */
  get curious(): boolean {
    return this.chosen === 'auto' && !this.tried;
  }

  /** 가장 고운 단계로 한 장 그리는 데 걸린 시간으로 첫 단계를 고른다. */
  guess(ms: number): void {
    const fit = LEVELS.findIndex(({ load }) => ms * load < FIT);
    this.move(fit < 0 ? LEVELS.length - 1 : fit);
  }

  /** 그림이 자꾸 끊기는 컴퓨터에서는 한 단계 낮춘 데서 다시 시작한다. */
  ease(): void {
    const level = Math.min(LEVELS.length - 1, LEVELS.indexOf(this.now) + 1);
    this.chosen = 'auto';
    this.move(level);
  }

  /** 화면 한 장에 걸린 시간을 알려 준다. 단계가 바뀌면 true */
  measure(ms: number): boolean {
    // 다른 창을 보고 온 것처럼 아주 긴 쉼은 세지 않는다.
    if (this.chosen !== 'auto' || ms > 400 || --this.skip > 0) return false;
    this.times.push(ms);
    if (this.times.length < WINDOW) return false;
    const middle = this.times.sort((a, b) => a - b)[WINDOW / 2];
    this.times = [];
    if (middle > SLOW && this.level < LEVELS.length - 1) {
      // 많이 느리면 여러 단계를 한꺼번에 낮춘다.
      const enough = LEVELS.findIndex(({ load }, i) => i > this.level && (middle * load) / LEVELS[this.level].load < SLOW);
      this.patience *= 2;
      return this.move(enough < 0 ? LEVELS.length - 1 : enough);
    }
    this.calm = middle < FAST ? this.calm + 1 : 0;
    return this.calm >= this.patience && this.level > 0 && this.move(this.level - 1);
  }

  private move(level: number): true {
    Object.assign(this, { level, tried: true, calm: 0, times: [], skip: SETTLE });
    this.save();
    return true;
  }

  private save(): void {
    try {
      localStorage.setItem(SAVED, JSON.stringify({ picture: this.chosen, ...(this.tried && { fit: this.level }) }));
    } catch {
      // 저장이 막힌 브라우저에서는 켤 때마다 새로 맞춘다.
    }
  }
}

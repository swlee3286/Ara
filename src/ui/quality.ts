/** 그림을 얼마나 곱게 그릴지. 자동이면 이 컴퓨터가 끊기지 않고 그릴 수 있는 만큼으로 맞춘다. */
import type { Detail } from '../map/world';

export type Picture = 'auto' | 'high' | 'middle' | 'low' | 'least';

/** 고른 것과 지난번에 맞춘 단계는 이 컴퓨터의 브라우저에만 저장한다. */
const SAVED = 'ara.picture';
/** 화면 한 장에 걸리는 시간(1000분의 1초)이 이보다 짧으면 단계를 높일 수 있는지 본다. */
const FAST = 18.5;
/** 화면 40장이나 1.5초마다 한 번씩 판단한다. 단계를 바꾼 바로 뒤의 몇 장은 준비하느라 느리므로 세지 않는다. */
const WINDOW = { frames: 40, few: 6, ms: 1500 };
const SETTLE = 6;
/** 이보다 긴 쉼은 다른 창을 보고 온 것일 수 있어 세지 않는다. 이만큼 이어지면 컴퓨터가 그만큼 느린 것이다. */
const PAUSE = { ms: 400, times: 3 };

/** 단계마다의 해상도(화면 크기의 배)와 얼마나 자세히 그릴지. load는 첫 단계에 견준 일거리 */
const LEVELS: ({ scale: number; load: number } & Detail)[] = [
  { scale: 1, load: 1, range: 1, leaves: 1, actors: 1, shadow: 4096, plain: false },
  { scale: 0.88, load: 0.78, range: 1, leaves: 0.7, actors: 0.85, shadow: 2048, plain: false },
  { scale: 0.76, load: 0.6, range: 0.85, leaves: 0.5, actors: 0.7, shadow: 2048, plain: false },
  { scale: 0.64, load: 0.45, range: 0.7, leaves: 0.3, actors: 0.55, shadow: 2048, plain: false },
  { scale: 0.5, load: 0.3, range: 0.55, leaves: 0.2, actors: 0.4, shadow: 1024, plain: false },
  { scale: 0.42, load: 0.09, range: 0.5, leaves: 0, actors: 0, shadow: 1024, plain: true },
];
const LAST = LEVELS.length - 1;
const FIXED: Record<Exclude<Picture, 'auto'>, number> = { high: 0, middle: 2, low: 4, least: LAST };

/**
 * 한 장에 slow보다 오래 걸리면 그 단계에서 낮추고, fit 안에 그릴 수 있어야 그 단계로 시작하거나 높인다(1000분의 1초).
 * 셈을 덜어 낸 단계는 그림이 많이 달라지므로, 그 바로 앞에서는 1초에 서른 장쯤만 그려도 머무른다.
 */
const limit = (level: number) => (LEVELS[level + 1]?.plain ? { slow: 36, fit: 30 } : { slow: 27, fit: 16 });

/** 가장 고운 단계로 한 장을 그리는 데 whole이 걸리는 컴퓨터에 알맞은 단계 */
function fitting(whole: number): number {
  const level = LEVELS.findIndex(({ load }, i) => whole * load < limit(i).fit);
  return level < 0 ? LAST : level;
}

export class Quality {
  private chosen: Picture = 'auto';
  private level = 0;
  /** 이 컴퓨터에 알맞은 단계를 찾아본 적이 있는지 */
  private tried = false;
  private times: number[] = [];
  private spent = 0;
  private pauses = 0;
  private skip = SETTLE;
  private calm = 0;
  /** 단계를 올렸다가 느려진 적이 있으면 갈수록 더 오래 지켜본 뒤에 올린다. */
  private patience = 6;

  /** cost는 지금 단계로 한 장을 그리는 데 걸리는 시간을 재어 준다(1000분의 1초). */
  constructor(private readonly cost?: () => number) {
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

  /** 지금 몇 번째로 고운 단계인지. 예: 1/6 */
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
    this.move(fitting(ms));
  }

  /** 그림이 자꾸 끊기는 컴퓨터에서는 한 단계 낮춘 데서 다시 시작한다. */
  ease(): void {
    const level = Math.min(LAST, LEVELS.indexOf(this.now) + 1);
    this.chosen = 'auto';
    this.move(level);
  }

  /** 화면 한 장에 걸린 시간을 알려 준다. 단계가 바뀌면 true */
  measure(ms: number): boolean {
    if (this.chosen !== 'auto') return false;
    this.pauses = ms > PAUSE.ms ? this.pauses + 1 : 0;
    if (this.pauses >= PAUSE.times) return this.level < LAST && this.move(LAST);
    if (this.pauses || --this.skip > 0) return false;
    this.times.push(ms);
    this.spent += ms;
    const { length } = this.times;
    if (length < WINDOW.frames && (length < WINDOW.few || this.spent < WINDOW.ms)) return false;
    const middle = this.times.sort((a, b) => a - b)[length >> 1];
    Object.assign(this, { times: [], spent: 0 });

    const { load } = LEVELS[this.level];
    if (this.level < LAST && middle > limit(this.level).slow) {
      // 많이 느리면 여러 단계를 한꺼번에 낮춘다.
      const enough = LEVELS.findIndex((next, i) => i > this.level && (middle * next.load) / load < limit(i).slow);
      const level = enough < 0 ? LAST : enough;
      this.patience *= LEVELS[level].plain ? 4 : 2;
      return this.move(level);
    }
    this.calm = middle < FAST ? this.calm + 1 : 0;
    if (this.calm < this.patience || !this.level) return false;
    // 높였다가 다시 느려지지 않게, 한 장을 그리는 시간을 재어 보고 알맞은 단계로 옮긴다.
    const better = this.cost ? fitting(this.cost() / load) : this.level - 1;
    if (better < this.level) return this.move(better);
    this.calm = 0;
    this.patience *= 2;
    return false;
  }

  private move(level: number): true {
    Object.assign(this, { level, tried: true, calm: 0, times: [], spent: 0, pauses: 0, skip: SETTLE });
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

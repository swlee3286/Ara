/** 느린 컴퓨터에서는 화면을 조금 거칠게 그려 끊기지 않게 한다. */
import type { Detail } from '../map/world';

/** 화면 한 장에 걸리는 시간이 이보다 길면 낮추고, 짧으면 다시 높인다(1000분의 1초). */
const SLOW = 27;
const FAST = 18.5;
/** 화면 40장마다 한 번씩 판단한다. */
const WINDOW = 40;

/** 단계마다의 해상도(화면 크기의 배)와 얼마나 자세히 그릴지 */
const LEVELS: ({ scale: number } & Detail)[] = [
  { scale: 1, range: 1, leaves: 1, shadow: 4096 },
  { scale: 0.88, range: 1, leaves: 0.7, shadow: 2048 },
  { scale: 0.76, range: 0.85, leaves: 0.5, shadow: 2048 },
  { scale: 0.64, range: 0.7, leaves: 0.3, shadow: 2048 },
  { scale: 0.5, range: 0.55, leaves: 0.2, shadow: 1024 },
];

export class Quality {
  private level = 0;
  private times: number[] = [];
  private calm = 0;
  /** 이 단계보다 위로 올렸다가 느려진 적이 있으면 한동안 다시 올리지 않는다. */
  private patience = 6;

  get now(): (typeof LEVELS)[number] {
    return LEVELS[this.level];
  }

  /** 화면 한 장에 걸린 시간을 알려 준다. 단계가 바뀌면 true */
  measure(ms: number): boolean {
    // 다른 창을 보고 온 것처럼 아주 긴 쉼은 세지 않는다.
    if (ms > 400) return false;
    this.times.push(ms);
    if (this.times.length < WINDOW) return false;
    const middle = this.times.sort((a, b) => a - b)[WINDOW / 2];
    this.times = [];
    if (middle > SLOW && this.level < LEVELS.length - 1) {
      this.level++;
      this.calm = 0;
      this.patience *= 2;
      return true;
    }
    this.calm = middle < FAST ? this.calm + 1 : 0;
    if (this.calm >= this.patience && this.level > 0) {
      this.level--;
      this.calm = 0;
      return true;
    }
    return false;
  }
}

/** 차가 뚫고 지나갈 수 없는 것: 건물 벽, 난간, 지하차도 벽, 가로등과 나무 */
import { distToSegment, intersect } from './geom';
import { Grid } from './grid';
import type { Pt } from './types';

export interface Wall {
  a: Pt;
  b: Pt;
  /** 벽의 아래와 위 높이. 지하차도 위를 지날 때 아래 벽에 부딪히지 않게 한다. */
  low: number;
  high: number;
  /** 기둥이면 반지름, 벽이면 0 */
  radius: number;
  /** 지도가 끝나는 곳이라 내 차만 막는 자리 */
  end?: boolean;
}

export interface Box {
  x: number;
  y: number;
  z: number;
  heading: number;
  /** 기준점(뒷바퀴 축)에서 앞뒤 끝까지의 거리 */
  front: number;
  back: number;
  /** 반쪽 폭 */
  side: number;
}

/** 차 바닥과 지붕 높이 */
const FLOOR = 0.25;
const ROOF = 1.4;
/** 벽에 가리는지 볼 때 한 번에 살피는 길이 */
const SIGHT = 12;

export class Walls {
  readonly list: Wall[] = [];
  private readonly grid = new Grid<Wall>(16);

  add(a: readonly number[], b: readonly number[], low: number, high: number): void {
    this.put({ a: [a[0], a[1]], b: [b[0], b[1]], low, high, radius: 0 });
  }

  /** 지도가 끝나는 곳. 눈에 보이는 벽은 없다. */
  end(a: readonly number[], b: readonly number[], z: number): void {
    this.put({ a: [a[0], a[1]], b: [b[0], b[1]], low: z - 1, high: z + 2, radius: 0, end: true });
  }

  pole(p: readonly number[], radius: number, height = 3): void {
    this.put({ a: [p[0], p[1]], b: [p[0], p[1]], low: 0, high: height, radius });
  }

  private put(wall: Wall): void {
    const { a, b, radius: r } = wall;
    this.list.push(wall);
    this.grid.add(wall, Math.min(a[0], b[0]) - r, Math.min(a[1], b[1]) - r, Math.max(a[0], b[0]) + r, Math.max(a[1], b[1]) + r);
  }

  /** 상자에 닿을 수 있는 벽. 한 벽이 두 번 이상 나올 수 있다. */
  within(x0: number, y0: number, x1: number, y1: number, use: (wall: Wall) => void): void {
    this.grid.each(x0, y0, x1, y1, (wall) => {
      if (!wall.end) use(wall);
    });
  }

  /** 땅 위의 한 점 둘레 radius 안에 벽이나 기둥이 없는지 */
  clear(x: number, y: number, radius: number): boolean {
    let free = true;
    this.grid.each(x - radius, y - radius, x + radius, y + radius, (wall) => {
      if (free && !wall.end && wall.low < 1.6 && wall.high > 0.3 && distToSegment([x, y], wall.a, wall.b) < radius + wall.radius) free = false;
    });
    return free;
  }

  /** 두 점 사이를 건물 벽처럼 높은 것이 가리는지 */
  between(a: Pt, b: Pt, high = 2.4): boolean {
    const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / SIGHT));
    let found = false;
    for (let i = 0; i < steps && !found; i++) {
      const [p, q] = [i / steps, (i + 1) / steps].map((t): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      this.grid.each(Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1]), (wall) => {
        if (!found && !wall.radius && wall.high >= high && intersect(p, q, wall.a, wall.b)) found = true;
      });
    }
    return found;
  }

  /** 네모난 차와 겹치는 벽 하나 */
  hit(box: Box): Wall | null {
    const { x, y, z, heading, front, back, side } = box;
    const [c, s] = [Math.cos(heading), Math.sin(heading)];
    const reach = Math.hypot(Math.max(front, back), side);
    let found: Wall | null = null;
    this.grid.each(x - reach, y - reach, x + reach, y + reach, (wall) => {
      if (found || wall.high < z + FLOOR || wall.low > z + ROOF) return;
      // 차를 기준으로 본 벽의 두 끝. 앞이 +x, 왼쪽이 +y
      const [ax, ay] = [wall.a[0] - x, wall.a[1] - y];
      const p: Pt = [ax * c + ay * s, ay * c - ax * s];
      if (wall.radius) {
        const dx = Math.max(-back - p[0], 0, p[0] - front);
        const dy = Math.max(Math.abs(p[1]) - side, 0);
        if (Math.hypot(dx, dy) < wall.radius) found = wall;
        return;
      }
      const [bx, by] = [wall.b[0] - x, wall.b[1] - y];
      if (crossesBox(p, [bx * c + by * s, by * c - bx * s], -back, front, side)) found = wall;
    });
    return found;
  }
}

/** 선분이 네모 안을 지나는지(Liang–Barsky) */
function crossesBox(p: Pt, q: Pt, x0: number, x1: number, side: number): boolean {
  let t0 = 0;
  let t1 = 1;
  const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
  for (const [d, from, to] of [[dx, x0 - p[0], x1 - p[0]], [dy, -side - p[1], side - p[1]]]) {
    if (Math.abs(d) < 1e-9) {
      if (from > 0 || to < 0) return false;
      continue;
    }
    const [a, b] = d > 0 ? [from / d, to / d] : [to / d, from / d];
    t0 = Math.max(t0, a);
    t1 = Math.min(t1, b);
    if (t0 > t1) return false;
  }
  return true;
}

/**
 * 주차할 때 차가 지나는 길. 칸을 기준으로 잰다.
 *
 * 칸에 바르게 세운 자세가 (0, 0, 0)이다. u는 세워 둔 차의 앞쪽, v는 그 왼쪽으로 떨어진 거리(m)이고
 * turn은 세워 둔 차보다 왼쪽으로 돌아가 있는 각도(라디안)이다. 자리는 뒷바퀴 축 가운데로 잰다.
 */
import { BODY, TIGHT_TURN, TYRE } from '../car/car';
import { wrapAngle } from '../map/geom';
import { BLOCK, spotIn, YARD, type Bay } from '../map/lot';
import type { Pt } from '../map/types';
import type { Box } from '../map/walls';

export interface Spot {
  u: number;
  v: number;
  turn: number;
}

/** 핸들을 왼쪽 끝까지(1), 가운데(0), 오른쪽 끝까지(-1) */
export type Wheel = -1 | 0 | 1;

/** 핸들을 그대로 둔 채 한 방향으로 가는 한 토막. gear는 앞으로 1, 뒤로 -1 */
export interface Leg {
  gear: 1 | -1;
  wheel: Wheel;
  length: number;
}

/** 핸들을 끝까지 돌렸을 때 뒷바퀴 축이 그리는 원의 반지름(m) */
export const ROUND = 1 / TIGHT_TURN;

/** 토막을 따라 d(m)만큼 간 자리 */
export function follow({ u, v, turn }: Spot, { gear, wheel }: Pick<Leg, 'gear' | 'wheel'>, d: number): Spot {
  const way = d * gear;
  if (!wheel) return { u: u + Math.cos(turn) * way, v: v + Math.sin(turn) * way, turn };
  const bend = wheel * TIGHT_TURN;
  const next = turn + bend * way;
  return { u: u + (Math.sin(next) - Math.sin(turn)) / bend, v: v - (Math.cos(next) - Math.cos(turn)) / bend, turn: next };
}

/** 나란히 세울 때는 칸 가운데보다 이만큼(m) 뒤에 선다. 자세를 바로잡으며 물러날 자리이다. */
const BEHIND = 0.5;
/** 바르게 세운 차의 뒷바퀴 축이 칸 가운데에서 앞으로 떨어진 거리. 뒤로 들어가는 칸은 바퀴가 고임목에 닿기 조금 앞이다. */
export const restOf = (bay: Bay): number => (bay.kind === 'parallel' ? (BODY.back - BODY.front) / 2 - BEHIND : -bay.long / 2 + BLOCK.from + TYRE.reach + 0.08);

/** 칸을 기준으로 본 차의 자리와, 거꾸로 칸을 기준으로 잰 자리의 지도 위 자리 */
export function spotOf(bay: Bay, { x, y, heading }: { x: number; y: number; heading: number }): Spot {
  const [c, s] = [Math.cos(bay.heading), Math.sin(bay.heading)];
  const [dx, dy] = [x - bay.p[0], y - bay.p[1]];
  return { u: dx * c + dy * s - restOf(bay), v: dy * c - dx * s, turn: wrapAngle(heading - bay.heading) };
}
export function placeOf(bay: Bay, { u, v, turn }: Spot): { p: Pt; heading: number } {
  return { p: spotIn(bay, u + restOf(bay), v), heading: bay.heading + turn };
}

/** 가운데와 방향, 앞뒤와 옆으로 절반의 길이로 적은 네모 */
interface Block {
  u: number;
  v: number;
  c: number;
  s: number;
  long: number;
  wide: number;
}

const HALF = { long: (BODY.front + BODY.back) / 2, wide: BODY.side, ahead: (BODY.front - BODY.back) / 2 };
/** 칸 둘레 이만큼(m) 안에 있는 차만 살핀다. */
const NEAR = 24;
/** 주차장의 가장자리는 차에 견주어 이만큼(m) 더 붙어도 된다. 부딪혀도 다칠 것이 없는 낮은 턱이다. */
const EDGE = 0.13;

/** 칸 둘레의 빈자리 */
export class Room {
  private readonly blocks: Block[];
  /** 주차장의 가장자리: u와 v의 가장 작은 값과 큰 값 */
  private readonly yard: [number, number, number, number];

  constructor(
    readonly bay: Bay,
    parked: readonly Box[],
  ) {
    this.blocks = parked
      .filter(({ x, y }) => Math.hypot(x - bay.p[0], y - bay.p[1]) < NEAR)
      .map((box) => {
        const { u, v, turn } = spotOf(bay, box);
        const [c, s] = [Math.cos(turn), Math.sin(turn)];
        const middle = (box.front - box.back) / 2;
        return { u: u + c * middle, v: v + s * middle, c, s, long: (box.front + box.back) / 2, wide: box.side };
      });
    const [west, south, east, north] = YARD;
    const corners = [[west, south], [east, north]].map(([x, y]) => spotOf(bay, { x, y, heading: 0 }));
    const [us, vs] = [corners.map(({ u }) => u), corners.map(({ v }) => v)];
    this.yard = [Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)];
  }

  /** 그 자리에 선 차와 가장 가까운 것 사이의 거리(m). 겹치면 0보다 작다. enough보다 멀면 정확히 재지 않는다. */
  gap({ u, v, turn }: Spot, enough = Infinity): number {
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const [x, y] = [u + c * HALF.ahead, v + s * HALF.ahead];
    const [ac, as] = [Math.abs(c), Math.abs(s)];
    const [reachU, reachV] = [HALF.long * ac + HALF.wide * as, HALF.long * as + HALF.wide * ac];
    const [u0, u1, v0, v1] = this.yard;
    let least = Math.min(enough, x - reachU - u0 + EDGE, u1 - x - reachU + EDGE, y - reachV - v0 + EDGE, v1 - y - reachV + EDGE);
    for (const b of this.blocks) {
      const [dx, dy] = [b.u - x, b.v - y];
      if (Math.abs(dx) > least + 6 || Math.abs(dy) > least + 6) continue;
      const same = Math.abs(c * b.c + s * b.s);
      const across = Math.abs(c * b.s - s * b.c);
      const apart = Math.max(
        Math.abs(dx * c + dy * s) - HALF.long - b.long * same - b.wide * across,
        Math.abs(dy * c - dx * s) - HALF.wide - b.long * across - b.wide * same,
        Math.abs(dx * b.c + dy * b.s) - b.long - HALF.long * same - HALF.wide * across,
        Math.abs(dy * b.c - dx * b.s) - b.wide - HALF.long * across - HALF.wide * same,
      );
      if (apart < least) least = apart;
    }
    return least;
  }
}

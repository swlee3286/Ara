/** 주차 연습 한 번. 어느 칸에 어디서 출발해 세우는지 정하고, 하는 동안을 지켜보다가 다 세우면 채점한다. */
import { BODY, type Bump, type Car, type Pose, type Side } from '../car/car';
import { BAYS, type Bay, type BayKind } from '../map/lot';
import type { Box } from '../map/walls';
import { Coach, type Task } from './coach';
import { fresh, grade, type Marks, type Story } from './judge';
import { placeOf, restOf, Room, spotOf, type Spot } from './path';

/** 연습 하나를 정하는 것. 같으면 늘 같은 모습이다. */
export interface Drill {
  /** 칸의 번호 */
  bay: number;
  /** 출발할 때 칸이 보이는 쪽 */
  side: Side;
  /** 세워 둔 차의 번호 */
  seed: number;
}

/** 저절로 굴러가는 빠르기(m/s). 연습할 때는 천천히 가고, 뒤로 갈 때는 더 천천히 간다. */
export const SLOW = { D: 1.3, R: 0.9 };
/** 연습할 수 있는 칸. 줄의 양 끝은 차를 돌릴 자리가 모자라 뺀다. */
const ends = (bay: Bay): boolean => bay.at === 0 || !BAYS.some(({ row, at }) => row === bay.row && at === bay.at + 1);
export const TARGETS: Record<BayKind, readonly Bay[]> = {
  reverse: BAYS.filter((bay) => bay.kind === 'reverse' && bay.row >= 1 && bay.row <= 3 && !ends(bay) && bay.at <= 10),
  parallel: BAYS.filter((bay) => bay.kind === 'parallel' && !ends(bay)),
};
/** 처음 하는 사람에게 주는 칸: 줄의 가운데에 있고, 뒤로 들어가는 칸은 운전석 쪽으로 보인다. */
const EASY: Record<BayKind, { row: number; at: number }> = { reverse: { row: 2, at: 5 }, parallel: { row: 0, at: 2 } };
const bayAt = ({ row, at }: { row: number; at: number }): Bay => BAYS.find((bay) => bay.row === row && bay.at === at)!;

export const kindOf = ({ bay }: Drill): BayKind => BAYS[bay].kind;
export const firstDrill = (kind: BayKind): Drill => ({ bay: bayAt(EASY[kind]).id, side: kind === 'parallel' ? 'right' : 'left', seed: 1 });

/** 앞의 것과 다른 칸에서 하는 연습. r은 0~1의 값을 내준다. */
export function otherDrill(kind: BayKind, last: Drill | null, r: () => number): Drill {
  const bays = TARGETS[kind].filter(({ id }) => id !== last?.bay);
  const bay = bays[Math.floor(r() * bays.length)];
  return { bay: bay.id, side: kind === 'parallel' || r() < 0.4 ? 'right' : 'left', seed: 1 + Math.floor(r() * 9999) };
}

/** 저장해 둔 것이 쓸 수 있는 연습인지 */
export const isDrill = (value: unknown): value is Drill => {
  const { bay, side, seed } = (value ?? {}) as Partial<Drill>;
  return Object.values(TARGETS).some((bays) => bays.some(({ id }) => id === bay)) && (side === 'left' || side === 'right') && Number.isFinite(seed);
};

/** 출발하는 자리. 칸을 두 칸쯤 앞에 두고 길 가운데에 선다. */
export function startOf({ bay: id, side }: Drill): Pose {
  const bay = BAYS[id];
  const way = side === 'left' ? 1 : -1;
  const spot: Spot = bay.kind === 'parallel' ? { u: -8.1, v: 2.67, turn: 0 } : { u: 7.02, v: -8.5 * way, turn: (Math.PI / 2) * way };
  const { p: [x, y], heading } = placeOf(bay, spot);
  return { x, y, z: 0, heading };
}

/** 시동을 껐는데 칸 안에 서 있지 않다. nose는 앞으로 들어간 것 */
export type Astray = 'away' | 'nose';

export class Lesson {
  readonly bay: Bay;
  readonly coach: Coach;
  /** 지금 할 일 */
  task: Task;
  /** 앞서 가던 쪽 */
  private way = 0;

  /** story를 주면 하던 연습을 잇는다. */
  constructor(
    readonly drill: Drill,
    parked: readonly Box[],
    readonly story: Story = fresh(),
  ) {
    this.bay = BAYS[drill.bay];
    this.coach = new Coach(new Room(this.bay, parked));
    this.task = { act: 'gear', gear: 1, wheel: 0, left: 0, danger: false, then: 'stop' };
  }

  /** dt초 동안의 운전을 본다. bump는 그동안 부딪힌 것 */
  watch(car: Car, bump: Bump | null, dt: number): void {
    const { story } = this;
    if (bump?.what === 'curb') story.curb ||= bump.speed > 0.3;
    else if (bump) story.crash ??= bump.what;
    const way = Math.sign(car.speed);
    if (way && this.way && way !== this.way) story.turns++;
    if (way) this.way = way;
    if (this.way) story.seconds += dt;
    this.task = this.coach.update(car, dt);
  }

  /** 시동을 끈 차가 제대로 들어와 있지 않으면 어떻게 서 있는지 */
  astray(car: Car): Astray | null {
    const { u, v, turn } = spotOf(this.bay, car);
    const { long, wide } = this.bay;
    // 차의 한가운데가 칸 안에 있고 얼추 나란하면 들어온 것으로 본다.
    const ahead = (BODY.front - BODY.back) / 2;
    const [x, y] = [u + restOf(this.bay) + Math.cos(turn) * ahead, v + Math.sin(turn) * ahead];
    if (Math.abs(x) > long / 2 || Math.abs(y) > wide / 2) return 'away';
    return Math.abs(turn) > 2.4 ? 'nose' : Math.abs(turn) > 0.6 ? 'away' : null;
  }

  grade(car: Car): Marks {
    return grade(this.bay, car, this.story);
  }
}

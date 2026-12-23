/**
 * 마트 옆 주차장의 배치. 지도에는 땅의 둘레만 있어서, 칸과 길은 주차장법의 크기에 맞춰 여기서 정한다.
 * 그리는 일, 세워 둔 차, 주차 연습이 모두 이 자리를 함께 쓴다.
 */
import type { Pt } from './types';

/** reverse: 뒤로 들어가 세우는 칸, parallel: 길 옆에 나란히 세우는 칸 */
export type BayKind = 'reverse' | 'parallel';

/** 주차 칸 하나 */
export interface Bay {
  id: number;
  kind: BayKind;
  /** 칸의 가운데 */
  p: Pt;
  /** 세워 둔 차가 바라보는 방향. 뒤로 들어가는 칸에서는 드나드는 쪽 */
  heading: number;
  long: number;
  wide: number;
  /** 줄의 번호와, 줄에서 몇 번째인지. 이웃한 칸은 번호가 하나 차이 난다. */
  row: number;
  at: number;
  /** 장애인 전용 */
  blue: boolean;
}

/** 바퀴가 넘지 못하는 낮은 턱 */
export interface Stop {
  a: Pt;
  b: Pt;
}

/** 주차장의 남서쪽 모서리. 아래의 숫자는 모두 여기서 동쪽과 북쪽으로 잰 거리(m)이다. */
const CORNER: Pt = [1148, -1508.2];
const at = (x: number, y: number): Pt => [CORNER[0] + x, CORNER[1] + y];

const [EAST, SOUTH, WEST] = [0, -Math.PI / 2, Math.PI];

/** 나무를 심은 화단의 폭 */
const GARDEN = 2.4;
/** 차가 다니는 길의 폭. 양옆에 직각으로 세우는 칸이 있으면 6m가 넘어야 한다. */
const AISLE = 6.3;
/** 칸의 크기: 확장형, 나란히 세우는 칸, 장애인 전용 */
const SQUARE = { wide: 2.6, long: 5.2 };
const CURBSIDE = { wide: 2.3, long: 6.24 };
const BLUE = { wide: 3.3, long: 5.2 };
/** 마트 앞줄에서 일반 칸과 장애인 전용 칸 사이의 걷는 길이 시작하는 곳 */
const FRONT = 4.4;
const WALKWAY = FRONT + SQUARE.wide * 7;

/** 서쪽부터 화단, 나란히 세우는 칸, 길, 등을 맞댄 두 줄, 길, 한 줄 */
const X = [GARDEN, CURBSIDE.wide, AISLE, SQUARE.long, SQUARE.long, AISLE, SQUARE.long].reduce<number[]>((all, w) => [...all, all[all.length - 1] + w], [0]);
/** 남쪽부터 길, 칸 열두 개, 길, 마트 앞 한 줄 */
const Y = [AISLE, SQUARE.wide * 12, AISLE, SQUARE.long].reduce<number[]>((all, w) => [...all, all[all.length - 1] + w], [0]);

interface Row {
  kind: BayKind;
  /** 첫 칸의 모서리와 칸이 이어지는 쪽 */
  from: Pt;
  along: 'x' | 'y';
  count: number;
  size: { wide: number; long: number };
  heading: number;
  blue?: boolean;
}

const ROWS: Row[] = [
  { kind: 'parallel', from: [X[1], Y[1]], along: 'y', count: 5, size: CURBSIDE, heading: SOUTH },
  { kind: 'reverse', from: [X[3], Y[1]], along: 'y', count: 12, size: SQUARE, heading: WEST },
  { kind: 'reverse', from: [X[4], Y[1]], along: 'y', count: 12, size: SQUARE, heading: EAST },
  { kind: 'reverse', from: [X[6], Y[2] - SQUARE.wide * 14], along: 'y', count: 14, size: SQUARE, heading: WEST },
  { kind: 'reverse', from: [FRONT, Y[3]], along: 'x', count: 7, size: SQUARE, heading: SOUTH },
  { kind: 'reverse', from: [WALKWAY + 1.4, Y[3]], along: 'x', count: 2, size: BLUE, heading: SOUTH, blue: true },
];

export const BAYS: readonly Bay[] = ROWS.flatMap(({ kind, from: [x, y], along, count, size: { wide, long }, heading, blue = false }, row) => {
  // 칸이 이어지는 쪽으로 칸 하나가 차지하는 길이와, 그 옆으로 차지하는 길이
  const [step, deep] = kind === 'parallel' ? [long, wide] : [wide, long];
  return Array.from({ length: count }, (_, i) => {
    const [u, v] = [(i + 0.5) * step, deep / 2];
    const p = along === 'x' ? at(x + u, y + v) : at(x + v, y + u);
    return { id: 0, kind, p, heading, long, wide, row, at: i, blue };
  });
}).map((bay, id) => ({ ...bay, id }));

/** 칸을 기준으로 본 자리. out은 세워 둔 차의 앞쪽으로, left는 그 왼쪽으로 떨어진 거리 */
export function spotIn({ p, heading }: Pick<Bay, 'p' | 'heading'>, out: number, left: number): Pt {
  const [c, s] = [Math.cos(heading), Math.sin(heading)];
  return [p[0] + c * out - s * left, p[1] + s * out + c * left];
}

/** 같은 줄에서 바로 옆에 있는 칸 */
export const besides = (bay: Bay): Bay[] => BAYS.filter(({ row, at }) => row === bay.row && Math.abs(at - bay.at) === 1);

/** 주차장에서 차가 다닐 수 있는 네모 [서, 남, 동, 북]. 마트 앞줄은 뺀다. */
export const YARD = [...at(X[1], 0), ...at(X[7], Y[3])] as [west: number, south: number, east: number, north: number];

/** 뒤로 들어가는 칸의 고임목. 칸의 안쪽 끝에서 바퀴가 닿는 면까지의 거리와 크기 */
export const BLOCK = { from: 0.95, long: 1.7, deep: 0.15, high: 0.11 };
/** 고임목에서 바퀴가 닿는 면 */
export const blockOf = (bay: Bay): Stop => {
  const out = -bay.long / 2 + BLOCK.from;
  return { a: spotIn(bay, out, -BLOCK.long / 2), b: spotIn(bay, out, BLOCK.long / 2) };
};

/** 화단의 둘레. 첫 변이 차가 다니는 쪽이다. */
export const GARDENS: readonly Pt[][] = [[at(X[1], 0), at(X[1], Y[4]), at(-1.9, Y[4]), at(-0.4, 0)]];
/** 마트 앞에 걸어 다니는 자리. 건물 쪽은 벽 밑까지 넣는다. */
export const PLAZA: readonly Pt[] = [at(-1.9, Y[4]), at(X[7], Y[4]), at(X[7] + 0.4, Y[4] + 8), at(-1.2, Y[4] + 8)];

/** 바퀴가 걸리는 턱: 고임목과, 길 쪽 화단의 연석 */
export const STOPS: readonly Stop[] = [...BAYS.filter(({ kind }) => kind === 'reverse').map(blockOf), { a: at(X[1], 0), b: at(X[1], Y[4]) }];

/** 장애인 전용 칸 옆에서 마트로 건너가는 길의 흰 띠 */
export const WALK: readonly [Pt, Pt][] = [0.3, 1.2, 2.1, 3, 3.9, 4.8].map((y) => [at(WALKWAY, Y[3] + y), at(WALKWAY + 1.4, Y[3] + y)]);

/** 나무와 등을 세울 자리. 등은 길 쪽으로 팔을 뻗는다. */
export const TREES: readonly Pt[] = [2.2, 9.4, 16.2, 23, 29.8, 40.6].map((y) => at(GARDEN / 2, y));
export const LAMPS: readonly { p: Pt; turn: number }[] = [5.8, 19.6, 35.2].map((y) => ({ p: at(GARDEN / 2 + 0.5, y), turn: EAST }));

/** 아스팔트를 깐 넓이. 드나드는 길은 도로 밑까지 이어 둔다. */
export const PAVED: readonly Pt[][] = [
  [at(X[1], 0), at(X[7], 0), at(X[7], Y[4]), at(X[1], Y[4])],
  [at(X[7], Y[2]), at(X[7] + 4, Y[2] - 1.4), at(X[7] + 4, Y[3] + 1.4), at(X[7], Y[3])],
];
/** 도로에서 들어오는 길의 가운데 선 */
export const GATE: readonly [Pt, Pt] = [at(X[7], (Y[2] + Y[3]) / 2), at(X[7] + 4, (Y[2] + Y[3]) / 2)];

/** 줄마다 앞에 있는 길의 가운데 선 */
const LANES: Record<number, readonly [Pt, Pt]> = Object.fromEntries(
  ROWS.map(({ from, along, heading }, row) => {
    const middle = AISLE / 2;
    if (along === 'x') return [row, [at(X[1], from[1] - middle), at(X[7], from[1] - middle)]];
    const x = row === 0 || heading === EAST ? from[0] + (row === 0 ? CURBSIDE.wide : SQUARE.long) + middle : from[0] - middle;
    return [row, [at(x, 0), at(x, Y[3])]];
  }),
);
export const laneOf = ({ row }: Bay): readonly [Pt, Pt] => LANES[row];

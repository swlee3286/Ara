/**
 * 세워 둔 차의 채점. 100점에서 시작해 깎고 80점 이상이면 합격이다.
 *
 * 선 밟음, 주차 브레이크, 2분마다의 감점과 합격 점수는 기능시험의 직각주차(도로교통법 시행규칙 별표 24)를 따른다.
 * 연석, 기어, 비뚤어짐, 치우침은 이 연습에서 더한 것이다.
 */
import { BODY, type Gear, type Obstacle } from '../car/car';
import type { Bay, BayKind } from '../map/lot';
import { restOf, spotOf, type Spot } from './path';

export const FULL = 100;
export const PASS = 80;

export type SlipId = 'crash' | 'line' | 'curb' | 'brake' | 'slow' | 'gear' | 'skew' | 'side';

/** 항목마다의 이름과 깎는 방법. only가 있으면 그 주차에서만 본다. */
export const SLIPS: Record<SlipId, { name: string; rule: string; only?: BayKind }> = {
  crash: { name: '부딪힘', rule: '다른 차나 벽, 사람에게 부딪히면 실격' },
  line: { name: '선 밖으로 나감', rule: '다 세웠을 때 차가 칸의 선 밖으로 나가 있으면 10점' },
  curb: { name: '연석에 닿음', rule: '바퀴가 연석에 닿으면 10점', only: 'parallel' },
  brake: { name: '주차 브레이크 안 걺', rule: '주차 브레이크를 걸지 않고 시동을 끄면 10점' },
  slow: { name: '시간이 오래 걸림', rule: '2분이 지날 때마다 10점' },
  gear: { name: '기어를 P에 안 둠', rule: '기어를 P에 두지 않고 시동을 끄면 5점' },
  skew: { name: '비뚤어짐', rule: '칸과 3도 넘게 비뚤어지면 5점, 7도가 넘으면 10점' },
  side: { name: '한쪽으로 치우침', rule: '칸 가운데에서 25cm 넘게 치우치면 5점', only: 'reverse' },
};

/** 감점 하나. 실격이면 points는 0이다. */
export interface Slip {
  id: SlipId;
  points: number;
  /** 어떻게 해서 깎였는지 */
  why: string;
}

/** 주차하는 동안 있었던 일 */
export interface Story {
  /** 처음 움직인 뒤 지난 시간(초) */
  seconds: number;
  /** 앞으로 가다가 뒤로, 뒤로 가다가 앞으로 바꾼 횟수 */
  turns: number;
  /** 처음으로 부딪힌 것 */
  crash: Obstacle | null;
  /** 연석에 닿았는지 */
  curb: boolean;
}
export const fresh = (): Story => ({ seconds: 0, turns: 0, crash: null, curb: false });

/** 세워 둔 차에서 칸의 선까지 남은 거리(m)와 비뚤어진 각도(라디안). 선 밖으로 나간 쪽은 0보다 작다. */
export interface Fit {
  left: number;
  right: number;
  front: number;
  back: number;
  turn: number;
}

export interface Marks {
  score: number;
  passed: boolean;
  /** 부딪혀서 실격했는지 */
  failed: boolean;
  slips: Slip[];
  fit: Fit;
}

/** 봐주는 크기: 선 밖으로 나간 거리(m), 한쪽으로 치우친 거리(m), 비뚤어진 각도(도), 걸린 시간(초) */
export const LIMIT = { out: 0.04, side: 0.25, skew: [3, 7], seconds: 120 };
const degrees = 180 / Math.PI;

export function fitOf(bay: Bay, { u, v, turn }: Spot): Fit {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const corners = [BODY.front, -BODY.back].flatMap((f) => [BODY.side, -BODY.side].map((left) => [u + restOf(bay) + c * f - s * left, v + s * f + c * left]));
  const [us, vs] = [corners.map(([out]) => out), corners.map(([, left]) => left)];
  return { left: bay.wide / 2 - Math.max(...vs), right: bay.wide / 2 + Math.min(...vs), front: bay.long / 2 - Math.max(...us), back: bay.long / 2 + Math.min(...us), turn };
}

const WHAT: Partial<Record<Obstacle, string>> = { car: '다른 차에', person: '사람에게' };
const cm = (m: number): number => Math.round(Math.abs(m) * 100);
const lasted = (seconds: number): string => `${Math.floor(seconds / 60)}분 ${Math.floor(seconds % 60)}초`;

/** 시동을 끈 차를 채점한다. */
export function grade(bay: Bay, car: { x: number; y: number; heading: number; gear: Gear; parking: boolean }, { seconds, crash, curb }: Story): Marks {
  const fit = fitOf(bay, spotOf(bay, car));
  const slips: Slip[] = [];
  const mark = (id: SlipId, points: number, why: string) => slips.push({ id, points, why });
  if (crash) mark('crash', 0, `${WHAT[crash] ?? '벽이나 기둥에'} 부딪혔어요. 진짜 시험이면 바로 실격이에요.`);
  const sides = [['왼쪽', fit.left], ['오른쪽', fit.right], ['앞쪽', fit.front], ['뒤쪽', fit.back]] as const;
  const [side, left] = sides.reduce((worst, one) => (one[1] < worst[1] ? one : worst));
  if (left < -LIMIT.out) mark('line', 10, `차의 ${side}이 선 밖으로 ${cm(left)}cm 나갔어요.`);
  if (curb && bay.kind === 'parallel') mark('curb', 10, '바퀴가 연석에 닿았어요. 타이어와 휠이 상할 수 있어요.');
  if (!car.parking) mark('brake', 10, '시동을 끄기 전에 주차 브레이크(Space)를 걸어야 해요.');
  const late = Math.floor(seconds / LIMIT.seconds);
  if (late) mark('slow', late * 10, `${lasted(seconds)} 걸렸어요. 2분이 지날 때마다 10점씩 깎여요.`);
  if (car.gear !== 'P') mark('gear', 5, '시동을 끄기 전에 기어를 P(1)에 두어야 해요.');
  const skew = Math.abs(fit.turn) * degrees;
  if (skew > LIMIT.skew[0]) mark('skew', skew > LIMIT.skew[1] ? 10 : 5, `칸과 ${Math.round(skew)}도 비뚤어졌어요.`);
  if (bay.kind === 'reverse' && left >= -LIMIT.out && Math.abs(fit.left - fit.right) / 2 > LIMIT.side) mark('side', 5, `왼쪽은 ${cm(fit.left)}cm, 오른쪽은 ${cm(fit.right)}cm 남았어요.`);
  const score = Math.max(0, FULL - slips.reduce((sum, { points }) => sum + points, 0));
  return { score, passed: score >= PASS && !crash, failed: crash !== null, slips, fit };
}

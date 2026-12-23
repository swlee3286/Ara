/** 걷거나 서 있는 사람의 팔다리 각도(라디안). 화면 코드를 쓰지 않는다. */
import type { Person } from '../traffic/people';
import { JOINT } from './person-shape';

/** 앞으로 들면 +. ankle은 정강이에 견준 발의 각도, lift는 발이 땅에 닿도록 몸을 올리거나 내리는 거리(모형의 크기로, m) */
export interface Pose {
  hip: [left: number, right: number];
  knee: [left: number, right: number];
  ankle: [left: number, right: number];
  shoulder: [left: number, right: number];
  elbow: [left: number, right: number];
  /** 고개를 왼쪽으로 돌린 각도와 든 각도, 몸을 앞으로 숙인 각도 */
  yaw: number;
  nod: number;
  lean: number;
  lift: number;
}

const degrees = Math.PI / 180;
const TURN = Math.PI * 2;
const THIGH = JOINT.hip - JOINT.knee;
const SHIN = JOINT.knee - JOINT.ankle;
/** 발목에서 뒤꿈치와 앞꿈치까지 */
const HEEL = -0.07;
const TOE = 0.18;

/** 한 바퀴 도는 t가 at에 가까울 때만 커지는 봉우리 */
const bump = (t: number, at: number, wide: number): number => Math.exp(-((((t - at + 2.5) % 1 - 0.5) / wide) ** 2));

/** 한 다리. t가 0일 때 발뒤꿈치가 땅에 닿고 0.6까지 딛고 있다가 앞으로 옮긴다. foot은 땅에 견준 발의 각도 */
function leg(t: number, go: number): { hip: number; knee: number; foot: number } {
  return {
    hip: (go * (7 + 22 * Math.cos(t * TURN)) + (1 - go) * 1) * degrees,
    knee: (go * (5 + 50 * bump(t, 0.73, 0.115) + 9 * bump(t, 0.14, 0.07)) + (1 - go) * 2) * degrees,
    foot: go * (15 * bump(t, 0, 0.07) - 34 * bump(t, 0.6, 0.085) - 12 * bump(t, 0.75, 0.08)) * degrees,
  };
}

/** 골반에서 발의 가장 낮은 점까지의 높이 */
function reach({ hip, knee, foot }: ReturnType<typeof leg>): number {
  const [c, s] = [Math.cos(foot), Math.sin(foot)];
  const low = Math.min(HEEL * s, TOE * s) - JOINT.ankle * c;
  return THIGH * Math.cos(hip) + SHIN * Math.cos(hip - knee) - low;
}

const smooth = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** 천천히 이쪽저쪽을 보는 값(-1~1) */
const wander = (t: number): number => Math.sin(t) * 0.6 + Math.sin(t * 1.7 + 2) * 0.4;

/** time은 서 있는 동안 몸을 조금씩 움직이는 시계(초), phone이면 오른손에 든 전화기를 본다. */
export function poseOf({ phase, speed, look, age, shock }: Pick<Person, 'phase' | 'speed' | 'look' | 'age' | 'shock'>, time: number, phone: boolean): Pose {
  const go = smooth(0.05, 0.4, speed);
  const legs = [leg(phase, go), leg((phase + 0.5) % 1, go)] as const;
  const [l, r] = legs;
  const swing = Math.cos(phase * TURN) * go;
  const own = time * 0.45 + look * 0.013;
  const idle = 1 - go;
  const calm = age === 'old' ? 0.7 : 1;
  const shoulder: Pose['shoulder'] = [(2 - 19 * swing * calm) * degrees, (2 + 19 * swing * calm) * degrees];
  const elbow: Pose['elbow'] = [(8 + go * 12 - 12 * swing) * degrees, (8 + go * 12 + 12 * swing) * degrees];
  let nod = (wander(own * 0.7) * 3 * idle - (age === 'old' ? 6 : 0)) * degrees;
  let yaw = wander(own) * 34 * idle * degrees;
  if (phone) {
    shoulder[1] = (24 + 2 * swing) * degrees;
    elbow[1] = (96 - 2 * swing) * degrees;
    nod = -20 * degrees;
    yaw *= 0.1;
  }
  if (shock > 0) {
    // 놀라서 두 팔을 앞으로 든다.
    const up = smooth(0, 0.4, shock);
    for (const i of [0, 1]) {
      shoulder[i] += (48 * degrees - shoulder[i]) * up;
      elbow[i] += (70 * degrees - elbow[i]) * up;
    }
  }
  return {
    hip: [l.hip, r.hip],
    knee: [l.knee, r.knee],
    ankle: [l.foot - l.hip + l.knee, r.foot - r.hip + r.knee],
    shoulder,
    elbow,
    yaw,
    nod,
    lean: ((age === 'old' ? 9 : 1.5) + go * 1.5 + wander(own * 1.3) * idle) * degrees,
    lift: Math.max(reach(l), reach(r)) - JOINT.hip,
  };
}

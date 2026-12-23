/** 걷거나 서 있는 사람의 팔다리 각도(라디안). 화면 코드를 쓰지 않는다. */
import type { Person } from '../traffic/people';
import { JOINT, TALL } from './person-shape';

/** 앞으로 들면 +. ankle은 정강이에 견준 발의 각도, lift는 엉덩이가 곧게 섰을 때보다 올라간 거리(모형의 크기로, m) */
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
/** 한 바퀴(두 걸음)에 나아가는 거리(m). 키의 0.82배 */
const STRIDE = 0.82 * TALL;
/** 발목에서 뒤꿈치와 앞꿈치까지 */
const HEEL = -0.07;
const TOE = 0.13;
/** 발을 디딜 때 발목이 엉덩이보다 앞서는 거리와, 한 바퀴 가운데 디디고 있는 몫 */
const REACH = 0.31;
const STANCE = 0.6;
/** 디딜 때 앞꿈치를 든 각도와 뗄 때 뒤꿈치를 든 각도 */
const LAND = 14 * degrees;
const PUSH = -52 * degrees;

const smooth = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** 발을 딛고 있는 동안 발목의 자리(엉덩이 바로 아래가 0)와 발의 각도. 발은 땅의 한 자리에 머물러 있다. */
function planted(t: number): [x: number, z: number, foot: number] {
  const foot = LAND * smooth(0.09, 0, t) + PUSH * smooth(0.34, STANCE, t) ** 1.3;
  // 디딘 뒤에는 뒤꿈치를, 뗄 때는 앞꿈치를 축으로 돈다.
  const pivot = foot > 0 ? HEEL : TOE;
  const [c, s] = [Math.cos(foot), Math.sin(foot)];
  return [REACH - STRIDE * t + pivot - pivot * c - JOINT.ankle * s, JOINT.ankle * c - pivot * s, foot];
}
const LIFTED = planted(STANCE);
const LANDED = planted(0);

/** 한 바퀴의 t에서 발목의 자리와 발의 각도. t가 0일 때 뒤꿈치가 땅에 닿는다. */
function ankleAt(t: number): [x: number, z: number, foot: number] {
  if (t < STANCE) return planted(t);
  const u = (t - STANCE) / (1 - STANCE);
  // 옮기는 발은 천천히 떠나 빠르게 지나가서 천천히 닿는다.
  const [x0, z0, f0] = LIFTED;
  const [x1, z1, f1] = LANDED;
  return [mix(x0, x1, smooth(-0.08, 0.96, u) ** 0.92), mix(z0, z1, smooth(0, 0.75, u)) + 0.035 * Math.sin(Math.PI * u) ** 2, mix(f0, f1, smooth(0, 0.8, u))];
}

/** 엉덩이 높이가 high일 때 발목이 그 자리에 오게 하는 각도. go는 걷는 정도(0~1)이고 0이면 곧게 선다. */
function leg(t: number, go: number, high: number): { hip: number; knee: number; foot: number } {
  const [x, z, foot] = ankleAt(t);
  const [dx, dz] = [x * go, high - mix(JOINT.ankle, z, go)];
  const d = Math.min(Math.hypot(dx, dz), (THIGH + SHIN) * 0.9995);
  const knee = Math.PI - Math.acos((THIGH ** 2 + SHIN ** 2 - d * d) / (2 * THIGH * SHIN));
  return { hip: Math.atan2(dx, dz) + Math.acos((THIGH ** 2 + d * d - SHIN ** 2) / (2 * THIGH * d)), knee, foot: foot * go };
}

/** 천천히 이쪽저쪽을 보는 값(-1~1) */
const wander = (t: number): number => Math.sin(t) * 0.6 + Math.sin(t * 1.7 + 2) * 0.4;

/** time은 서 있는 동안 몸을 조금씩 움직이는 시계(초), phone이면 오른손에 든 전화기를 본다. */
export function poseOf({ phase, speed, look, age, shock }: Pick<Person, 'phase' | 'speed' | 'look' | 'age' | 'shock'>, time: number, phone: boolean): Pose {
  const go = smooth(0.05, 0.4, speed);
  // 두 발이 함께 닿아 있을 때 가장 낮고, 한 발로 서 있을 때 가장 높다.
  const high = mix(JOINT.hip - 0.002, 0.853 + 0.02 * Math.cos((phase - 0.3) * 2 * TURN), go);
  const [l, r] = [leg(phase, go, high), leg((phase + 0.5) % 1, go, high)];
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
    lift: high - JOINT.hip,
  };
}

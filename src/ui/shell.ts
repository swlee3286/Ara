/** 차 안의 치수와 색. 운전자의 눈이 (0, 0, 0)이고 x는 앞, y는 왼쪽, z는 위이다. */
import { Matrix4, Vector3 } from 'three';
import { rgb } from '../map/mesh';
import { place, type Look, type Vec } from './model';

const degrees = Math.PI / 180;

/** 뒷바퀴 축 바닥에서 잰 눈의 자리 */
export const EYE = { x: 1.25, y: 0.37, z: 1.2 };
/** 앞을 볼 때 시선. 운전석이 왼쪽이라 살짝 오른쪽 아래를 본다. */
export const GAZE = { yaw: -3 * degrees, pitch: -4.5 * degrees };
/** 화면에서 반듯한 네모로 보이게 시선과 마주 보는 쪽 */
export const FACE: Vec = [-Math.cos(GAZE.yaw) * Math.cos(GAZE.pitch), -Math.sin(GAZE.yaw) * Math.cos(GAZE.pitch), -Math.sin(GAZE.pitch)];

/** 문 안쪽 면의 자리와 차의 한가운데, 반쪽 폭 */
export const [LEFT, RIGHT] = [0.46, -1.2];
export const MIDDLE = (LEFT + RIGHT) / 2;
export const HALF = (LEFT - RIGHT) / 2;
/** 차 안의 한가운데. 벽과 지붕은 이쪽을 본다. */
export const HEART = new Vector3(-0.2, MIDDLE, -0.15);

/** 앞유리가 놓인 평면: x와 z에 곱하는 값과 그 합. 이보다 크면 바깥이다. */
export const GLASS = { x: 0.6251, z: 0.7805, at: 0.459 };

export type MirrorName = 'room' | 'left' | 'right';

/** 거울 유리의 가운데 자리와 크기, 모서리의 둥글기 */
export const MIRRORS: Record<MirrorName, { at: Vec; w: number; h: number; round: number }> = {
  room: { at: [0.482, -0.2565, 0.1385], w: 0.23, h: 0.059, round: 0.019 },
  left: { at: [0.86, 0.624, -0.151], w: 0.185, h: 0.118, round: 0.034 },
  right: { at: [1.12, -0.93, -0.19], w: 0.255, h: 0.16, round: 0.045 },
};

/**
 * 계기판과 가운데 화면을 덮은 긴 유리. s는 계기판 가운데에서 오른쪽으로 잰 거리이다.
 * 계기판 쪽은 거의 곧게 서 있고, bend 사이에서 휘어 가운데 화면은 운전자 쪽을 본다(turn).
 */
export const SLAB = { x: 0.655, z: -0.2765, tall: 0.153, from: -0.19, to: 0.555, lean: 8 * degrees, turn: [2 * degrees, 14 * degrees], bend: [0.19, 0.265] } as const;

/** 긴 유리에서 오른쪽으로 s, 위로 t만큼 간 자리. 유리 앞으로 lift만큼 띄운다. */
export function onSlab(s: number, t = 0, lift = 0): Vector3 {
  const { p, face, up } = slabFrame(s);
  return p.addScaledVector(up, t).addScaledVector(face, lift);
}

function slabFrame(s: number): { p: Vector3; face: Vector3; up: Vector3 } {
  const { x, z, lean, turn: [a, b], bend: [from, to] } = SLAB;
  const k = (b - a) / (to - from);
  const on = Math.min(to, Math.max(from, s));
  const angle = a + k * (on - from);
  const p = new Vector3(x, 0, z);
  const go = (length: number, way: number) => p.add(new Vector3(-Math.sin(way) * length, -Math.cos(way) * length, 0));
  go(Math.min(s, from), a);
  if (on > from) p.add(new Vector3((Math.cos(angle) - Math.cos(a)) / k, -(Math.sin(angle) - Math.sin(a)) / k, 0));
  if (s > to) go(s - to, b);
  const face = new Vector3(-Math.cos(angle) * Math.cos(lean), Math.sin(angle) * Math.cos(lean), Math.sin(lean));
  return { p, face, up: new Vector3(Math.cos(angle) * Math.sin(lean), -Math.sin(angle) * Math.sin(lean), Math.cos(lean)) };
}

const screen = (s: number, w: number, h: number) => ({ at: place(slabFrame(s).p, slabFrame(s).face).multiply(new Matrix4().makeTranslation(0, 0, 0.0004)), w, h });
/** 긴 유리 속의 두 화면. 가운데 화면은 네비게이션 글자를 알아볼 수 있게 큼직하다. */
export const CLUSTER = screen(0, 0.341, 0.1134);
export const SCREEN = screen(0.413, 0.264, 0.141);

const look = (hex: string, finish: Look['finish']): Look => ({ color: rgb(hex), finish });
export const LOOKS = {
  /** 위쪽의 검은 가죽과 아래쪽의 갈색 가죽 */
  top: look('#312f2e', 'leather'),
  tan: look('#8a6b52', 'leather'),
  holes: look('#8a6b52', 'holes'),
  /** 단단한 검은 플라스틱과 고무, 어두운 틈 */
  dark: look('#232323', 'soft'),
  rubber: look('#161616', 'soft'),
  hole: look('#070707', 'cloth'),
  /** 장식 나무, 은은한 금속, 반짝이는 검은 판 */
  wood: look('#7a5439', 'wood'),
  metal: look('#c4c5c4', 'metal'),
  steel: look('#7d7f80', 'metal'),
  gloss: look('#0b0b0c', 'gloss'),
  /** 지붕과 기둥을 싼 천, 바닥 깔개 */
  liner: look('#c3beb4', 'cloth'),
  carpet: look('#2a2826', 'cloth'),
  thread: look('#b5a795', 'cloth'),
} satisfies Record<string, Look>;

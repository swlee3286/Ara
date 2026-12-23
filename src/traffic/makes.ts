/** 다른 차의 종류와 크기, 색. 움직임을 셈할 때와 모양을 그릴 때 함께 쓴다. */
import type { Road } from '../map/types';

/**
 * 뒷바퀴 축에서 앞뒤 범퍼까지, 반쪽 폭, 앞뒤 바퀴 사이, 높이, 바퀴 반지름(m), 출발할 때 붙는 힘(m/s²).
 * mini: 경차, truck: 1톤 트럭, taxi: 지붕에 등을 단 택시, bus: 시내버스
 */
export const MAKES = {
  mini: { front: 3.02, back: 0.58, side: 0.8, base: 2.4, tall: 1.5, wheel: 0.29, pull: 1.6 },
  sedan: { front: 3.72, back: 1.1, side: 0.92, base: 2.82, tall: 1.46, wheel: 0.33, pull: 1.9 },
  suv: { front: 3.62, back: 1.0, side: 0.93, base: 2.74, tall: 1.68, wheel: 0.36, pull: 1.8 },
  van: { front: 4.02, back: 1.1, side: 0.98, base: 3.08, tall: 1.8, wheel: 0.35, pull: 1.6 },
  truck: { front: 3.78, back: 1.32, side: 0.87, base: 2.6, tall: 1.97, wheel: 0.31, pull: 1.4 },
  taxi: { front: 3.72, back: 1.1, side: 0.92, base: 2.82, tall: 1.46, wheel: 0.33, pull: 2 },
  bus: { front: 8.05, back: 2.85, side: 1.24, base: 5.4, tall: 3.2, wheel: 0.48, pull: 1.1 },
} as const;
export type Make = keyof typeof MAKES;

type Weights<T extends string> = readonly (readonly [T, number])[];

const COMMON: Weights<Make> = [['sedan', 32], ['suv', 33], ['mini', 13], ['van', 8], ['truck', 9], ['taxi', 5]];
/** 버스는 큰길에만 다닌다. */
const WIDE: Weights<Make> = [...COMMON, ['bus', 5]];

/** 우리나라에서 흔한 차 색 */
const PAINTS: Weights<string> = [
  ['#eceeee', 30],
  ['#17191c', 18],
  ['#53585e', 17],
  ['#a9adb1', 11],
  ['#24344f', 7],
  ['#3e6d9c', 3],
  ['#8d1f24', 4],
  ['#4d5a4a', 3],
  ['#b9ae98', 3],
  ['#d9b23c', 1],
];
const OWN: Partial<Record<Make, Weights<string>>> = {
  taxi: [['#dd7a22', 5], ['#d4d7d9', 3], ['#eceeee', 2]],
  bus: [['#2f6fb3', 4], ['#3f9a55', 4], ['#c8463c', 1]],
  truck: [['#2f5fa8', 5], ['#eceeee', 5], ['#a9adb1', 1]],
};

function draw<T extends string>(random: () => number, weights: Weights<T>): T {
  let left = random() * weights.reduce((sum, [, w]) => sum + w, 0);
  return (weights.find(([, w]) => (left -= w) <= 0) ?? weights[0])[0];
}

export const pickMake = (random: () => number, { cls, lanes }: Road): Make => draw(random, (cls === 'secondary' || cls === 'tertiary') && Math.max(...lanes) >= 2 ? WIDE : COMMON);
export const pickPaint = (random: () => number, make: Make): string => draw(random, OWN[make] ?? PAINTS);

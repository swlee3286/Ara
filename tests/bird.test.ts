/** 주차 연습에서 위에서 본 그림: 지도의 자리가 그림의 제자리에 놓이는지 */
import { describe, expect, it } from 'vitest';
import { matrixOf, type Look } from '../src/ui/bird';

/** 지도의 자리가 그림에서 놓이는 픽셀 */
const on = (look: Look, ratio: number, [x, y]: readonly number[]) => {
  const [a, b, c, d, e, f] = matrixOf(look, ratio);
  return [a * x + c * y + e, b * x + d * y + f];
};

describe('위에서 본 그림', () => {
  it.each([0, 0.7, Math.PI / 2, -2.4])('차가 %s라디안으로 서 있어도 차의 앞이 위로, 왼쪽이 왼쪽으로 간다', (up) => {
    const look: Look = { p: [120, -45], up, scale: 20, x: 150, y: 140 };
    const near = (spot: readonly number[], x: number, y: number) => {
      const [px, py] = on(look, 2, spot);
      expect(px).toBeCloseTo(x * 2, 6);
      expect(py).toBeCloseTo(y * 2, 6);
    };
    near(look.p, 150, 140);
    // 앞으로 3m는 60픽셀 위이다.
    near([120 + Math.cos(up) * 3, -45 + Math.sin(up) * 3], 150, 80);
    near([120 - Math.sin(up) * 2, -45 + Math.cos(up) * 2], 110, 140);
  });
});

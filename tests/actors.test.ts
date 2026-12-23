/** 다른 차와 사람을 그리는 모양과, 앞과 거울에 나눠 담는 규칙 */
import { Box3, type BufferAttribute } from 'three';
import { describe, expect, it } from 'vitest';
import { carShape, type Shape } from '../src/actors/car-shape';
import { GRADES, type Grade } from '../src/actors/flock';
import { personShape } from '../src/actors/person-shape';
import { seenFrom, type View } from '../src/actors/view';
import { MAKES } from '../src/traffic/makes';

const degrees = Math.PI / 180;
const box = (shape: ReturnType<typeof personShape>): Box3 => new Box3().setFromBufferAttribute(shape.getAttribute('position') as BufferAttribute);
const faces = (shape: ReturnType<typeof personShape>): number => shape.getIndex()!.count / 3;
const each = <T>(make: (grade: Grade) => T): Record<Grade, T> => Object.fromEntries(GRADES.map((grade) => [grade, make(grade)])) as Record<Grade, T>;

describe('다른 차와 사람의 모양', () => {
  it('멀리서 볼 사람은 훨씬 가볍고 크기는 같다', () => {
    const shapes = each(personShape);
    expect(faces(shapes.far)).toBeLessThan(350);
    expect(faces(shapes.rough)).toBeLessThan(1300);
    const [fine, far] = [box(shapes.fine), box(shapes.far)];
    expect(far.max.z).toBeCloseTo(fine.max.z, 1);
    expect(far.min.z).toBeCloseTo(0, 2);
    for (const axis of ['x', 'y'] as const) expect(far.max[axis] - far.min[axis]).toBeGreaterThan((fine.max[axis] - fine.min[axis]) * 0.85);
  });

  it('차는 어느 모양이든 셈할 때 쓰는 크기에 맞는다', () => {
    for (const make of ['mini', 'sedan', 'suv', 'van', 'truck', 'bus'] as Shape[]) {
      const { front, back, side, tall } = MAKES[make];
      for (const grade of GRADES) {
        const shape = carShape(make, grade);
        const { min, max } = box(shape);
        const where = `${make} ${grade}`;
        if (grade === 'far') expect(faces(shape), where).toBeLessThan(650);
        expect(Math.abs(max.x - front), where).toBeLessThan(0.2);
        expect(Math.abs(min.x + back), where).toBeLessThan(0.1);
        // 사이드미러와 지붕 위에 딸린 것은 조금 더 나온다.
        expect(max.y - side, where).toBeGreaterThan(-0.02);
        expect(max.y - side, where).toBeLessThan(0.24);
        expect(Math.abs(max.z - tall), where).toBeLessThan(0.2);
        expect(Math.abs(min.z), where).toBeLessThan(0.02);
      }
    }
  });
});

describe('앞과 거울에 나눠 담기', () => {
  const view: View = { x: 100, y: 50, heading: 0.7, gaze: 0.7, half: 45 * degrees, camera: false };
  /** 차의 앞에서 왼쪽으로 angle도, d미터 떨어진 자리 */
  const at = (angle: number, d: number) => ({ x: view.x + Math.cos(view.heading + angle * degrees) * d, y: view.y + Math.sin(view.heading + angle * degrees) * d });

  it('앞의 것은 화면에, 뒤의 것은 거울에만 담는다', () => {
    for (const d of [20, 60, 180]) {
      for (const angle of [0, 30, -44]) expect([seenFrom('front', view, at(angle, d), 2), seenFrom('back', view, at(angle, d), 2)], `${angle}도 ${d}m`).toEqual([true, false]);
      for (const angle of [180, 160, -150]) expect([seenFrom('front', view, at(angle, d), 2), seenFrom('back', view, at(angle, d), 2)], `${angle}도 ${d}m`).toEqual([false, true]);
      expect(seenFrom('front', view, at(90, d), 2) || seenFrom('back', view, at(90, d), 2)).toBe(false);
    }
  });

  it('후방 카메라를 켜면 차 옆 뒤쪽의 것까지 담는다', () => {
    const film = { ...view, camera: true };
    for (const angle of [125, -130]) expect([seenFrom('back', view, at(angle, 12), 1), seenFrom('back', film, at(angle, 12), 1)], `${angle}도`).toEqual([false, true]);
    expect(seenFrom('back', film, at(60, 12), 1)).toBe(false);
  });

  it('바로 옆의 것은 양쪽에 다 담고, 고개를 돌리면 옆의 것이 화면에 담긴다', () => {
    expect([seenFrom('front', view, at(90, 1.5), 3), seenFrom('back', view, at(90, 1.5), 3)]).toEqual([true, true]);
    expect(seenFrom('front', { ...view, gaze: view.heading + 70 * degrees }, at(100, 40), 2)).toBe(true);
    // 크기가 있는 것은 가장자리에 걸치기만 해도 담는다.
    expect([seenFrom('front', view, at(50, 60), 2), seenFrom('front', view, at(50, 60), 10)]).toEqual([false, true]);
  });
});

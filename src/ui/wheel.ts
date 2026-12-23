/** 핸들. 가운데가 (0, 0, 0)이고 x는 오른쪽, y는 위, z는 운전자 쪽이다. */
import { Matrix4, Vector3, type BufferGeometry } from 'three';
import { MeshBuilder, rgb } from '../map/mesh';
import type { Pt } from '../map/types';
import type { MarkName, Marks } from './labels';
import { bar, curve, net, oval, pad, rim, roundRect, stitches, type Look, type Vec } from './model';
import { LOOKS } from './shell';

const { top: leather, dark, rubber, hole, metal, steel, gloss, thread } = LOOKS;
const GRIP: Look = { ...leather, finish: 'holes' };
const BAND: Look = { color: rgb('#8f8d89'), finish: 'leather' };

const R = 0.183;
const TAU = Math.PI * 2;
/** 손이 닿는 자리는 조금 굵다. */
const thick = (a: number): number => {
  const near = (at: number) => Math.exp(-(((((a - at + Math.PI * 3) % TAU) - Math.PI) / 0.3) ** 2));
  return 0.0148 + 0.0028 * (near(0.6) + near(Math.PI - 0.6));
};
/** 테의 겉면. a는 오른쪽에서 시계 반대 방향으로 잰 자리, b는 단면을 도는 각도로 0이 바깥, π/2가 운전자 쪽이다. */
const onRim = (a: number, b: number, more = 0): Vector3 => {
  const r = thick(a) + more;
  return new Vector3((R + r * Math.cos(b)) * Math.cos(a), (R + r * Math.cos(b)) * Math.sin(a), r * 1.12 * Math.sin(b));
};
const range = (from: number, to: number, steps: number): number[] => Array.from({ length: steps + 1 }, (_, i) => from + ((to - from) * i) / steps);

/** 가죽 네 조각을 이어 감싼 테. 손이 닿는 양옆의 가죽에는 작은 구멍이 나 있다. */
function rimOf(mesh: MeshBuilder): void {
  const sides = 18;
  const wrap = (from: number, to: number, look: Look, more = 0) => net(mesh, range(from, to, Math.max(2, Math.round((to - from) / 0.056))).map((a) => Array.from({ length: sides }, (_, j) => onRim(a, (j / sides) * TAU, more))), look, { ring: true });
  const joints = [-0.38, 0.98, Math.PI - 0.98, Math.PI + 0.38, TAU - 0.38];
  joints.slice(1).forEach((to, i) => wrap(joints[i] + 0.004, to - 0.004, i % 2 ? leather : GRIP));
  // 조각이 만나는 자리의 파인 금
  for (const a of joints.slice(1)) wrap(a - 0.0045, a + 0.0045, hole, -0.0007);
  // 핸들이 얼마나 돌아갔는지 알아보기 쉽게 맨 위에 두른 가는 띠
  wrap(Math.PI / 2 - 0.031, Math.PI / 2 + 0.031, BAND, 0.0005);

  // 안쪽에서 가죽을 맞대어 꿰맨 자리: 가는 금 위를 비스듬히 건너는 실
  const seam = 2.42;
  bar(mesh, range(0, TAU, 160).slice(0, -1).map((a) => onRim(a, seam, -0.0002).toArray() as Vec), 0.0009, 0.0007, hole, { sides: 5, closed: true });
  const count = 168;
  for (let k = 0; k < count; k++) {
    const a = (k / count) * TAU;
    const path = [onRim(a - 0.0075, seam - 0.2, 0.0004), onRim(a, seam, 0.0011), onRim(a + 0.0075, seam + 0.2, 0.0004)];
    stitches(mesh, path, () => onRim(a, seam).sub(onRim(a, seam, -0.01)), thread, { long: 0.0032, wide: 0.0013, gap: 0.0029 });
  }
}

const at = (x: number, y: number, z: number): Matrix4 => new Matrix4().makeTranslation(x, y, z);

/** 꼭짓점을 둥글린 다각형 둘레 */
function blob(points: readonly Pt[], steps = 5): (inset: number) => Pt[] {
  const closed = curve([points[points.length - 1], ...points, points[0], points[1]], steps).slice(steps, -steps - 1);
  const [cx, cy] = [0, 1].map((k) => closed.reduce((s, p) => s + p[k], 0) / closed.length);
  return (inset) =>
    closed.map(([x, y]): Pt => {
      const d = Math.hypot(x - cx, y - cy) || 1;
      return [x - ((x - cx) / d) * inset, y - ((y - cy) / d) * inset];
    });
}

/** 옆으로 뻗은 살과 그 위의 단추. way는 오른쪽(1)인지 왼쪽(-1)인지 */
function spoke(mesh: MeshBuilder, marks: Marks, way: 1 | -1): void {
  const flip = (points: Pt[]): Pt[] => (way === 1 ? points : points.map(([x, y]): Pt => [-x, y]).reverse());
  pad(mesh, at(0, 0, 0.0035), blob(flip([[0.05, -0.043], [0.11, -0.036], [0.174, -0.03], [0.178, 0.012], [0.12, 0.027], [0.05, 0.036]])), leather, { depth: 0.022, bevel: 0.007, dome: 0.003 });
  const pod = blob(flip([[0.077, -0.031], [0.112, -0.027], [0.15, -0.021], [0.153, 0.008], [0.115, 0.0195], [0.077, 0.024]]));
  bar(mesh, pod(-0.001).map(([x, y]): Vec => [x, y, 0.0068]), 0.0013, 0.0018, metal, { sides: 8, closed: true });
  pad(mesh, at(0, 0, 0.0084), pod, gloss, { depth: 0.01, bevel: 0.0016, dome: 0.0014 });
  const button = (x: number, y: number, w: number, h: number, name: MarkName, size: number) => {
    pad(mesh, at(x * way, y, 0.0104), roundRect(w, h, Math.min(w, h) * 0.28, 3), dark, { depth: 0.003, bevel: 0.0009, dome: 0.0005 });
    marks.push({ name, at: at(x * way, y, 0.0113), size });
  };
  // 위아래로 굴리는 단추와 그 위아래의 표시
  const roller = 0.1135 * way;
  bar(mesh, range(0, Math.PI, 9).map((a): Vec => [roller, Math.cos(a) * 0.0088 - 0.0025, 0.0085 + Math.sin(a) * 0.0062]), 0.0046, 0.0014, metal, { up: [1, 0, 0], sides: 8, n: 4 });
  marks.push({ name: way === 1 ? 'plus' : 'resume', at: at(roller, 0.0125, 0.0105), size: way === 1 ? 0.0085 : 0.0068 }, { name: way === 1 ? 'minus' : 'set', at: at(roller, -0.0185, 0.0103), size: way === 1 ? 0.0085 : 0.0068 });
  const [near, far] = way === 1 ? (['voice', 'phone'] as const) : (['cruise', 'lane'] as const);
  button(0.09, 0.008, 0.0155, 0.0125, near, 0.0095);
  button(0.09, -0.0125, 0.0155, 0.0125, way === 1 ? 'mode' : 'star', way === 1 ? 0.0066 : 0.009);
  button(0.137, -0.0045, 0.0165, 0.0165, far, 0.0105);
  // 살 뒤로 솟은 변속 패들
  pad(mesh, at(0.137 * way, 0.014, -0.0235), blob(flip([[0.0, -0.045], [0.012, -0.04], [0.0165, 0.016], [0.006, 0.0255], [-0.0085, 0.021], [-0.01, -0.04]])), steel, { depth: 0.004, bevel: 0.0014, dome: 0.0008 });
  marks.push({ name: way === 1 ? 'plus' : 'minus', at: at(0.1395 * way, 0.0265, -0.0225), size: 0.0078 });
}

export function buildWheel(): { shape: BufferGeometry; marks: Marks } {
  const mesh = new MeshBuilder();
  const marks: Marks = [];
  rimOf(mesh);
  for (const way of [1, -1] as const) spoke(mesh, marks, way);

  // 에어백이 든 가운데 덮개와 둘레의 틈, 그 바깥의 은은한 테
  const cover = oval(0.142, 0.112, 3.6, 48, 0.16);
  pad(mesh, at(0, -0.004, 0.0085), (inset) => cover(inset - 0.0085), dark, { depth: 0.045, bevel: 0.007 });
  rim(mesh, at(0, -0.004, 0.0088), [[cover(-0.0042), -0.0006], [cover(-0.0034), 0.0011], [cover(-0.0016), 0.0013], [cover(-0.0008), -0.0008]], metal);
  pad(mesh, at(0, -0.004, 0.0078), (inset) => cover(inset - 0.0008), hole, { depth: 0.002, bevel: 0.0004 });
  pad(mesh, at(0, -0.004, 0.0172), cover, leather, { depth: 0.012, bevel: 0.0085, dome: 0.0055 });
  marks.push({ name: 'ara', at: at(0, 0.0075, 0.0229), size: 0.0125 }, { name: 'airbag', at: at(0, -0.039, 0.0203), size: 0.0062 });

  // 아래로 뻗은 살. 가운데가 뚫린 금속 테가 있다.
  pad(mesh, at(0, 0, 0.0015), blob([[-0.034, -0.052], [-0.036, -0.12], [-0.054, -0.174], [0.054, -0.174], [0.036, -0.12], [0.034, -0.052]]), leather, { depth: 0.02, bevel: 0.006 });
  bar(mesh, blob([[-0.019, -0.07], [-0.02, -0.12], [-0.031, -0.158], [0.031, -0.158], [0.02, -0.12], [0.019, -0.07]])(0).map(([x, y]): Vec => [x, y, 0.0022]), 0.0024, 0.0022, metal, { sides: 10, closed: true });
  pad(mesh, at(0, 0, 0.0021), blob([[-0.017, -0.072], [-0.018, -0.12], [-0.028, -0.156], [0.028, -0.156], [0.018, -0.12], [0.017, -0.072]]), gloss, { depth: 0.002, bevel: 0.0005 });
  bar(mesh, [[0, 0, -0.012], [0, 0, -0.07]], 0.052, 0.052, rubber, { up: [0, 1, 0], sides: 24 });
  return { shape: mesh.build(), marks };
}

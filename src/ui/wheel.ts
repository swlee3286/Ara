/** 핸들. 가운데가 (0, 0, 0)이고 x는 오른쪽, y는 위, z는 운전자 쪽이다. */
import { Matrix4, Vector3, type BufferGeometry } from 'three';
import { MeshBuilder, rgb } from '../map/mesh';
import type { Pt } from '../map/types';
import { bar, curve, net, oval, pad, roundRect, stitches, type Look, type Vec } from './model';

const LEATHER: Look = { color: rgb('#2f3237'), finish: 'leather' };
const COVER: Look = { color: rgb('#34373c'), finish: 'soft' };
const GLOSS: Look = { color: rgb('#0d0f12'), finish: 'gloss' };
const METAL: Look = { color: rgb('#c9cdd2'), finish: 'metal' };
const THREAD: Look = { color: rgb('#a7abb0'), finish: 'cloth' };
const WHITE: Look = { color: rgb('#e4e7ea'), finish: 'leather' };
const SIGN: Look = { color: rgb('#d5d9dd'), finish: 'cloth' };

const R = 0.183;
const TAU = Math.PI * 2;
/** 손이 닿는 자리는 조금 굵다. */
const thick = (a: number): number => {
  const near = (at: number) => Math.exp(-(((((a - at + Math.PI * 3) % TAU) - Math.PI) / 0.3) ** 2));
  return 0.0152 + 0.0026 * (near(0.62) + near(Math.PI - 0.62));
};
const onRim = (a: number, b: number, r = thick(a)): Vector3 => new Vector3((R + r * Math.cos(b)) * Math.cos(a), (R + r * Math.cos(b)) * Math.sin(a), r * 1.12 * Math.sin(b));

function rimOf(mesh: MeshBuilder): void {
  const [n, m] = [112, 16];
  net(mesh, Array.from({ length: n }, (_, i) => Array.from({ length: m }, (_, j) => onRim((i / n) * TAU, (j / m) * TAU))), LEATHER, { ring: true, loop: true });
  // 안쪽을 따라가는 바느질
  const seam = Array.from({ length: 241 }, (_, i) => onRim((i / 240) * TAU, 2.35, thick((i / 240) * TAU) + 0.0002));
  stitches(mesh, seam, (i) => onRim((i / 240) * TAU, 2.35).sub(onRim((i / 240) * TAU, 2.35, 0)), THREAD, { long: 0.0048, wide: 0.0012, gap: 0.009 });
  // 핸들이 얼마나 돌아갔는지 알아보기 쉽게 맨 위에 두른 띠
  const band = Array.from({ length: 9 }, (_, i) => Math.PI / 2 - 0.055 + (i / 8) * 0.11);
  net(mesh, band.map((a) => Array.from({ length: m }, (_, j) => onRim(a, (j / m) * TAU, thick(a) + 0.0006))), WHITE, { ring: true });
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

export function buildWheel(): BufferGeometry {
  const mesh = new MeshBuilder();
  rimOf(mesh);

  // 가운데 덮개와 둘레의 파인 금, 동그란 표
  const cover = oval(0.158, 0.132, 3, 44, 0.24);
  pad(mesh, at(0, -0.002, 0.018), cover, COVER, { depth: 0.05, bevel: 0.013, dome: 0.008 });
  const badge = oval(0.034, 0.024, 2, 28);
  pad(mesh, at(0, 0.002, 0.0268), badge, METAL, { depth: 0.004, bevel: 0.0012 });
  pad(mesh, at(0, 0.002, 0.0274), (inset) => badge(inset + 0.0022), GLOSS, { depth: 0.002, bevel: 0.0008, dome: 0.0008 });

  // 옆으로 뻗은 살과 그 위의 단추
  for (const way of [1, -1]) {
    const flip = (points: Pt[]): Pt[] => (way === 1 ? points : points.map(([x, y]): Pt => [-x, y]).reverse());
    pad(mesh, at(0, 0, 0.004), blob(flip([[0.05, -0.034], [0.11, -0.031], [0.172, -0.024], [0.176, 0.006], [0.12, 0.018], [0.05, 0.024]])), GLOSS, { depth: 0.02, bevel: 0.004 });
    const edge = blob(flip([[0.052, -0.037], [0.11, -0.034], [0.174, -0.027], [0.178, 0.009], [0.12, 0.021], [0.052, 0.027]]))(0);
    bar(mesh, edge.map(([x, y]): Vec => [x, y, 0.0035]), 0.0016, 0.0022, METAL, { sides: 8, closed: true });
    const button = (x: number, y: number, w: number, h: number) => {
      pad(mesh, at(x * way, y, 0.0062), roundRect(w, h, Math.min(w, h) * 0.32, 4), COVER, { depth: 0.004, bevel: 0.0012, dome: 0.0008 });
      return (points: [number, number, number, number][]) => {
        for (const [dx, dy, sw, sh] of points) pad(mesh, at(x * way + dx, y + dy, 0.0074), roundRect(sw, sh, 0.0002, 1), SIGN, { depth: 0.0004, bevel: 0.0001 });
      };
    };
    button(0.107, 0.0065, 0.026, 0.013)([[0, 0, 0.007, 0.0014], [0, 0, 0.0014, way === 1 ? 0.0014 : 0.007]]);
    button(0.107, -0.0175, 0.026, 0.013)([[0, 0, 0.007, 0.0014]]);
    button(0.14, -0.006, 0.018, 0.026)([[0, 0.0035, 0.005, 0.0012], [0, -0.0035, 0.005, 0.0012]]);
  }
  // 아래로 뻗은 두 갈래 살
  for (const way of [1, -1]) {
    bar(mesh, curve<Vec>([[0.022 * way, -0.055, 0.002], [0.026 * way, -0.1, -0.001], [0.036 * way, -0.172, -0.001]], 5), 0.0095, 0.006, METAL, { up: [0, 0, 1], sides: 12, n: 2.8 });
  }
  pad(mesh, at(0, -0.172, 0.001), blob([[-0.044, -0.008], [0.044, -0.008], [0.034, 0.012], [-0.034, 0.012]]), GLOSS, { depth: 0.012, bevel: 0.003 });
  return mesh.build();
}

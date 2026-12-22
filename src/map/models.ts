/** 가로등 하나의 모양. 같은 모양을 여러 곳에 찍어 그린다. */
import type { BufferGeometry } from 'three';
import { MeshBuilder, rgb, shade } from './mesh';

const POLE = rgb('#a3a9ad');
const HEAD = rgb('#5b6167');
const LENS = rgb('#f2f0e6');

/** 기둥은 (0, 0)에 서고 등은 x쪽으로 뻗는다. */
export function lampShape(): BufferGeometry {
  const mesh = new MeshBuilder();
  mesh.tube([[0, 0, 0], [0, 0, 0.7]], [0.13, 0.125], 10, shade(POLE, 0.8));
  mesh.tube([[0, 0, 0.7], [0, 0, 7.6], [0.08, 0, 7.95], [0.32, 0, 8.2], [0.75, 0, 8.36], [2.05, 0, 8.52]], [0.09, 0.058, 0.052, 0.046, 0.042, 0.036], 8, POLE);
  mesh.box([2.42, 0, 8.46], 0, 0.42, 0.13, 0.09, { color: HEAD, top: shade(HEAD, 1.2) });
  mesh.box([2.44, 0, 8.44], 0, 0.36, 0.1, 0.02, { color: LENS, bottom: true });
  return mesh.build();
}

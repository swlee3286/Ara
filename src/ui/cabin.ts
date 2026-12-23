/** 움직이지 않는 차 안쪽을 한 모양으로 모은다. */
import type { BufferGeometry } from 'three';
import { MeshBuilder } from '../map/mesh';
import { dashboard } from './dash';
import { behind, front, sideOf } from './doors';
import type { Marks } from './labels';

/** 대시보드, 앞기둥, 양쪽 문, 나머지로 나눈 모양과, 거기에 붙일 글자와 그림. 눈에 들어오는 조각만 골라 그릴 수 있다. */
export function buildCabin(): { parts: BufferGeometry[]; marks: Marks } {
  const mesh = new MeshBuilder();
  const marks: Marks = [];
  const ends = [
    dashboard,
    front,
    (m: MeshBuilder, k: Marks) => sideOf(m, k, 1),
    (m: MeshBuilder, k: Marks) => sideOf(m, k, -1),
    ...behind,
  ].map((make) => {
    make(mesh, marks);
    return mesh.triangles;
  });
  return { parts: mesh.split(ends), marks };
}

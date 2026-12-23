/** 움직이지 않는 차 안쪽을 한 모양으로 모은다. */
import type { BufferGeometry } from 'three';
import { MeshBuilder } from '../map/mesh';
import { dashboard } from './dash';
import { behind, front, sideOf } from './doors';
import type { Marks } from './labels';

/** 앞을 볼 때 보이는 것, 왼쪽 문, 오른쪽 문, 나머지로 나눈 모양과, 거기에 붙일 글자와 그림 */
export function buildCabin(): { parts: BufferGeometry[]; marks: Marks } {
  const mesh = new MeshBuilder();
  const marks: Marks = [];
  const ends: number[] = [];
  const makes = [
    () => {
      dashboard(mesh, marks);
      front(mesh, marks);
    },
    () => sideOf(mesh, marks, 1),
    () => sideOf(mesh, marks, -1),
    () => behind(mesh, marks),
  ];
  for (const make of makes) {
    make();
    ends.push(mesh.triangles);
  }
  return { parts: mesh.split(ends), marks };
}

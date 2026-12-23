/** 주차 연습에서 세울 칸을 알려 주는 표시: 노랗게 칠한 바닥과 그 위에 뜬 화살표 */
import { Mesh, type Material } from 'three';
import { spotIn, type Bay } from './lot';
import { MeshBuilder, rgb } from './mesh';
import type { Pt } from './types';

const YELLOW = rgb('#f7b500');
/** 바닥과 테두리의 진하기, 테두리의 폭(m) */
const FILL = 0.3;
const EDGE = { ink: 0.92, wide: 0.14 };
/** 화살표의 끝과 어깨, 꼭대기의 높이(m). 옆에 선 차의 지붕보다 높고, 칸에 들어온 내 차에는 닿지 않는다. */
const ARROW = { tip: 2, neck: 2.75, top: 3.45, head: 0.44, shaft: 0.17 };

/** 바닥에 칠할 것. 진하기는 무늬 자리의 가로값에 담는다. */
function paint(bay: Bay): MeshBuilder {
  const mesh = new MeshBuilder();
  const patch = (back: number, right: number, front: number, left: number, ink: number) => {
    const at = ([x, y]: Pt) => mesh.vertex([x, y, 0], [0, 0, 1], ink, 0, YELLOW, 0);
    const [a, b, c, d] = [at(spotIn(bay, back, right)), at(spotIn(bay, front, right)), at(spotIn(bay, front, left)), at(spotIn(bay, back, left))];
    mesh.triangle(a, b, c);
    mesh.triangle(a, c, d);
  };
  const [f, s, e] = [bay.long / 2, bay.wide / 2, EDGE.wide];
  patch(-f + e, -s + e, f - e, s - e, FILL);
  patch(-f, -s, f, -s + e, EDGE.ink);
  patch(-f, s - e, f, s, EDGE.ink);
  patch(-f, -s + e, -f + e, s - e, EDGE.ink);
  patch(f - e, -s + e, f, s - e, EDGE.ink);
  return mesh;
}

/** 뾰족한 끝부터 위로 고리들을 이은 화살표. 그늘진 쪽도 눈에 띄게, 모두 하늘을 보는 것처럼 밝힌다. */
function arrow({ p: [x, y] }: Bay): MeshBuilder {
  const mesh = new MeshBuilder();
  const { tip, neck, top, head, shaft } = ARROW;
  const sides = 20;
  const rings = ([[0.01, tip], [head, neck], [shaft, neck], [shaft, top], [0.01, top]] as const).map(([radius, z]) =>
    Array.from({ length: sides + 1 }, (_, k) => {
      const [c, s] = [Math.cos((k / sides) * Math.PI * 2), Math.sin((k / sides) * Math.PI * 2)];
      return mesh.vertex([x + c * radius, y + s * radius, z], [c * 0.35, s * 0.35, 0.937], 0, 0, YELLOW, 0);
    }),
  );
  for (let i = 1; i < rings.length; i++) {
    for (let k = 0; k < sides; k++) {
      mesh.triangle(rings[i - 1][k], rings[i - 1][k + 1], rings[i][k + 1]);
      mesh.triangle(rings[i - 1][k], rings[i][k + 1], rings[i][k]);
    }
  }
  return mesh;
}

export class Target {
  readonly ground: Mesh;
  readonly arrow: Mesh;
  /** 그림자를 드리우는 것 */
  readonly caster: Mesh;
  private shown: number | null = null;

  constructor(skins: Record<'ground' | 'arrow' | 'caster', Material>) {
    const mesh = (skin: Material) => Object.assign(new Mesh(undefined, skin), { visible: false, matrixAutoUpdate: false, frustumCulled: false });
    [this.ground, this.arrow, this.caster] = [mesh(skins.ground), mesh(skins.arrow), mesh(skins.caster)];
  }

  /** 세울 칸을 보인다. null이면 치운다. 바뀐 것이 있으면 true */
  show(bay: Bay | null): boolean {
    const id = bay?.id ?? null;
    if (id === this.shown) return false;
    this.shown = id;
    const { ground, arrow: sign, caster } = this;
    if (bay) {
      ground.geometry.dispose();
      sign.geometry.dispose();
      ground.geometry = paint(bay).build();
      sign.geometry = caster.geometry = arrow(bay).build();
    }
    for (const mesh of [ground, sign, caster]) mesh.visible = bay !== null;
    return true;
  }
}

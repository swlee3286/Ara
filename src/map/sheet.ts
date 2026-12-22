/**
 * 평평한 땅을 그릴 조각 고르기.
 *
 * 땅은 여러 켜가 겹쳐 있다. 맨 위 켜부터 거꾸로 그리고 한 번 칠한 점은 다시 칠하지 않게 해서,
 * 아무리 많이 겹쳐도 한 점을 한 번만 칠한다. 그래서 켜의 순서는 지키면서 차 가까이에 있는 조각만 골라 담는다.
 */
import { BufferAttribute, DynamicDrawUsage, type BufferGeometry } from 'three';
import type { Ground } from './ground';

const TILE = 128;

interface Layer {
  range: number;
  /** 여러 구역에 걸친 큰 조각. 늘 그린다. */
  wide: number[];
  tiles: { x: number; y: number; index: number[] }[];
}

export class Sheet {
  readonly geometry: BufferGeometry;
  private readonly stack: Layer[] = [];
  private readonly index: BufferAttribute;

  constructor({ mesh, layers }: Ground) {
    this.geometry = mesh.build();
    const position = this.geometry.getAttribute('position');
    const all = this.geometry.getIndex()!.array;
    let at = 0;
    for (const { end, range } of layers) {
      const wide: number[] = [];
      const tiles = new Map<string, Layer['tiles'][number]>();
      for (; at < end * 3; at += 3) {
        const corner = [all[at], all[at + 1], all[at + 2]];
        const xs = corner.map((i) => position.getX(i));
        const ys = corner.map((i) => position.getY(i));
        const size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
        if (range === Infinity || size > TILE) {
          wide.push(...corner);
          continue;
        }
        const [i, j] = [xs, ys].map((v) => Math.floor((v[0] + v[1] + v[2]) / 3 / TILE));
        const key = `${i},${j}`;
        let tile = tiles.get(key);
        if (!tile) tiles.set(key, (tile = { x: (i + 0.5) * TILE, y: (j + 0.5) * TILE, index: [] }));
        tile.index.push(...corner);
      }
      this.stack.unshift({ range, wide: upsideDown(wide), tiles: [...tiles.values()] });
    }
    this.index = new BufferAttribute(new Uint32Array(all.length), 1).setUsage(DynamicDrawUsage);
    this.geometry.setIndex(this.index);
  }

  /** 차 둘레의 조각만 골라 맨 위 켜부터 늘어놓는다. */
  update(x: number, y: number, reach: number): void {
    const { array } = this.index;
    let count = 0;
    const put = (list: number[]) => {
      array.set(list, count);
      count += list.length;
    };
    for (const { range, wide, tiles } of this.stack) {
      for (const tile of tiles) if (Math.hypot(tile.x - x, tile.y - y) < range * reach + TILE) put(tile.index);
      put(wide);
    }
    this.geometry.setDrawRange(0, count);
    this.index.clearUpdateRanges();
    this.index.addUpdateRange(0, count);
    this.index.needsUpdate = true;
  }
}

/** 넓은 땅끼리도 겹치므로 나중에 담은 것이 먼저 오게 삼각형 순서를 뒤집는다. */
function upsideDown(index: number[]): number[] {
  const out: number[] = [];
  for (let i = index.length - 3; i >= 0; i -= 3) out.push(index[i], index[i + 1], index[i + 2]);
  return out;
}

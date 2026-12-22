/** 동네를 바둑판 구역으로 나눠 담는다. 구역마다 한 번에 그리고, 먼 구역은 그리지 않는다. */
import { MeshBuilder } from './mesh';

export const CELL = 256;

export class Cells<T> {
  readonly map = new Map<string, { x: number; y: number; value: T }>();

  constructor(private readonly make: () => T) {}

  at(x: number, y: number): T {
    const i = Math.floor(x / CELL);
    const j = Math.floor(y / CELL);
    const key = `${i},${j}`;
    let cell = this.map.get(key);
    if (!cell) this.map.set(key, (cell = { x: (i + 0.5) * CELL, y: (j + 0.5) * CELL, value: this.make() }));
    return cell.value;
  }
}

export const meshCells = (): Cells<MeshBuilder> => new Cells(() => new MeshBuilder());

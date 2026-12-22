/** 넓은 지도에서 가까운 것만 빨리 찾게 해 주는 바둑판 */
export class Grid<T> {
  private readonly cells = new Map<number, T[]>();

  constructor(private readonly size: number) {}

  add(item: T, x0: number, y0: number, x1: number, y1: number): void {
    this.visit(x0, y0, x1, y1, (key) => {
      const cell = this.cells.get(key);
      if (cell) cell.push(item);
      else this.cells.set(key, [item]);
    });
  }

  /** 상자에 닿는 칸에 든 것을 모두 돌려준다. 여러 칸에 걸친 것은 두 번 이상 나올 수 있다. */
  each(x0: number, y0: number, x1: number, y1: number, use: (item: T) => void): void {
    this.visit(x0, y0, x1, y1, (key) => this.cells.get(key)?.forEach(use));
  }

  private visit(x0: number, y0: number, x1: number, y1: number, use: (key: number) => void): void {
    const { size } = this;
    for (let i = Math.floor(x0 / size); i <= Math.floor(x1 / size); i++) {
      for (let j = Math.floor(y0 / size); j <= Math.floor(y1 / size); j++) use((i + 5000) * 10000 + j + 5000);
    }
  }
}

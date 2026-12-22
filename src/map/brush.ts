/** 무늬를 그리는 붓. 색과 함께 벽에서 튀어나온 정도와 유리 자리도 그린다. */
import { random } from './random';

/** 깊이 그림에서 1m가 뜻하는 밝기 차이 */
export const DEEP = 400;

export type Paint = string | CanvasGradient;

export interface WindowStyle {
  panes?: number;
  frame?: string;
  /** 유리를 얼마나 더 어둡게 할지 */
  dark?: number;
}

export interface Easel {
  /** 색 */
  face: CanvasRenderingContext2D;
  /** 튀어나온 정도 */
  deep: CanvasRenderingContext2D;
  /** 빨강은 유리인 정도, 초록은 유리마다 다른 번호 */
  shine: CanvasRenderingContext2D;
}

/** 미터 단위로 그리는 붓. 왼쪽 아래가 (0, 0)이고 위가 +이다. */
export class Brush {
  readonly ctx: CanvasRenderingContext2D;
  /** 그림판 한 변의 점 수 */
  readonly size: number;
  readonly next: () => number;

  constructor(
    private readonly easel: Easel,
    readonly w: number,
    readonly h: number,
    seed: number,
  ) {
    this.ctx = easel.face;
    this.size = this.ctx.canvas.width;
    this.next = random(seed);
    for (const c of [easel.face, easel.deep, easel.shine]) {
      const { width } = c.canvas;
      c.setTransform(width / w, 0, 0, -width / h, 0, width);
    }
    easel.deep.fillStyle = 'rgb(128,128,128)';
    easel.deep.fillRect(0, 0, w, h);
    easel.shine.fillStyle = '#000000';
    easel.shine.fillRect(0, 0, w, h);
  }

  fill(color: string): void {
    this.rect(0, 0, this.w, this.h, color);
  }

  rect(x: number, y: number, w: number, h: number, color: Paint): void {
    this.ctx.fillStyle = color;
    this.ctx.fillRect(x, y, w, h);
  }

  pick<T>(list: readonly T[]): T {
    return list[Math.floor(this.next() * list.length)];
  }

  range(a: number, b: number): number {
    return a + (b - a) * this.next();
  }

  /** 그림판 전체를 점마다 정한 색으로 채운다. */
  dots(color: (i: number) => readonly [number, number, number]): void {
    const image = this.ctx.createImageData(this.size, this.size);
    for (let i = 0; i < this.size ** 2; i++) {
      image.data.set(color(i), i * 4);
      image.data[i * 4 + 3] = 255;
    }
    this.ctx.putImageData(image, 0, 0);
  }

  /** 잔 알갱이. 가장자리를 넘는 알갱이는 반대쪽에도 그려 무늬가 끊기지 않게 한다. */
  grain(count: number, size: [number, number], colors: readonly string[]): void {
    const { ctx, w, h } = this;
    for (let i = 0; i < count; i++) {
      const [x, y, r] = [this.range(0, w), this.range(0, h), this.range(...size)];
      ctx.fillStyle = this.pick(colors);
      for (const dx of [-w, 0, w]) {
        for (const dy of [-h, 0, h]) {
          if (x + dx < -r || x + dx > w + r || y + dy < -r || y + dy > h + r) continue;
          ctx.beginPath();
          ctx.arc(x + dx, y + dy, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  text(text: string, x: number, y: number, height: number, color: string, maxWidth: number): void {
    const { ctx } = this;
    ctx.save();
    ctx.translate(x, y);
    // 위가 +인 좌표라서 글자만 다시 뒤집는다.
    ctx.scale(1, -1);
    ctx.font = `700 ${height}px 'Malgun Gothic', 'Apple SD Gothic Neo', 'Noto Sans KR', 'NanumGothic', sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(text, 0, 0, maxWidth);
    ctx.restore();
  }

  /** 벽보다 m만큼 튀어나오거나(+) 들어간(-) 자리 */
  raise(x: number, y: number, w: number, h: number, m: number): void {
    const tone = Math.max(0, Math.min(255, Math.round(128 + m * DEEP)));
    this.easel.deep.fillStyle = `rgb(${tone},${tone},${tone})`;
    this.easel.deep.fillRect(x, y, w, h);
  }

  /** 하늘이 비치는 유리. 칸마다 번호를 달아 조금씩 다른 쪽을 비추게 한다. */
  glass(x: number, y: number, w: number, h: number, amount = 1): void {
    this.easel.shine.fillStyle = `rgb(${Math.round(amount * 255)},${1 + Math.floor(this.next() * 254)},0)`;
    this.easel.shine.fillRect(x, y, w, h);
  }

  /** 위아래로 옅어지는 띠. from쪽이 진하다. */
  fade(x: number, from: number, w: number, to: number, color: string, strength: number): void {
    const g = this.ctx.createLinearGradient(0, from, 0, to);
    g.addColorStop(0, `rgba(${color},${strength})`);
    g.addColorStop(1, `rgba(${color},0)`);
    this.rect(x, Math.min(from, to), w, Math.abs(to - from), g);
  }

  /** 앞으로 튀어나온 네모. 아래에 그늘이 진다. */
  slab(x: number, y: number, w: number, h: number, color: Paint, m: number): void {
    this.fade(x, y, w, y - m * 1.6, '20,22,28', 0.42);
    this.rect(x, y, w, h, color);
    this.rect(x, y + h - 0.03, w, 0.03, 'rgba(255,255,255,0.4)');
    this.rect(x, y, w, 0.03, 'rgba(0,0,0,0.25)');
    this.raise(x, y, w, h, m);
  }

  window(x: number, y: number, w: number, h: number, { panes = 2, frame = '#e9ebec', dark = 0 }: WindowStyle = {}): void {
    const f = 0.05;
    this.raise(x - f, y - f, w + f * 2, h + f * 2, -0.08);
    this.rect(x - f, y - f, w + f * 2, h + f * 2, frame);
    const each = w / panes;
    for (let i = 0; i < panes; i++) this.pane(x + i * each + (i ? 0.025 : 0), y, each - (i ? 0.025 : 0) - (i < panes - 1 ? 0.025 : 0), h, dark);
    this.fade(x - f, y + h + f, w + f * 2, y + h - 0.2, '8,12,18', 0.6);
    this.fade(x - 0.05, y - f - 0.05, w + 0.1, y - f - 0.62, '70,62,52', 0.16);
    this.rect(x - 0.09, y - f - 0.05, w + 0.18, 0.05, '#dcdad4');
    this.raise(x - 0.09, y - f - 0.05, w + 0.18, 0.05, 0.04);
  }

  /** 유리 한 칸과 그 뒤로 보이는 방 안 */
  private pane(x: number, y: number, w: number, h: number, dark: number): void {
    const light = 19 + this.next() * 9 - dark * 0.3;
    const g = this.ctx.createLinearGradient(0, y + h, 0, y);
    g.addColorStop(0, `hsl(212 16% ${light - 6}%)`);
    g.addColorStop(1, `hsl(206 14% ${light + 7}%)`);
    this.rect(x, y, w, h, g);
    const kind = this.next();
    let amount = 1;
    if (kind < 0.26) {
      // 얇은 커튼
      const cover = this.pick([1, 1, 0.5]);
      const at = this.next() < 0.5 ? x : x + w * (1 - cover);
      this.rect(at, y, w * cover, h, 'rgba(222,220,212,0.62)');
      for (let k = 0; k < w * cover * 9; k++) this.rect(at + (k + this.next() * 0.5) / 9, y, 0.035, h, 'rgba(120,118,110,0.22)');
      amount = 0.75;
    } else if (kind < 0.4) {
      // 내려온 블라인드
      const drop = h * this.range(0.3, 0.95);
      this.rect(x, y + h - drop, w, drop, 'rgba(214,212,204,0.72)');
      for (let k = y + h - drop; k < y + h; k += 0.06) this.rect(x, k, w, 0.02, 'rgba(96,96,92,0.4)');
      amount = 0.7;
    }
    this.glass(x, y, w, h, amount);
  }
}

/** 이음매 없이 이어지는 부드러운 얼룩. 0~1 */
function blotches(size: number, cells: number, seed: number): Float32Array {
  const next = random(seed);
  const grid = Float32Array.from({ length: cells * cells }, next);
  const out = new Float32Array(size * size);
  const smooth = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < size; y++) {
    const fy = (y / size) * cells;
    const j = Math.floor(fy);
    const v = smooth(fy - j);
    for (let x = 0; x < size; x++) {
      const fx = (x / size) * cells;
      const i = Math.floor(fx);
      const u = smooth(fx - i);
      const at = (a: number, b: number) => grid[((j + b) % cells) * cells + ((i + a) % cells)];
      out[y * size + x] = (at(0, 0) * (1 - u) + at(1, 0) * u) * (1 - v) + (at(0, 1) * (1 - u) + at(1, 1) * u) * v;
    }
  }
  return out;
}

/** 여러 크기의 얼룩을 겹친 것. 0~1 */
export function cloudy(size: number, cells: readonly number[], seed: number): Float32Array {
  const out = new Float32Array(size * size);
  let total = 0;
  cells.forEach((n, i) => {
    const weight = 0.6 ** i;
    total += weight;
    const layer = blotches(size, n, seed + i * 77);
    for (let k = 0; k < out.length; k++) out[k] += layer[k] * weight;
  });
  for (let k = 0; k < out.length; k++) out[k] /= total;
  return out;
}

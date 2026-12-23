/** 계기판. 속도, 기어, 방향지시등, 경고등을 그림판에 그려 운전석에 붙인다. */
import { CanvasTexture, LinearFilter } from 'three';
import type { Gear, Side } from '../car/car';

const W = 768;
const H = 256;
export const FONT = "'Malgun Gothic', 'Apple SD Gothic Neo', 'Noto Sans KR', 'NanumGothic', sans-serif";
const GEARS: Gear[] = ['P', 'R', 'N', 'D'];

export interface Dials {
  /** 시속(km) */
  speed: number;
  gear: Gear;
  engine: boolean;
  belt: boolean;
  parking: boolean;
  /** 켜 둔 방향지시등과, 깜빡이는 순간에 불이 들어와 있는 쪽 */
  signal: Side | null;
  lit: Side | null;
}

/** 계기판에 보이는 것만 고른다. 차를 통째로 받아도 동네 지도처럼 큰 것이 딸려 오지 않게 하나씩 옮겨 적는다. */
export const faceOf = ({ speed, gear, engine, belt, parking, lit }: Dials) => ({ speed: Math.round(Math.abs(speed)), gear, engine, belt, parking, lit });
type Face = ReturnType<typeof faceOf>;

const COLORS = { back: '#0c1016', line: '#2a333e', ink: '#f4f7fa', dim: '#7c8894', faint: '#39434e', green: '#37e07a', red: '#ff5a4d', blue: '#58b7ff' };

/** 그림판 하나를 차 안 화면으로 쓴다. */
export class Screen {
  readonly texture: CanvasTexture;
  protected readonly ctx: CanvasRenderingContext2D;

  constructor(w: number, h: number) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    this.ctx = canvas.getContext('2d')!;
    this.texture = new CanvasTexture(canvas);
    this.texture.minFilter = LinearFilter;
    this.texture.generateMipmaps = false;
  }
}

export class Cluster extends Screen {
  private last = '';

  constructor() {
    super(W, H);
  }

  /** 바뀐 것이 있을 때만 다시 그린다. */
  show(dials: Dials): void {
    const face = faceOf(dials);
    const key = Object.values(face).join();
    if (key === this.last) return;
    this.last = key;
    this.paint(face);
    this.texture.needsUpdate = true;
  }

  private paint({ speed, gear, engine, belt, parking, lit }: Face): void {
    const { ctx } = this;
    ctx.fillStyle = COLORS.back;
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // 가운데: 둥근 속도 눈금과 숫자
    const [cx, cy, r] = [W / 2, H * 0.62, 124];
    const angle = (kmh: number) => Math.PI * (0.86 + (1.28 * Math.min(kmh, 120)) / 120);
    ctx.lineCap = 'round';
    ctx.lineWidth = 12;
    ctx.strokeStyle = COLORS.faint;
    ctx.beginPath();
    ctx.arc(cx, cy, r, angle(0), angle(120));
    ctx.stroke();
    if (engine && speed > 0) {
      ctx.strokeStyle = COLORS.blue;
      ctx.beginPath();
      ctx.arc(cx, cy, r, angle(0), angle(speed));
      ctx.stroke();
    }
    ctx.fillStyle = engine ? COLORS.ink : COLORS.dim;
    ctx.font = `700 118px ${FONT}`;
    ctx.fillText(String(speed), cx, cy - 4);
    ctx.fillStyle = COLORS.dim;
    ctx.font = `700 30px ${FONT}`;
    ctx.fillText('km/h', cx, cy + 72);

    // 왼쪽: 기어
    GEARS.forEach((g, i) => {
      const x = 76 + i * 46;
      const on = g === gear;
      if (on) {
        ctx.fillStyle = engine ? COLORS.blue : COLORS.faint;
        ctx.beginPath();
        ctx.roundRect(x - 23, 124, 46, 72, 10);
        ctx.fill();
      }
      ctx.fillStyle = on ? (engine ? '#06121d' : COLORS.ink) : COLORS.dim;
      ctx.font = `700 ${on ? 52 : 40}px ${FONT}`;
      ctx.fillText(g, x, 162);
    });

    this.arrow(214, 56, -1, lit === 'left');
    this.arrow(W - 214, 56, 1, lit === 'right');

    // 오른쪽: 경고등
    const lamps: [string, boolean][] = [['안전벨트', !belt], ['주차 브레이크', parking], ['시동 꺼짐', !engine]];
    // 핸들에 가리지 않게 가운데로 모은다.
    ctx.font = `700 24px ${FONT}`;
    lamps.forEach(([text, on], i) => {
      const y = 114 + i * 46;
      ctx.fillStyle = on ? COLORS.red : COLORS.line;
      ctx.beginPath();
      ctx.roundRect(W - 238, y - 19, 168, 38, 9);
      ctx.fill();
      ctx.fillStyle = on ? '#ffffff' : '#4a5663';
      ctx.fillText(text, W - 154, y + 1);
    });
  }

  private arrow(x: number, y: number, way: 1 | -1, on: boolean): void {
    const { ctx } = this;
    ctx.fillStyle = on ? COLORS.green : COLORS.line;
    ctx.beginPath();
    ctx.moveTo(x + way * 44, y);
    ctx.lineTo(x, y - 36);
    ctx.lineTo(x, y - 15);
    ctx.lineTo(x - way * 40, y - 15);
    ctx.lineTo(x - way * 40, y + 15);
    ctx.lineTo(x, y + 15);
    ctx.lineTo(x, y + 36);
    ctx.closePath();
    ctx.fill();
  }
}

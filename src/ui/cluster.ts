/** 계기판. 속도와 엔진 회전수, 기어, 방향지시등, 경고등을 그림판에 그려 운전석에 붙인다. */
import { CanvasTexture, LinearFilter } from 'three';
import type { Gear, Side } from '../car/car';
import { Gearbox } from '../sound/gearbox';

const W = 1024;
const H = 340;
export const FONT = "'Malgun Gothic', 'Apple SD Gothic Neo', 'Noto Sans KR', 'NanumGothic', sans-serif";
const GEARS: Gear[] = ['P', 'R', 'N', 'D'];

export interface Dials {
  /** 시속(km) */
  speed: number;
  /** 가속 페달을 밟은 깊이(0~1) */
  gas: number;
  gear: Gear;
  engine: boolean;
  belt: boolean;
  parking: boolean;
  /** 켜 둔 방향지시등과, 깜빡이는 순간에 불이 들어와 있는 쪽 */
  signal: Side | null;
  lit: Side | null;
}

/** 계기판에 보이는 것만 고른다. 차를 통째로 받아도 동네 지도처럼 큰 것이 딸려 오지 않게 하나씩 옮겨 적는다. */
export const faceOf = ({ speed, gear, engine, belt, parking, lit }: Omit<Dials, 'gas' | 'signal'>, rpm = 0) => ({ speed: Math.round(Math.abs(speed)), gear, engine, belt, parking, lit, rpm: Math.round(rpm / 50) * 50 });
type Face = ReturnType<typeof faceOf>;

const COLORS = { ink: '#f3f6f9', dim: '#8b96a2', faint: '#37414c', line: '#252c35', green: '#35e27c', red: '#ff4b3e', needle: '#ff5a3c', blue: '#5cb8ff' };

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

/** 둥근 눈금판: 가운데 자리와 반지름, 끝까지 돌았을 때의 값 */
interface Gauge {
  x: number;
  y: number;
  r: number;
  most: number;
}
const SPEED: Gauge = { x: 206, y: 178, r: 134, most: 200 };
const TURNS: Gauge = { x: W - 206, y: 178, r: 134, most: 8 };
/** 눈금이 시작하고 끝나는 각도 */
const [FROM, TO] = [Math.PI * 0.79, Math.PI * 2.21];
const angleOf = ({ most }: Gauge, v: number): number => FROM + (TO - FROM) * Math.min(1, Math.max(0, v / most));

export class Cluster extends Screen {
  private last = '';
  private painted = -Infinity;
  private readonly gearbox = new Gearbox();
  /** 1초에 많아야 이만큼 다시 그린다. */
  rate = 25;
  /** 움직이지 않는 눈금판. 시동이 꺼진 것과 켜진 것 */
  private readonly plates: HTMLCanvasElement[];

  constructor() {
    super(W, H);
    this.plates = [false, true].map((on) => {
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [W, H];
      plate(canvas.getContext('2d')!, on);
      return canvas;
    });
  }

  /** dt초가 지난 모습. 바뀐 것이 있을 때만 다시 그린다. */
  show(dials: Dials, dt: number): void {
    const { speed, gas, gear, engine } = dials;
    const motion = { speed: speed / 3.6, gas, gear, engine };
    if (dt > 0 && dt < 0.5) this.gearbox.advance(dt, motion);
    else this.gearbox.settle(motion);
    const face = faceOf(dials, this.gearbox.rpm);
    const key = Object.values(face).join();
    const now = performance.now();
    if (key === this.last || (dt > 0 && now - this.painted < 1000 / this.rate)) return;
    this.last = key;
    this.painted = now;
    this.paint(face);
    this.texture.needsUpdate = true;
  }

  private paint({ speed, gear, engine, belt, parking, lit, rpm }: Face): void {
    const { ctx } = this;
    ctx.drawImage(this.plates[engine ? 1 : 0], 0, 0);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (engine) {
      hand(ctx, SPEED, speed);
      hand(ctx, TURNS, rpm / 1000);
    }

    // 가운데: 큰 숫자 속도, 그 아래 기어
    const x = W / 2;
    ctx.fillStyle = engine ? COLORS.ink : COLORS.dim;
    ctx.font = `700 136px ${FONT}`;
    ctx.fillText(String(speed), x, 142);
    ctx.fillStyle = COLORS.dim;
    ctx.font = `600 25px ${FONT}`;
    ctx.fillText('km/h', x, 219);
    GEARS.forEach((g, i) => {
      const [at, on] = [x + (i - 1.5) * 52, g === gear];
      if (on) {
        ctx.fillStyle = engine ? '#1d6fb8' : COLORS.faint;
        ctx.beginPath();
        ctx.roundRect(at - 23, 242, 46, 52, 9);
        ctx.fill();
      }
      ctx.fillStyle = on ? '#ffffff' : COLORS.dim;
      ctx.font = `700 ${on ? 44 : 33}px ${FONT}`;
      ctx.fillText(g, at, 269);
    });

    arrow(ctx, x - 118, 42, -1, lit === 'left');
    arrow(ctx, x + 118, 42, 1, lit === 'right');
    if (!belt) beltLamp(ctx, x - 40, 42);
    if (parking) parkingLamp(ctx, x + 40, 42);
    const word = !engine ? '시동이 꺼져 있습니다' : !belt ? '안전벨트를 매십시오' : parking && gear !== 'P' ? '주차 브레이크를 푸십시오' : '';
    if (!word) return;
    ctx.fillStyle = '#3a1512';
    ctx.beginPath();
    ctx.roundRect(x - 168, 301, 336, 36, 8);
    ctx.fill();
    ctx.fillStyle = '#ffb3aa';
    ctx.font = `700 25px ${FONT}`;
    ctx.fillText(word, x, 320);
  }
}

/** 바탕과 두 눈금판, 연료와 물 온도, 달린 거리처럼 움직이지 않는 것 */
function plate(ctx: CanvasRenderingContext2D, on: boolean): void {
  const back = ctx.createLinearGradient(0, 0, 0, H);
  back.addColorStop(0, '#0b0e13');
  back.addColorStop(0.5, '#10151c');
  back.addColorStop(1, '#07090c');
  ctx.fillStyle = back;
  ctx.fillRect(0, 0, W, H);
  ctx.globalAlpha = on ? 1 : 0.34;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  gauge(ctx, SPEED, { small: 10, big: 20, word: 'km/h', red: 0 });
  gauge(ctx, TURNS, { small: 0.5, big: 1, word: 'x1000 r/min', red: 6.5 });
  // 눈금판 아래의 연료와 물 온도
  bars(ctx, SPEED.x, 'E', 'F', 0.72);
  bars(ctx, TURNS.x, 'C', 'H', 0.5);
  ctx.globalAlpha = 1;
}

function gauge(ctx: CanvasRenderingContext2D, dial: Gauge, { small, big, word, red }: { small: number; big: number; word: string; red: number }): void {
  const { x, y, r, most } = dial;
  const glow = ctx.createRadialGradient(x, y, r * 0.2, x, y, r * 1.12);
  glow.addColorStop(0, '#1a222d');
  glow.addColorStop(0.72, '#0d1218');
  glow.addColorStop(0.9, '#18202a');
  glow.addColorStop(1, 'rgba(10, 13, 18, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, r * 1.12, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#59646f';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(x, y, r, FROM, TO);
  ctx.stroke();
  if (red) {
    ctx.strokeStyle = COLORS.red;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(x, y, r - 6, angleOf(dial, red), TO);
    ctx.stroke();
  }
  for (let v = 0; v <= most + 1e-6; v += small) {
    const [a, main] = [angleOf(dial, v), Math.abs(v / big - Math.round(v / big)) < 1e-6];
    const [c, s] = [Math.cos(a), Math.sin(a)];
    ctx.strokeStyle = red && v >= red ? COLORS.red : main ? COLORS.ink : COLORS.dim;
    ctx.lineWidth = main ? 4 : 2;
    ctx.beginPath();
    ctx.moveTo(x + c * (r - 3), y + s * (r - 3));
    ctx.lineTo(x + c * (r - (main ? 19 : 12)), y + s * (r - (main ? 19 : 12)));
    ctx.stroke();
    if (!main) continue;
    ctx.fillStyle = red && v >= red ? COLORS.red : COLORS.ink;
    ctx.font = `600 ${most > 100 ? 21 : 25}px ${FONT}`;
    ctx.fillText(String(v), x + c * (r - 38), y + s * (r - 38));
  }
  ctx.fillStyle = COLORS.dim;
  ctx.font = `600 17px ${FONT}`;
  ctx.fillText(word, x, y + r * 0.42);
}

/** 바늘과 그 뒤를 따르는 빛 */
function hand(ctx: CanvasRenderingContext2D, dial: Gauge, v: number): void {
  const { x, y, r } = dial;
  const a = angleOf(dial, v);
  ctx.lineCap = 'butt';
  ctx.strokeStyle = 'rgba(92, 184, 255, 0.85)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(x, y, r + 5, FROM, a);
  ctx.stroke();
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(a);
  ctx.fillStyle = COLORS.needle;
  ctx.beginPath();
  ctx.moveTo(-r * 0.12, -4.5);
  ctx.lineTo(r - 8, -1.6);
  ctx.lineTo(r - 8, 1.6);
  ctx.lineTo(-r * 0.12, 4.5);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#1b2028';
  ctx.strokeStyle = '#59646f';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(x, y, 17, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

/** 눈금판 아래에 놓인 작은 막대 여덟 칸 */
function bars(ctx: CanvasRenderingContext2D, x: number, low: string, high: string, full: number): void {
  const y = 296;
  for (let k = 0; k < 8; k++) {
    ctx.fillStyle = (k + 0.5) / 8 < full ? COLORS.ink : COLORS.faint;
    ctx.fillRect(x - 47 + k * 12, y, 9, 8);
  }
  ctx.fillStyle = COLORS.dim;
  ctx.font = `600 17px ${FONT}`;
  ctx.fillText(low, x - 62, y + 5);
  ctx.fillText(high, x + 63, y + 5);
}

function arrow(ctx: CanvasRenderingContext2D, x: number, y: number, way: 1 | -1, on: boolean): void {
  ctx.fillStyle = on ? COLORS.green : COLORS.line;
  ctx.beginPath();
  for (const [a, b] of [[36, 0], [2, -30], [2, -13], [-32, -13], [-32, 13], [2, 13], [2, 30]]) ctx.lineTo(x + way * a, y + b);
  ctx.closePath();
  ctx.fill();
}

/** 벨트를 맨 사람 */
function beltLamp(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.fillStyle = COLORS.red;
  ctx.beginPath();
  ctx.arc(x, y - 17, 8.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.roundRect(x - 15, y - 6, 30, 28, [12, 12, 4, 4]);
  ctx.fill();
  ctx.strokeStyle = '#10151c';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(x - 13, y + 20);
  ctx.lineTo(x + 13, y - 4);
  ctx.stroke();
}

/** 동그라미 속의 P와 양옆의 활 모양 선 */
function parkingLamp(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.strokeStyle = ctx.fillStyle = COLORS.red;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(x, y, 17, 0, Math.PI * 2);
  ctx.stroke();
  for (const way of [0, Math.PI]) {
    ctx.beginPath();
    ctx.arc(x, y, 25, way - 0.75, way + 0.75);
    ctx.stroke();
  }
  ctx.font = `800 24px ${FONT}`;
  ctx.fillText('P', x + 0.5, y + 1);
}

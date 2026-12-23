/** 차 안 가운데 화면의 네비게이션. 차가 가는 쪽이 위로 오는 지도 위에 갈 길, 다음에 할 일, 제한속도를 그린다. */
import { LinearMipmapLinearFilter } from 'three';
import type { Guide, Where } from '../course/guide';
import { SHORT } from '../course/guide';
import type { Step } from '../course/route';
import { along } from '../map/geom';
import { widthOf } from '../map/marks';
import type { MapData, Pt } from '../map/types';
import { FONT, Screen } from './cluster';
import { ICONS } from './icons';

const W = 800;
const H = 432;
/** 아래쪽 띠의 높이 */
const BAR = 58;
/** 이만큼 다가가면 꺾는 곳에 화살표를 그린다(m). */
const SHOW = 260;

const COLORS = {
  ground: '#e9ece8',
  green: '#cbdfbd',
  water: '#a5cfe8',
  building: '#d5d9dc',
  casing: '#aab3bc',
  minor: '#ffffff',
  main: '#ffffff',
  service: '#dfe3e4',
  route: '#1f7bff',
  edge: '#0b469f',
  ink: '#1c2733',
  bar: '#141b24',
  dark: '#0d1219',
  box: '#0d57c4',
  red: '#e02a2a',
};

type Box = [x0: number, y0: number, x1: number, y1: number];

/** 한 덩어리로 그리는 선이나 면과, 그것이 차지하는 네모 */
interface Chunk {
  path: Path2D;
  box: Box;
  width: number;
}

class Layer {
  readonly chunks: Chunk[] = [];
  private readonly cells = new Map<string, Chunk>();

  /** size를 주면 가까이 있는 것끼리 묶는다. */
  add(pts: readonly (readonly number[])[], { close = false, width = 0, size = 0 }): void {
    const id = size ? `${Math.floor(pts[0][0] / size)},${Math.floor(pts[0][1] / size)},${width}` : '';
    let chunk = this.cells.get(id);
    if (!chunk) {
      chunk = { path: new Path2D(), box: [Infinity, Infinity, -Infinity, -Infinity], width };
      this.chunks.push(chunk);
      if (id) this.cells.set(id, chunk);
    }
    const { path, box } = chunk;
    pts.forEach(([x, y], i) => {
      if (i) path.lineTo(x, y);
      else path.moveTo(x, y);
      box[0] = Math.min(box[0], x);
      box[1] = Math.min(box[1], y);
      box[2] = Math.max(box[2], x);
      box[3] = Math.max(box[3], y);
    });
    if (close) path.closePath();
  }
}

/** 화면에 쓰는 거리 */
export function meters(d: number): string {
  if (d >= 1000) return `${(d / 1000).toFixed(1)}km`;
  return `${Math.max(0, Math.round(d / 10) * 10)}m`;
}

/** 화면에 쓰는 남은 거리와 시간. tail은 시간 뒤에 붙이는 말 */
export function toGo({ distance, seconds }: { distance: number; seconds: number }, tail = ''): string {
  return `${meters(distance)} · ${seconds < 30 ? '곧 도착' : `${Math.max(1, Math.round(seconds / 60))}분${tail}`}`;
}

/** 안내 상자에 적는 곳 이름 */
export const placeOf = ({ kind, name, road }: Step): string => (kind === 'arrive' ? name || '목적지' : name || (road ? `${road} 쪽` : '교차로'));

export class Navi extends Screen {
  private readonly layers = { green: new Layer(), water: new Layer(), service: new Layer(), building: new Layer(), minor: new Layer(), main: new Layer(), inside: new Layer() };
  private readonly names: { text: string; p: Pt; main: boolean }[] = [];
  private readonly icons = new Map<string, Path2D>();
  /** 운전한 시간(초). 해가 떠 있는 자리에 맞춰 오후 2시에 시작한다. */
  private passed = 0;
  private wait = Infinity;
  private zoom = 1.6;
  private shown = '';
  /** 1초에 다시 그리는 횟수 */
  rate = 15;
  /** 지도를 숨기고 다음에 할 일만 보여 줄지 */
  bare = false;

  constructor(private readonly map: MapData) {
    super(W, H);
    this.texture.generateMipmaps = true;
    this.texture.minFilter = LinearMipmapLinearFilter;
    this.texture.anisotropy = 4;
    const { green, water, service, building, minor, main, inside } = this.layers;
    for (const { kind, pts } of map.areas) {
      if (kind === 'wood' || kind === 'park' || kind === 'grass') green.add(pts, { close: true });
      if (kind === 'water') water.add(pts, { close: true });
    }
    for (const { kind, pts } of map.lines) {
      if (kind === 'stream') water.add(pts, { width: 6 });
      if (kind === 'service') service.add(pts, { width: 5, size: 256 });
    }
    for (const { pts } of map.buildings) building.add(pts, { close: true, size: 128 });
    const placed = new Map<string, Pt[]>();
    for (const road of [...map.roads].sort((a, b) => b.length - a.length)) {
      const big = road.cls === 'secondary' || road.cls === 'tertiary';
      (big ? main : minor).add(road.pts, { width: widthOf(road, map.laneWidth) });
      if (!road.name || road.link) continue;
      // 같은 이름은 어느 만큼 떨어뜨려 여러 번 적어 둔다.
      const n = Math.max(1, Math.round(road.length / 170));
      for (let i = 0; i < n; i++) {
        const { p } = along(road.pts, ((i + 0.5) * road.length) / n);
        const same = placed.get(road.name) ?? [];
        if (same.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 110)) continue;
        placed.set(road.name, [...same, [p[0], p[1]]]);
        this.names.push({ text: road.name, p: [p[0], p[1]], main: big });
      }
    }
    this.names.sort((a, b) => Number(b.main) - Number(a.main));
    for (const j of map.junctions) if (j.polygon.length > 2 && Math.abs(j.p[2]) < 0.5) inside.add(j.polygon, { close: true, size: 128 });
    this.ctx.lineJoin = 'round';
  }

  /** 화면을 그릴 때마다 부른다. dt는 지난 시간(초). now이면 바로 다시 그린다. */
  update(car: Where & { speed: number }, guide: Guide, road: string, dt: number, now = false): void {
    this.passed += dt;
    this.wait += dt;
    if (!now && this.wait < 1 / this.rate) return;
    // 서 있을 때는 바뀐 것이 없으면 다시 그리지 않는다.
    const key = [car.x.toFixed(1), car.y.toFixed(1), car.heading.toFixed(3), Math.floor(this.passed / 60), guide.goal?.p, Math.round(guide.progress), guide.limit, road].join();
    const settled = Math.abs(this.aim(car, guide) - this.zoom) < 0.01;
    if (!now && key === this.shown && settled) return;
    const step = Math.min(0.5, this.wait);
    this.shown = key;
    this.wait = 0;
    this.zoom += (this.aim(car, guide) - this.zoom) * (now ? 1 : 1 - Math.exp(-step * 1.6));
    this.paint(car, guide, road);
    this.texture.needsUpdate = true;
  }

  /** 빠를수록 멀리, 돌 곳이 가까우면 가까이 본다(1m를 몇 점으로 그리는지). */
  private aim({ speed }: { speed: number }, guide: Guide): number {
    const far = 1.75 - Math.min(1, Math.abs(speed) / 20) * 0.75;
    return guide.route && guide.distance < 140 ? Math.max(far, 2.3 - guide.distance / 140) : far;
  }

  private paint(car: Where, guide: Guide, road: string): void {
    if (this.bare) {
      this.plain(guide);
      this.bottom(guide, road);
      return;
    }
    const { ctx, zoom: k, layers } = this;
    const guided = guide.route !== null;
    const [cx, cy] = [guided ? W * 0.67 : W * 0.5, H * 0.66];
    const turn = Math.PI / 2 - car.heading;
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    /** 지도 좌표를 화면의 점으로 */
    const at = ([x, y]: readonly number[]): Pt => {
      const [dx, dy] = [x - car.x, y - car.y];
      return [cx + (dx * c - dy * s) * k, cy - (dx * s + dy * c) * k];
    };
    const reach = Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy)) / k;
    const near = ({ box }: Chunk) => box[0] < car.x + reach && box[2] > car.x - reach && box[1] < car.y + reach && box[3] > car.y - reach;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = COLORS.ground;
    ctx.fillRect(0, 0, W, H);
    ctx.setTransform(k * c, -k * s, -k * s, -k * c, cx - k * (car.x * c - car.y * s), cy + k * (car.x * s + car.y * c));
    ctx.lineCap = 'round';
    const fill = (layer: Layer, color: string) => {
      ctx.fillStyle = color;
      for (const chunk of layer.chunks) if (!chunk.width && near(chunk)) ctx.fill(chunk.path);
    };
    const stroke = (layer: Layer, color: string, more: number, min: number) => {
      ctx.strokeStyle = color;
      for (const chunk of layer.chunks) {
        if (!chunk.width || !near(chunk)) continue;
        ctx.lineWidth = Math.max(chunk.width, min / k) + more / k;
        ctx.stroke(chunk.path);
      }
    };
    fill(layers.green, COLORS.green);
    fill(layers.water, COLORS.water);
    stroke(layers.water, COLORS.water, 0, 6);
    stroke(layers.service, COLORS.service, 0, 5);
    fill(layers.building, COLORS.building);
    stroke(layers.minor, COLORS.casing, 4, 8);
    stroke(layers.main, COLORS.casing, 5, 13);
    stroke(layers.minor, COLORS.minor, 0, 8);
    stroke(layers.main, COLORS.main, 0, 13);
    fill(layers.inside, COLORS.main);
    if (guided) this.route(guide, k);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (guided && guide.step) this.bend(guide, at);
    // 글자가 비켜 갈 네모들
    const taken: Box[] = [[cx - 40, cy - 40, cx + 40, cy + 40], guided ? [0, 0, 306, 214] : [0, 0, 286, 78], [0, H - BAR - 112, 240, H - BAR]];
    this.signals(car, reach, at, guide, taken);
    const goal = guide.goal && at(guide.goal.p);
    if (goal) taken.push([goal[0] - 28, goal[1] - 70, goal[0] + 28, goal[1]]);
    this.labels(car, reach, at, taken);
    if (goal) this.flag(goal);
    this.arrow(cx, cy);
    this.panel(guide);
    this.bottom(guide, road);
  }

  /** 앞으로 갈 길 */
  private route(guide: Guide, k: number): void {
    const { ctx } = this;
    const { path } = guide.route!;
    ctx.beginPath();
    let far = 0;
    let begun = false;
    for (let i = 1; i < path.length && far < guide.progress + 900; i++) {
      const [a, b] = [path[i - 1], path[i]];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (far + length > guide.progress) {
        if (!begun) {
          const t = Math.max(0, guide.progress - far) / Math.max(0.01, length);
          ctx.moveTo(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t);
          begun = true;
        }
        ctx.lineTo(b[0], b[1]);
      }
      far += length;
    }
    for (const [color, width] of [[COLORS.edge, 17], [COLORS.route, 11]] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width / k;
      ctx.stroke();
    }
  }

  /** 다음에 꺾을 곳의 흰 화살표 */
  private bend(guide: Guide, at: (p: readonly number[]) => Pt): void {
    const { ctx } = this;
    const { step, route } = guide;
    if (!step || !route || step.kind === 'arrive' || guide.distance > SHOW) return;
    const end = (route.legs[step.leg + 1]?.from ?? step.at) + 14;
    const points: Pt[] = [];
    for (let d = Math.max(guide.progress + 6, step.at - 16); d <= end; d += 2) points.push(at(along(route.path, d).p));
    if (points.length < 3) return;
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 6;
    ctx.stroke();
    const [p, q] = [points[points.length - 3], points[points.length - 1]];
    const way = Math.atan2(q[1] - p[1], q[0] - p[0]);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    for (const [r, a] of [[15, 0], [14, 2.35], [14, -2.35]]) ctx.lineTo(q[0] + Math.cos(way + a) * r, q[1] + Math.sin(way + a) * r);
    ctx.fill();
  }

  /** 신호등이 있는 교차로 */
  private signals(car: Where, reach: number, at: (p: readonly number[]) => Pt, guide: Guide, taken: Box[]): void {
    const { ctx } = this;
    for (const { id, p, signal } of this.map.junctions) {
      if (!signal || Math.abs(p[0] - car.x) > reach || Math.abs(p[1] - car.y) > reach) continue;
      let [x, y] = at(p);
      // 꺾는 화살표를 가리지 않게 비켜 그린다.
      if (guide.step?.junction === id && guide.distance <= SHOW) {
        x += guide.step.kind === 'right' ? -44 : 44;
        y -= 32;
      }
      if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
      taken.push([x - 21, y - 9, x + 21, y + 9]);
      ctx.fillStyle = '#20262e';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(x - 21, y - 9, 42, 18, 9);
      ctx.fill();
      ctx.stroke();
      ['#ff5a4f', '#ffc933', '#3ddc6a'].forEach((color, i) => {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x + (i - 1) * 12.5, y, 5, 0, Math.PI * 2);
        ctx.fill();
      });
    }
  }

  private labels(car: Where, reach: number, at: (p: readonly number[]) => Pt, taken: Box[]): void {
    const { ctx } = this;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const seen = new Set<string>();
    for (const { text, p, main } of this.names) {
      if (seen.has(text) || Math.abs(p[0] - car.x) > reach || Math.abs(p[1] - car.y) > reach) continue;
      const [x, y] = at(p);
      const size = main ? 25 : 21;
      ctx.font = `700 ${size}px ${FONT}`;
      const w = ctx.measureText(text).width / 2 + 6;
      const box: Box = [x - w, y - size / 2 - 5, x + w, y + size / 2 + 5];
      if (box[0] < 4 || box[1] < 4 || box[2] > W - 4 || box[3] > H - BAR - 4) continue;
      if (taken.some((b) => b[0] < box[2] && box[0] < b[2] && b[1] < box[3] && box[1] < b[3])) continue;
      taken.push(box);
      seen.add(text);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
      ctx.lineWidth = 7;
      ctx.strokeText(text, x, y);
      ctx.fillStyle = main ? COLORS.ink : '#51606e';
      ctx.fillText(text, x, y);
      if (seen.size > 7) return;
    }
  }

  private flag([x, y]: Pt): void {
    const { ctx } = this;
    if (x < -30 || y < -10 || x > W + 30 || y > H + 60) return;
    ctx.fillStyle = COLORS.red;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.bezierCurveTo(x - 8, y - 18, x - 24, y - 26, x - 24, y - 42);
    ctx.arc(x, y - 42, 24, Math.PI, 0);
    ctx.bezierCurveTo(x + 24, y - 26, x + 8, y - 18, x, y);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 20px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('도착', x, y - 41);
  }

  /** 내 차 */
  private arrow(x: number, y: number): void {
    const { ctx } = this;
    ctx.fillStyle = COLORS.red;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 6;
    ctx.beginPath();
    for (const [u, v] of [[0, -30], [22, 24], [0, 12], [-22, 24]]) ctx.lineTo(x + u, y + v);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
  }

  private icon(d: string, x: number, y: number, size: number, width: number, color: string): void {
    const { ctx, icons } = this;
    let path = icons.get(d);
    if (!path) icons.set(d, (path = new Path2D(d)));
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size / 24, size / 24);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke(path);
    ctx.restore();
  }

  /** 왼쪽 위: 다음에 할 일 */
  private panel(guide: Guide): void {
    const { ctx } = this;
    const { step, after } = guide;
    if (!step) {
      this.hint();
      return;
    }
    ctx.fillStyle = COLORS.box;
    ctx.beginPath();
    ctx.roundRect(0, 0, 300, 150, [0, 0, 18, 0]);
    ctx.fill();
    this.icon(ICONS[step.kind], 10, 14, 104, 3.4, '#ffffff');
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `700 62px ${FONT}`;
    ctx.fillText(meters(guide.distance), 120, 74, 172);
    ctx.font = `700 28px ${FONT}`;
    ctx.fillText(placeOf(step), 122, 120, 168);
    if (!after || after.kind === 'arrive') return;
    ctx.fillStyle = 'rgba(16, 38, 78, 0.92)';
    ctx.beginPath();
    ctx.roundRect(0, 150, 218, 52, [0, 0, 14, 0]);
    ctx.fill();
    this.icon(ICONS[after.kind], 14, 156, 40, 3.4, '#ffffff');
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 26px ${FONT}`;
    ctx.fillText(`${SHORT[after.kind]} ${meters(after.at - step.at)}`, 64, 185, 146);
  }

  /** 지도 없이 다음에 할 일을 크게 */
  private plain({ step, after, distance }: Guide): void {
    const { ctx } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = COLORS.dark;
    ctx.fillRect(0, 0, W, H);
    if (!step) return;
    ctx.lineCap = 'round';
    this.icon(ICONS[step.kind], 60, 34, 196, 3, '#ffffff');
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `700 112px ${FONT}`;
    ctx.fillText(meters(distance), 300, 142, 470);
    ctx.font = `700 42px ${FONT}`;
    ctx.fillText(`${placeOf(step)}${step.kind === 'arrive' ? '' : ` ${SHORT[step.kind]}`}`, 304, 206, 470);
    if (!after || after.kind === 'arrive') return;
    this.icon(ICONS[after.kind], 304, 236, 52, 3.2, '#8fb8f0');
    ctx.fillStyle = '#8fb8f0';
    ctx.font = `700 34px ${FONT}`;
    ctx.fillText(`${SHORT[after.kind]} ${meters(after.at - step.at)}`, 370, 274, 400);
  }

  /** 목적지가 없을 때 고르는 방법 */
  private hint(): void {
    const { ctx } = this;
    ctx.fillStyle = 'rgba(20, 27, 36, 0.86)';
    ctx.beginPath();
    ctx.roundRect(16, 16, 262, 54, 12);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(28, 25, 38, 36, 7);
    ctx.fill();
    ctx.font = `700 26px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = COLORS.bar;
    ctx.fillText('N', 47, 45);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.fillText('목적지 고르기', 82, 45, 184);
  }

  /** 아래쪽 띠와 제한속도 */
  private bottom(guide: Guide, road: string): void {
    const { ctx } = this;
    const minutes = 2 * 60 + Math.floor(this.passed / 60);
    const clock = (m: number) => `${(Math.floor(m / 60) - 1) % 12 + 1}:${String(m % 60).padStart(2, '0')}`;
    ctx.fillStyle = COLORS.bar;
    ctx.fillRect(0, H - BAR, W, BAR);
    ctx.textBaseline = 'middle';
    const y = H - BAR / 2 + 1;
    const write = (text: string, x: number, align: CanvasTextAlign, color: string, size = 28) => {
      ctx.textAlign = align;
      ctx.fillStyle = color;
      ctx.font = `700 ${size}px ${FONT}`;
      ctx.fillText(text, x, y);
    };
    write(clock(minutes), W - 20, 'right', '#b9c5d1');
    write(road, W * 0.5, 'center', '#ffffff', 30);
    if (guide.route) {
      write(toGo(guide.left), 20, 'left', '#7fd0ff');
    }
    if (!guide.limit) return;
    const [x, top] = [58, H - BAR - 56];
    ctx.fillStyle = COLORS.red;
    ctx.beginPath();
    ctx.arc(x, top, 46, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(x, top, 35, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#16181b';
    ctx.textAlign = 'center';
    ctx.font = `700 46px ${FONT}`;
    ctx.fillText(String(guide.limit), x, top + 3);
    if (!guide.school) return;
    ctx.fillStyle = '#f7c51d';
    ctx.beginPath();
    ctx.roundRect(x + 52, top + 6, 176, 38, 8);
    ctx.fill();
    ctx.fillStyle = '#16181b';
    ctx.font = `700 23px ${FONT}`;
    ctx.fillText('어린이보호구역', x + 140, top + 26);
  }
}

/** 위에서 본 지도 그리기 */
import { along, bezier, centroid, dist, offset, slice } from '../map/geom';
import type { AreaKind, BuildingKind, MapData, Pt, Road, TurnKind } from '../map/types';
import {
  AREA_COLORS,
  BUILDING_COLORS,
  COLORS,
  GUESS_STEPS,
  LANE_STEPS,
  ROAD_COLORS,
  SPEED_STEPS,
  TURN_COLORS,
  doubt,
  type Mode,
  type Step,
} from './style';
import type { Check } from './types';
import type { View } from './view';

export interface Selection {
  road?: number;
  junction?: number;
}

/** 왕복 차로 수. 방향별로 나뉜 도로는 반대쪽 차도까지 합친다. */
export const totalLanes = ({ shared, dual, lanes }: Road): number =>
  shared ? 1 : dual ? lanes[0] * 2 : lanes[0] + lanes[1];
export const widthOf = ({ shared, lanes }: Road, laneWidth: number): number =>
  (shared ? 1 : lanes[0] + lanes[1]) * laneWidth;

/** 제한속도가 같은 토막. 어린이보호구역 안은 30으로 친다. */
function speedParts({ spans, zones }: Road): { from: number; to: number; speed: number; guess: boolean }[] {
  return spans.flatMap(({ from, to, speed, speedSrc }) => {
    const cuts = [from, ...zones.flat().filter((s) => s > from && s < to), to].sort((a, b) => a - b);
    return cuts.slice(1).map((end, i) => {
      const middle = (cuts[i] + end) / 2;
      const zone = zones.some(([a, b]) => middle > a && middle < b);
      return { from: cuts[i], to: end, speed: zone ? Math.min(30, speed) : speed, guess: speedSrc === 'rule' };
    });
  });
}

interface Stroke {
  path: Path2D;
  width: number;
  color: string;
  /** 멀리서 볼 때도 보이게 하는 최소 굵기(픽셀) */
  min: number;
}

interface Text {
  text: string;
  p: Pt;
  size: number;
  color: string;
  bold?: boolean;
  /** 이만큼 확대했을 때부터 보인다. */
  from: number;
  to?: number;
}

const MIN_WIDTH = { secondary: 3.4, tertiary: 2.4, unclassified: 1.3, residential: 1.1 };
const CLASS_ORDER = ['residential', 'unclassified', 'tertiary', 'secondary'];

function trace(path: Path2D, pts: readonly (readonly number[])[], close = false): void {
  pts.forEach((p, i) => (i ? path.lineTo(p[0], p[1]) : path.moveTo(p[0], p[1])));
  if (close) path.closePath();
}

export class MapPainter {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly areas = new Map<AreaKind, Path2D>();
  private readonly buildings = new Map<BuildingKind, Path2D>();
  private readonly lines = { service: new Path2D(), construction: new Path2D(), stream: new Path2D() };
  private readonly polygons = new Map<string, Path2D>();
  private readonly tunnels = new Path2D();
  private readonly center = new Path2D();
  private readonly dashes = new Path2D();
  private readonly stops = new Path2D();
  private readonly zebras: { path: Path2D; width: number }[] = [];
  private readonly zones: Stroke[] = [];
  private readonly texts: Text[] = [];
  private readonly arrows: { p: Pt; heading: number; kinds: Set<TurnKind> }[] = [];
  private readonly strokes = new Map<Mode, { full: Stroke[]; trimmed: Stroke[]; under: Stroke[]; guessed: Path2D }>();
  private readonly widths = new Map<string, number>();
  mode: Mode = 'plain';
  showBuildings = true;
  selection: Selection = {};

  constructor(
    canvas: HTMLCanvasElement,
    private readonly map: MapData,
    private readonly checks: Check[],
  ) {
    this.ctx = canvas.getContext('2d')!;
    for (const { kind, pts, holes } of map.areas) {
      const path = this.group(this.areas, kind);
      for (const ring of [pts, ...(holes ?? [])]) trace(path, ring, true);
    }
    for (const { kind, pts, holes } of map.buildings) {
      const path = this.group(this.buildings, kind);
      for (const ring of [pts, ...(holes ?? [])]) trace(path, ring, true);
    }
    for (const { kind, pts } of map.lines) trace(this.lines[kind], pts);
    this.markRoads();
    this.markTexts();
  }

  private group<K>(groups: Map<K, Path2D>, key: K): Path2D {
    let path = groups.get(key);
    if (!path) groups.set(key, (path = new Path2D()));
    return path;
  }

  /** 차선, 정지선, 횡단보도처럼 색 모드와 상관없는 것 */
  private markRoads(): void {
    const { roads, lanes, turns, junctions, stopLines, crosswalks, laneWidth } = this.map;
    for (const j of junctions) {
      if (j.polygon.length < 3) continue;
      // 연결로 색이 본길을 덮지 않게 본길 가운데 가장 큰 도로의 색을 쓴다.
      const main = j.arms.filter((a) => !roads[Math.max(a.in, a.out)].link);
      const classes = (main.length ? main : j.arms).map((a) => CLASS_ORDER.indexOf(a.cls));
      const cls = CLASS_ORDER[Math.max(...classes)];
      trace(this.group(this.polygons, cls), j.polygon, true);
    }
    // 차선은 교차로 쪽 정지선이나 횡단보도 앞까지만 그린다.
    const paint = roads.map(({ trim, length }): [number, number] => [trim[0], length - trim[1]]);
    const cut = (id: number, junction: number, s: number, margin: number) => {
      if (junction < 0) return;
      const { from, to, length } = roads[id];
      const range = paint[id];
      if (from === to ? s < length / 2 : from === junction) range[0] = Math.max(range[0], s + margin);
      else range[1] = Math.min(range[1], s - margin);
    };
    // 옆길이 붙거나 갈라질 뿐인 곳에서는 본길 차선이 끊기지 않는다.
    for (const { junction, kind, from, to } of turns) {
      if (kind !== 'straight' || junctions[junction].kind !== 'merge') continue;
      const [a, b] = [roads[lanes[from].road], roads[lanes[to].road]];
      if (widthOf(a, laneWidth) !== widthOf(b, laneWidth)) continue;
      for (const [road, atEnd] of [[a, lanes[from].dir === 1], [b, lanes[to].dir === -1]] as const) {
        paint[road.id][atEnd ? 1 : 0] = atEnd ? road.length : 0;
      }
    }
    for (const c of crosswalks) cut(c.road, c.junction, c.s, c.width / 2 + 0.6);
    for (const l of stopLines) cut(l.road, l.junction, l.s, 0);
    for (const road of roads) {
      const [s0, s1] = paint[road.id];
      const base = slice(road.pts, s0, Math.max(s0 + 0.1, s1));
      const [f, b] = road.lanes;
      const half = widthOf(road, laneWidth) / 2;
      const line = (d: number, path: Path2D) => trace(path, offset(base, d));
      if (f && b && !road.shared) {
        const c = ((b - f) / 2) * laneWidth;
        if (f + b > 2) {
          line(c - 0.2, this.center);
          line(c + 0.2, this.center);
        } else line(c, this.center);
      } else if (road.dual) line(-half + 0.25, this.center);
      if (!road.shared) {
        for (let i = 1; i < f + b; i++) if (!(f && b) || i !== b) line(-half + i * laneWidth, this.dashes);
      }
      for (const span of road.spans) {
        if (span.structure === 'tunnel') trace(this.tunnels, slice(road.pts, span.from, span.to));
      }
      for (const [from, to] of road.zones) {
        const path = new Path2D();
        trace(path, slice(road.pts, from, to));
        this.zones.push({ path, width: half * 2 + 2, color: COLORS.zone, min: MIN_WIDTH[road.cls] + 2.2 });
      }
    }
    const across = (road: Road, s: number, left: number, right: number): Path2D => {
      const { p, heading } = along(road.pts, s);
      const nx = Math.sin(heading);
      const ny = -Math.cos(heading);
      const path = new Path2D();
      path.moveTo(p[0] + nx * left, p[1] + ny * left);
      path.lineTo(p[0] + nx * right, p[1] + ny * right);
      return path;
    };
    for (const { road: id, dir, s } of stopLines) {
      const road = roads[id];
      const half = widthOf(road, laneWidth) / 2;
      const c = road.shared ? 0 : ((road.lanes[1] - road.lanes[0]) / 2) * laneWidth;
      this.stops.addPath(dir === 1 ? across(road, s, c + 0.3, half - 0.2) : across(road, s, c - 0.3, -half + 0.2));
    }
    for (const { road: id, s, width } of crosswalks) {
      const road = roads[id];
      const half = widthOf(road, laneWidth) / 2;
      this.zebras.push({ path: across(road, s, -half + 0.3, half - 0.3), width });
    }
    const kinds = new Map<number, Set<TurnKind>>();
    for (const t of turns) kinds.set(t.from, (kinds.get(t.from) ?? new Set()).add(t.kind));
    const stopAt = new Map(stopLines.map((l) => [`${l.road}:${l.dir}`, l.s]));
    for (const lane of lanes) {
      const set = kinds.get(lane.id);
      const road = roads[lane.road];
      if (!set || road.shared || road.link || road.cls === 'residential' || road.cls === 'unclassified') continue;
      const end = junctions[lane.dir === 1 ? road.to : road.from];
      if (end.kind !== 'cross') continue;
      const stop = stopAt.get(`${lane.road}:${lane.dir}`);
      const length = road.length - road.trim[0] - road.trim[1];
      const left = stop === undefined ? 2 : lane.dir === 1 ? road.length - road.trim[1] - stop : stop - road.trim[0];
      const s = length - left - 7;
      if (s < 4) continue;
      const { p, heading } = along(lane.pts, s);
      this.arrows.push({ p: [p[0], p[1]], heading, kinds: set });
    }
  }

  private markTexts(): void {
    const { labels, buildings, busStops } = this.map;
    const style = {
      station: { size: 13, color: '#0f4a96', from: 0, bold: true },
      school: { size: 11.5, color: '#7a5a00', from: 0.42 },
      public: { size: 11.5, color: '#2c5d8a', from: 0.55 },
      apartment: { size: 11.5, color: '#6b5a48', from: 0.5 },
      park: { size: 11.5, color: '#3f7a2e', from: 0.5 },
      peak: { size: 11.5, color: '#4b7a3e', from: 0.28 },
    };
    for (const kind of ['station', 'school', 'public', 'apartment', 'park', 'peak'] as const) {
      for (const l of labels) if (l.kind === kind) this.texts.push({ text: l.name, p: l.p, ...style[kind] });
    }
    for (const b of buildings) {
      if (!b.name) continue;
      this.texts.push({ text: b.name, p: centroid(b.pts), size: 11, color: '#5d5347', from: 1.6 });
    }
    for (const stop of busStops) {
      if (stop.name) this.texts.push({ text: stop.name, p: [stop.p[0], stop.p[1] - 3], size: 10.5, color: '#2c5d8a', from: 3 });
    }
  }

  /** 색 모드별로 도로를 미리 나눠 둔다. */
  private roadStrokes(mode: Mode) {
    const cached = this.strokes.get(mode);
    if (cached) return cached;
    const groups = { full: new Map<string, Stroke>(), trimmed: new Map<string, Stroke>(), under: new Map<string, Stroke>() };
    const guessed = new Path2D();
    const add = (to: Map<string, Stroke>, road: Road, color: string, pts: readonly (readonly number[])[]) => {
      const width = widthOf(road, this.map.laneWidth);
      const min = MIN_WIDTH[road.cls] * (road.link ? 0.6 : 1);
      const key = `${CLASS_ORDER.indexOf(road.cls)}|${color}|${width}|${min}`;
      let stroke = to.get(key);
      if (!stroke) to.set(key, (stroke = { path: new Path2D(), width, color, min }));
      trace(stroke.path, pts);
    };
    const pick = (steps: Step[], v: number) => steps.find((s) => s.has(v))!.color;
    for (const road of this.map.roads) {
      const low = Math.min(...road.pts.map((p) => p[2])) < -1;
      const parts =
        mode === 'plain'
          ? [{ from: 0, to: road.length, color: ROAD_COLORS[road.cls], guess: false }]
          : mode === 'speed'
            ? speedParts(road).map((p) => ({ ...p, color: pick(SPEED_STEPS, p.speed) }))
            : road.spans.map((span) => ({
                from: span.from,
                to: span.to,
                color: mode === 'lanes' ? pick(LANE_STEPS, totalLanes(road)) : pick(GUESS_STEPS, doubt(span)),
                guess: mode === 'lanes' && span.lanesSrc === 'rule',
              }));
      for (const { from, to, color, guess } of parts) {
        const pts = slice(road.pts, from, to);
        if (guess) trace(guessed, pts);
        if (low) add(groups.under, road, color, pts);
        else {
          add(groups.full, road, color, pts);
          const [a, b] = [Math.max(from, road.trim[0]), Math.min(to, road.length - road.trim[1])];
          if (b > a) add(groups.trimmed, road, color, slice(road.pts, a, b));
        }
      }
    }
    const sorted = (m: Map<string, Stroke>) => [...m].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, s]) => s);
    const result = { full: sorted(groups.full), trimmed: sorted(groups.trimmed), under: sorted(groups.under), guessed };
    this.strokes.set(mode, result);
    return result;
  }

  draw(view: View, ratio: number): void {
    const { ctx, map } = this;
    const { k, x, y } = view.camera;
    const near = k > 0.75;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = COLORS.outside;
    ctx.fillRect(0, 0, view.width, view.height);

    const s = k * ratio;
    ctx.setTransform(s, 0, 0, -s, (view.width / 2) * ratio - x * s, (view.height / 2) * ratio + y * s);
    ctx.save();
    ctx.beginPath();
    const [x0, y0, x1, y1] = map.bounds;
    ctx.rect(x0, y0, x1 - x0, y1 - y0);
    ctx.clip();
    ctx.fillStyle = COLORS.ground;
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    ctx.lineJoin = 'round';

    for (const [kind, path] of this.areas) {
      ctx.fillStyle = AREA_COLORS[kind];
      ctx.fill(path, 'evenodd');
    }
    const line = (path: Path2D, color: string, width: number, dash: number[] = []) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.setLineDash(dash);
      ctx.stroke(path);
    };
    line(this.lines.stream, COLORS.stream, Math.max(5, 1.2 / k));
    ctx.lineCap = 'round';
    if (k > 0.3) line(this.lines.service, COLORS.service, Math.max(4, 1 / k));
    ctx.lineCap = 'butt';
    if (this.showBuildings) {
      for (const [kind, path] of this.buildings) {
        ctx.fillStyle = BUILDING_COLORS[kind];
        ctx.fill(path, 'evenodd');
        if (near) line(path, 'rgba(60,50,40,0.28)', 0.8 / k);
      }
    }
    line(this.lines.construction, COLORS.construction, Math.max(5, 2 / k), [Math.max(8, 5 / k), Math.max(6, 4 / k)]);

    const { full, trimmed, under, guessed } = this.roadStrokes(this.mode);
    const stroke = (list: Stroke[]) => {
      for (const { path, width, color, min } of list) line(path, color, Math.max(width, min / k));
    };
    if (this.mode === 'plain') stroke(this.zones);
    // 지하차도는 위 도로보다 먼저, 흐리게 그린다.
    ctx.globalAlpha = 0.55;
    stroke(under);
    ctx.globalAlpha = 1;
    if (near) {
      for (const [cls, path] of this.polygons) {
        const color = this.mode === 'plain' ? ROAD_COLORS[cls as Road['cls']] : '#a7aeb6';
        ctx.fillStyle = color;
        ctx.fill(path);
        // 도로와 맞닿는 곳에 실금이 보이지 않게 테두리를 조금 넓힌다.
        line(path, color, 0.4);
      }
      stroke(trimmed);
    } else {
      ctx.lineCap = 'round';
      stroke(full);
      ctx.lineCap = 'butt';
    }
    line(this.tunnels, 'rgba(255,255,255,0.75)', Math.max(1.2, 1.4 / k), [Math.max(3, 4 / k), Math.max(3, 4 / k)]);
    if (this.mode === 'lanes' || this.mode === 'speed') {
      line(guessed, '#ffffff', Math.max(0.9, 1 / k), [Math.max(3, 3 / k), Math.max(4, 4 / k)]);
    }
    if (k > 1.1) this.drawPaint(k);
    ctx.restore();

    this.drawSelection(k);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.drawScreen(view);
  }

  private drawPaint(k: number): void {
    const { ctx } = this;
    ctx.setLineDash([]);
    ctx.strokeStyle = COLORS.centerLine;
    ctx.lineWidth = Math.max(0.18, 0.8 / k);
    ctx.stroke(this.center);
    ctx.strokeStyle = COLORS.paint;
    ctx.lineWidth = Math.max(0.15, 0.6 / k);
    ctx.setLineDash([3, 5]);
    ctx.stroke(this.dashes);
    ctx.setLineDash([0.5, 0.5]);
    for (const { path, width } of this.zebras) {
      ctx.lineWidth = width;
      ctx.stroke(path);
    }
    ctx.setLineDash([]);
    ctx.lineWidth = 0.6;
    ctx.stroke(this.stops);
    if (k < 2.4) return;
    ctx.fillStyle = COLORS.paint;
    ctx.lineWidth = 0.28;
    for (const { p, heading, kinds } of this.arrows) {
      ctx.save();
      ctx.translate(p[0], p[1]);
      ctx.rotate(heading);
      this.drawArrow(kinds);
      ctx.restore();
    }
  }

  /** 노면 화살표. +x가 진행 방향, +y가 왼쪽 */
  private drawArrow(kinds: Set<TurnKind>): void {
    const { ctx } = this;
    const tip = (x: number, y: number, dx: number, dy: number) => {
      ctx.beginPath();
      ctx.moveTo(x + dx, y + dy);
      ctx.lineTo(x - dy * 0.55, y + dx * 0.55);
      ctx.lineTo(x + dy * 0.55, y - dx * 0.55);
      ctx.fill();
    };
    ctx.beginPath();
    ctx.moveTo(-2.4, 0);
    ctx.lineTo(kinds.has('straight') || kinds.has('merge') ? 1.4 : 0, 0);
    if (kinds.has('left')) {
      ctx.moveTo(0, 0);
      ctx.lineTo(0, 0.6);
    }
    ctx.stroke();
    if (kinds.has('straight') || kinds.has('merge')) tip(1.4, 0, 1.2, 0);
    if (kinds.has('left')) tip(0, 0.5, 0, 0.9);
    if (kinds.has('right')) {
      ctx.beginPath();
      ctx.moveTo(-0.6, 0);
      ctx.lineTo(-0.6, -0.6);
      ctx.stroke();
      tip(-0.6, -0.5, 0, -0.9);
    }
    if (kinds.has('uturn')) {
      ctx.beginPath();
      ctx.arc(-1.6, 0.5, 0.5, -Math.PI / 2, Math.PI / 2);
      ctx.stroke();
      tip(-1.7, 1, -0.9, 0);
    }
  }

  private drawSelection(k: number): void {
    const { ctx, map, selection } = this;
    if (selection.road !== undefined) {
      const road = map.roads[selection.road];
      const path = new Path2D();
      trace(path, road.pts);
      ctx.setLineDash([]);
      ctx.strokeStyle = COLORS.selected;
      ctx.lineWidth = Math.max(0.6, 2.5 / k);
      const half = Math.max(widthOf(road, map.laneWidth), 4 / k) / 2 + 1.5 / k;
      for (const d of [-half, half]) {
        const edge = new Path2D();
        trace(edge, offset(road.pts, d));
        ctx.stroke(edge);
      }
    }
    if (selection.junction === undefined) return;
    const j = map.junctions[selection.junction];
    ctx.setLineDash([]);
    const width = Math.max(0.35, 1.6 / k);
    for (const kind of ['straight', 'merge', 'right', 'left', 'uturn'] as TurnKind[]) {
      ctx.strokeStyle = TURN_COLORS[kind];
      ctx.fillStyle = TURN_COLORS[kind];
      for (const turn of map.turns) {
        if (turn.junction !== j.id || turn.kind !== kind) continue;
        const from = map.lanes[turn.from].pts;
        const to = map.lanes[turn.to].pts;
        const curve = bezier(from[from.length - 1], turn.ctrl, to[0], 16);
        const path = new Path2D();
        trace(path, curve);
        ctx.lineWidth = width;
        ctx.stroke(path);
        const { p, heading } = along(curve, dist(curve[0], curve[16]) * 0.62);
        const size = Math.max(1, 5 / k);
        ctx.save();
        ctx.translate(p[0], p[1]);
        ctx.rotate(heading);
        ctx.beginPath();
        ctx.moveTo(size, 0);
        ctx.lineTo(-size * 0.6, size * 0.6);
        ctx.lineTo(-size * 0.6, -size * 0.6);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  private drawScreen(view: View): void {
    const { ctx, map, checks } = this;
    const { k } = view.camera;
    const boxes: [number, number, number, number][] = [];
    const free = (x: number, y: number, w: number, h: number) => {
      const box: [number, number, number, number] = [x - w / 2 - 3, y - h / 2 - 2, x + w / 2 + 3, y + h / 2 + 2];
      if (box[2] < 0 || box[3] < 0 || box[0] > view.width || box[1] > view.height) return false;
      if (boxes.some((b) => b[0] < box[2] && box[0] < b[2] && b[1] < box[3] && box[1] < b[3])) return false;
      boxes.push(box);
      return true;
    };
    const visible = ([x, y]: Pt, margin = 30) =>
      x > -margin && y > -margin && x < view.width + margin && y < view.height + margin;

    const markers = checks.map((c, i) => ({ s: view.toScreen(c.p), n: i + 1 })).filter((m) => visible(m.s));
    // 전체를 볼 때는 번호가 지도를 덮지 않게 작게 그린다.
    const size = k < 0.16 ? 7.5 : 10;
    for (const { s } of markers) free(s[0], s[1], size * 1.8, size * 1.8);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';

    if (k > 0.9) {
      for (const stop of map.busStops) {
        const s = view.toScreen(stop.p);
        if (!visible(s)) continue;
        ctx.fillStyle = '#2f7fd6';
        ctx.beginPath();
        ctx.arc(s[0], s[1], 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (k > 0.28) {
      for (const j of map.junctions) {
        if (!j.signal) continue;
        const s = view.toScreen([j.p[0], j.p[1]]);
        if (visible(s)) this.drawSignal(s, j.signal === 'rule', Math.min(1.3, 0.6 + k * 0.35));
      }
      for (const c of map.crosswalks) {
        if (c.junction >= 0 || !c.signal) continue;
        const { p } = along(map.roads[c.road].pts, c.s);
        const s = view.toScreen([p[0], p[1]]);
        if (visible(s)) this.drawSignal(s, false, Math.min(1.1, 0.5 + k * 0.3));
      }
    }

    for (const t of this.texts) if (t.from === 0) this.drawText(view, t, free);
    this.drawRoadNames(view, free);
    if (k > 0.45) {
      for (const j of map.junctions) {
        if (j.named && j.kind === 'cross') {
          const text: Text = { text: j.name, p: [j.p[0], j.p[1] - 15 / k], size: 12, color: COLORS.text, bold: true, from: 0 };
          this.drawText(view, text, free);
        }
      }
    }
    for (const t of this.texts) if (t.from > 0 && k >= t.from) this.drawText(view, t, free);

    for (const { s, n } of markers) {
      ctx.fillStyle = COLORS.check;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = size / 5;
      ctx.beginPath();
      ctx.arc(s[0], s[1], size, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 ${size * 1.1}px system-ui, sans-serif`;
      ctx.fillText(String(n), s[0], s[1] + 0.5);
    }
  }

  private drawSignal([x, y]: Pt, guessed: boolean, size: number): void {
    const { ctx } = this;
    const w = 17 * size;
    const h = 7 * size;
    ctx.fillStyle = '#20262e';
    ctx.strokeStyle = guessed ? '#ffb020' : '#ffffff';
    ctx.lineWidth = guessed ? 2 : 1;
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y - h / 2, w, h, h / 2);
    ctx.fill();
    ctx.stroke();
    ['#ff5a4f', '#ffc933', '#3ddc6a'].forEach((color, i) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x + (i - 1) * w * 0.3, y, h * 0.27, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  private textWidth(text: string, font: string): number {
    const key = font + text;
    let w = this.widths.get(key);
    if (w === undefined) {
      this.ctx.font = font;
      this.widths.set(key, (w = this.ctx.measureText(text).width));
    }
    return w;
  }

  private drawText(view: View, t: Text, free: (x: number, y: number, w: number, h: number) => boolean): void {
    const { ctx } = this;
    const [x, y0] = view.toScreen(t.p);
    if (x < -80 || y0 < -20 || x > view.width + 80 || y0 > view.height + 20) return;
    const font = `${t.bold ? 700 : 500} ${t.size}px system-ui, sans-serif`;
    const width = this.textWidth(t.text, font);
    // 자리가 겹치면 중요한 이름만 위아래로 옮겨 본다.
    const y = (t.bold ? [y0, y0 + 19, y0 - 19] : [y0]).find((v) => free(x, v, width, t.size));
    if (y === undefined) return;
    ctx.font = font;
    ctx.strokeStyle = 'rgba(255,255,255,0.92)';
    ctx.lineWidth = 3;
    ctx.strokeText(t.text, x, y);
    ctx.fillStyle = t.color;
    ctx.fillText(t.text, x, y);
  }

  private drawRoadNames(view: View, free: (x: number, y: number, w: number, h: number) => boolean): void {
    const { ctx, map } = this;
    const { k } = view.camera;
    const placed = new Map<string, Pt[]>();
    const order = [...map.roads].sort((a, b) => CLASS_ORDER.indexOf(b.cls) - CLASS_ORDER.indexOf(a.cls) || b.length - a.length);
    for (const road of order) {
      if (!road.name) continue;
      const big = road.cls === 'secondary' || road.cls === 'tertiary';
      if (!big && k < 0.7) continue;
      const size = road.cls === 'secondary' ? 12.5 : big ? 12 : 11;
      const font = `600 ${size}px system-ui, sans-serif`;
      const width = this.textWidth(road.name, font);
      if (road.length * k < width * (big ? 0.9 : 1.1)) continue;
      const { p, heading } = along(road.pts, road.length / 2);
      const [x, y] = view.toScreen([p[0], p[1]]);
      if (x < 0 || y < 0 || x > view.width || y > view.height) continue;
      const same = placed.get(road.name) ?? [];
      if (same.some((q) => Math.hypot(q[0] - x, q[1] - y) < 260)) continue;
      let angle = -heading;
      if (Math.cos(angle) < 0) angle += Math.PI;
      const w = Math.abs(Math.cos(angle)) * width + Math.abs(Math.sin(angle)) * size;
      const h = Math.abs(Math.sin(angle)) * width + Math.abs(Math.cos(angle)) * size;
      if (!free(x, y, w, h)) continue;
      placed.set(road.name, [...same, [x, y]]);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.font = font;
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.lineWidth = 3.5;
      ctx.strokeText(road.name, 0, 0);
      ctx.fillStyle = COLORS.text;
      ctx.fillText(road.name, 0, 0);
      ctx.restore();
    }
  }
}


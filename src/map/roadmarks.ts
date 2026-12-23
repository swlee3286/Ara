/** 노면 표시: 차선과 정지선, 횡단보도, 화살표, 유도선, 어린이보호구역의 붉은 노면과 글자 */
import { along, bezier, lengthOf, slice } from './geom';
import { centerOf, laneArrows, paintLines, widthOf, type PaintLine } from './marks';
import { rgb, type MeshBuilder, type Rgb } from './mesh';
import { dashes, isFlat, runs, shifted, sideways, strip } from './strips';
import type { MapData, Pt, Pt3, Road, TurnKind } from './types';
import type { Writing } from './writing';

export const ASPHALT = rgb('#6b6e73');
const YELLOW = rgb('#f0b62c');
const WHITE = rgb('#f2f3f1');
const RED = rgb('#9c483d');
/** 노면 글자. 닳은 선과 밝기를 맞춘다. */
const WORDS = rgb('#dcdcd8');
/** 정지선 폭, 횡단보도 줄의 폭과 사이(m) */
const STOP = 0.5;
const BAR = 0.5;

const LINES: Record<PaintLine['kind'], { color: Rgb; width: number; dash?: [on: number, off: number] }> = {
  center: { color: YELLOW, width: 0.15 },
  edge: { color: YELLOW, width: 0.15 },
  side: { color: WHITE, width: 0.15 },
  solid: { color: WHITE, width: 0.15 },
  lane: { color: WHITE, width: 0.15, dash: [3, 5] },
  uturn: { color: WHITE, width: 0.36, dash: [0.8, 0.8] },
};

/** 노면의 선 하나를 그린다. */
export function paint(mesh: MeshBuilder, pts: readonly Pt3[], { kind, side }: PaintLine, lift = 0): void {
  const { color, width, dash } = LINES[kind];
  if (dash) dashes(mesh, shifted(pts, sideways(pts), side), dash[0], dash[1], width, { color, lift });
  else strip(mesh, pts, side - width / 2, side + width / 2, { color, lift });
}

/** 도로 위 한 점에서 본 자리. f는 앞으로, r은 오른쪽으로 떨어진 거리 */
type Spot = (f: number, r: number) => Pt;
const spotAt = ({ p, heading }: { p: readonly number[]; heading: number }): Spot => {
  const [c, s] = [Math.cos(heading), Math.sin(heading)];
  return (f, r) => [p[0] + c * f + s * r, p[1] + s * f - c * r];
};

/** 화살표를 이루는 조각들. 점은 [앞, 오른쪽] */
type Outline = [f: number, r: number][];
const SHAFT = 0.1;

function straightArrow(): Outline[] {
  return [
    [[-2.5, SHAFT], [0.8, SHAFT], [0.8, -SHAFT], [-2.5, -SHAFT]],
    [[0.8, 0.36], [2.5, 0], [0.8, -0.36]],
  ];
}

/** 옆으로 꺾는 화살표. side는 왼쪽이면 -1, base는 꺾이기 시작하는 곳 */
function turnArrow(side: 1 | -1, base: number): Outline[] {
  const parts: Outline[] = [
    [[-2.5, SHAFT], [base + 0.55, SHAFT], [base + 0.55, -SHAFT], [-2.5, -SHAFT]],
    [[base, 0], [base + 0.55, SHAFT], [base + 1.1, 0.42], [base + 0.45, 0.42]],
    [[base + 0.05, 0.42], [base + 1.75, 0.42], [base + 1.15, 1.02]],
  ];
  return side === 1 ? parts : parts.map((part) => part.map(([f, r]): [number, number] => [f, -r]).reverse());
}

function uturnArrow(): Outline[] {
  const [near, far] = [0.4 - SHAFT, 0.4 + SHAFT];
  const arc = Array.from({ length: 7 }, (_, i) => (i / 6) * Math.PI);
  const ring = arc.slice(1).map((a, i): Outline => {
    const b = arc[i];
    const at = (t: number, radius: number): [number, number] => [1 + Math.sin(t) * radius * 1.7, Math.cos(t) * radius];
    return [at(b, near), at(b, far), at(a, far), at(a, near)];
  });
  return [
    [[-2.5, far], [1, far], [1, near], [-2.5, near]],
    ...ring,
    [[0.6, -near], [1, -near], [1, -far], [0.6, -far]],
    [[0.6, -0.08], [0.6, -0.72], [-1, -0.4]],
  ];
}

export function arrowParts(kinds: ReadonlySet<TurnKind>): Outline[] {
  const ahead = kinds.has('straight') || kinds.has('merge');
  const parts = ahead ? straightArrow() : [];
  if (kinds.has('left')) parts.push(...turnArrow(-1, ahead ? -1.3 : 0.4));
  if (kinds.has('right')) parts.push(...turnArrow(1, ahead ? -1.3 : 0.4));
  if (kinds.has('uturn') && !parts.length) parts.push(...uturnArrow());
  return parts;
}

function draw(mesh: MeshBuilder, spot: Spot, parts: readonly Outline[], color: Rgb): void {
  for (const part of parts) mesh.polygon(part.map(([f, r]) => spot(f, r)), [], 0, { color });
}

export interface RedPatch {
  road: number;
  dir: 1 | -1;
  /** 도로 시작점에서 잰 구간 */
  from: number;
  to: number;
  /** "어린이 보호구역"과 "30"을 쓸 자리인지 */
  words: boolean;
}

/** 글자를 쓰는 붉은 노면의 길이, 횡단보도 앞 붉은 노면의 길이, 되풀이하는 간격(m) */
const PATCH = { words: 15, walk: 18, every: 80 };

/** 어린이보호구역의 붉은 노면. 구역이 시작되는 곳과 횡단보도 앞에 깔고, 구역이 길면 되풀이한다. */
export function redPatches(map: MapData): RedPatch[] {
  const { roads, stopLines, crosswalks } = map;
  const out: RedPatch[] = [];
  const arrows = laneArrows(map).filter((a) => a.first);
  for (const road of roads) {
    const flat = runs(road.pts, isFlat);
    for (const [start, end] of road.zones) {
      const [a, b] = [Math.max(start, road.trim[0]), Math.min(end, road.length - road.trim[1])];
      for (const dir of [1, -1] as const) {
        if (!road.lanes[dir === 1 ? 0 : 1]) continue;
        // 도로 시작점에서 잰 자리를 달리는 방향으로 잰 거리로 바꾼다.
        const go = (s: number) => (dir === 1 ? s : road.length - s);
        const [enter, leave] = dir === 1 ? [a, b] : [go(b), go(a)];
        const walks = crosswalks.filter((c) => c.road === road.id).map((c) => [go(c.s) - c.width / 2, go(c.s) + c.width / 2]);
        const lines = stopLines.filter((l) => l.road === road.id && l.dir === dir).map((l) => go(l.s));
        const taken: [number, number][] = [];
        const lay = (from: number, to: number, words: boolean) => {
          const clash =
            taken.some(([x, y]) => from < y + 4 && to > x - 4) ||
            walks.some(([x, y]) => from < y + 1 && to > x - 0.5) ||
            (words && arrows.some((x) => x.road === road.id && x.dir === dir && from < go(x.s) + 4 && to > go(x.s) - 4));
          const [x, y] = dir === 1 ? [from, to] : [go(to), go(from)];
          if (clash || from < enter - 0.1 || to > leave + 0.1 || !flat.some(([f0, f1]) => x >= f0 && y <= f1)) return false;
          taken.push([from, to]);
          out.push({ road: road.id, dir, from: x, to: y, words });
          return true;
        };
        for (const line of lines) {
          const from = Math.max(enter, line - PATCH.walk);
          if (line > enter && line < leave + 0.1 && line - from > 6) lay(from, line, false);
        }
        // 교차로를 막 지난 곳에서는 횡단보도를 비켜 조금 뒤에 깐다.
        const first = Math.max(enter + 3, ...walks.filter(([x]) => x < enter + 14).map(([, y]) => y + 4));
        for (let s = first; s + PATCH.words < leave; s += lay(s, s + PATCH.words, true) ? PATCH.every : 6);
      }
    }
  }
  return out;
}

/** 한 방향이 쓰는 노면의 왼쪽 끝과 오른쪽 끝 */
function sideOf(road: Road, dir: 1 | -1, laneWidth: number): [left: number, right: number] {
  const half = widthOf(road, laneWidth) / 2;
  if (road.shared) return [-half, half];
  const center = centerOf(road, laneWidth);
  return dir === 1 ? [center, half] : [-half, center];
}

/** 붉은 노면. 아스팔트 다음에, 선보다 먼저 깐다. */
export function paintRed(mesh: MeshBuilder, map: MapData): void {
  for (const { road: id, dir, from, to } of redPatches(map)) {
    const road = map.roads[id];
    const [left, right] = sideOf(road, dir, map.laneWidth);
    strip(mesh, slice(road.pts, from, to), left + 0.1, right - 0.1, { color: RED, layer: 'asphalt' });
  }
}

const inZone = (road: Road, s: number): boolean => road.zones.some(([a, b]) => s > a - 6 && s < b + 6);

export function paintMarks(mesh: MeshBuilder, map: MapData): Writing[] {
  const { roads, laneWidth, crosswalks, stopLines, turns, lanes, junctions } = map;
  const writings: Writing[] = [];
  const white = { color: WHITE };
  const write = (text: string, spot: Spot, f: number, r: number, heading: number, size: number, width: number, color = WORDS) => {
    const [x, y] = spot(f, r);
    writings.push({ text, p: [x, y, 0], right: heading - Math.PI / 2, size, width, color, flat: true });
  };

  for (const line of paintLines(map)) {
    const { pts } = roads[line.road];
    for (const [a, b] of runs(pts, isFlat)) {
      const [s0, s1] = [Math.max(a, line.from), Math.min(b, line.to)];
      if (s1 - s0 > 0.2) paint(mesh, slice(pts, s0, s1), line);
    }
  }

  for (const c of crosswalks) {
    const road = roads[c.road];
    const at = along(road.pts, c.s);
    if (Math.abs(at.p[2]) > 0.02) continue;
    const half = widthOf(road, laneWidth) / 2;
    // 중앙분리대가 있으면 끊긴 곳의 절반까지 줄을 잇는다.
    const left = -half + 0.3 - (road.dual ? Math.max(0, road.dual / 2 - half) + 0.3 : 0);
    const count = Math.floor((half - 0.3 - left + BAR) / (BAR * 2));
    const start = (left + half - 0.3 - (count * 2 - 1) * BAR) / 2;
    const color = inZone(road, c.s) ? YELLOW : WHITE;
    const spot = spotAt(at);
    for (let i = 0; i < count; i++) {
      const r = start + i * BAR * 2;
      const [f, w] = [c.width / 2, BAR];
      mesh.polygon([spot(-f, r + w), spot(f, r + w), spot(f, r), spot(-f, r)], [], 0, { color });
    }
  }

  for (const { road: id, dir, s, rule } of stopLines) {
    const road = roads[id];
    const { p, heading } = along(road.pts, s);
    if (Math.abs(p[2]) > 0.02) continue;
    const [left, right] = sideOf(road, dir, laneWidth);
    const spot = spotAt({ p, heading });
    const [near, far] = [0, STOP * dir];
    const [r0, r1] = [left + 0.25, right - 0.25];
    mesh.polygon([spot(near, r1), spot(far, r1), spot(far, r0), spot(near, r0)], [], 0, white);
    if (rule !== 'stop') continue;
    const behind = dir === 1 ? s - road.trim[0] : road.length - road.trim[1] - s;
    const way = dir === 1 ? heading : heading + Math.PI;
    if (behind > 7) write('정지', spotAt({ p, heading: way }), -3.4, dir * ((left + right) / 2), way, 2.4, 1.7);
  }

  // 지도가 끝나는 쪽으로 나가는 차로
  for (const { pts, dir, road } of lanes) {
    const { p, heading } = along(pts, Infinity);
    if (junctions[dir === 1 ? roads[road].to : roads[road].from].kind !== 'edge' || Math.abs(p[2]) > 0.02 || lengthOf(pts) < 20) continue;
    write('지도 끝', spotAt({ p, heading }), -9, 0, heading, 2.6, 2.4);
  }

  const patches = redPatches(map);
  const written = patches.filter((r) => r.words);
  for (const { road, dir, s, p, heading, kinds, first } of laneArrows(map)) {
    if (Math.abs(p[2]) > 0.02 || written.some((r) => r.road === road && r.dir === dir && s > r.from - 3 && s < r.to + 3)) continue;
    const spot = spotAt({ p, heading });
    draw(mesh, spot, arrowParts(kinds), WHITE);
    // 좌회전과 유턴을 함께 하는 차로에는 유턴 화살표를 뒤에 따로 그린다.
    if (first && kinds.has('uturn') && kinds.size > 1) draw(mesh, (f, r) => spot(f - 8, r), arrowParts(new Set(['uturn'])), WHITE);
  }

  // 큰 교차로에서 좌회전하는 길을 알려 주는 유도선
  const outer = new Map<string, number>();
  const lefts = turns.filter((t) => t.kind === 'left' && junctions[t.junction].signal);
  for (const t of lefts) {
    const key = `${lanes[t.from].road}:${lanes[t.from].dir}`;
    outer.set(key, Math.max(outer.get(key) ?? 0, lanes[t.from].index));
  }
  for (const { from, to, ctrl } of lefts) {
    const [a, b] = [lanes[from].pts, lanes[to].pts];
    const path = bezier(a[a.length - 1], ctrl, b[0], 24);
    if (lengthOf(path) < 22 || lanes[from].index < outer.get(`${lanes[from].road}:${lanes[from].dir}`)! - 1) continue;
    dashes(mesh, shifted(path, sideways(path), laneWidth / 2), 1, 1, 0.15, white);
  }

  // 신호등이 없는 횡단보도가 가까워졌음을 알리는 마름모. 횡단보도 50~60m 앞에, 다시 10~20m 더 앞에 하나씩 그린다.
  for (const c of crosswalks) {
    const road = roads[c.road];
    if (c.signal || road.shared) continue;
    for (const lane of lanes) {
      if (lane.road !== c.road) continue;
      const total = lengthOf(lane.pts);
      const s = (lane.dir === 1 ? c.s - road.trim[0] : road.length - road.trim[1] - c.s) - c.width / 2;
      for (const back of [55, 70]) {
        if (s - back < 6 || s > total) continue;
        const at = along(lane.pts, s - back);
        if (Math.abs(at.p[2]) > 0.02) continue;
        diamond(mesh, spotAt(at));
      }
    }
  }

  for (const { road: id, dir, from, to } of written) {
    const road = roads[id];
    const [left, right] = sideOf(road, dir, laneWidth);
    const count = road.shared ? 1 : road.lanes[dir === 1 ? 0 : 1];
    const { p, heading } = along(road.pts, (from + to) / 2);
    const way = dir === 1 ? heading : heading + Math.PI;
    for (let i = 0; i < count; i++) {
      const r = dir * (left + ((right - left) * (i + 0.5)) / count);
      const spot = spotAt({ p, heading: way });
      write('보호구역', spot, -4.9, r, way, 2.5, 2.3);
      write('어린이', spot, -1.8, r, way, 2.5, 1.8);
      limit(mesh, (f, side) => spot(f + 3.6, side + r));
      write('30', spot, 3.6, r, way, 2.3, 1);
    }
  }
  return writings;
}

/** 달리면서 볼 때 둥글어 보이도록 앞뒤로 길게 늘인 제한속도 동그라미. 붉은 노면에서는 테두리와 숫자가 희다. */
function limit(mesh: MeshBuilder, spot: Spot): void {
  const oval = (radius: number) =>
    Array.from({ length: 28 }, (_, i) => {
      const a = (i / 28) * Math.PI * 2;
      return spot(Math.cos(a) * radius * 2.1, Math.sin(a) * radius);
    });
  mesh.polygon(oval(1.02), [oval(0.84)], 0, { color: WHITE });
}

function diamond(mesh: MeshBuilder, spot: Spot): void {
  const corners: Outline = [[2.5, 0], [0, 0.75], [-2.5, 0], [0, -0.75]];
  corners.forEach(([f, r], i) => {
    const [g, q] = corners[(i + 1) % 4];
    const inner = (v: number) => v * 0.76;
    draw(mesh, spot, [[[f, r], [inner(f), inner(r)], [inner(g), inner(q)], [g, q]]], WHITE);
  });
}

/** 중앙분리대가 끊기는 곳. 교차로에서 횡단보도 바깥까지, 도로 중간이면 횡단보도 폭만큼이다. */
export function medianGaps({ crosswalks }: MapData, road: Road): [from: number, to: number][] {
  if (!road.dual) return [];
  return crosswalks
    .filter((c) => c.road === road.id)
    .map((c) => {
      const [a, b] = [c.s - c.width / 2 - 0.6, c.s + c.width / 2 + 0.6];
      if (c.junction < 0) return [a, b];
      return c.s < road.length / 2 ? [road.trim[0], b] : [a, road.length - road.trim[1]];
    });
}

/** 중앙분리대가 끊긴 자리를 아스팔트로 메운다. */
export function paintGaps(mesh: MeshBuilder, map: MapData): void {
  for (const road of map.roads) {
    const half = widthOf(road, map.laneWidth) / 2;
    for (const [a, b] of medianGaps(map, road)) {
      const pts = slice(road.pts, a, b);
      if (pts.every((p) => Math.abs(p[2]) < 0.02)) strip(mesh, pts, -road.dual / 2 - 0.3, -half + 0.2, { color: ASPHALT, layer: 'asphalt' });
    }
  }
}


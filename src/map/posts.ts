/**
 * 신호등을 세울 자리. 차량 신호등은 교차로 건너편 오른쪽 기둥에서 차로 위로 팔을 뻗어 달고,
 * 보행 신호등은 횡단보도 양쪽 끝에 세운다. 그림판 없이 계산하므로 자동 시험에서도 쓴다.
 */
import type { Approach, Signal } from '../traffic/signals';
import { along, dist } from './geom';
import { crossingEnds, widthOf } from './marks';
import type { Room, FreeSpots } from './spots';
import type { Crosswalk, MapData, Pt, Pt3, Road } from './types';

export type LampKind = 'red' | 'yellow' | 'arrow' | 'green';

/** 가로로 늘어선 차량 신호등 하나 */
export interface Head {
  approach: number;
  /** 운전자가 볼 때 왼쪽부터 */
  lamps: LampKind[];
  /** 앞면 가운데 */
  p: Pt3;
  /** 등이 비추는 쪽 */
  facing: number;
  /** 보통 크기의 몇 배인지. 넓은 교차로에서는 건너편이 멀어 더 크게 만든다. */
  size: number;
}

/** 보행 신호등 하나 */
export interface WalkHead {
  walk: number;
  p: Pt3;
  facing: number;
}

/** 기둥. 차로 위로 뻗은 팔이 있으면 arm이 팔 끝이다. */
export interface Post {
  p: Pt;
  height: number;
  radius: number;
  arm: Pt | null;
}

/** 신호등 기둥 하나와 거기 달린 것 */
export interface Mast extends Post {
  approach: Approach;
  /** 교차로 번호. 도로 중간이면 -1 */
  junction: number;
  arm: Pt;
  heads: Head[];
  /** 운전자가 보는 쪽으로 판을 달 때 판이 향하는 쪽 */
  facing: number;
}

/** 차량 신호등이 달리는 팔의 높이, 등 사이의 간격, 상자의 높이(m) */
export const LIGHT = { arm: 6.12, step: 0.45, tall: 0.54 };
/** 팔에 매달린 신호등의 가운데 높이. 크게 만들수록 조금 내려온다. */
export const hang = (size: number): number => LIGHT.arm - 0.15 - (LIGHT.tall / 2) * size;
/** 정지선에서 이보다 먼 신호등은 멀어진 만큼 크게 만든다. 노트북 화면은 사람 눈보다 훨씬 성겨서 실제 크기로는 화살표를 알아볼 수 없다. */
const GROW = { from: 32, most: 1.5 };
/** 보행 신호등의 가운데 높이 */
const WALK_Z = 2.95;
/** 기둥이 떨어져 있어야 하는 거리(m) */
const ROOM: Room = { road: 0.45, wall: 0.5, lane: 1.6, stop: 3, thing: 1 };
/** 연석에서 기둥까지 */
const OUTS = [0.9, 1.4, 2.1, 3, 4.2, 5.6, 7.2, 9];

export interface Side {
  p: Pt;
  /** 달리는 방향 */
  way: number;
}

/** 달리는 방향으로 볼 때 도로 오른쪽 연석에서 out만큼 바깥 */
export function beside(road: Road, dir: 1 | -1, s: number, out: number, laneWidth: number): Side {
  const { p, heading } = along(road.pts, Math.min(road.length, Math.max(0, s)));
  const way = dir === 1 ? heading : heading + Math.PI;
  const side = widthOf(road, laneWidth) / 2 + out;
  return { p: [p[0] + Math.sin(way) * side, p[1] - Math.cos(way) * side], way };
}

/** (앞, 왼쪽)으로 옮긴 점 */
const shift = (p: readonly number[], way: number, ahead: number, left: number): Pt => [
  p[0] + Math.cos(way) * ahead - Math.sin(way) * left,
  p[1] + Math.sin(way) * ahead + Math.cos(way) * left,
];

export function placeSignals(map: MapData, signals: readonly Signal[], spots: FreeSpots): { masts: Mast[]; walkHeads: WalkHead[]; posts: Post[] } {
  const { roads, lanes, turns, stopLines, crosswalks, laneWidth } = map;
  const masts: Mast[] = [];

  for (const { junction, approaches } of signals) {
    for (const approach of approaches) {
      const { road: id, dir } = approach;
      const road = roads[id];
      const own = lanes.filter((l) => l.road === id && l.dir === dir).sort((a, b) => a.index - b.index);
      const line = stopLines.find((l) => l.road === id && l.dir === dir && l.junction === junction && l.rule === 'signal')!;
      const aside = own.reduce((sum, l) => sum + sideOf(road, l.pts[0]), 0) / own.length;
      /** 정지선 뒤 back m에서 신호를 보는 눈 */
      const eyeAt = (back: number): Pt => {
        const { p, heading } = along(road.pts, Math.min(road.length, Math.max(0, line.s - dir * back)));
        return [p[0] + Math.sin(heading) * aside, p[1] - Math.cos(heading) * aside];
      };
      const eye = eyeAt(15);

      const through = turns.filter((t) => t.junction === junction && t.kind === 'straight' && own.some((l) => l.id === t.from));
      const count = own.length >= 4 ? 3 : own.length >= 2 ? 2 : 1;
      const spot =
        junction < 0
          ? midway(map, road, dir, crosswalks.filter((c) => c.road === id && c.junction < 0), line.s, spots)
          : (through.length ? farCorner(map, junction, through.map((t) => lanes[t.to]), spots) : null) ?? across(own.map((l) => l.pts[l.pts.length - 1]), along(own[0].pts, Infinity).heading, laneWidth, spots);
      if (!spot) continue;
      const { p, reach } = spot;
      const ways = reach.length > 1 ? reach : [reach[0], reach[0] + (own.length > 1 ? laneWidth : 0)];
      const [near, far] = [Math.max(1.6, Math.min(...ways)), Math.min(13, Math.max(...ways))];
      const lamps: LampKind[] = ['red', 'yellow', ...(approach.arrow ? (['arrow'] as const) : []), ...(approach.go ? (['green'] as const) : [])];
      const size = Math.min(GROW.most, Math.max(1, dist(eyeAt(2), p) / GROW.from));
      // 옆 신호등과 닿지 않을 만큼만 단다.
      const all = Math.min(count, 1 + Math.floor((far - near) / (lamps.length * LIGHT.step * size + 0.25)));
      const at = Array.from({ length: all }, (_, i) => (all === 1 ? near : near + ((far - near) * i) / (all - 1)));
      const heads = at.map((left): Head => {
        const q = shift(p, spot.way, 0, left);
        const facing = Math.atan2(eye[1] - q[1], eye[0] - q[0]);
        return { approach: approach.id, lamps, p: [q[0] + Math.cos(facing) * 0.1, q[1] + Math.sin(facing) * 0.1, hang(size)], facing, size };
      });
      spots.take(p);
      for (const { p: q } of heads) for (const back of [15, 30, 50]) spots.watch(eyeAt(back), [q[0], q[1]]);
      masts.push({
        p,
        height: LIGHT.arm + 0.75,
        radius: 0.13,
        approach,
        junction,
        arm: shift(p, spot.way, 0, at[at.length - 1] + (lamps.length * LIGHT.step * size) / 2 + 0.15),
        heads,
        facing: spot.way + Math.PI,
      });
    }
  }

  const posts: Post[] = [];
  const walkHeads: WalkHead[] = [];
  for (const { walks } of signals) {
    for (const { id, crosswalks: own } of walks) {
      const [a, b] = farthest(own.flatMap((c) => crossingEnds(map, c)));
      for (const [here, there] of [[a, b], [b, a]]) {
        const p = walkSpot(map, own, here, there, masts, spots);
        const facing = Math.atan2(there[1] - p[1], there[0] - p[0]);
        const mast = masts.find((m) => dist(m.p, p) < 0.01);
        if (!mast) {
          posts.push({ p, height: WALK_Z + 0.45, radius: 0.055, arm: null });
          spots.take(p);
        }
        const out = mast ? 0.3 : 0.17;
        walkHeads.push({ walk: id, p: [p[0] + Math.cos(facing) * out, p[1] + Math.sin(facing) * out, WALK_Z], facing });
      }
    }
  }
  return { masts, walkHeads, posts };
}

/** 도로 가운데 선에서 떨어진 거리(오른쪽 +) */
function sideOf(road: Road, p: Pt3): number {
  let best = { d: Infinity, side: 0 };
  for (let i = 1; i < road.pts.length; i++) {
    const [a, b] = [road.pts[i - 1], road.pts[i]];
    const length = dist(a, b);
    if (!length) continue;
    const [ux, uy] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    const t = Math.min(length, Math.max(0, (p[0] - a[0]) * ux + (p[1] - a[1]) * uy));
    const d = dist(p, [a[0] + ux * t, a[1] + uy * t]);
    if (d < best.d) best = { d, side: (p[0] - a[0]) * uy - (p[1] - a[1]) * ux };
  }
  return best.side;
}

/** 기둥 자리와 팔을 뻗을 때 등을 달 거리들. way는 팔이 왼쪽으로 뻗을 때의 앞쪽 */
interface Spot {
  p: Pt;
  way: number;
  reach: number[];
}

/** 곧장 가서 나오는 길의 오른쪽 모퉁이 */
function farCorner({ roads, laneWidth, crosswalks }: MapData, junction: number, entries: MapData['lanes'], spots: FreeSpots): Spot | null {
  const { road: id, dir } = entries[0];
  const road = roads[id];
  const start = dir === 1 ? road.trim[0] : road.length - road.trim[1];
  const walk = crosswalks.find((c) => c.road === id && c.junction === junction);
  const after = walk ? Math.abs(walk.s - start) + walk.width / 2 + 0.8 : 1;
  for (const out of OUTS) {
    for (const ahead of [0.4, after, after + 2, after + 4, after + 7]) {
      if (ahead > road.length * 0.6) continue;
      const { p, way } = beside(road, dir, start + dir * ahead, out, laneWidth);
      if (!spots.free(p[0], p[1], ROOM)) continue;
      const reach = entries.map(({ pts }) => (pts[0][1] - p[1]) * Math.cos(way) - (pts[0][0] - p[0]) * Math.sin(way));
      return { p, way, reach: [...new Set(reach)] };
    }
  }
  return null;
}

/** 곧장 갈 길이 없으면 들어온 길과 마주 보는 건너편 보도 */
function across(ends: Pt3[], way: number, laneWidth: number, spots: FreeSpots): Spot | null {
  const q: Pt = [ends.reduce((sum, p) => sum + p[0], 0) / ends.length, ends.reduce((sum, p) => sum + p[1], 0) / ends.length];
  for (let ahead = 5; ahead < 60; ahead += 0.5) {
    for (const right of [3, 4, 2.2, 5, 6.2]) {
      const p = shift(q, way, ahead, -right);
      // 가운데 교통섬이 아니라 정말 건너편인지 등이 달릴 자리도 함께 본다.
      const face = shift(q, way, ahead, 0);
      if (!spots.free(p[0], p[1], ROOM) || !spots.free(face[0], face[1], { road: 0.3 })) continue;
      const half = ((ends.length - 1) * laneWidth) / 2;
      return { p, way, reach: ends.length > 1 ? [right - half, right + half] : [right] };
    }
  }
  return null;
}

/** 도로 중간의 보행 신호는 횡단보도를 지나 조금 앞 */
function midway({ laneWidth }: MapData, road: Road, dir: 1 | -1, walks: Crosswalk[], stop: number, spots: FreeSpots): Spot | null {
  const walk = walks.reduce((a, b) => (Math.abs(b.s - stop) < Math.abs(a.s - stop) ? b : a));
  const count = road.lanes[dir === 1 ? 0 : 1];
  for (const ahead of [7, 8.5, 5.5, 10, 12, 4]) {
    for (const out of OUTS) {
      const { p, way } = beside(road, dir, walk.s + dir * (walk.width / 2 + ahead), out, laneWidth);
      if (spots.free(p[0], p[1], ROOM)) return { p, way, reach: Array.from({ length: count }, (_, i) => out + (i + 0.5) * laneWidth) };
    }
  }
  return null;
}

function farthest(ends: Pt3[]): [Pt3, Pt3] {
  let best: [Pt3, Pt3] = [ends[0], ends[1]];
  for (const a of ends) for (const b of ends) if (dist(a, b) > dist(best[0], best[1]) + 1e-6) best = [a, b];
  return best;
}

/** 횡단보도 끝 옆의 자리. 신호등 기둥이 가까우면 그 기둥에 함께 단다. */
function walkSpot({ roads }: MapData, own: Crosswalk[], here: Pt3, there: Pt3, masts: Mast[], spots: FreeSpots): Pt {
  const { width, road, s } = own[0];
  const { heading } = along(roads[road].pts, s);
  const out = Math.atan2(here[1] - there[1], here[0] - there[0]);
  const at = (beyond: number, side: number): Pt => [
    here[0] + Math.cos(out) * beyond + Math.cos(heading) * side,
    here[1] + Math.sin(out) * beyond + Math.sin(heading) * side,
  ];
  const mast = masts.find((m) => dist(m.p, at(0.9, 0)) < width / 2 + 1.7);
  if (mast) return mast.p;
  // 건물이 보도 바로 옆에 있으면 벽에 바짝 붙여서라도 세운다.
  for (const room of [{ ...ROOM, lane: 0.8, thing: 0.6 }, { road: 0.31, wall: 0.08 }]) {
    for (const beyond of [0.7, 1.2, 1.8, 2.6, 0.4]) {
      for (const more of [0.4, 1, -0.4, 1.8, 2.6]) {
        for (const k of [1, -1]) {
          const p = at(beyond, k * (width / 2 + more));
          if (spots.free(p[0], p[1], room)) return p;
        }
      }
    }
  }
  return at(1, width / 2 + 0.4);
}

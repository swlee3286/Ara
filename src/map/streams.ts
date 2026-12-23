/**
 * 개울 바닥. 지도의 물길은 선 하나뿐이라, 옆에 빈 땅이 있는 만큼 넓혀 땅보다 낮은 물길을 만든다.
 * 길이 지나는 곳에서는 끊어 길 아래로 흐르는 것처럼 보이게 한다.
 */
import { along, centroid, dist, distToSegment, lengthOf } from './geom';
import { Grid } from './grid';
import { exits, type RoadIndex } from './roads';
import type { MapData, Pt } from './types';

const STEP = 4;
/** 물길 가운데에서 둑 위까지의 최대 거리 */
const WIDE: Record<string, number> = { 계양천: 13, 매천: 10, 나진포천: 13 };
const NARROW = 5;
/** 노면 가장자리에서 띄우는 거리. 보도와 난간이 들어간다. */
const ROAD_GAP = 4.6;

export interface StreamBed {
  /** 둑 위쪽 가장자리. 물이 흐르는 방향의 왼쪽과 오른쪽이 짝을 이룬다. */
  left: Pt[];
  right: Pt[];
  /** 물 가장자리 */
  waterLeft: Pt[];
  waterRight: Pt[];
  depth: number;
  /** 둑 위쪽 가장자리를 한 바퀴 돈 것 */
  edge: Pt[];
}

export function streamBeds(map: MapData, roads: RoadIndex): StreamBed[] {
  const buildings = new Grid<Pt[]>(32);
  for (const { pts } of map.buildings) {
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    buildings.add(pts, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys));
  }
  const ways = exits(map);
  const free = (p: Pt): boolean => {
    if (roads.clearance(p[0], p[1], ROAD_GAP) < ROAD_GAP) return false;
    if (ways.some((way) => distToSegment(p, way.p, way.q) < way.half + ROAD_GAP)) return false;
    let clear = true;
    buildings.each(p[0] - 3, p[1] - 3, p[0] + 3, p[1] + 3, (pts) => {
      const c = centroid(pts);
      const far = Math.max(...pts.map((q) => dist(q, c)));
      if (dist(c, p) < far + 3) clear = false;
    });
    return clear;
  };
  const beds: StreamBed[] = [];
  for (const line of map.lines) {
    if (line.kind !== 'stream') continue;
    const pts = smooth(line.pts);
    const length = lengthOf(pts);
    const most = WIDE[line.name] ?? NARROW;
    const count = Math.floor(length / STEP);
    if (count < 3) continue;
    const spots = Array.from({ length: count + 1 }, (_, i) => {
      const { p } = along(pts, i * STEP);
      // 방향은 앞뒤 몇 미터를 함께 보아 둑이 들쭉날쭉하지 않게 한다.
      const [a, b] = [along(pts, i * STEP - 8).p, along(pts, i * STEP + 8).p];
      const len = dist(a, b) || 1;
      const n: Pt = [(b[1] - a[1]) / len, -(b[0] - a[0]) / len];
      const reach = (sign: number) => {
        let w = 0;
        while (w < most && free([p[0] + n[0] * sign * (w + 1), p[1] + n[1] * sign * (w + 1)])) w++;
        return w;
      };
      const ok = free([p[0], p[1]]);
      return { p, n, l: ok ? reach(-1) : 0, r: ok ? reach(1) : 0 };
    });
    // 폭이 갑자기 바뀌지 않게 이웃 가운데 좁은 쪽에 맞춘 다음 고르게 섞는다.
    const even = (key: 'l' | 'r') => {
      const low = spots.map((_, i) => Math.min(...spots.slice(Math.max(0, i - 1), i + 2).map((s) => s[key] || Infinity)));
      return low.map((_, i) => {
        const near = low.slice(Math.max(0, i - 2), i + 3).filter((v) => v < Infinity);
        return near.reduce((a, b) => a + b, 0) / Math.max(1, near.length);
      });
    };
    const [l, r] = [even('l'), even('r')];
    let run: number[] = [];
    const flush = () => {
      if (run.length > 3) beds.push(makeBed(run.map((i) => ({ p: spots[i].p, n: spots[i].n, l: l[i], r: r[i] }))));
      run = [];
    };
    spots.forEach((s, i) => {
      if (s.l >= 2 && s.r >= 2) run.push(i);
      else flush();
    });
    flush();
  }
  return beds;
}

function makeBed(spots: { p: Pt; n: Pt; l: number; r: number }[]): StreamBed {
  const narrow = Math.min(...spots.map((s) => Math.min(s.l, s.r)));
  const depth = Math.min(2.6, 0.9 + narrow * 0.2);
  const side = (pick: (s: (typeof spots)[number]) => number) =>
    spots.map((s): Pt => [s.p[0] + s.n[0] * pick(s), s.p[1] + s.n[1] * pick(s)]);
  const water = (w: number) => Math.max(1, Math.min(w - depth * 1.2, w * 0.62));
  const left = side((s) => -s.l);
  const right = side((s) => s.r);
  return {
    left,
    right,
    waterLeft: side((s) => -water(s.l)),
    waterRight: side((s) => water(s.r)),
    depth,
    edge: [...right, ...left.slice().reverse()],
  };
}

/** 꺾인 모서리를 둥글린다. */
function smooth(pts: readonly Pt[]): Pt[] {
  let line = [...pts];
  for (let round = 0; round < 3; round++) {
    const next: Pt[] = [line[0]];
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]];
      next.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    next.push(line[line.length - 1]);
    line = next;
  }
  return line;
}

/** 표지판과 도로명판을 세울 자리. 제한속도, 일시정지, 어린이보호구역, 유턴, 횡단보도, 진입금지, 갈 방향을 알려 주는 큰 판 */
import { along } from './geom';
import { speedParts } from './marks';
import { beside, hang, LIGHT, type Mast, type Post, type Side } from './posts';
import type { FreeSpots, Room } from './spots';
import type { MapData, Pt, Pt3, Road, TurnKind } from './types';

export type SignFace = `speed${number}` | 'stop' | 'school' | 'schoolEnd' | 'uturn' | 'uturnNote' | 'crosswalk' | 'noEntry';

export interface Sign {
  face: SignFace;
  /** 판의 가운데 */
  p: Pt3;
  /** 판이 향하는 쪽 */
  facing: number;
}

/** 이름만 적은 판. street: 길 이름(파란 판, 양쪽), junction: 교차로 이름(초록 판, 한쪽) */
export interface Plate {
  kind: 'street' | 'junction';
  text: string;
  /** street는 기둥에 닿는 끝, junction은 판의 가운데 */
  p: Pt3;
  facing: number;
}

/** 교차로에 닿기 전에 갈 방향마다 길 이름을 알려 주는 큰 판 */
export interface Guide {
  p: Pt3;
  facing: number;
  /** 교차로 번호 */
  junction: number;
  names: Partial<Record<'left' | 'straight' | 'right', string>>;
}

export interface RoadSigns {
  posts: Post[];
  signs: Sign[];
  plates: Plate[];
  guides: Guide[];
}

const ROOM: Room = { road: 0.35, wall: 0.3, lane: 1.4, stop: 3, thing: 1.2 };
const NARROW = [0.55, 0.9, 1.3, 1.8];
/** 큰 판의 가로, 세로와 가운데 높이(m) */
export const GUIDE = { w: 4.4, h: 2.3, z: 6.1, back: 95 };
/** 같은 제한속도를 다시 알려 주는 간격(m) */
const AGAIN = 400;

const isMain = ({ cls, link }: Road): boolean => !link && (cls === 'secondary' || cls === 'tertiary');

export function placeRoadSigns(map: MapData, masts: readonly Mast[], spots: FreeSpots): RoadSigns {
  const { roads, lanes, turns, junctions, stopLines, crosswalks, laneWidth } = map;
  const out: RoadSigns = { posts: [], signs: [], plates: [], guides: [] };

  /** 달리는 방향의 오른쪽 길가에서 빈자리를 찾는다. ahead는 s에서 앞으로 옮겨 볼 거리들 */
  const find = (road: Road, dir: 1 | -1, s: number, ahead: readonly number[], outs = NARROW, room = ROOM): Side | null => {
    const walks = crosswalks.filter((c) => c.road === road.id);
    for (const o of outs) {
      for (const a of ahead) {
        const at = s + dir * a;
        if (at < road.trim[0] || at > road.length - road.trim[1]) continue;
        if (walks.some((c) => Math.abs(c.s - at) < c.width / 2 + 0.3)) continue;
        if (Math.abs(along(road.pts, at).p[2]) > 0.05) continue;
        const side = beside(road, dir, at, o, laneWidth);
        if (spots.free(side.p[0], side.p[1], room)) return side;
      }
    }
    return null;
  };
  /** 기둥 하나에 표지판을 위에서부터 단다. */
  const post = ({ p, way }: Side, faces: readonly SignFace[], z = 2.1): number => {
    const facing = way + Math.PI;
    const front: Pt = [p[0] + Math.cos(facing) * 0.06, p[1] + Math.sin(facing) * 0.06];
    let top = z;
    for (const face of [...faces].reverse()) {
      const { h } = SIGNS[face];
      out.signs.push({ face, p: [front[0], front[1], top + h / 2], facing });
      top += h + 0.05;
    }
    out.posts.push({ p, height: top + 0.05, radius: 0.04, arm: null });
    // 나무가 표지판을 가리지 않게 조금 앞쪽도 비워 둔다.
    spots.take(p);
    spots.take([p[0] - Math.cos(way) * 7, p[1] - Math.sin(way) * 7]);
    return top;
  };

  /** 이 차로 묶음으로 들어오는 길들 */
  const into = new Map<string, Set<string>>();
  /** 여기서 방향마다 나갈 수 있는 길 */
  const outOf = new Map<string, { kind: TurnKind; road: number }[]>();
  for (const { from, to, kind } of turns) {
    const [a, b] = [lanes[from], lanes[to]];
    const [ka, kb] = [`${a.road}:${a.dir}`, `${b.road}:${b.dir}`];
    into.set(kb, (into.get(kb) ?? new Set()).add(ka));
    outOf.set(ka, [...(outOf.get(ka) ?? []), { kind, road: b.road }]);
  }
  const nameTo = (road: number, dir: number, kinds: readonly TurnKind[]): string => {
    const own = roads[road].name;
    const names = (outOf.get(`${road}:${dir}`) ?? []).filter((t) => kinds.includes(t.kind)).map((t) => roads[t.road].name);
    return names.find((n) => n && n !== own) ?? names.find(Boolean) ?? '';
  };

  /** 이미 표지판을 단 횡단보도와 방향 */
  const walked = new Set<string>();
  for (const { road: id, dir, s, rule } of stopLines) {
    if (rule !== 'stop') continue;
    const road = roads[id];
    const side = find(road, dir, s, [0.3, -0.7, -1.7, 1, -3, -4.5, -6], NARROW, { ...ROOM, lane: 0.8, stop: 2 });
    if (!side) continue;
    // 정지선 바로 앞에 신호등 없는 횡단보도가 있으면 그 표지판도 같은 기둥에 단다.
    const walk = crosswalks.findIndex((c) => c.road === id && !c.signal && (c.s - s) * dir > 0 && Math.abs(c.s - s) < 9);
    if (walk >= 0) walked.add(`${walk}:${dir}`);
    const top = post(side, walk >= 0 ? ['stop', 'crosswalk'] : ['stop'], 2);
    const crossing = nameTo(id, dir, ['right', 'left']);
    if (crossing && crossing !== road.name) out.plates.push({ kind: 'street', text: crossing, p: [side.p[0], side.p[1], top + 0.16], facing: side.way + Math.PI });
    if (road.name) out.plates.push({ kind: 'street', text: road.name, p: [side.p[0], side.p[1], top + 0.48], facing: side.way + Math.PI / 2 });
    if (crossing || road.name) out.posts[out.posts.length - 1].height = top + 0.66;
  }

  /** 달리는 방향으로 이 도로에 들어선 뒤 첫 표지판을 세울 만한 곳 */
  const entry = (road: Road, dir: 1 | -1): number => {
    const start = dir === 1 ? road.trim[0] : road.length - road.trim[1];
    const walk = crosswalks.filter((c) => c.road === road.id && Math.abs(c.s - start) < 14).map((c) => Math.abs(c.s - start) + c.width / 2);
    return start + dir * Math.max(7, ...walk.map((w) => w + 5));
  };
  const zoneAt = (road: Road, s: number): boolean => road.zones.some(([a, b]) => s > a && s < b);
  const endOf = (key: string): { road: Road; s: number } => {
    const [id, dir] = key.split(':').map(Number);
    return { road: roads[id], s: dir === 1 ? roads[id].length - 0.5 : 0.5 };
  };
  const partsOf = (road: Road, dir: 1 | -1) => {
    const parts = speedParts(road).filter((p) => p.to - p.from > 0.01);
    if (dir === -1) parts.reverse();
    return parts.map(({ from, to, speed }) => ({ start: dir === 1 ? from : to, end: dir === 1 ? to : from, speed, zone: zoneAt(road, (from + to) / 2) }));
  };
  for (const road of roads) {
    if (road.link) continue;
    const main = isMain(road);
    const tries = [0, 2, -2, 4, -4, 7, 10, 14, 19, 25];
    for (const dir of [1, -1] as const) {
      if (!road.lanes[dir === 1 ? 0 : 1] || road.length < (main ? 60 : 45)) continue;
      const before = [...(into.get(`${road.id}:${dir}`) ?? [])].map(endOf).map(({ road: r, s }) => ({ zone: zoneAt(r, s), speed: speedParts(r).find((p) => s >= p.from && s <= p.to)?.speed ?? 0, main: isMain(r) }));
      const parts = partsOf(road, dir);
      const from = junctions[dir === 1 ? road.from : road.to];
      parts.forEach(({ start, end, speed, zone }, i) => {
        const first = i === 0;
        const at = first ? entry(road, dir) : start + dir;
        const length = Math.abs(end - at);
        if (length < 15 && !zone) return;
        const past = first ? before : [{ zone: parts[i - 1].zone, speed: parts[i - 1].speed, main }];
        const changed = past.some((p) => p.speed !== speed);
        const entered = zone && past.some((p) => !p.zone);
        const left = !zone && past.some((p) => p.zone) && !first;
        const faces: SignFace[] = [];
        if (entered) faces.push('school');
        else {
          if (left) faces.push('schoolEnd');
          // 교차로에서 들어선 차에게는 바뀐 속도를, 큰길에서는 신호 교차로를 지날 때마다 알려 준다.
          if (changed && (main || past.some((p) => p.main))) faces.push(`speed${speed}`);
          else if (first && main && from.kind === 'cross' && from.signal && length > 120 && !zone) faces.push(`speed${speed}`);
        }
        if (faces.length) {
          const side = find(road, dir, at, tries);
          if (side) post(side, faces);
        }
        if (main && !zone) {
          for (let s = AGAIN; s < length - 120; s += AGAIN) {
            const side = find(road, dir, at + dir * s, tries);
            if (side) post(side, [`speed${speed}`]);
          }
        }
      });
    }
    // 한 방향으로만 갈 수 있는 길을 거꾸로 들어가려는 곳
    const end = junctions[road.to];
    if (road.oneway && !road.dual && road.length > 20 && end.kind === 'cross' && !stopLines.some((l) => l.road === road.id && l.rule === 'signal')) {
      const side = find(road, -1, road.length - road.trim[1] - 1.5, [0, 1.5, 3, 5]);
      if (side) post(side, ['noEntry']);
    }
  }

  // 신호등이 없는 횡단보도
  for (const [i, c] of crosswalks.entries()) {
    if (c.signal) continue;
    const road = roads[c.road];
    for (const dir of [1, -1] as const) {
      if (!road.lanes[dir === 1 ? 0 : 1] || walked.has(`${i}:${dir}`)) continue;
      const side = find(road, dir, c.s - dir * (c.width / 2 + 0.7), [0, -1, -2.6, -4.2, -6]);
      if (side) post(side, ['crosswalk']);
    }
  }

  for (const mast of masts) {
    const { approach, arm, p, heads, facing } = mast;
    const { road: id, dir } = approach;
    const back: Pt = [Math.cos(facing), Math.sin(facing)];
    const reach = Math.hypot(arm[0] - p[0], arm[1] - p[1]) || 1;
    const left: Pt = [(arm[0] - p[0]) / reach, (arm[1] - p[1]) / reach];
    const on = (t: number, z: number): Pt3 => [p[0] + left[0] * t + back[0] * 0.12, p[1] + left[1] * t + back[1] * 0.12, z];
    // 유턴할 수 있는 곳에서는 팔을 조금 더 뻗어 표지판을 단다.
    if ((outOf.get(`${id}:${dir}`) ?? []).some((t) => t.kind === 'uturn')) {
      const t = reach + SIGNS.uturn.w / 2 + 0.1;
      const z = hang(1) + 0.1;
      out.signs.push({ face: 'uturn', p: on(t, z), facing }, { face: 'uturnNote', p: on(t, z - SIGNS.uturn.h / 2 - SIGNS.uturnNote.h / 2 - 0.03), facing });
      mast.arm = [p[0] + left[0] * (t + 0.3), p[1] + left[1] * (t + 0.3)];
    }
    if (mast.junction < 0) continue;
    const junction = junctions[mast.junction];
    if (junction.named) {
      const middle = heads.length > 1 ? reachOf(p, left, heads[0].p) * 0.5 + reachOf(p, left, heads[1].p) * 0.5 : reachOf(p, left, heads[0].p);
      out.plates.push({ kind: 'junction', text: junction.name, p: on(middle, LIGHT.arm + 0.42), facing });
    }
    const crossing = nameTo(id, dir, ['right', 'left']);
    // 왼쪽은 차가 다니는 쪽이므로 보도 쪽으로 단다.
    if (crossing && crossing !== roads[id].name) out.plates.push({ kind: 'street', text: crossing, p: [p[0] - left[0] * 0.08, p[1] - left[1] * 0.08, 3.6], facing });

    // 차로가 많은 큰길에서는 교차로에 닿기 전에 큰 판으로 미리 알려 준다.
    const road = roads[id];
    const line = stopLines.find((l) => l.road === id && l.dir === dir && l.junction === mast.junction)!;
    const room = dir === 1 ? line.s - road.trim[0] : road.length - road.trim[1] - line.s;
    if (!isMain(road) || road.lanes[dir === 1 ? 0 : 1] < 2 || room < 110) continue;
    const names = { left: nameTo(id, dir, ['left']), straight: nameTo(id, dir, ['straight']), right: nameTo(id, dir, ['right']) };
    if (new Set(Object.values(names).filter(Boolean)).size < 2) continue;
    const side = find(road, dir, line.s - dir * Math.min(GUIDE.back, room * 0.6), [0, 3, -3, 6, -6, 10, -10, 15], [0.9, 1.4, 2, 2.8]);
    if (!side) continue;
    const over = 0.9 + GUIDE.w / 2 - 0.1;
    const lean: Pt = [-Math.sin(side.way), Math.cos(side.way)];
    const facingBack = side.way + Math.PI;
    out.posts.push({ p: side.p, height: GUIDE.z + GUIDE.h / 2 + 0.15, radius: 0.12, arm: [side.p[0] + lean[0] * (over + GUIDE.w / 2 - 0.3), side.p[1] + lean[1] * (over + GUIDE.w / 2 - 0.3)] });
    spots.take(side.p);
    // 높이 달린 판이라 멀리서부터 나무에 가린다. 앞쪽 30m는 가로수를 비운다.
    for (const d of [8, 16, 24]) spots.take([side.p[0] - Math.cos(side.way) * d, side.p[1] - Math.sin(side.way) * d]);
    out.guides.push({
      p: [side.p[0] + lean[0] * over + Math.cos(facingBack) * 0.16, side.p[1] + lean[1] * over + Math.sin(facingBack) * 0.16, GUIDE.z],
      facing: facingBack,
      junction: mast.junction,
      names,
    });
  }
  return out;
}

const reachOf = (p: Pt, left: Pt, q: readonly number[]): number => (q[0] - p[0]) * left[0] + (q[1] - p[1]) * left[1];

/** 표지판마다 모양과 크기(m), 무늬 그림에서 차지하는 칸 */
export interface SignShape {
  shape: 'round' | 'octagon' | 'house' | 'rect';
  w: number;
  h: number;
  /** 가로 4칸, 세로 4칸으로 나눈 그림에서 왼쪽 아래 자리와 크기 */
  cell: readonly [x: number, y: number, w: number, h: number];
}

const round = (x: number, y: number, size: number): SignShape => ({ shape: 'round', w: size, h: size, cell: [x + 0.04, y + 0.04, 0.92, 0.92] });
/** 판에 적을 수 있는 제한속도 */
export const LIMITS = [30, 40, 50, 60, 70, 80] as const;
export const SIGNS: Record<SignFace, SignShape> = {
  ...Object.fromEntries(LIMITS.map((v, i) => [`speed${v}`, round(i % 4, i < 4 ? 3 : 2, 0.72)])),
  stop: { shape: 'octagon', w: 0.72, h: 0.72, cell: [2.04, 2.04, 0.92, 0.92] },
  uturn: round(3, 2, 0.72),
  noEntry: round(0, 1, 0.66),
  crosswalk: { shape: 'house', w: 0.72, h: 0.7, cell: [1.04, 1.04, 0.92, 0.894] },
  uturnNote: { shape: 'rect', w: 0.72, h: 0.26, cell: [2.04, 1.04, 0.92, 0.332] },
  schoolEnd: { shape: 'rect', w: 0.86, h: 0.42, cell: [2.04, 1.46, 0.92, 0.449] },
  school: { shape: 'rect', w: 0.86, h: 1.29, cell: [3.04, 0.04, 0.92, 1.38] },
};

/** 주행 도로만 고르고, 빠진 차로 수와 제한속도를 채운다(기획서 3장 2번, 4장). */
import { dist } from '../../src/map/geom';
import type { Pt, RoadClass, Source, Structure } from '../../src/map/types';
import type { OsmData, OsmWay, Tags } from './osm';
import type { Overrides, RoadOverride } from './overrides';
import { LINK_LANES, ROAD_RULES } from './rules';

export interface RoadWay {
  id: string;
  refs: string[];
  name: string;
  cls: RoadClass;
  link: boolean;
  oneway: boolean;
  lanes: [forward: number, backward: number];
  shared: boolean;
  lanesSrc: Source;
  speed: number;
  speedSrc: Source;
  structure: Structure;
  layer: number;
}

const DRIVABLE = /^(secondary|tertiary|residential|unclassified)(_link)?$/;

export const isDrivable = (tags: Tags): boolean => DRIVABLE.test(tags.highway ?? '');

const bothWays = (total: number): [number, number] => [Math.ceil(total / 2), Math.floor(total / 2)];

function readLanes(way: RoadWay, tags: Tags): boolean {
  const n = Number(tags.lanes);
  if (!Number.isInteger(n) || n < 1) return false;
  way.shared = !way.oneway && n === 1;
  way.lanes = way.oneway ? [n, 0] : way.shared ? [1, 1] : bothWays(n);
  return true;
}

function readSpeed(way: RoadWay, tags: Tags): boolean {
  const v = Number(tags.maxspeed);
  if (!(v > 0)) return false;
  way.speed = v;
  return true;
}

function applyOverride(way: RoadWay, o: RoadOverride | undefined): void {
  if (!o) return;
  const perSide = o.한방향차로 ?? (o.왕복차로 && way.oneway ? Math.ceil(o.왕복차로 / 2) : undefined);
  if (perSide !== undefined || o.왕복차로 !== undefined) {
    way.shared = !way.oneway && o.왕복차로 === 1;
    if (way.shared) way.lanes = [1, 1];
    else if (perSide !== undefined) way.lanes = [perSide, way.oneway ? 0 : perSide];
    else way.lanes = bothWays(o.왕복차로!);
    way.lanesSrc = 'override';
  }
  if (o.제한속도 !== undefined) {
    way.speed = o.제한속도;
    way.speedSrc = 'override';
  }
}

/** 이름과 등급이 같은 도로 중 가장 가까운 것. 거리가 같으면 더 긴 쪽을 고른다. */
function closest(way: RoadWay, known: RoadWay[], shape: (w: RoadWay) => Pt[]): RoadWay | null {
  let best: RoadWay | null = null;
  let bestD = Infinity;
  let bestLen = 0;
  for (const other of known) {
    if (other.name !== way.name || other.cls !== way.cls || other.link !== way.link) continue;
    const pts = shape(other);
    let d = Infinity;
    for (const p of shape(way)) for (const q of pts) d = Math.min(d, dist(p, q));
    const len = pts.reduce((sum, p, i) => (i ? sum + dist(pts[i - 1], p) : 0), 0);
    if (d < bestD - 1 || (d < bestD + 1 && len > bestLen)) {
      best = other;
      bestD = d;
      bestLen = len;
    }
  }
  return best;
}

export function readWays(osm: OsmData, overrides: Overrides, position: (ref: string) => Pt): RoadWay[] {
  const ways: RoadWay[] = [];
  const lanesKnown: RoadWay[] = [];
  const speedKnown: RoadWay[] = [];

  const read = ({ id, refs, tags }: OsmWay): void => {
    const [cls, link] = tags.highway.split('_') as [RoadClass, string | undefined];
    const reversed = tags.oneway === '-1';
    const oneway = reversed || tags.oneway === 'yes' || tags.junction === 'roundabout';
    const rule = ROAD_RULES[cls];
    // 고가차도 이름만 적고 bridge 표시를 빠뜨린 곳도 다리로 본다.
    const bridge = (tags.bridge ?? 'no') !== 'no' || tags['bridge:name'] !== undefined;
    const structure: Structure = bridge ? 'bridge' : (tags.tunnel ?? 'no') !== 'no' ? 'tunnel' : 'ground';
    const way: RoadWay = {
      id,
      refs: reversed ? [...refs].reverse() : refs,
      name: tags.name ?? '',
      cls,
      link: link !== undefined,
      oneway,
      lanes: link ? [LINK_LANES, oneway ? 0 : LINK_LANES] : oneway ? [rule.oneway, 0] : bothWays(rule.lanes),
      shared: false,
      lanesSrc: 'rule',
      speed: rule.speed,
      speedSrc: 'rule',
      structure,
      layer: Number(tags.layer ?? 0) || { bridge: 1, tunnel: -1, ground: 0 }[structure],
    };
    if (readLanes(way, tags)) {
      way.lanesSrc = 'osm';
      // 양방향 1차로는 좁은 한 곳에만 적는 값이라 같은 이름의 다른 구간으로 옮기지 않는다.
      if (!way.shared) lanesKnown.push(way);
    }
    if (readSpeed(way, tags)) {
      way.speedSrc = 'osm';
      speedKnown.push(way);
    }
    ways.push(way);
  };

  for (const way of osm.ways.values()) if (isDrivable(way.tags)) read(way);

  const shapes = new Map<RoadWay, Pt[]>();
  const shape = (w: RoadWay): Pt[] => {
    let pts = shapes.get(w);
    if (!pts) shapes.set(w, (pts = w.refs.map(position)));
    return pts;
  };

  for (const way of ways) {
    if (way.name && way.lanesSrc === 'rule') {
      const like = closest(way, lanesKnown, shape);
      if (like) {
        const perSide = like.lanes[0];
        way.lanes = way.oneway ? [perSide, 0] : like.oneway ? [perSide, perSide] : [...like.lanes];
        way.lanesSrc = 'name';
      }
    }
    if (way.name && way.speedSrc === 'rule') {
      const like = closest(way, speedKnown, shape);
      if (like) {
        way.speed = like.speed;
        way.speedSrc = 'name';
      }
    }
  }

  const names = new Set(ways.map((w) => w.name));
  const ids = new Set(ways.map((w) => w.id));
  for (const name of Object.keys(overrides.도로)) {
    if (!names.has(name)) throw new Error(`overrides.json: "${name}"이라는 도로가 지도에 없습니다.`);
  }
  for (const id of Object.keys(overrides.구간)) {
    if (!ids.has(id)) throw new Error(`overrides.json: ${id}번 구간이 지도에 없습니다.`);
  }
  for (const way of ways) {
    applyOverride(way, overrides.도로[way.name]);
    applyOverride(way, overrides.구간[way.id]);
  }
  return ways;
}

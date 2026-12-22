/** 시험용 작은 지도. 위치는 지도 가운데에서 잰 미터이고, 위도와 경도는 지어낸 값이다. */
import { convert } from '../scripts/map/convert';
import { NO_EXTRAS, type Extras } from '../scripts/map/extras';
import { projection, type Tags } from '../scripts/map/osm';
import { NO_OVERRIDES, type Overrides } from '../scripts/map/overrides';
import type { Junction, MapData, Road } from '../src/map/types';

export interface SmallMap {
  /** 이름: [x, y, 표시] */
  points: Record<string, [x: number, y: number, tags?: Tags]>;
  /** 번호: [지나는 점들, 표시] */
  ways: Record<string, [points: string, tags: Tags]>;
  /** [종류, 들어오는 길, 점, 나가는 길] */
  restrictions?: [kind: string, from: string, via: string, to: string][];
}

const HALF = 400;

export function smallMapXml({ points, ways, restrictions = [] }: SmallMap): string {
  const [lat0, lon0] = [10, 20];
  const { project } = projection({ minlat: lat0, maxlat: lat0, minlon: lon0, maxlon: lon0 });
  const perLat = project(lat0 + 1, lon0)[1];
  const perLon = project(lat0, lon0 + 1)[0];
  const tagsXml = (tags: Tags = {}) =>
    Object.entries(tags)
      .map(([k, v]) => `<tag k="${k}" v="${v}"/>`)
      .join('');
  const lat = (y: number) => lat0 + y / perLat;
  const lon = (x: number) => lon0 + x / perLon;
  return [
    '<osm version="0.6">',
    `<bounds minlat="${lat(-HALF)}" minlon="${lon(-HALF)}" maxlat="${lat(HALF)}" maxlon="${lon(HALF)}"/>`,
    ...Object.entries(points).map(([id, [x, y, tags]]) => `<node id="${id}" lat="${lat(y)}" lon="${lon(x)}">${tagsXml(tags)}</node>`),
    ...Object.entries(ways).map(
      ([id, [refs, tags]]) =>
        `<way id="${id}">${refs
          .split(' ')
          .map((r) => `<nd ref="${r}"/>`)
          .join('')}${tagsXml(tags)}</way>`,
    ),
    ...restrictions.map(
      ([kind, from, via, to], i) =>
        `<relation id="r${i}"><member type="way" ref="${from}" role="from"/><member type="node" ref="${via}" role="via"/>` +
        `<member type="way" ref="${to}" role="to"/>${tagsXml({ type: 'restriction', restriction: kind })}</relation>`,
    ),
    '</osm>',
  ].join('\n');
}

export const buildSmallMap = (small: SmallMap, overrides: Overrides = NO_OVERRIDES, extras: Extras = NO_EXTRAS): MapData =>
  convert(smallMapXml(small), overrides, extras).map;

/** 이 점이 들어 있는 교차로 */
export const junctionAt = (map: MapData, point: string): Junction => map.junctions.find((j) => j.osm.includes(point))!;

/** 이 번호의 길로 만든 도로들 */
export const roadsOf = (map: MapData, way: string): Road[] => map.roads.filter((r) => r.spans.some((s) => s.way === way));

/** 교차로에서 갈 수 있는 방향들: "들어온 길>나간 길 종류" */
export function turnsAt(map: MapData, junction: Junction): string[] {
  const way = (lane: number, last: boolean) => {
    const { road, dir } = map.lanes[lane];
    const { spans } = map.roads[road];
    return spans[(dir === 1) === last ? spans.length - 1 : 0].way;
  };
  const list = map.turns.filter((t) => t.junction === junction.id).map((t) => `${way(t.from, true)}>${way(t.to, false)} ${t.kind}`);
  return [...new Set(list)].sort();
}

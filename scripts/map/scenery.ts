/** 도로가 아닌 것: 건물, 공원과 물, 배경 도로, 버스정류장, 이름표, 학교 */
import { centroid, dist, distToPolygon, insidePolygon, signedArea } from '../../src/map/geom';
import type {
  Area,
  AreaKind,
  BackgroundLine,
  Building,
  BuildingKind,
  BusStop,
  Label,
  Place,
  PlaceKind,
  Pt,
} from '../../src/map/types';
import type { BackgroundRoad } from './height';
import type { OsmData, Tags } from './osm';
import { EXTRA } from './extras';
import { LEVELS, LEVEL_HEIGHT, SCHOOL_ZONE } from './rules';

/** 학교나 유치원 하나. 경계가 없으면 점 둘레를 학교 터로 본다. */
export interface School {
  name: string;
  p: Pt;
  outline: Pt[] | null;
  /** 초등학교, 특수학교, 유치원, 어린이집 */
  children: boolean;
}

export interface Scenery {
  buildings: Building[];
  areas: Area[];
  lines: BackgroundLine[];
  /** 배경 도로의 위아래 순서. 입체 교차를 계산할 때 쓴다. */
  service: BackgroundRoad[];
  busStops: BusStop[];
  labels: Label[];
  places: Place[];
  schools: School[];
}

interface Shape {
  tags: Tags;
  outer: Pt[];
  holes: Pt[][];
}

type Position = (ref: string) => Pt;

/** 끝과 끝이 이어지는 선들을 하나의 고리로 만든다. */
function joinRings(lines: string[][]): string[][] {
  const rings: string[][] = [];
  const left = lines.map((l) => [...l]);
  while (left.length) {
    const ring = left.pop()!;
    while (ring[0] !== ring[ring.length - 1]) {
      const tail = ring[ring.length - 1];
      const i = left.findIndex((l) => l[0] === tail || l[l.length - 1] === tail);
      if (i < 0) break;
      const [next] = left.splice(i, 1);
      if (next[0] !== tail) next.reverse();
      ring.push(...next.slice(1));
    }
    if (ring.length > 3 && ring[0] === ring[ring.length - 1]) rings.push(ring);
  }
  return rings;
}

function readShapes(osm: OsmData, position: Position): Shape[] {
  const ring = (refs: string[]): Pt[] => refs.slice(1).map(position);
  const shapes: Shape[] = [];
  for (const { refs, tags } of osm.ways.values()) {
    if (refs.length > 3 && refs[0] === refs[refs.length - 1] && Object.keys(tags).length > 0) {
      shapes.push({ tags, outer: ring(refs), holes: [] });
    }
  }
  for (const { members, tags } of osm.relations.values()) {
    if (tags.type !== 'multipolygon') continue;
    const rings = (role: string) =>
      joinRings(members.filter((m) => m.role === role && osm.ways.has(m.ref)).map((m) => osm.ways.get(m.ref)!.refs)).map(ring);
    const inners = rings('inner');
    for (const outer of rings('outer')) {
      shapes.push({ tags, outer, holes: inners.filter((hole) => insidePolygon(hole[0], outer)) });
    }
  }
  return shapes;
}

/** 다각형을 지도 범위 안으로 자른다. */
function clipPolygon(pts: Pt[], halfX: number, halfY: number): Pt[] {
  let out = pts;
  for (const [axis, sign, limit] of [
    [0, 1, halfX],
    [0, -1, halfX],
    [1, 1, halfY],
    [1, -1, halfY],
  ] as const) {
    const input = out;
    out = [];
    input.forEach((b, i) => {
      const a = input[(i + input.length - 1) % input.length];
      const da = limit - sign * a[axis];
      const db = limit - sign * b[axis];
      if (da >= 0 !== db >= 0) {
        const t = da / (da - db);
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
      if (db >= 0) out.push(b);
    });
  }
  return out;
}

/** 지도 범위 안에 있는 부분만 남긴다. */
function clipLine(pts: Pt[], halfX: number, halfY: number): Pt[][] {
  const inside = (p: Pt) => Math.abs(p[0]) <= halfX && Math.abs(p[1]) <= halfY;
  const out: Pt[][] = [];
  let line: Pt[] = [];
  const flush = () => {
    if (line.length > 1) out.push(line);
    line = [];
  };
  pts.forEach((p, i) => {
    if (inside(p)) {
      line.push(p);
      return;
    }
    // 경계를 넘는 마지막 선분은 화면 밖으로 조금 나가게 둔다.
    if (i > 0 && inside(pts[i - 1])) line.push(p);
    flush();
    if (i + 1 < pts.length && inside(pts[i + 1])) line.push(p);
  });
  flush();
  return out;
}

const BUILDING_KINDS: Record<string, BuildingKind> = {
  apartments: 'apartment',
  residential: 'house',
  house: 'house',
  detached: 'house',
  commercial: 'shop',
  retail: 'shop',
  office: 'shop',
  industrial: 'factory',
  warehouse: 'factory',
  data_center: 'factory',
  school: 'school',
  kindergarten: 'school',
  university: 'school',
  church: 'public',
  cathedral: 'public',
  civic: 'public',
  hospital: 'public',
  post_office: 'public',
  stadium: 'public',
  townhall: 'public',
  construction: 'frame',
};
const PUBLIC = /^(townhall|hospital|police|fire_station|post_office|courthouse|library|arts_centre|place_of_worship)$/;
const isSchool = ({ amenity, building }: Tags): boolean =>
  /^(school|kindergarten)$/.test(amenity ?? '') || /^(school|kindergarten)$/.test(building ?? '');
/** 학교로 표시되어 있지만 어린이보호구역 대상이 아닌 곳 */
const notSchool = (name: string): boolean => /대학교|영어마을/.test(name);
const forChildren = ({ amenity, building, name }: Tags): boolean =>
  amenity === 'kindergarten' || building === 'kindergarten' || /초등학교|서희학교|유치원|어린이집/.test(name ?? '');

function areaKind(tags: Tags): AreaKind | null {
  const { natural, landuse, leisure, amenity } = tags;
  if (natural === 'water') return 'water';
  if (natural === 'wood' || landuse === 'forest') return 'wood';
  if (leisure === 'park') return 'park';
  if (leisure === 'pitch' || leisure === 'track') return 'pitch';
  if (/^(school|kindergarten|university)$/.test(amenity ?? '')) return 'school';
  if (landuse === 'cemetery' || landuse === 'grass' || leisure === 'golf_course') return 'grass';
  if (landuse === 'construction' || landuse === 'brownfield') return 'site';
  if (landuse === 'greenfield') return 'bare';
  if (landuse === 'retail') return 'paved';
  if (landuse === 'residential' && tags.name) return 'apartment';
  if (amenity === 'parking' && !tags.building) return 'parking';
  return null;
}
/** 겹칠 때 아래에 그릴 것부터 */
const AREA_ORDER: AreaKind[] = ['bare', 'paved', 'apartment', 'site', 'wood', 'grass', 'park', 'school', 'parking', 'pitch', 'water'];

/** building=yes처럼 종류가 없는 건물은 다른 표시와 땅의 쓰임새로 짐작한다. */
function buildingKind(tags: Tags, center: Pt, shapes: Shape[]): BuildingKind {
  const known = BUILDING_KINDS[tags.building];
  if (known) return known;
  if (PUBLIC.test(tags.amenity ?? '') || tags.office === 'government' || tags.religion) return 'public';
  if (tags.shop || tags.amenity || tags.office) return 'shop';
  const inside = (test: (t: Tags) => boolean) => shapes.some((s) => test(s.tags) && insidePolygon(center, s.outer));
  if (/\d+동$/.test(tags.name ?? '')) return 'apartment';
  if (inside((t) => t.amenity === 'school')) return 'school';
  if (inside((t) => t.landuse === 'industrial')) return 'factory';
  if (inside((t) => t.landuse === 'commercial')) return 'shop';
  return 'other';
}

function readBuilding(shape: Shape, shapes: Shape[]): Building {
  const { tags, outer, holes } = shape;
  const kind = buildingKind(tags, centroid(outer), shapes);
  const height = parseFloat(tags.height);
  const floors = parseFloat(tags['building:levels']);
  const known = height > 0 || floors > 0;
  const year = parseInt(tags.start_date, 10);
  const levels = floors > 0 ? Math.round(floors) : height > 0 ? Math.max(1, Math.round(height / LEVEL_HEIGHT)) : LEVELS[kind];
  return {
    kind,
    name: tags.name ?? '',
    height: height > 0 ? height : levels * LEVEL_HEIGHT,
    levels,
    levelsSrc: !known ? 'rule' : tags.source === EXTRA ? 'override' : 'osm',
    ...(year > 1900 ? { year } : {}),
    pts: outer,
    ...(holes.length ? { holes } : {}),
  };
}

function readSchools(osm: OsmData, position: Position, shapes: Shape[]): School[] {
  const grounds = shapes.filter((s) => isSchool(s.tags) && !s.tags.building);
  const excluded = shapes.filter((s) => s.tags.amenity === 'school' && notSchool(s.tags.name ?? ''));
  const buildings = shapes.filter((s) => isSchool(s.tags) && s.tags.building);
  const schools: School[] = [];
  const add = (tags: Tags, p: Pt, outline: Pt[] | null) => {
    if (notSchool(tags.name ?? '') || excluded.some((s) => insidePolygon(p, s.outer))) return;
    const home = schools.find((s) => s.outline && distToPolygon(p, s.outline) < 30);
    if (home) {
      // 학교 터 안의 건물이나 점은 따로 세지 않고, 이름과 종류만 보탠다.
      home.name ||= tags.name ?? '';
      home.children ||= forChildren(tags);
      return;
    }
    schools.push({ name: tags.name ?? '', p, outline, children: forChildren(tags) });
  };
  for (const { tags, outer } of [...grounds, ...buildings]) add(tags, centroid(outer), outer);
  for (const { id, tags } of osm.nodes.values()) if (isSchool(tags)) add(tags, position(id), null);
  return schools;
}

function readLabels(osm: OsmData, position: Position, shapes: Shape[]): Label[] {
  const labels: Label[] = [];
  const kindOf = (t: Tags): Label['kind'] | null => {
    if (t.railway === 'station') return 'station';
    if (/^(school|kindergarten)$/.test(t.amenity ?? '') && !/병설유치원$/.test(t.name)) return 'school';
    if (t.landuse === 'residential') return 'apartment';
    if (/^(townhall|police|fire_station|post_office|courthouse)$/.test(t.amenity ?? '')) return 'public';
    if (t.leisure === 'park' || t.leisure === 'sports_centre') return 'park';
    if (t.natural === 'peak') return 'peak';
    return null;
  };
  const add = (tags: Tags, p: Pt) => {
    const kind = tags.name ? kindOf(tags) : null;
    if (!kind) return;
    const name = kind === 'station' ? `${tags.name.replace(/역$/, '')}역` : tags.name;
    // 같은 곳이 점과 면으로 두 번 표시되어 있으면 하나만 쓴다.
    const twin = labels.find((l) => l.kind === kind && dist(l.p, p) < 200 && (l.name.includes(name) || name.includes(l.name)));
    if (twin) return;
    const ele = kind === 'peak' ? parseFloat(tags.ele) : NaN;
    labels.push({ kind, name, p, ...(ele > 0 ? { ele } : {}) });
  };
  for (const { tags, outer } of shapes) add(tags, centroid(outer));
  for (const { id, tags } of osm.nodes.values()) if (tags.name) add(tags, position(id));
  return labels;
}

function placeKind({ amenity = '', shop, office, healthcare, tourism }: Tags): PlaceKind | null {
  if (/^(cafe|restaurant|fast_food|ice_cream)$/.test(amenity) || shop === 'bakery') return 'food';
  if (healthcare || /^(hospital|clinic|doctors|dentist|pharmacy|veterinary)/.test(amenity)) return 'medical';
  if (amenity === 'fuel') return 'fuel';
  if (PUBLIC.test(amenity) || /^(cinema|kindergarten)$/.test(amenity) || tourism === 'museum') return 'public';
  if (shop && shop !== 'vacant' && shop !== 'copyshop') return 'store';
  if (office || shop || amenity === 'bank') return 'office';
  return null;
}

/** 간판으로 보여 줄 가게, 병원, 관공서와 지하철 출입구. 건물이 아니라 점으로 표시된 것만 읽는다. */
function readPlaces(osm: OsmData, position: Position, stations: Label[]): Place[] {
  const places: Place[] = [];
  for (const { id, tags } of osm.nodes.values()) {
    if (tags.railway === 'subway_entrance') {
      const p = position(id);
      const station = stations.reduce<Label | null>((a, b) => (a && dist(a.p, p) < dist(b.p, p) ? a : b), null);
      if (station) places.push({ kind: 'subway', name: `${station.name}${tags.ref ? ` ${tags.ref}번 출구` : ''}`, p });
      continue;
    }
    const kind = tags.name ? placeKind(tags) : null;
    if (!kind) continue;
    // 괄호 안에 붙은 영어 이름이나 층 번호는 빼고, 한 점에 두 곳이 적혀 있으면 나눈다.
    for (const part of tags.name.split(';')) {
      const name = part.replace(/\s*\(.*\)\s*$/, '').trim();
      if (name && !/병설유치원$/.test(name)) places.push({ kind, name, p: position(id) });
    }
  }
  return places;
}

function lineKind({ highway = '', footway = '', waterway }: Tags): BackgroundLine['kind'] | null {
  if (highway === 'service' || highway === 'construction') return highway;
  if (waterway) return 'stream';
  // 찻길 옆 보도와 횡단보도는 도로를 그릴 때 함께 그린다.
  return /^(footway|path|pedestrian|cycleway|steps)$/.test(highway) && !/^(crossing|sidewalk)$/.test(footway) ? 'path' : null;
}

export function readScenery(osm: OsmData, position: Position, halfX: number, halfY: number): Scenery {
  const inside = (p: Pt) => Math.abs(p[0]) <= halfX && Math.abs(p[1]) <= halfY;
  const shapes = readShapes(osm, position);

  const buildings = shapes
    .filter((s) => s.tags.building && s.tags.location !== 'underground' && inside(centroid(s.outer)))
    .map((s) => readBuilding(s, shapes));

  const areas: Area[] = [];
  for (const { tags, outer, holes } of shapes) {
    const kind = areaKind(tags);
    if (!kind) continue;
    const pts = clipPolygon(outer, halfX, halfY);
    if (pts.length < 3) continue;
    const cut = holes.map((h) => clipPolygon(h, halfX, halfY)).filter((h) => h.length > 2);
    areas.push({ kind, ...(tags.name ? { name: tags.name } : {}), pts, ...(cut.length ? { holes: cut } : {}) });
  }
  const size = new Map(areas.map((a) => [a, Math.abs(signedArea(a.pts))]));
  areas.sort((a, b) => AREA_ORDER.indexOf(a.kind) - AREA_ORDER.indexOf(b.kind) || size.get(b)! - size.get(a)!);

  const lines: BackgroundLine[] = [];
  const service: BackgroundRoad[] = [];
  for (const { refs, tags } of osm.ways.values()) {
    const kind = lineKind(tags);
    if (!kind) continue;
    const width = parseFloat(tags.width);
    for (const pts of clipLine(refs.map(position), halfX, halfY)) {
      lines.push({ kind, name: tags.name ?? '', ...(width > 0 && kind !== 'stream' ? { width } : {}), pts });
      if (kind === 'service') service.push({ pts, layer: Number(tags.layer ?? 0) || 0 });
    }
  }

  const busStops: BusStop[] = [];
  for (const { id, tags } of osm.nodes.values()) {
    if (tags.highway === 'bus_stop' && inside(position(id))) busStops.push({ name: tags.name ?? '', p: position(id) });
  }

  const labels = readLabels(osm, position, shapes).filter((l) => inside(l.p));
  return {
    buildings,
    areas,
    lines,
    service,
    busStops,
    labels,
    places: readPlaces(osm, position, labels.filter((l) => l.kind === 'station')).filter((l) => inside(l.p)),
    schools: readSchools(osm, position, shapes),
  };
}

/** 학교 경계에서 100m 이내인 도로 범위를 찾는다. */
export function schoolZones(pts: readonly Pt[], length: number, schools: School[]): [number, number][] {
  const reach = (s: School) => SCHOOL_ZONE.distance + (s.outline ? 0 : SCHOOL_ZONE.pointRadius);
  const near = schools.filter((s) => {
    const far = s.outline ? Math.max(...s.outline.map((q) => dist(q, s.p))) : 0;
    return pts.some((p) => dist(p, s.p) < far + reach(s) + length);
  });
  if (near.length === 0) return [];
  const step = 2;
  const zones: [number, number][] = [];
  let s = 0;
  const check = (p: Pt, at: number) => {
    if (!near.some((school) => (school.outline ? distToPolygon(p, school.outline) : dist(p, school.p)) <= reach(school))) return;
    const last = zones[zones.length - 1];
    if (last && at - last[1] <= step * 1.5) last[1] = at;
    else zones.push([at, at]);
  };
  check(pts[0], 0);
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    const d = dist(a, b);
    const n = Math.max(1, Math.ceil(d / step));
    for (let k = 1; k <= n; k++) check([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n], s + (d * k) / n);
    s += d;
  }
  // 표지판을 세우기에 너무 짧은 토막은 뺀다.
  return zones.filter(([from, to]) => to - from >= Math.min(20, length * 0.8));
}

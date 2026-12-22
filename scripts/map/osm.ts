/** OpenStreetMap XML(.osm) 읽기 */
export type Tags = Record<string, string>;

export interface OsmNode {
  id: string;
  lat: number;
  lon: number;
  tags: Tags;
}

export interface OsmWay {
  id: string;
  refs: string[];
  tags: Tags;
}

export interface OsmMember {
  type: string;
  ref: string;
  role: string;
}

export interface OsmRelation {
  id: string;
  members: OsmMember[];
  tags: Tags;
}

export interface OsmData {
  bounds: { minlat: number; minlon: number; maxlat: number; maxlon: number };
  nodes: Map<string, OsmNode>;
  ways: Map<string, OsmWay>;
  relations: Map<string, OsmRelation>;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decode(text: string): string {
  if (!text.includes('&')) return text;
  return text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, name: string) => {
    if (name[0] !== '#') return ENTITIES[name] ?? whole;
    const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
    return String.fromCodePoint(code);
  });
}

export function parseOsm(xml: string): OsmData {
  const data: OsmData = {
    bounds: { minlat: NaN, minlon: NaN, maxlat: NaN, maxlon: NaN },
    nodes: new Map(),
    ways: new Map(),
    relations: new Map(),
  };
  // 속성값 안에 '>'가 들어 있어도 끊기지 않도록 따옴표 단위로 읽는다.
  const element = /<(\w+)((?:\s+[\w:.-]+="[^"]*")*)\s*\/?>/g;
  const attribute = /([\w:.-]+)="([^"]*)"/g;
  let tags: Tags = {};
  let refs: string[] = [];
  let members: OsmMember[] = [];

  for (const [, name, raw] of xml.matchAll(element)) {
    const at: Record<string, string> = {};
    for (const [, key, value] of raw.matchAll(attribute)) at[key] = decode(value);
    switch (name) {
      case 'bounds':
        data.bounds = { minlat: +at.minlat, minlon: +at.minlon, maxlat: +at.maxlat, maxlon: +at.maxlon };
        break;
      case 'node':
        tags = {};
        data.nodes.set(at.id, { id: at.id, lat: +at.lat, lon: +at.lon, tags });
        break;
      case 'way':
        tags = {};
        refs = [];
        data.ways.set(at.id, { id: at.id, refs, tags });
        break;
      case 'relation':
        tags = {};
        members = [];
        data.relations.set(at.id, { id: at.id, members, tags });
        break;
      case 'nd':
        refs.push(at.ref);
        break;
      case 'member':
        members.push({ type: at.type, ref: at.ref, role: at.role });
        break;
      case 'tag':
        tags[at.k] = at.v;
        break;
    }
  }
  if (Number.isNaN(data.bounds.minlat)) throw new Error('map.osm에 지도 범위(bounds)가 없습니다.');
  return data;
}

export type Project = (lat: number, lon: number) => [x: number, y: number];

export type Locate = (p: readonly [x: number, y: number]) => { lat: number; lon: number };

/** 위도와 경도를 지도 가운데 기준 미터 좌표로 바꾸는 함수(project)와 거꾸로 바꾸는 함수(locate)를 만든다. */
export function projection(bounds: OsmData['bounds']): { project: Project; locate: Locate; halfX: number; halfY: number } {
  const lat0 = (bounds.minlat + bounds.maxlat) / 2;
  const lon0 = (bounds.minlon + bounds.maxlon) / 2;
  const phi = (lat0 * Math.PI) / 180;
  // WGS84 타원체에서 위도, 경도 1도의 길이(m)
  const perLat = 111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi);
  const perLon = 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi) + 0.118 * Math.cos(5 * phi);
  const project: Project = (lat, lon) => [(lon - lon0) * perLon, (lat - lat0) * perLat];
  const locate: Locate = ([x, y]) => ({ lat: lat0 + y / perLat, lon: lon0 + x / perLon });
  const [halfX, halfY] = project(bounds.maxlat, bounds.maxlon);
  return { project, locate, halfX, halfY };
}

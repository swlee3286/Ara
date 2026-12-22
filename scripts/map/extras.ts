/** extras.json: 위성사진을 보고 지도에 빠진 것을 더하는 파일. 지도에 처음부터 있던 것처럼 읽힌다. */
import { dist, insidePolygon, intersect, nearest } from '../../src/map/geom';
import type { Pt } from '../../src/map/types';
import type { Locate, OsmData, OsmWay, Tags } from './osm';
import { isDrivable } from './ways';

/** extras.json에서 온 것이라는 표시 */
export const EXTRA = 'extras.json';

const ROADS = { 도로: 'residential', 골목: 'service', 보행자길: 'footway' };
const BUILDINGS = { 아파트: 'apartments', 상가: 'retail', 주택: 'house', 공장: 'industrial', 학교: 'school', 관공서: 'civic', '공사 중': 'construction' };
const LANDS: Record<string, Tags> = {
  아파트: { landuse: 'residential' },
  공사장: { landuse: 'construction' },
  학교: { amenity: 'school' },
  공원: { leisure: 'park' },
  운동장: { leisure: 'pitch' },
  주차장: { amenity: 'parking' },
  빈터: { landuse: 'greenfield' },
};
const PLACES: Record<string, Tags> = {
  음식: { amenity: 'restaurant' },
  가게: { shop: 'convenience' },
  병원: { amenity: 'clinic' },
  사무실: { office: 'company' },
  주유소: { amenity: 'fuel' },
  공공: { amenity: 'library' },
};
/** 땅 표시를 지울 때 쓰는 종류 */
const NOTHING = '없음';
export const TOWNS = ['빌라', '주택', '상가', '공장'] as const;

export interface Town {
  종류: (typeof TOWNS)[number];
  /** 가장 낮은 층수와 가장 높은 층수 */
  층: [number, number];
  둘레: Pt[];
}

type Shape = 'ㅡ' | 'ㄱ';

export interface Extras {
  길: { 종류: keyof typeof ROADS; 이름?: string; 폭?: number; 점: Pt[] }[];
  /** 같은 모양으로 지은 아파트 단지. 동마다 [이름, 동쪽, 북쪽, 방향] */
  단지: { 이름: string; 종류?: '아파트' | '공사 중'; 층: number; 지은해?: number; 모양?: Shape; 크기: number[]; 동: [string, number, number, number][] }[];
  건물: { 종류: keyof typeof BUILDINGS; 이름?: string; 층: number; 지은해?: number; 모양?: Shape; 크기: number[]; 자리: Pt; 방향: number }[];
  땅: { 종류: string; 이름?: string; 둘레: Pt[] }[];
  /** 이 자리에 있는 아파트 단지나 공사장을 다른 땅으로 바꾼다. 그새 다 지어졌거나 아직 짓고 있는 곳에 쓴다. */
  '땅 바꾸기': { 자리: Pt; 종류: string }[];
  /** 건물 모양을 하나하나 적지 않고 길을 따라 채울 동네 */
  동네: Town[];
  가게: { 종류: string; 이름: string; 자리: Pt }[];
}

export const NO_EXTRAS: Extras = { 길: [], 단지: [], 건물: [], 땅: [], '땅 바꾸기': [], 동네: [], 가게: [] };

type Check = (v: unknown) => boolean;
const number: Check = (v) => typeof v === 'number' && Number.isFinite(v);
const text: Check = (v) => typeof v === 'string';
const point: Check = (v) => Array.isArray(v) && v.length === 2 && v.every(number);
const points = (least: number): Check => (v) => Array.isArray(v) && v.length >= least && v.every(point);
const oneOf = (list: readonly string[]): Check => (v) => list.includes(v as string);
const floors: Check = (v) => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 60;
const sizes: Check = (v) => Array.isArray(v) && (v.length === 2 || v.length === 3) && v.every((n) => number(n) && (n as number) > 2);
const year: Check = (v) => Number.isInteger(v) && (v as number) > 1900 && (v as number) < 2100;
const shape = oneOf(['ㅡ', 'ㄱ']);

/** 항목마다 적을 수 있는 것. 느낌표가 붙은 것은 꼭 적어야 한다. */
const RULES: Record<keyof Extras, Record<string, Check>> = {
  길: { '종류!': oneOf(Object.keys(ROADS)), 이름: text, 폭: number, '점!': points(2) },
  단지: {
    '이름!': text,
    종류: oneOf(['아파트', '공사 중']),
    '층!': floors,
    지은해: year,
    모양: shape,
    '크기!': sizes,
    '동!': (v) => Array.isArray(v) && v.every((d) => Array.isArray(d) && d.length === 4 && text(d[0]) && d.slice(1).every(number)),
  },
  건물: { '종류!': oneOf(Object.keys(BUILDINGS)), 이름: text, '층!': floors, 지은해: year, 모양: shape, '크기!': sizes, '자리!': point, '방향!': number },
  땅: { '종류!': oneOf(Object.keys(LANDS)), 이름: text, '둘레!': points(3) },
  '땅 바꾸기': { '자리!': point, '종류!': oneOf([NOTHING, ...Object.keys(LANDS)]) },
  동네: { '종류!': oneOf(TOWNS), '층!': (v) => Array.isArray(v) && v.length === 2 && v.every(floors) && v[0] <= v[1], '둘레!': points(3) },
  가게: { '종류!': oneOf(Object.keys(PLACES)), '이름!': (v) => text(v) && v !== '', '자리!': point },
};

/** 오타를 조용히 넘기지 않도록 모르는 항목이나 잘못된 값이 있으면 멈춘다. */
export function parseExtras(json: string): Extras {
  const raw = JSON.parse(json) as Record<string, unknown>;
  const fail = (why: string): never => {
    throw new Error(`extras.json: ${why}`);
  };
  for (const [section, entries] of Object.entries(raw)) {
    if (section === '설명') continue;
    if (!(section in NO_EXTRAS)) fail(`"${section}"은(는) 모르는 항목입니다.`);
    const rules = RULES[section as keyof typeof RULES];
    if (!Array.isArray(entries)) fail(`"${section}"은(는) 목록이어야 합니다.`);
    (entries as Record<string, unknown>[]).forEach((entry, i) => {
      const where = `${section} ${i + 1}번째`;
      for (const [key, value] of Object.entries(entry)) {
        const rule = rules[key] ?? rules[`${key}!`];
        if (!rule?.(value)) fail(`${where}의 "${key}": ${JSON.stringify(value)}을(를) 쓸 수 없습니다.`);
      }
      for (const key of Object.keys(rules)) {
        if (key.endsWith('!') && !(key.slice(0, -1) in entry)) fail(`${where}에 "${key.slice(0, -1)}"이(가) 없습니다.`);
      }
    });
  }
  return { ...NO_EXTRAS, ...raw } as Extras;
}

const degrees = Math.PI / 180;

/**
 * 건물 바닥 모양. ㅡ는 [길이, 두께]인 네모이고, ㄱ은 [긴 쪽, 짧은 쪽, 두께]이다.
 * ㄱ의 긴 쪽은 꺾인 곳에서 방향 쪽으로 뻗고, 짧은 쪽은 그 오른쪽으로 뻗는다.
 */
function footprint(kind: Shape, size: number[], [x, y]: Pt, heading: number): Pt[] {
  const [c, s] = [Math.cos(heading * degrees), Math.sin(heading * degrees)];
  const [long, short, deep = 0] = size;
  let flat: Pt[];
  if (kind === 'ㄱ') {
    flat = [[0, 0], [long, 0], [long, -deep], [deep, -deep], [deep, -short], [0, -short]];
    // 넓이의 한가운데가 적은 자리에 오게 한다.
    const [a, b] = [long * deep, (short - deep) * deep];
    const mx = (a * (long / 2) + b * (deep / 2)) / (a + b);
    const my = (a * (-deep / 2) + b * (-(short + deep) / 2)) / (a + b);
    flat = flat.map(([u, v]) => [u - mx, v - my]);
  } else {
    flat = [[-long / 2, -short / 2], [long / 2, -short / 2], [long / 2, short / 2], [-long / 2, short / 2]];
  }
  return flat.map(([u, v]) => [x + c * u - s * v, y + s * u + c * v]);
}

/** 지도 자료에 새 점과 선을 더한다. */
class Drawer {
  private count = 0;

  constructor(
    private readonly osm: OsmData,
    private readonly locate: Locate,
  ) {}

  node(p: Pt, tags: Tags = {}): string {
    const id = `extra:${++this.count}`;
    this.osm.nodes.set(id, { id, ...this.locate(p), tags });
    return id;
  }

  way(refs: string[], tags: Tags): void {
    const id = `extra:${++this.count}`;
    this.osm.ways.set(id, { id, refs, tags: { ...tags, source: EXTRA } });
  }

  ring(pts: Pt[], tags: Tags): void {
    const refs = pts.map((p) => this.node(p));
    this.way([...refs, refs[0]], tags);
  }
}

/** 끝이 이만큼 안에 있는 도로에 붙이고, 이만큼 가까운 점이 이미 있으면 그 점을 함께 쓴다(m). */
const SNAP = 18;
const SHARE = 8;

/** 새 도로를 있던 도로에 잇는다. 양 끝은 가까운 도로에 붙이고, 가로지르는 도로와는 점을 함께 쓴다. */
function addRoad(osm: OsmData, draw: Drawer, position: (ref: string) => Pt, pts: Pt[], tags: Tags): void {
  const ground = [...osm.ways.values()].filter((w) => isDrivable(w.tags) && !w.tags.bridge && !w.tags.tunnel && !w.tags.layer);
  /** 선 위의 자리 s에 점을 둔다. 가까운 점이 있으면 그 점을 쓴다. */
  const joint = (way: OsmWay, i: number, p: Pt): string => {
    const near = [way.refs[i], way.refs[i + 1]].map((ref) => ({ ref, d: dist(position(ref), p) })).sort((a, b) => a.d - b.d)[0];
    if (near.d < SHARE) return near.ref;
    const id = draw.node(p);
    way.refs.splice(i + 1, 0, id);
    return id;
  };
  const attach = (p: Pt): string => {
    let best: { way: OsmWay; i: number; p: Pt } | null = null;
    let far = SNAP;
    for (const way of ground) {
      for (let i = 0; i + 1 < way.refs.length; i++) {
        const [a, b] = [position(way.refs[i]), position(way.refs[i + 1])];
        const n = nearest([a, b], p);
        if (n.d >= far) continue;
        far = n.d;
        const t = n.s / (dist(a, b) || 1);
        best = { way, i, p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] };
      }
    }
    return best ? joint(best.way, best.i, best.p) : draw.node(p);
  };
  const refs = pts.map((p, i) => (i === 0 || i === pts.length - 1 ? attach(p) : draw.node(p)));
  const out = [refs[0]];
  for (let k = 1; k < refs.length; k++) {
    const [a, b] = [position(refs[k - 1]), position(refs[k])];
    const hits: { t: number; ref: string }[] = [];
    for (const way of ground) {
      for (let i = 0; i + 1 < way.refs.length; i++) {
        const [c, d] = [position(way.refs[i]), position(way.refs[i + 1])];
        const hit = intersect(a, b, c, d);
        if (!hit) continue;
        const ref = joint(way, i, [a[0] + (b[0] - a[0]) * hit.t, a[1] + (b[1] - a[1]) * hit.t]);
        if (!refs.includes(ref) && !hits.some((h) => h.ref === ref)) hits.push({ t: hit.t, ref });
      }
    }
    out.push(...hits.sort((x, y) => x.t - y.t).map((h) => h.ref), refs[k]);
  }
  draw.way(out.filter((ref, i) => ref !== out[i - 1]), tags);
}

const plain = (name = ''): string => name.replace(/\s+/g, '');

/** 적어 둔 것을 지도 자료에 더한다. 동네는 도로 모양이 정해진 뒤에 채운다(infill.ts). */
export function addExtras(osm: OsmData, extras: Extras, position: (ref: string) => Pt, locate: Locate): void {
  const draw = new Drawer(osm, locate);
  for (const { 자리, 종류 } of extras['땅 바꾸기']) {
    const old = [...osm.ways.values()].filter(({ refs, tags }) => /^(construction|residential)$/.test(tags.landuse ?? '') && insidePolygon(자리, refs.map(position)));
    if (!old.length) throw new Error(`extras.json: "땅 바꾸기"의 ${JSON.stringify(자리)}에 아파트 단지나 공사장이 없습니다.`);
    for (const { id, tags } of old) {
      if (종류 === NOTHING) osm.ways.delete(id);
      else {
        delete tags.landuse;
        Object.assign(tags, LANDS[종류]);
      }
    }
  }
  for (const { 종류, 이름, 폭, 점 } of extras.길) {
    const tags: Tags = { highway: ROADS[종류], ...(이름 ? { name: 이름 } : {}), ...(폭 ? { width: String(폭) } : {}) };
    if (종류 === '도로') addRoad(osm, draw, position, 점, tags);
    else draw.way(점.map((p) => draw.node(p)), tags);
  }
  const build = (kind: keyof typeof BUILDINGS, name: string, levels: number, built: number | undefined, pts: Pt[]) =>
    draw.ring(pts, {
      building: BUILDINGS[kind],
      'building:levels': String(levels),
      ...(name ? { name } : {}),
      ...(built ? { start_date: String(built) } : {}),
    });
  for (const { 종류 = '아파트', 층, 지은해, 모양 = 'ㅡ', 크기, 동 } of extras.단지) {
    // 짓고 있는 건물은 올라간 높이가 저마다 다르다.
    동.forEach(([name, x, y, heading], i) => build(종류, name, 종류 === '공사 중' ? Math.max(2, 층 - ((i * 5) % 9)) : 층, 지은해, footprint(모양, 크기, [x, y], heading)));
  }
  for (const { 종류, 이름 = '', 층, 지은해, 모양 = 'ㅡ', 크기, 자리, 방향 } of extras.건물) build(종류, 이름, 층, 지은해, footprint(모양, 크기, 자리, 방향));
  for (const { 둘레 } of extras.동네) draw.ring(둘레, { landuse: 'retail' });
  for (const { 종류, 이름, 둘레 } of extras.땅) draw.ring(둘레, { ...LANDS[종류], ...(이름 ? { name: 이름 } : {}) });
  const known = [...osm.nodes.values()].filter((n) => n.tags.name && !n.tags.highway).map((n) => ({ name: plain(n.tags.name), p: position(n.id) }));
  for (const { 종류, 이름, 자리 } of extras.가게) {
    // 지도에 이미 있는 가게는 다시 넣지 않는다.
    if (known.some((k) => k.name.includes(plain(이름)) && dist(k.p, 자리) < 60)) continue;
    draw.node(자리, { ...PLACES[종류], name: 이름 });
  }
}

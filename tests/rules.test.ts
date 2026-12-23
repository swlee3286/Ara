/** 작은 지도로 변환 규칙을 하나씩 확인한다. */
import { describe, expect, it } from 'vitest';
import { NO_EXTRAS, parseExtras } from '../scripts/map/extras';
import { parseOsm, type Tags } from '../scripts/map/osm';
import { NO_OVERRIDES, parseOverrides } from '../scripts/map/overrides';
import { along, dist, nearest } from '../src/map/geom';
import { buildSmallMap, junctionAt, roadsOf, turnsAt, type SmallMap } from './small-map';

const secondary = { highway: 'secondary' };
const tertiary = { highway: 'tertiary' };
const residential = { highway: 'residential' };

/** 십자로 만나는 길 두 개. 가운데 점을 함께 쓴다. */
const crossing = (east: Record<string, string>, north: Record<string, string>): SmallMap => ({
  points: { w: [-300, 0], c: [0, 0], e: [300, 0], s: [0, -300], n: [0, 300] },
  ways: { 1: ['w c', east], 2: ['c e', east], 3: ['s c', north], 4: ['c n', north] },
});

/** 방향별로 따로 그려진 도로 두 개가 만나서 점이 네 개 생기는 큰 교차로 */
const dualCrossing: SmallMap = {
  points: {
    w1: [-300, -8], a: [-8, -8], b: [8, -8], e1: [300, -8],
    e2: [300, 8], c: [8, 8], d: [-8, 8, { highway: 'traffic_signals' }], w2: [-300, 8],
    s1: [8, -300], n1: [8, 300], n2: [-8, 300], s2: [-8, -300],
  },
  ways: {
    1: ['w1 a b e1', { ...secondary, name: '동서로', oneway: 'yes' }],
    2: ['e2 c d w2', { ...secondary, name: '동서로', oneway: 'yes' }],
    3: ['s1 b c n1', { ...secondary, name: '남북로', oneway: 'yes' }],
    4: ['n2 d a s2', { ...secondary, name: '남북로', oneway: 'yes' }],
  },
};

describe('지도 파일 읽기', () => {
  it('특수 문자와 따옴표 안의 꺾쇠를 그대로 읽는다', () => {
    const osm = parseOsm(
      `<osm><bounds minlat="1" minlon="2" maxlat="3" maxlon="4"/>
      <node id="1" lat="1.5" lon="2.5"><tag k="name" v="가 &amp; 나 &#44032; &lt;다&gt;"/><tag k="note" v="a > b"/></node>
      <way id="2"><nd ref="1"/><tag k="highway" v="residential"/></way></osm>`,
    );
    expect(osm.nodes.get('1')!.tags).toEqual({ name: '가 & 나 가 <다>', note: 'a > b' });
    expect(osm.ways.get('2')).toEqual({ id: '2', refs: ['1'], tags: { highway: 'residential' } });
  });
});

describe('빠진 값 채우기', () => {
  it('지도에 값이 없으면 도로 등급에 맞춰 정한다', () => {
    const map = buildSmallMap({
      points: { a: [-300, 0], b: [300, 0], c: [-300, 60], d: [300, 60], e: [-300, 120], f: [300, 120], g: [-300, 180], h: [300, 180] },
      ways: {
        1: ['a b', secondary],
        2: ['c d', { ...secondary, oneway: 'yes' }],
        3: ['e f', tertiary],
        4: ['g h', residential],
      },
    });
    const value = (way: string) => {
      const [road] = roadsOf(map, way);
      return [...road.lanes, road.spans[0].speed, road.spans[0].lanesSrc, road.spans[0].speedSrc];
    };
    expect(value('1')).toEqual([2, 2, 50, 'rule', 'rule']);
    expect(value('2')).toEqual([2, 0, 50, 'rule', 'rule']);
    expect(value('3')).toEqual([1, 1, 50, 'rule', 'rule']);
    expect(value('4')).toEqual([1, 1, 30, 'rule', 'rule']);
  });

  it('이름이 같은 도로에 값이 있으면 그 값을 따른다', () => {
    const map = buildSmallMap({
      points: { a: [-300, 0], b: [0, 0], c: [300, 0], d: [0, 300] },
      ways: {
        1: ['a b', { ...secondary, name: '큰길', lanes: '6', maxspeed: '60' }],
        2: ['b c', { ...secondary, name: '큰길' }],
        3: ['b d', { ...secondary, name: '다른 길' }],
      },
    });
    const [road] = roadsOf(map, '2');
    expect(road.lanes).toEqual([3, 3]);
    expect(road.spans[0]).toMatchObject({ speed: 60, speedSrc: 'name', lanesSrc: 'name' });
    expect(roadsOf(map, '3')[0].spans[0]).toMatchObject({ speed: 50, speedSrc: 'rule', lanesSrc: 'rule' });
  });

  it('학교 둘레 100m에 있는 보조간선 이하 도로를 어린이보호구역으로 한다', () => {
    const school = { sa: [-30, 40], sb: [30, 40], sc: [30, 90], sd: [-30, 90] } as const;
    const map = buildSmallMap({
      points: { a: [-390, 0], b: [390, 0], c: [-390, -40], d: [390, -40], ...Object.fromEntries(Object.entries(school).map(([k, [x, y]]) => [k, [x, y]])) },
      ways: {
        1: ['a b', tertiary],
        2: ['c d', secondary],
        3: ['sa sb sc sd sa', { amenity: 'school', name: '시험초등학교' }],
      },
    });
    const [near] = roadsOf(map, '1');
    expect(near.zones).toHaveLength(1);
    // 도로에서 학교 경계까지 40m이므로 옆으로 √(100²-40²)≈92m씩 더 나간다.
    expect(near.zones[0][0]).toBeCloseTo(390 - 30 - 92, -1);
    expect(near.zones[0][1]).toBeCloseTo(390 + 30 + 92, -1);
    expect(roadsOf(map, '2')[0].zones).toEqual([]);
  });
});

describe('교차로', () => {
  it('방향별로 나뉜 도로가 만나는 큰 교차로는 점 네 개를 하나로 묶고 신호등도 하나만 둔다', () => {
    const map = buildSmallMap(dualCrossing);
    const crosses = map.junctions.filter((j) => j.kind === 'cross');
    expect(crosses).toHaveLength(1);
    expect([...crosses[0].osm].sort()).toEqual(['a', 'b', 'c', 'd']);
    expect(crosses[0].arms).toHaveLength(4);
    expect(crosses[0].signal).toBe('osm');
    // 네 방향 모두 직진, 좌회전, 우회전을 할 수 있다.
    expect(turnsAt(map, crosses[0]).filter((t) => !t.endsWith('uturn'))).toEqual([
      '1>1 straight', '1>3 left', '1>4 right',
      '2>2 straight', '2>3 right', '2>4 left',
      '3>1 right', '3>2 left', '3>3 straight',
      '4>1 left', '4>2 right', '4>4 straight',
    ]);
  });

  it('같은 자리에서 엇갈려도 점을 함께 쓰지 않는 고가도로와 지하차도는 교차로로 만들지 않는다', () => {
    const kinds: Tags[] = [{ bridge: 'yes', layer: '1' }, { tunnel: 'yes', layer: '-1' }];
    for (const tags of kinds) {
      const map = buildSmallMap({
        points: { w: [-300, 0], m: [-60, 0], k: [60, 0], e: [300, 0], s: [0, -300], n: [0, 300] },
        ways: { 1: ['w m', secondary], 2: ['m k', { ...secondary, ...tags }], 3: ['k e', secondary], 4: ['s n', secondary] },
      });
      expect(map.junctions.filter((j) => j.kind === 'cross')).toEqual([]);
      expect(map.turns.filter((t) => t.kind !== 'straight')).toEqual([]);
      const over = roadsOf(map, '2')[0];
      const flat = roadsOf(map, '4')[0];
      const height = (road: typeof over) => along(road.pts, nearest(road.pts, [0, 0]).s).p[2];
      expect(Math.abs(height(over) - height(flat))).toBeGreaterThan(5);
      expect(height(flat)).toBe(0);
      // 양 끝은 땅 높이로 돌아온다.
      expect(over.pts[0][2]).toBe(0);
      expect(over.pts[over.pts.length - 1][2]).toBe(0);
    }
  });

  it('점을 함께 쓰면 교차로로 만든다', () => {
    const map = buildSmallMap(crossing(secondary, secondary));
    expect(junctionAt(map, 'c')).toMatchObject({ kind: 'cross', signal: 'rule' });
  });

  it('위아래 표시 없이 엇갈리는 도로가 있으면 조용히 넘기지 않고 멈춘다', () => {
    expect(() =>
      buildSmallMap({ points: { w: [-300, 0], e: [300, 0], s: [0, -300], n: [0, 300] }, ways: { 1: ['w e', secondary], 2: ['s n', secondary] } }),
    ).toThrow('위아래를 알 수 없습니다');
  });

  it('지도의 회전 제한을 따른다', () => {
    const base = crossing({ ...tertiary, lanes: '2' }, { ...tertiary, lanes: '2' });
    const free = buildSmallMap(base);
    expect(turnsAt(free, junctionAt(free, 'c'))).toContain('1>4 left');
    const banned = buildSmallMap({ ...base, restrictions: [['no_left_turn', '1', 'c', '4'], ['only_straight_on', '3', 'c', '4']] });
    const turns = turnsAt(banned, junctionAt(banned, 'c'));
    expect(turns).not.toContain('1>4 left');
    expect(turns).toContain('1>2 straight');
    expect(turns.filter((t) => t.startsWith('3>'))).toEqual(['3>4 straight']);
  });

  it('신호등이 없는 왕복 4차로에서는 골목에서 좌회전하거나 골목으로 좌회전할 수 없다', () => {
    const map = buildSmallMap(crossing(secondary, residential));
    const j = junctionAt(map, 'c');
    expect(j.signal).toBeNull();
    expect(turnsAt(map, j)).toEqual(['1>2 straight', '1>3 right', '2>1 straight', '2>4 right', '3>2 right', '4>1 right']);
  });

  it('교통섬 옆길이 있으면 우회전은 그 길로만 한다', () => {
    const map = buildSmallMap({
      points: { w: [-300, 0], p: [-40, 0], c: [0, 0], e: [300, 0], s: [0, -300], q: [0, -40], n: [0, 300], m: [-10, -10] },
      ways: {
        1: ['w p c', secondary], 2: ['c e', secondary], 3: ['s q c', secondary], 4: ['c n', secondary],
        5: ['p m q', { highway: 'secondary_link', oneway: 'yes' }],
      },
    });
    const j = junctionAt(map, 'c');
    expect(junctionAt(map, 'p')).toMatchObject({ kind: 'merge', parent: j.id });
    expect(junctionAt(map, 'q')).toMatchObject({ kind: 'merge', parent: j.id });
    expect(turnsAt(map, j)).not.toContain('1>3 right');
    expect(turnsAt(map, junctionAt(map, 'p'))).toContain('1>5 right');
    expect(turnsAt(map, junctionAt(map, 'q'))).toContain('5>3 merge');
  });

  it('옆길 끝에서 큰길을 가로질러 건너편 옆길로 갈 수 없다', () => {
    const slip = { highway: 'secondary_link', oneway: 'yes' };
    const map = buildSmallMap({
      points: { w: [-300, 0], c: [0, 0], r: [40, 0], e: [300, 0], s: [0, -300], q: [0, -40], n: [0, 300], m: [0, 40], a: [28, -14], b: [24, 10] },
      ways: {
        1: ['w c r e', secondary], 2: ['s q c m n', secondary],
        5: ['q a r', slip], 6: ['r b m', slip],
      },
    });
    const turns = turnsAt(map, junctionAt(map, 'r'));
    expect(turns).toContain('5>1 merge');
    expect(turns).toContain('1>6 right');
    expect(turns.filter((t) => t.startsWith('5>6'))).toEqual([]);
  });
});

describe('차로', () => {
  it('우측통행이라 진행 방향의 오른쪽에 놓고, 1차로가 중앙선 옆이다', () => {
    const map = buildSmallMap({ points: { a: [-200, 0], b: [200, 0] }, ways: { 1: ['a b', { ...secondary, lanes: '4' }] } });
    const y = (dir: number, index: number) => map.lanes.find((l) => l.dir === dir && l.index === index)!.pts[0][1];
    // 동쪽으로 가는 차로는 남쪽(-), 서쪽으로 가는 차로는 북쪽(+)
    expect([y(1, 0), y(1, 1), y(-1, 0), y(-1, 1)]).toEqual([-1.6, -4.8, 1.6, 4.8]);
    const west = map.lanes.find((l) => l.dir === -1)!.pts;
    expect(west[0][0]).toBeGreaterThan(west[west.length - 1][0]);
  });

  it('지도 밖으로 나가는 도로는 경계에서 자르고 코스에서 뺀다', () => {
    const map = buildSmallMap({
      points: { w: [-900, 0], c: [0, 0], s: [0, -300], n: [0, 300], o: [200, 300] },
      ways: { 1: ['w c', tertiary], 2: ['s c', tertiary], 3: ['c n', tertiary], 4: ['n o', residential] },
    });
    const [out] = roadsOf(map, '1');
    expect(out.length).toBeCloseTo(400, 0);
    expect(map.junctions[out.from].kind).toBe('edge');
    expect(out.course).toBe(false);
    expect(roadsOf(map, '2')[0].course).toBe(true);
  });
});

describe('overrides.json', () => {
  it('도로 이름, 구간 번호, 교차로 번호로 값을 고친다', () => {
    const base = crossing({ ...secondary, name: '큰길' }, { ...tertiary, name: '작은길' });
    const map = buildSmallMap(base, {
      도로: { 큰길: { 왕복차로: 6, 제한속도: 60 } },
      구간: { 2: { 한방향차로: 4 } },
      교차로: { c: { 이름: '시험사거리', 신호등: false } },
    });
    expect(roadsOf(map, '1')[0]).toMatchObject({ lanes: [3, 3], spans: [{ speed: 60, speedSrc: 'override', lanesSrc: 'override' }] });
    expect(roadsOf(map, '2')[0]).toMatchObject({ lanes: [4, 4], spans: [{ speed: 60 }] });
    expect(roadsOf(map, '3')[0].spans[0].lanesSrc).toBe('rule');
    expect(junctionAt(map, 'c')).toMatchObject({ name: '시험사거리', signal: null });
  });

  it('유턴 구역을 막거나 새로 만들 수 있다', () => {
    const uturns = (base: SmallMap, 유턴?: boolean) => {
      const map = buildSmallMap(base, { ...NO_OVERRIDES, 교차로: 유턴 === undefined ? {} : { c: { 유턴 } } });
      return turnsAt(map, junctionAt(map, 'c')).filter((t) => t.endsWith('uturn')).length;
    };
    const wide = crossing({ ...secondary, lanes: '8' }, { ...secondary, lanes: '8' });
    expect(uturns(wide)).toBe(4);
    expect(uturns(wide, false)).toBe(0);
    const narrow = crossing(tertiary, tertiary);
    expect(uturns(narrow)).toBe(0);
    expect(uturns(narrow, true)).toBe(4);
  });

  it('떨어진 교차로를 하나로 묶을 수 있다', () => {
    const base: SmallMap = {
      points: { w: [-300, 0], a: [-25, 0], b: [25, 0], e: [300, 0], n: [-25, 300], s: [25, -300] },
      ways: { 1: ['w a b e', secondary], 2: ['a n', secondary], 3: ['s b', secondary] },
    };
    expect(buildSmallMap(base).junctions.filter((j) => j.kind === 'cross')).toHaveLength(2);
    const joined = buildSmallMap(base, { ...NO_OVERRIDES, 교차로: { a: { 묶기: ['b'] } } });
    expect(joined.junctions.filter((j) => j.kind === 'cross')).toHaveLength(1);
    expect(junctionAt(joined, 'a').arms).toHaveLength(4);
  });

  it('모르는 항목이나 없는 도로를 적으면 알려 준다', () => {
    expect(parseOverrides('{"설명": "..."}')).toEqual(NO_OVERRIDES);
    expect(() => parseOverrides('{"도로": {"큰길": {"차로": 4}}}')).toThrow('"차로"');
    expect(() => parseOverrides('{"도로": {"큰길": {"왕복차로": "4"}}}')).toThrow('쓸 수 없습니다');
    expect(() => parseOverrides('{"길": {}}')).toThrow('"길"');
    const base = crossing(secondary, secondary);
    expect(() => buildSmallMap(base, { ...NO_OVERRIDES, 도로: { 없는길: { 제한속도: 60 } } })).toThrow('없는길');
    expect(() => buildSmallMap(base, { ...NO_OVERRIDES, 구간: { 99: { 제한속도: 60 } } })).toThrow('99번 구간');
    expect(() => buildSmallMap(base, { ...NO_OVERRIDES, 교차로: { x: { 신호등: true } } })).toThrow('x번 교차로');
  });
});

describe('extras.json', () => {
  const street = crossing({ ...tertiary, name: '한길' }, residential);

  it('새 도로의 끝을 가까운 도로에 붙여 교차로를 만들고, 가로지르는 도로와도 잇는다', () => {
    const map = buildSmallMap(street, NO_OVERRIDES, { ...NO_EXTRAS, 길: [{ 종류: '도로', 이름: '새길', 점: [[-150, 9], [-150, 120], [90, 120]] }] });
    const roads = map.roads.filter((r) => r.name === '새길');
    const ends = roads.flatMap((r) => [r.from, r.to]).map((id) => map.junctions[id]);
    // 한길에 붙은 곳, 남북으로 난 길을 가로지르는 곳, 막다른 끝
    expect(ends.some((j) => dist(j.p, [-150, 0]) < 1 && j.kind === 'cross')).toBe(true);
    expect(ends.some((j) => dist(j.p, [0, 120]) < 1 && j.kind === 'cross' && j.arms.length === 4)).toBe(true);
    expect(ends.some((j) => dist(j.p, [90, 120]) < 1 && j.kind === 'end')).toBe(true);
  });

  it('동네를 채운 건물은 도로를 덮지 않고 서로 겹치지 않는다', () => {
    const map = buildSmallMap(street, NO_OVERRIDES, { ...NO_EXTRAS, 동네: [{ 종류: '빌라', 층: [3, 5], 둘레: [[-200, -150], [200, -150], [200, 150], [-200, 150]] }] });
    expect(map.buildings.length).toBeGreaterThan(20);
    for (const { pts, levels } of map.buildings) {
      expect(levels).toBeGreaterThanOrEqual(3);
      expect(levels).toBeLessThanOrEqual(5);
      for (const road of map.roads) for (const p of pts) expect(nearest(road.pts, p).d).toBeGreaterThan(3);
    }
    const middle = map.buildings.map(({ pts }) => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length]);
    middle.forEach((a, i) => middle.slice(i + 1).forEach((b) => expect(dist(a, b)).toBeGreaterThan(5)));
  });

  it('지도에 이미 있는 가게는 두 번 넣지 않는다', () => {
    const small: SmallMap = { ...street, points: { ...street.points, shop: [30, 30, { shop: 'convenience', name: '동네 슈퍼' }] } };
    const map = buildSmallMap(small, NO_OVERRIDES, { ...NO_EXTRAS, 가게: [{ 종류: '가게', 이름: '동네슈퍼', 자리: [40, 30] }, { 종류: '음식', 이름: '국수집', 자리: [60, 30] }] });
    expect(map.places.map((p) => p.name).sort()).toEqual(['국수집', '동네 슈퍼']);
  });

  it('잘못 적은 것을 조용히 넘기지 않고 어디가 틀렸는지 알려 준다', () => {
    const wrong = (part: object) => () => parseExtras(JSON.stringify(part));
    expect(wrong({ 건물들: [] })).toThrow('"건물들"은(는) 모르는 항목입니다');
    expect(wrong({ 길: {} })).toThrow('"길"은(는) 목록이어야 합니다');
    expect(wrong({ 길: [{ 종류: '도로', 점: [[0, 0]] }] })).toThrow('길 1번째의 "점"');
    expect(wrong({ 가게: [{ 종류: '음식', 이름: '국수집', 자리: [0, 0] }, { 종류: '꽃', 이름: '꽃집', 자리: [0, 0] }] })).toThrow('가게 2번째의 "종류"');
    expect(wrong({ 건물: [{ 종류: '상가', 크기: [20, 12], 자리: [0, 0], 방향: 0 }] })).toThrow('건물 1번째에 "층"이(가) 없습니다');
    expect(() => buildSmallMap(street, NO_OVERRIDES, { ...NO_EXTRAS, '땅 바꾸기': [{ 자리: [50, 50], 종류: '공원' }] })).toThrow('아파트 단지나 공사장이 없습니다');
  });
});

/** 4단계 시험 코스: 조건과 지도의 규칙을 지키는지, 번호가 같으면 같은 코스인지, 벗어나면 코스로 돌아가게 하는지 확인한다. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BODY } from '../src/car/car';
import { Starts } from '../src/car/start';
import { Courses, gradeOf, spaced, type Course } from '../src/course/course';
import { Guide } from '../src/course/guide';
import { Router } from '../src/course/route';
import { along, bezier, dist, lengthOf, nearest } from '../src/map/geom';
import { paintLines, SOLID } from '../src/map/marks';
import { random } from '../src/map/random';
import { RoadIndex } from '../src/map/roads';
import type { MapData, Pt, Pt3 } from '../src/map/types';
import { planSignals } from '../src/traffic/signals';
import { hundred, seatOf } from './hundred';
import { linesOn } from './lawful';

const map: MapData = JSON.parse(readFileSync(new URL('../map.json', import.meta.url), 'utf8'));
const { roads, lanes, junctions } = map;
const router = new Router(map);
const starts = new Starts(map);
const courses = new Courses(router, starts);
const { list, none } = hundred(courses, starts);
const label = ({ number }: Course) => spaced(number);
const wrongs = (check: (course: Course) => string[]) => list.flatMap((c) => check(c).map((what) => `${label(c)} ${what}`));

describe('코스 100개', () => {
  it('거의 모두 조건에 맞고, 조건을 푼 코스도 좌회전과 우회전은 두 번씩 있다', () => {
    // 지도 끝에 걸린 길에서는 코스를 만들 수 없을 때가 있다.
    expect(none.length).toBeLessThan(5);
    expect(list.filter((c) => gradeOf(c)[0] === 0).length).toBeGreaterThanOrEqual(97);
    for (const c of list) expect(Math.min(c.facts.left, c.facts.right), label(c)).toBeGreaterThanOrEqual(2);
    const right = list.filter((c) => gradeOf(c)[0] === 0);
    for (const { route, facts, number } of right) {
      // 코스를 만들 때 센 값을 쓰지 않고 길을 다시 세어 본다.
      const length = lengthOf(route.path);
      const lit = new Set(route.legs.flatMap(({ turn }) => (turn && junctions[turn.junction].signal ? [turn.junction] : [])));
      const moved = route.legs.filter((l) => l.enter !== l.leave);
      expect(length > 2995 && length < 5005 && lit.size >= 4 && moved.length >= 2, `${number} ${Math.round(length)}m ${JSON.stringify(facts)}`).toBe(true);
    }
  });

  it('갈 수 있는 회전으로만 이어지고, 같은 도로를 두 번 달리지 않는다', () => {
    const allowed = new Set(map.turns.map((t) => `${t.from}:${t.to}`));
    expect(
      wrongs(({ start, route: { legs } }) => {
        const wrong: string[] = [];
        const idOf = (road: number, dir: number, index: number) => lanes.find((l) => l.road === road && l.dir === dir && l.index === index)?.id;
        if (idOf(legs[0].road, legs[0].dir, legs[0].enter) !== start.lane) wrong.push('출발한 차로가 다르다');
        legs.forEach((leg, i) => {
          const next = legs[i + 1];
          if (next && !allowed.has(`${idOf(leg.road, leg.dir, leg.leave)}:${idOf(next.road, next.dir, next.enter)}`)) wrong.push(`${Math.round(leg.to)}m 갈 수 없는 회전`);
          const twice = legs.findIndex((l) => l.road === leg.road);
          // 유턴을 한 바로 다음에만 달려온 도로의 반대쪽을 달린다.
          if (twice < i && !(twice === i - 1 && legs[twice].turn?.kind === 'uturn' && legs[twice].dir !== leg.dir)) wrong.push(`${Math.round(leg.from)}m 지나온 도로`);
        });
        return wrong;
      }),
    ).toEqual([]);
  });

  it('차로를 바꿔야 하는 곳마다 정지선 앞 실선까지 거리가 넉넉하다', () => {
    expect(
      wrongs(({ route: { legs } }) =>
        legs.flatMap(({ enter, leave, road, from, to }, i) => {
          const room = to - from - (i < legs.length - 1 ? SOLID[roads[road].cls] : 0);
          return enter !== leave && room < Math.abs(enter - leave) * 70 ? [`${Math.round(from)}m에서 차로 ${Math.abs(enter - leave)}개를 ${Math.round(room)}m 안에 바꿔야 한다`] : [];
        }),
      ),
    ).toEqual([]);
  });

  it('지나는 신호마다 가려는 쪽이 열리는 때가 있다. 우회전은 멈췄다가 갈 수 있다', () => {
    const signals = planSignals(map);
    expect(
      wrongs(({ route }) =>
        linesOn(map, signals, route)
          .filter((l) => l.rule === 'signal' && !Array.from({ length: Math.ceil(l.cycle) }, (_, t) => l.ask(t)).some((say) => say === 'go' || say === 'afterStop'))
          .map((l) => `${l.name} ${Math.round(l.at)}m 신호가 열리지 않는다`),
      ),
    ).toEqual([]);
  });

  it('도착 지점은 차를 세워도 되는 길가이다', () => {
    const lines = paintLines(map);
    expect(
      wrongs(({ goal, route }) => {
        const { dir, leave } = route.legs[route.legs.length - 1];
        const road = roads[goal.road];
        const p = route.path[route.path.length - 1];
        const near = (q: Pt | Pt3, d: number) => dist(p, q) < d;
        const wrong: string[] = [];
        if (lanes.some((l) => l.road === road.id && l.dir === dir && l.index > leave)) wrong.push('맨 오른쪽 차로가 아니다');
        if (map.crosswalks.some((c) => near(along(roads[c.road].pts, c.s).p, 10))) wrong.push('횡단보도에서 10m 안');
        if (map.busStops.some((b) => near(b.p, 10))) wrong.push('버스정류장에서 10m 안');
        if (junctions.some((j) => j.kind === 'cross' && j.polygon.some((q) => near(q, 5)))) wrong.push('교차로에서 5m 안');
        if (road.zones.some(([a, b]) => goal.s > a && goal.s < b)) wrong.push('어린이보호구역 안');
        // 골목에는 길가의 선이 없다.
        const [from, to] = [goal.s - BODY.front, goal.s + BODY.front];
        const own = lines.filter((l) => l.road === road.id && Math.sign(l.side) === dir && l.from < to && l.to > from).map((l) => l.kind);
        if (own.includes('edge') || (road.cls === 'tertiary' && !own.includes('side'))) wrong.push('길가의 선이 흰색이 아니다');
        return wrong;
      }),
    ).toEqual([]);
  });
});

describe('출발하는 자리', () => {
  it('정지선이나 횡단보도 위에 차가 걸치지 않는다', () => {
    const wrong: string[] = [];
    for (let i = 0; i < starts.count; i++) {
      const { road, lane, x, y } = starts.at(i)!;
      const { dir } = lanes[lane];
      const { s } = nearest(roads[road].pts, [x, y]);
      const [a, b] = [s - (dir === 1 ? BODY.back : BODY.front), s + (dir === 1 ? BODY.front : BODY.back)];
      if (map.crosswalks.some((c) => c.road === road && c.s + c.width / 2 > a && c.s - c.width / 2 < b)) wrong.push(`${i} 횡단보도 위`);
      if (map.stopLines.some((l) => l.road === road && l.dir === dir && (l.junction >= 0 ? (s - l.s) * dir > -BODY.front : l.s > a && l.s < b))) wrong.push(`${i} 정지선 위`);
    }
    expect(wrong).toEqual([]);
    expect(starts.count).toBeLessThan(10_000);
  });
});

describe('코스 번호', () => {
  it('다른 컴퓨터에서 같은 번호를 넣어도 같은 코스가 나온다', () => {
    const other = new Courses(new Router(map), new Starts(map));
    for (const c of list) {
      expect(c.number).toMatch(/^\d{8}$/);
      const same = other.find(spaced(c.number))!;
      expect(same.route.path, label(c)).toEqual(c.route.path);
      expect([same.start, same.goal, same.facts], label(c)).toEqual([c.start, c.goal, c.facts]);
    }
  });

  it('숫자를 하나만 잘못 적어도 다른 코스로 넘어가지 않고 없는 번호라고 한다', () => {
    for (const { number } of list.slice(0, 20)) {
      for (let i = 0; i < 8; i++) for (let d = 1; d < 10; d++) expect(courses.find(number.slice(0, i) + ((Number(number[i]) + d) % 10) + number.slice(i + 1))).toBeNull();
    }
    for (const wrong of ['', '1234', '123456789', '99999999', '코스']) expect(courses.find(wrong)).toBeNull();
  });
});

describe('새 코스', () => {
  it('최근 다섯 판과 덜 겹치는 것을 고르고, 본 코스는 다시 내놓지 않는다', () => {
    /** 지나온 코스들과 하나씩 견주어 같은 도로를 달리는 거리의 비율을 평균 낸다. */
    const again = ({ route }: Course, before: readonly Course[]) => {
      const past = before.flatMap((b) => [...new Set(b.route.legs.map((l) => l.road))]);
      return route.legs.reduce((sum, l) => sum + (l.to - l.from) * past.filter((r) => r === l.road).length, 0) / route.length / before.length;
    };
    let [careful, careless] = [0, 0];
    for (let i = 0; i < 8; i++) {
      const start = seatOf(starts, i * 3 + 1);
      const [a, b] = [random(i), random(i)];
      const [with5, without]: [Course[], Course[]] = [[], []];
      for (let k = 0; k < 6; k++) {
        with5.push(courses.make(start, { recent: with5.map((c) => c.number), skip: new Set(with5.map((c) => c.number)), chance: a })!);
        without.push(courses.make(start, { chance: b })!);
      }
      expect(new Set(with5.map((c) => c.number)).size).toBe(6);
      careful += again(with5[5], with5.slice(0, 5));
      careless += again(without[5], without.slice(0, 5));
    }
    expect(careful).toBeLessThan(careless * 0.75);
  });
});

describe('코스 안내', () => {
  const index = new RoadIndex(map);
  /** 길을 따라 옮겨 가며 들은 말을 모은다. */
  const ride = (guide: Guide, path: readonly Pt3[], from: number, to: number) => {
    for (let d = from; d < to; d += 2) {
      const { p, heading } = along(path, d);
      guide.update({ x: p[0], y: p[1], z: p[2], heading }, 0.2);
    }
  };

  it('다른 도로와 겹친 자리에서 출발해도 처음부터 코스를 안내한다', () => {
    const guide = new Guide(router, index, () => {});
    let tried = 0;
    for (let i = 0; i < starts.count; i++) {
      const start = starts.at(i)!;
      if (guide.locate(start)?.road === start.road) continue;
      const course = courses.make(start, { chance: random(i) });
      if (course?.start.id !== i) continue;
      guide.follow(course.goal, course.route, start);
      expect(guide.route!.legs.map((l) => l.road), label(course)).toEqual(course.route.legs.map((l) => l.road));
      tried++;
    }
    expect(tried).toBeGreaterThan(0);
  });

  it('돌아야 할 곳을 지나치면 코스로 돌아가는 길을 안내하고, 따라가면 같은 도착 지점에 닿는다', () => {
    let tried = 0;
    let skipped = 0;
    for (const { route, goal, start, number } of list) {
      // 돌아야 하는데 곧장 갈 수도 있는 곳
      const miss = route.legs.flatMap(({ turn, road, dir }, i) => {
        if (!turn || (turn.kind !== 'left' && turn.kind !== 'right')) return [];
        const straight = map.turns.find((t) => t.kind === 'straight' && t.junction === turn.junction && lanes[t.from].road === road && lanes[t.from].dir === dir);
        const on = straight && lanes[straight.to];
        return on && roads[on.road].length > 90 && !route.legs.some((l) => l.road === on.road) ? [{ i, straight, on }] : [];
      })[0];
      if (!miss) continue;
      const said: string[] = [];
      let arrived = 0;
      const guide = new Guide(router, index, (text) => said.push(text), () => arrived++);
      guide.follow(goal, route, start);
      ride(guide, route.path, 0, route.legs[miss.i].to);
      const from = lanes[miss.straight.from].pts;
      const astray = [...bezier(from[from.length - 1], miss.straight.ctrl, miss.on.pts[0], 10), ...miss.on.pts.slice(1)];
      said.length = 0;
      ride(guide, astray, 0, dist(from[from.length - 1], miss.on.pts[0]) + 60);
      if (said.some((t) => /돌아가는 길이 없습니다/.test(t))) continue;
      expect(said.some((t) => t.startsWith('코스로 돌아가는 길을 안내합니다.')), `${number} ${said.join(' / ')}`).toBe(true);
      // 돌아가고 나서는 원래 코스의 남은 도로를 차례대로 달린다.
      const rest = guide.remaining.slice(1).map((l) => `${l.road}:${l.dir}`);
      const whole = route.legs.map((l) => `${l.road}:${l.dir}`);
      expect(whole.slice(whole.length - rest.length), number).toEqual(rest);
      skipped += whole.length - miss.i - 1 - rest.length;
      ride(guide, guide.route!.path, guide.progress, guide.route!.length);
      expect(arrived, number).toBe(1);
      expect(said.at(-1), number).toMatch(/^도착 지점입니다\./);
      tried++;
    }
    expect(tried).toBeGreaterThan(40);
    // 돌아가기 쉬운 곳을 고르되 코스를 많이 건너뛰지는 않는다.
    expect(skipped / tried).toBeLessThan(4);
  });

  it('돌아갈 길이 없는 곳에서는 코스를 그대로 두고, 길이 생기면 다시 안내한다', () => {
    const [{ route, goal, start }] = list;
    const said: string[] = [];
    const guide = new Guide(router, index, (text) => said.push(text));
    // 도로에서 멀리 떨어진 곳에서 이어서 시작한다.
    guide.follow(goal, route, { x: 0, y: 5000, z: 0, heading: 0 }, 3);
    expect(guide.onCourse).toBe(true);
    expect(guide.remaining.length).toBe(route.legs.length - 3);
    for (let i = 0; i < 40; i++) guide.update(start, 0.2);
    expect(said[0]).toMatch(/^코스로 돌아가는 길을 안내합니다\./);
    expect(guide.route!.legs[0].road).toBe(start.road);
    expect(guide.end).toEqual({ road: goal.road, s: goal.s, dir: route.legs.at(-1)!.dir });
  });
});

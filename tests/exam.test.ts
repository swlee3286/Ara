/** 다른 차와 사람들이 있는 진짜 동네에서 시험 코스를 달려, 바르게 운전하면 100점이 나오는지 확인한다. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Starts } from '../src/car/start';
import { Surface } from '../src/car/surface';
import { Courses, type Course } from '../src/course/course';
import { Router, type Route } from '../src/course/route';
import { nearest } from '../src/map/geom';
import { buildShapes } from '../src/map/shapes';
import type { MapData } from '../src/map/types';
import { exam } from './careful';
import { hundred } from './hundred';

const map: MapData = JSON.parse(readFileSync(new URL('../map.json', import.meta.url), 'utf8'));
const shapes = buildShapes(map);
const starts = new Starts(map);
const router = new Router(map);
const courses = new Courses(router, starts);
const ground = new Surface(shapes.roads, shapes.terrain, shapes.walls);
const { list } = hundred(courses, starts);

/** 금방 달릴 수 있는 것부터 늘어놓은 코스. 유턴이 있는 것 하나와 없는 것 둘을 달린다. */
const quick = list.map((course, k) => ({ course, k })).sort((a, b) => a.course.route.seconds - b.course.route.seconds);
const picks = [quick.find(({ course }) => course.facts.uturn > 0)!, ...quick.filter(({ course }) => !course.facts.uturn).slice(0, 2)].map(({ k }) => k);

/** 같은 자리에서 같은 도착 지점으로 가는 빠른 길. 시험 코스와 절반 넘게 다를 때만 쓴다. */
function another({ start, goal, route }: Course): Route | null {
  const road = map.roads[start.road];
  const { s } = nearest(road.pts, [start.x, start.y]);
  const found = router.find(router.spotAt(road, s, [start.x, start.y], start.heading), goal, goal.name);
  if (!found || found.legs[found.legs.length - 1].dir !== route.legs[route.legs.length - 1].dir) return null;
  const apart = found.legs.filter(({ road: r, dir }) => !route.legs.some((leg) => leg.road === r && leg.dir === dir));
  return apart.length > found.legs.length / 2 ? found : null;
}

describe('시험 보기', () => {
  it.each(picks)('바르게 운전하면 100점이다 (%i번째 코스)', (k) => {
    const { judge, trip, touched } = exam(map, shapes, ground, list[k], k * 17, k + 1);
    expect(judge.notes, `코스 ${list[k].number}`).toEqual([]);
    expect(touched).toEqual([]);
    expect(trip.parked).toBe(true);
    expect([judge.score, judge.verdict, judge.done]).toEqual([100, 'pass', true]);
    // 달린 길이 결과표의 지도에 남는다.
    expect(judge.trail.length).toBeGreaterThan(trip.distance / 8);
  });

  it('안내와 다른 길로 가도 바르게 운전하면 감점하지 않는다', () => {
    const { course, k } = quick.find(({ course: c }) => another(c))!;
    const { judge } = exam(map, shapes, ground, course, k * 17, k + 1, { told: another(course)! });
    expect(judge.notes, `코스 ${course.number}`).toEqual([]);
    expect([judge.score, judge.verdict, judge.done]).toEqual([100, 'pass', true]);
  });

  it('옆을 살피지 않고 방향지시등도 켜지 않으면 떨어진다', () => {
    const { judge } = exam(map, shapes, ground, list[picks[1]], 289, 18, { careless: true });
    const ids = new Set(judge.notes.map(({ id }) => id));
    for (const id of ['unready', 'mute', 'silent', 'corner', 'blind']) expect(ids, id).toContain(id);
    expect([...ids].filter((id) => !['unready', 'mute', 'silent', 'corner', 'blind'].includes(id))).toEqual([]);
    expect(judge.verdict).toBe('low');
  });
});

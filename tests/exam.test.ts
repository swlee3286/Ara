/** 다른 차와 사람들이 있는 진짜 동네에서 시험 코스를 달려, 바르게 운전하면 100점이 나오는지 확인한다. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Starts } from '../src/car/start';
import { Surface } from '../src/car/surface';
import { Courses } from '../src/course/course';
import { Router } from '../src/course/route';
import { buildShapes } from '../src/map/shapes';
import type { MapData } from '../src/map/types';
import { exam } from './careful';
import { hundred } from './hundred';

const map: MapData = JSON.parse(readFileSync(new URL('../map.json', import.meta.url), 'utf8'));
const shapes = buildShapes(map);
const starts = new Starts(map);
const courses = new Courses(new Router(map), starts);
const ground = new Surface(shapes.roads, shapes.terrain, shapes.walls);
const { list } = hundred(courses, starts);

/** 금방 달릴 수 있는 것부터 늘어놓은 코스. 유턴이 있는 것 하나와 없는 것 둘을 달린다. */
const quick = list.map((course, k) => ({ course, k })).sort((a, b) => a.course.route.seconds - b.course.route.seconds);
const picks = [quick.find(({ course }) => course.facts.uturn > 0)!, ...quick.filter(({ course }) => !course.facts.uturn).slice(0, 2)].map(({ k }) => k);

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

  it('옆을 살피지 않고 방향지시등도 켜지 않으면 떨어진다', () => {
    const { judge } = exam(map, shapes, ground, list[picks[1]], 289, 18, () => {}, true);
    const ids = new Set(judge.notes.map(({ id }) => id));
    for (const id of ['unready', 'mute', 'silent', 'corner', 'blind']) expect(ids, id).toContain(id);
    expect([...ids].filter((id) => !['unready', 'mute', 'silent', 'corner', 'blind'].includes(id))).toEqual([]);
    expect(judge.verdict).toBe('low');
  });
});

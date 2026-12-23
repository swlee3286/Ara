/** 4단계 완료 기준에 쓰는 코스 100개. 출발하는 자리를 동네 전체에 고르게 흩어 놓고 자리마다 하나씩 만든다. */
import type { Start, Starts } from '../src/car/start';
import type { Course, Courses } from '../src/course/course';
import { random } from '../src/map/random';

export const HUNDRED = 100;

/** 고르게 흩어진 i번째 출발 자리 */
export const seatOf = (starts: Starts, i: number): Start => starts.at(Math.floor(((i * 0.6180339887 + 0.3) % 1) * starts.count))!;

/** 코스 100개와, 코스를 만들 수 없었던 자리. 마지막 것은 지도 끝에 걸려 돌아 나올 수 없는 곳이다. */
export function hundred(courses: Courses, starts: Starts): { list: Course[]; none: Start[] } {
  const [list, none]: [Course[], Start[]] = [[], []];
  for (let i = 0; list.length < HUNDRED; i++) {
    const start = seatOf(starts, i);
    const course = courses.make(start, { chance: random(i) });
    if (course) list.push(course);
    else none.push(start);
  }
  return { list, none };
}

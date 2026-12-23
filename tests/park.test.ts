/** 주차 연습: 선생님이 시키는 대로만 하면 어느 칸에나 만점으로 세우고, 잘못 세우면 그만큼 깎이는지 */
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { Car, type Bump, type Pedals } from '../src/car/car';
import { Surface } from '../src/car/surface';
import { BAYS, besides, type BayKind } from '../src/map/lot';
import { random } from '../src/map/random';
import { buildShapes, type Shapes } from '../src/map/shapes';
import { nameOf, type Task } from '../src/park/coach';
import { fitOf, fresh, grade, type SlipId } from '../src/park/judge';
import { firstDrill, isDrill, Lesson, otherDrill, SLOW, startOf, TARGETS, type Drill } from '../src/park/lesson';
import { placeOf } from '../src/park/path';
import { Pupil } from '../src/park/robot';
import { wordsOf } from '../src/park/words';
import { touching } from '../src/traffic/cars';
import { fillLot } from '../src/traffic/parked';

let shapes: Shapes;
beforeAll(() => {
  shapes = buildShapes(JSON.parse(readFileSync('map.json', 'utf8')));
});

/** 연습을 시작한 차와 선생님 */
function begin(drill: Drill): { car: Car; lesson: Lesson; surface: Surface } {
  const parked = fillLot(drill.seed, BAYS[drill.bay]);
  const surface = new Surface(shapes.roads, shapes.terrain, shapes.walls, { hit: (box) => (touching(parked, box) ? 'car' : null) }, shapes.stops);
  const car = new Car(surface);
  car.place(startOf(drill));
  Object.assign(car, { engine: true, belt: true, parking: false, creep: SLOW });
  return { car, surface, lesson: new Lesson(drill, parked.map(({ box }) => box)) };
}

/** 시키는 대로만 하는 사람이 끝까지 한다. delay는 말을 듣고 움직이기까지 걸리는 시간(초), rate는 1초에 그리는 장수 */
function obey(drill: Drill, delay: number, rate = 60): { car: Car; lesson: Lesson; seconds: number; told: Task[] } {
  const { car, lesson } = begin(drill);
  const pupil = new Pupil(delay);
  const told: Task[] = [];
  let seconds = 0;
  let bump: Bump | null = null;
  for (; seconds < 90 && lesson.task.act !== 'done'; seconds += 1 / rate) {
    lesson.watch(car, bump, 1 / rate);
    if (!told.length || nameOf(lesson.task) !== nameOf(told[told.length - 1])) told.push(lesson.task);
    bump = car.advance(1 / rate, pupil.follow(lesson.task, car, 1 / rate));
  }
  return { car, lesson, seconds, told };
}

const NAMES: Record<BayKind, string> = { reverse: '후진 주차', parallel: '평행 주차' };

describe.each(['reverse', 'parallel'] as const)('%s 연습', (kind) => {
  it(`${NAMES[kind]}: 어느 칸에서든 부딪히지 않는 자리에서 출발하고, 양옆에 차가 서 있다`, () => {
    for (const { id } of TARGETS[kind]) {
      for (const side of kind === 'reverse' ? (['left', 'right'] as const) : (['right'] as const)) {
        const drill = { bay: id, side, seed: 3 + id };
        const { car, surface } = begin(drill);
        expect(surface.blocked(car.box), `${id} ${side}`).toBeNull();
        expect(isDrill(drill)).toBe(true);
        const boxes = fillLot(drill.seed, BAYS[id]).map(({ box }) => box);
        for (const bay of besides(BAYS[id])) expect(boxes.some(({ x, y }) => Math.hypot(x - bay.p[0], y - bay.p[1]) < 2.5)).toBe(true);
      }
    }
  });

  it.each([0.25, 0.45])(`${NAMES[kind]}: 말을 듣고 %s초 뒤에 그대로 하면 어느 칸에서든 한 번에 만점이다`, (delay) => {
    for (const { id, at } of TARGETS[kind]) {
      for (const side of kind === 'reverse' ? (['left', 'right'] as const) : (['right'] as const)) {
        // 후진 주차는 칸이 많아 번갈아 가며 본다.
        if (kind === 'reverse' && (at + (delay < 0.4 ? 0 : 1) + (side === 'left' ? 0 : 1)) % 2) continue;
        const { car, lesson, seconds } = obey({ bay: id, side, seed: 7 + id }, delay);
        const name = `${id} ${side}`;
        expect(lesson.task.act, name).toBe('done');
        expect(lesson.astray(car), name).toBeNull();
        expect(lesson.grade(car).slips, name).toEqual([]);
        expect(seconds, name).toBeLessThan(60);
        // 한 번 뒤로 가서 바로 들어간다.
        expect(lesson.story.turns, name).toBe(1);
      }
    }
  });

  // 느린 컴퓨터에서는 1초에 10장만 그린다. 선생님도 그만큼 띄엄띄엄 본다.
  it.each([[0, 60], [0.06, 60], [0.15, 10], [0.4, 10]])(`${NAMES[kind]}: 곧바로 움직이는 사람도, 느린 컴퓨터에서도 깎이지 않는다 (%s초, 1초에 %s장)`, (delay, rate) => {
    for (const { id, at } of TARGETS[kind]) {
      if (kind === 'reverse' && (at + rate) % 4) continue;
      const { car, lesson } = obey({ bay: id, side: 'right', seed: 7 + id }, delay, rate);
      expect(lesson.task.act, `${id}`).toBe('done');
      expect(lesson.grade(car).slips, `${id}`).toEqual([]);
    }
  });

  it(`${NAMES[kind]}: 화면에 적힌 키가 선생님이 시킨 일과 같고, 할 말이 빠지지 않는다`, () => {
    const { told } = obey(firstDrill(kind), 0.3);
    // 처음부터 끝까지 하는 동안 나오는 일
    expect(told[0]).toMatchObject({ act: 'gear', gear: 1 });
    expect(told.slice(-4).map(({ act }) => act)).toEqual(['lock', 'park', 'off', 'done']);
    for (const task of told) {
      const { text, why, voice } = wordsOf(task, kind, true);
      const name = nameOf(task);
      expect(text, name).not.toBe('');
      const turning = ['turn', 'go', 'keep', 'touch'].includes(task.act) ? task.wheel : 0;
      expect([text.includes('{←}'), text.includes('{→}')], name).toEqual([turning > 0, turning < 0]);
      if (['gear', 'turn', 'go', 'keep'].includes(task.act)) expect(why, name).not.toBe('');
      expect(voice === '', name).toBe(['keep', 'done'].includes(task.act));
      // 목소리로 읽을 말에는 알파벳이나 키 이름이 없다.
      expect(voice, name).toMatch(/^[가-힣 ,.]*$/);
    }
  });

  it(`${NAMES[kind]}: 0.7초 뒤에야 움직이는 사람도 모두 합격한다`, () => {
    for (const { id, at } of TARGETS[kind]) {
      if (kind === 'reverse' && at % 3) continue;
      const { car, lesson } = obey({ bay: id, side: 'right', seed: 17 + id }, 0.7);
      expect(lesson.task.act, `${id}`).toBe('done');
      expect(lesson.grade(car).passed, `${id}`).toBe(true);
    }
  });

  it('다른 칸을 고르면 앞의 칸이 아니고, 쓸 수 있는 연습이다', () => {
    const r = random(5);
    let last = firstDrill(kind);
    expect(isDrill(last)).toBe(true);
    for (let i = 0; i < 40; i++) {
      const next = otherDrill(kind, last, r);
      expect(next.bay).not.toBe(last.bay);
      expect(isDrill(next)).toBe(true);
      last = next;
    }
  });
});

/** 늦게 알아듣고 가끔 핸들을 거꾸로 누르는 사람이 한다. 다 세웠으면 걸린 시간(초), 부딪히거나 끝내지 못했으면 Infinity */
function stumble(kind: BayKind, run: number): number {
  const r = random(run * 131 + 7);
  const { car, lesson } = begin(otherDrill(kind, null, r));
  const pupil = new Pupil(0.3);
  let [last, slip, way] = ['', 0, 1];
  let bump: Bump | null = null;
  for (let t = 0; t < 200; t += 1 / 60) {
    lesson.watch(car, bump, 1 / 60);
    if (lesson.task.act === 'done') return t;
    const name = nameOf(lesson.task);
    if (name !== last) {
      last = name;
      pupil.delay = 0.12 + r() * 0.65;
      slip = r() < 0.1 ? 1 : 0;
      way = r() < 0.5 ? 1 : -1;
    }
    const pedals: Pedals = pupil.follow(lesson.task, car, 1 / 60);
    if (slip > 0) Object.assign(pedals, { left: way > 0, right: way < 0 });
    slip -= 1 / 60;
    bump = car.advance(1 / 60, pedals);
    if (bump && bump.what !== 'curb') return Infinity;
  }
  return Infinity;
}

describe('늦게 알아듣고 가끔 핸들을 거꾸로 누르는 사람', () => {
  it.each(['reverse', 'parallel'] as const)('%s: 부딪히지 않고 다 들어간다', (kind) => {
    for (let run = 0; run < 14; run++) expect(stumble(kind, run), `${run}`).toBeLessThan(90);
  });

  it('겨우 지나가는 자리에서 가라, 멈추라를 되풀이하지 않는다', () => {
    for (const run of [78, 117]) expect(stumble('parallel', run), `${run}`).toBeLessThan(60);
  });
});

describe('채점', () => {
  const [reverse, parallel] = (['reverse', 'parallel'] as const).map((kind) => BAYS[firstDrill(kind).bay]);
  /** 칸에서 이만큼 벗어나게 세운 차 */
  const stood = (bay: typeof reverse, u = 0, v = 0, turn = 0, more: Partial<Pick<Car, 'gear' | 'parking'>> = {}) => {
    const { p: [x, y], heading } = placeOf(bay, { u, v, turn: (turn * Math.PI) / 180 });
    return { x, y, heading, gear: 'P' as Car['gear'], parking: true, ...more };
  };
  const slips = (...args: Parameters<typeof grade>): [SlipId, number][] => grade(...args).slips.map(({ id, points }) => [id, points]);

  it('바르게 세우면 100점이고 합격이다', () => {
    for (const bay of [reverse, parallel]) expect(grade(bay, stood(bay), { ...fresh(), seconds: 119, turns: 5 })).toMatchObject({ score: 100, passed: true, failed: false, slips: [] });
  });

  it('칸의 선까지 남은 거리를 잰다', () => {
    const { left, right, front, back } = fitOf(reverse, { u: 0, v: 0.1, turn: 0 });
    expect(left).toBeCloseTo(1.3 - 0.92 - 0.1, 6);
    expect(right).toBeCloseTo(1.3 - 0.92 + 0.1, 6);
    expect(front + back).toBeCloseTo(5.2 - 4.6, 6);
  });

  it('선 밖으로 나가면 10점, 치우치면 5점을 깎고, 둘을 함께 깎지는 않는다', () => {
    expect(slips(reverse, stood(reverse, 0, 0.3), fresh())).toEqual([['side', 5]]);
    expect(slips(reverse, stood(reverse, 0, 0.5), fresh())).toEqual([['line', 10]]);
    expect(slips(reverse, stood(reverse, 0.7), fresh())).toEqual([['line', 10]]);
    expect(slips(parallel, stood(parallel, 0, 0.3), fresh())).toEqual([['line', 10]]);
    expect(grade(reverse, stood(reverse, 0, 0.5), fresh()).slips[0].why).toContain('왼쪽');
  });

  it('비뚤어진 만큼 깎는다', () => {
    expect(slips(reverse, stood(reverse, 0, 0, 2.5), fresh())).toEqual([]);
    expect(slips(reverse, stood(reverse, 0, 0, -4), fresh())).toEqual([['skew', 5]]);
    expect(slips(reverse, stood(reverse, 0, -0.1, 7.5), fresh())).toEqual([['skew', 10]]);
  });

  it('주차 브레이크와 기어를 빠뜨리면 깎는다', () => {
    expect(slips(reverse, stood(reverse, 0, 0, 0, { parking: false, gear: 'R' }), fresh())).toEqual([['brake', 10], ['gear', 5]]);
  });

  it('2분마다 10점을 깎는다', () => {
    expect(slips(reverse, stood(reverse), { ...fresh(), seconds: 121 })).toEqual([['slow', 10]]);
    expect(grade(reverse, stood(reverse), { ...fresh(), seconds: 365 })).toMatchObject({ score: 70, passed: false, failed: false });
  });

  it('연석에 닿은 것은 평행 주차에서만 깎고, 부딪히면 점수와 상관없이 실격이다', () => {
    expect(slips(reverse, stood(reverse), { ...fresh(), curb: true })).toEqual([]);
    expect(slips(parallel, stood(parallel), { ...fresh(), curb: true })).toEqual([['curb', 10]]);
    expect(grade(reverse, stood(reverse), { ...fresh(), crash: 'car' })).toMatchObject({ score: 100, passed: false, failed: true });
  });

  it('칸 밖이나 거꾸로 세우고 시동을 끄면 채점하지 않고 알려 준다', () => {
    const { car, lesson } = begin(firstDrill('reverse'));
    expect(lesson.astray(car)).toBe('away');
    Object.assign(car, stood(reverse, 2.6, 0, 180));
    expect(lesson.astray(car)).toBe('nose');
    Object.assign(car, stood(reverse, 0.4, 0.4, 10));
    expect(lesson.astray(car)).toBeNull();
  });
});

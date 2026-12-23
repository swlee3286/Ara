/**
 * 채점표대로 바르게 운전하는 사람. 다른 차와 사람들 사이에서 코스를 달리며 게임과 똑같이 채점을 받는다.
 * 차로는 하나씩 천천히 바꾸고, 30m 전부터 방향지시등을 켜고, 바꾸거나 돌기 전에 옆을 살핀다.
 */
import type { Car, Side } from '../src/car/car';
import type { Surface } from '../src/car/surface';
import type { Course } from '../src/course/course';
import { Guide } from '../src/course/guide';
import { Router, type Leg, type Route } from '../src/course/route';
import { along, dist, lengthOf, mix, nearest, wrapAngle } from '../src/map/geom';
import type { Shapes } from '../src/map/shapes';
import { turnLine } from '../src/map/turnline';
import type { MapData, Pt3 } from '../src/map/types';
import { aroundOf, planOf } from '../src/scoring/game';
import { Judge } from '../src/scoring/judge';
import { Ways } from '../src/scoring/ways';
import { ride, type Ride, type Shift } from './among';
import { limitsOn } from './lawful';

/** 차로를 바꾸는 방법(m): 교차로를 나와 곧게 가는 거리, 옮겨 가는 동안 가는 거리, 또 옮기기까지 곧게 가는 거리 */
const CHANGE = { settle: 44, span: 33, rest: 40 };
/** 방향지시등을 켜기 시작하는 거리(m): 차로를 바꾸기 전과 돌기 전 */
const BLINK = { change: 34, turn: 45 };
/** 이만큼 꺾이면 돌 때 방향지시등을 켜고, 이만큼 꺾이면 천천히 돌며 옆을 살핀다(라디안). */
const BEND = { signal: 0.4, slow: 0.65 };
/** 돌 때의 빠르기(m/s)와, 제한속도보다 이만큼(m/s) 천천히 달린다. */
const SLOW = 26 / 3.6;
/** 길이 span(m) 가는 동안 turn(라디안)보다 많이 굽으면 거의 멈출 듯이(m/s) 지나간다. */
const CORNER = { span: 10, turn: 0.9, speed: 9 / 3.6 };
const SPARE = 0.9;
/** 이보다 오래(초) 멈춰 있으면 기어를 N에 둔다. */
const NEUTRAL = 2;

/** 길을 따라 잰 구간에서 하는 일 */
interface Part {
  from: number;
  to: number;
  side: Side;
}

/** 코스를 달리는 방법 */
interface Plan {
  route: Route;
  shifts: Shift[];
  lamps: Part[];
  looks: Part[];
  /** 천천히 도는 구간과 그때의 빠르기(m/s) */
  bends: { from: number; to: number; top: number }[];
}

/** 코스를 어떻게 달릴지 미리 정한다. 차로를 바꾸는 자리만 코스와 다르고 지나는 길은 같다. */
export function planDrive(ways: Ways, route: Route): Plan {
  const { roads, lanes, junctions } = ways.map;
  const path: Pt3[] = [];
  let far = 0;
  const add = (pts: readonly Pt3[]) => {
    for (const p of pts) {
      const step = path.length ? dist(path[path.length - 1], p) : 0;
      if (path.length && step < 0.05) continue;
      far += step;
      path.push(p);
    }
  };
  const plan: Plan = { route, shifts: [], lamps: [{ from: 0, to: 15, side: 'left' }], looks: [], bends: [] };
  /** 마지막으로 돌고 나온 자리. 여기부터는 다음 방향지시등을 켤 수 있다. */
  let turned = 0;
  /** 옆길에 들어설 때의 자리와 방향 */
  let slip: { at: number; heading: number } | null = null;
  const legs = route.legs.map((leg, i): Leg => {
    const group = lanes.filter((l) => l.road === leg.road && l.dir === leg.dir).sort((a, b) => a.index - b.index);
    const [enter, leave] = [group[leg.enter], group[leg.leave]];
    const [a, b] = [lengthOf(enter.pts), lengthOf(leave.pts)];
    const at = i === 0 ? nearest(enter.pts, route.path[0]).s : 0;
    const end = leg.turn ? a : (nearest(leave.pts, route.path[route.path.length - 1]).s * a) / b;
    const [n, way] = [Math.abs(leg.leave - leg.enter), leg.leave > leg.enter ? 1 : -1];
    const side: Side = way > 0 ? 'right' : 'left';
    const from = far;
    // 흰 점선이 그려진 곳에서만 옮긴다.
    const road = ways.of(leg.road, leg.dir);
    const dashed = (lane: number, s: number) => {
      const [x, y, z] = along(enter.pts, s).p;
      return road.lineAt(side === 'left' ? lane : lane + 1, road.at(x, y, z, 20)!.q) === 'lane';
    };
    const begins: number[] = [];
    for (let k = 0, s = at + CHANGE.settle; k < n; k++, s += CHANGE.span + CHANGE.rest) {
      const lane = leg.enter + way * k;
      while (s < end && ![0.2, 0.4, 0.6, 0.8].every((t) => dashed(lane, s + CHANGE.span * t))) s += 3;
      begins.push(s);
    }
    const points: Pt3[] = [];
    const steps = Math.max(2, Math.ceil((end - at) / 1.5));
    for (let k = 0; k <= steps; k++) {
      const s = at + ((end - at) * k) / steps;
      const moved = begins.reduce((sum, begin) => {
        const t = Math.min(1, Math.max(0, (s - begin) / CHANGE.span));
        return sum + t * t * (3 - 2 * t);
      }, 0);
      const [low, part] = [Math.min(n, Math.floor(moved)), moved - Math.min(n, Math.floor(moved))];
      const on = (m: number): Pt3 => {
        const lane = group[leg.enter + way * Math.min(n, m)];
        return along(lane.pts, (s * lengthOf(lane.pts)) / a).p;
      };
      points.push(mix(on(low), on(low + 1), part));
    }
    add(points);
    for (let s = from; s < far - CORNER.span; s += 2) {
      const [a, b] = [along(path, s), along(path, s + CORNER.span)];
      if (Math.abs(wrapAngle(b.heading - a.heading)) > CORNER.turn) plan.bends.push({ from: s - 1, to: s + CORNER.span + 5, top: CORNER.speed });
    }
    for (const begin of begins) {
      const [x, y] = [from + begin - at, from + begin - at + CHANGE.span];
      plan.shifts.push({ from: x, to: y, way: side });
      plan.lamps.push({ from: x - BLINK.change, to: y + 1, side });
      plan.looks.push({ from: x - 10, to: x + 12, side });
    }
    const to = far;
    if (leg.turn) {
      const next = lanes[leg.turn.to];
      const heading = along(leave.pts, Infinity).heading;
      add(turnLine(ways.map, leg.turn).filter((_, k) => k % 2 === 0));
      const { kind } = leg.turn;
      const bend = wrapAngle(along(next.pts, 3).heading - heading);
      const [leaving, joining] = [roads[next.road].link && !roads[leg.road].link, roads[leg.road].link && !roads[next.road].link];
      const turns = (kind === 'left' || kind === 'right' || kind === 'uturn') && !roads[leg.road].link && junctions[leg.turn.junction].kind !== 'joint' && (Math.abs(bend) > BEND.signal || leaving);
      const toward: Side = kind === 'right' ? 'right' : 'left';
      if (turns) {
        const on = Math.max(turned + 4, to - BLINK.turn);
        plan.lamps[0].to = Math.max(4, Math.min(plan.lamps[0].to, on));
        plan.lamps.push({ from: on, to: far + 3, side: toward });
        turned = far;
      }
      if (Math.abs(bend) > BEND.slow) plan.bends.push({ from: to - 1, to: far + 4, top: SLOW });
      if (toward === 'right' && Math.abs(bend) > BEND.signal) plan.looks.push({ from: to - 10, to: far - 1, side: 'right' });
      // 교통섬 옆길은 들어설 때부터 나올 때까지를 한 번 도는 것으로 본다.
      if (leaving) slip = { at: to, heading };
      if (joining && slip && to - slip.at < 130 && wrapAngle(along(next.pts, 3).heading - slip.heading) < -BEND.slow) {
        plan.bends.push({ from: slip.at, to: far + 4, top: SLOW });
        plan.looks.push({ from: slip.at + 2, to: slip.at + 14, side: 'right' });
      }
    }
    return { ...leg, from, to };
  });
  plan.route = { ...route, path, legs, length: far };
  return plan;
}

export interface Exam extends Ride {
  judge: Judge;
}

/** 달리는 방법을 바꿔 볼 때 */
export interface How {
  /** 똑같이 달리되 옆을 살피지도, 방향지시등을 켜지도 않는다. */
  careless?: boolean;
  /** 안내가 따라가는 길. 코스와 다르면 안내를 자꾸 어기며 달리게 된다. */
  told?: Route;
}

/** 코스 하나를 바르게 달리고 채점을 받는다. */
export function exam(map: MapData, shapes: Shapes, ground: Surface, course: Course, clock: number, seed: number, { careless, told = course.route }: How = {}, each: (judge: Judge, car: Car, s: number) => void = () => {}): Exam {
  const router = new Router(map);
  const ways = new Ways(shapes.roads, shapes.signals);
  const plan = planDrive(ways, course.route);
  const guide = new Guide(router, shapes.roads, () => {});
  const limit = limitsOn(map, plan.route);
  let judge!: Judge;
  let mine!: Car;
  let look: Side | null = null;
  let [now, still, wait] = [clock, 0, 0];
  const at = (parts: readonly Part[], s: number) => (careless ? undefined : parts.find((p) => s >= p.from && s < p.to)?.side) ?? null;
  const watch = (car: Car, dt: number) => judge.watch({ car, looks: look ? [look] : [], bump: null, clock: now, plan: planOf(guide) }, dt);

  const result = ride(
    map,
    shapes,
    ground,
    { ...course, route: plan.route },
    clock,
    seed,
    (_, car, time, s) => {
      const dt = time - now;
      now = time;
      still = car.speed === 0 ? still + dt : 0;
      wait += dt;
      if (wait > 0.19) {
        guide.update(car, wait);
        wait = 0;
      }
      if (s > 0) look = at(plan.looks, s);
      watch(car, dt);
      each(judge, car, s);
    },
    {
      shifts: plan.shifts,
      top: (s) => plan.bends.reduce((top, b) => (s > b.from && s < b.to ? Math.min(top, b.top) : top), Math.max(2, limit(s) - SPARE)),
      signal: (s) => at(plan.lamps, s),
      begin: (crowd, car, pass) => {
        mine = car;
        guide.follow(course.goal, told, car);
        judge = new Judge(ways, aroundOf(crowd, shapes.walls));
        judge.place(car);
        if (careless) return;
        for (const side of ['left', 'right'] as const) {
          look = side;
          for (let i = 0; i < 4; i++) pass(0.1);
        }
        look = null;
        car.signal = 'left';
        pass(0.1);
      },
      halt: (car, room) => {
        if (room >= 2 && car.gear === 'N') car.shift('D');
        else if (room < 2 && still > NEUTRAL && car.gear === 'D') car.shift('N');
      },
    },
  );
  for (let i = 0; i < 30 && result.trip.parked; i++) {
    now += 0.1;
    watch(mine, 0.1);
  }
  return { ...result, judge };
}

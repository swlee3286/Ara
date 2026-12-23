/** 다른 차와 사람들 사이에서 코스를 달리는 로봇. 앞을 살펴 멈추고, 건너는 사람을 기다린다. */
import { BODY, WHEELBASE, type Car } from '../src/car/car';
import type { Surface } from '../src/car/surface';
import type { Course } from '../src/course/course';
import { shiftOf, type Route } from '../src/course/route';
import { dist, intersect } from '../src/map/geom';
import { crossingEnds } from '../src/map/marks';
import { random } from '../src/map/random';
import type { Shapes } from '../src/map/shapes';
import type { MapData, Pt3 } from '../src/map/types';
import type { Box } from '../src/map/walls';
import { overlap, type Driver, type Vehicle } from '../src/traffic/cars';
import { Crowd } from '../src/traffic/crowd';
import type { Person } from '../src/traffic/people';
import { Lawful, limitsOn, linesOn } from './lawful';
import { drive, type Trip } from './robot';

/** 코스가 지나는 횡단보도 */
interface Zebra {
  id: number;
  /** 길을 따라 잰 가운데 자리와 반쪽 폭 */
  at: number;
  half: number;
  p: Pt3;
}

function zebrasOn(map: MapData, path: readonly Pt3[]): Zebra[] {
  const found: Zebra[] = [];
  let s = 0;
  for (let i = 1; i < path.length; i++) {
    const [a, b] = [path[i - 1], path[i]];
    const length = dist(a, b);
    map.crosswalks.forEach((c, id) => {
      const [p, q] = crossingEnds(map, c);
      if (Math.abs(p[0] - a[0]) > 90 + length || Math.abs(p[1] - a[1]) > 90 + length) return;
      const hit = intersect(a, b, p, q);
      if (hit && Math.abs(a[2] - p[2]) < 2) found.push({ id, at: s + length * hit.t, half: c.width / 2, p: [a[0] + (b[0] - a[0]) * hit.t, a[1] + (b[1] - a[1]) * hit.t, a[2]] });
    });
    s += length;
  }
  return found.sort((a, b) => a.at - b.at);
}

export interface Ride {
  trip: Trip;
  /** 다른 차나 사람과 닿은 일 */
  touched: string[];
  /** 다른 차끼리 겹치거나 차가 사람에게 닿은 일 */
  clashes: string[];
  /** 내가, 그리고 다른 차가 가장 오래 멈춰 있은 시간(초) */
  still: number;
  others: number;
  broken: string[];
  /** 둘레에 있던 차와 사람 수의 평균 */
  around: [cars: number, people: number];
}

const say = (who: { x: number; y: number }, what: string, time: number): string => `${Math.round(time)}초 ${what} (${Math.round(who.x)}, ${Math.round(who.y)})`;

/** 지도 안에서 다른 차끼리 겹치거나 차가 사람에게 닿은 것 */
export function clashesIn({ cars, people }: Crowd, [, , east, north]: MapData['bounds'], time: number): string[] {
  const list = cars.list.filter(({ x, y }) => Math.abs(x) < east && Math.abs(y) < north);
  const found: string[] = [];
  list.forEach((a, i) => {
    for (const b of list.slice(i + 1)) {
      if (Math.abs(a.x - b.x) < 14 && Math.abs(a.y - b.y) < 14 && Math.abs(a.z - b.z) < 2 && overlap(a.box, b.box)) found.push(say(a, `${a.make}와 ${b.make}가 겹침`, time));
    }
    const person = people.hit(a.box);
    if (person) found.push(say(a, `${a.make}(${a.speed.toFixed(1)}m/s)가 사람(${person.mode})에게 닿음`, time));
  });
  return found;
}

/** 길의 s 지점에 뒷바퀴 축을 둔 내 차 */
function boxAt(path: (s: number) => Pt3, s: number): Box {
  const [p, q] = [path(s), path(s + WHEELBASE)];
  return { x: p[0], y: p[1], z: p[2], heading: Math.atan2(q[1] - p[1], q[0] - p[0]), ...BODY };
}

/** 핸들을 지금 그대로 두고 d만큼 나아간 내 차. 급하게 돌 때는 앞 모서리가 길 밖으로 조금 나가기도 한다. */
function onward({ box, steer }: Car, d: number): Box {
  const turn = (d / WHEELBASE) * Math.tan(steer);
  const middle = box.heading + turn / 2;
  return { ...box, x: box.x + Math.cos(middle) * d, y: box.y + Math.sin(middle) * d, heading: box.heading + turn };
}

/** 차의 앞 범퍼 바로 앞이나 앞 모서리 옆에 사람이 있는지. [far, wide]는 앞과 옆으로 띄우는 거리 */
function meets({ x, y, heading, front, side }: Box, people: readonly Person[], [far, wide]: [number, number]): boolean {
  const [cos, sin] = [Math.cos(heading), Math.sin(heading)];
  return people.some((p) => {
    const [dx, dy] = [p.x - x, p.y - y];
    const ahead = dx * cos + dy * sin - front;
    return ahead > -0.6 && ahead < far && Math.abs(dx * sin - dy * cos) < side + wide;
  });
}

/** 길을 따라 앞으로 갈 때 다른 차에 닿기까지 남은 거리. 움직이는 차는 그때 가 있을 곳도 본다. */
function blockedAt(path: (s: number) => Pt3, s: number, car: Car, others: readonly Vehicle[], most: number, spare: number): number {
  const [cos, sin] = [Math.cos(car.heading), Math.sin(car.heading)];
  const near = others
    .filter((c) => Math.hypot(c.x - car.x, c.y - car.y) < 70 && Math.abs(c.z - car.z) < 2.5)
    // 내 앞 범퍼보다 앞에 있는 앞차인지. 나란한 차는 지나갈 때까지 기다린다.
    .map(({ box, speed }) => ({ box, speed, leads: (box.x - car.x) * cos + (box.y - car.y) * sin - box.back > BODY.front - 1 }));
  if (!near.length) return Infinity;
  // 핸들을 꺾은 채로 조금 더 가면 닿을 만큼 가까운 차
  for (let d = 0.4; d < 3; d += 0.4) if (near.some(({ box }) => overlap(onward(car, d), box, 0.1))) return Math.max(0, d - 0.7);
  for (let d = 1; d < most; d += 1) {
    const mine = boxAt(path, s + d);
    const later = d / Math.max(4, car.speed);
    for (const { box, speed, leads } of near) {
      if (Math.hypot(box.x - mine.x, box.y - mine.y) > 14 + speed * later) continue;
      if (overlap(mine, box, spare)) return leads ? d - 1.5 + (speed * speed) / 6 : Math.max(0, d - 2);
      const soon = { ...box, x: box.x + Math.cos(box.heading) * speed * later, y: box.y + Math.sin(box.heading) * speed * later };
      if (d < 32 && later < 3 && overlap(mine, soon, spare + 0.5)) return Math.max(0, d - 2);
    }
  }
  return Infinity;
}

/** 옆 차로로 옮겨 가는 구간 */
export interface Shift {
  from: number;
  to: number;
  way: 'left' | 'right';
}

const shiftsOn = ({ legs }: Route): Shift[] =>
  legs
    .filter(({ enter, leave }) => enter !== leave)
    .map(({ enter, leave, from, to }) => {
      const [begin, span] = shiftOf(to - from, leave - enter);
      return { from: from + begin, to: from + begin + span, way: leave > enter ? 'right' : 'left' };
    });

/** way쪽 옆 차로에 나란하거나 곧 따라붙을 차가 있는지 */
function besideMe({ x, y, z, heading, speed }: Car, way: Shift['way'], others: readonly Vehicle[]): boolean {
  const [cos, sin] = [Math.cos(heading), Math.sin(heading)];
  return others.some((c) => {
    if (Math.abs(c.z - z) > 2 || Math.cos(c.heading - heading) < 0.9) return false;
    const [ahead, left] = [(c.x - x) * cos + (c.y - y) * sin, (c.y - y) * cos - (c.x - x) * sin];
    const over = way === 'left' ? left : -left;
    const faster = c.speed - speed;
    return over > 1.6 && over < 5 && ahead + c.size.front > -BODY.back - 2 - 2 * Math.max(0, faster) && ahead - c.size.back < BODY.front + 2 + 1.5 * Math.max(0, -faster);
  });
}

/** 운전하는 사람마다 다른 버릇. 적지 않은 것은 로봇이 알아서 한다. */
export interface Manner {
  /** 차로를 옮겨 가는 구간과, 길의 s 지점에서 낼 수 있는 빠르기(m/s) */
  shifts: Shift[];
  top: (s: number) => number;
  /** 떠나기 바로 앞에 할 일. wait는 그 시간(초)만큼 그대로 기다린다. */
  begin: (crowd: Crowd, car: Car, wait: (seconds: number) => void) => void;
  /** 멈춰야 하는 곳까지 남은 거리(m)를 정할 때마다 */
  halt: (car: Car, room: number) => void;
  /** 길의 s 지점에서 켜야 하는 방향지시등 */
  signal: (s: number) => Driver['signal'];
}

/** 코스 하나를 달린다. */
export function ride(map: MapData, shapes: Shapes, ground: Surface, { start, route }: Course, clock: number, seed: number, each: (crowd: Crowd, car: Car, time: number, s: number) => void = () => {}, manner?: Manner): Ride {
  const crowd = new Crowd(shapes, random(seed));
  const law = new Lawful(linesOn(map, shapes.signals, route), clock);
  const zebras = zebrasOn(map, route.path);
  const shifts = manner?.shifts ?? shiftsOn(route);
  const points: Pt3[] = [];
  for (let i = 1, far = 0; i < route.path.length; i++) {
    const [a, b] = [route.path[i - 1], route.path[i]];
    const length = dist(a, b);
    for (let d = points.length - far; d < length; d++) points.push([a[0] + ((b[0] - a[0]) * d) / length, a[1] + ((b[1] - a[1]) * d) / length, a[2]]);
    far += length;
  }
  const path = (s: number) => points[Math.min(points.length - 1, Math.max(0, Math.round(s)))];
  const me: { -readonly [K in keyof Driver]: Driver[K] } = { box: { x: start.x, y: start.y, z: start.z, heading: start.heading, ...BODY }, speed: 0, signal: null, idle: false };
  crowd.reset(me, clock);

  const result: Ride = { trip: null!, touched: [], clashes: [], still: 0, others: 0, broken: law.broken, around: [0, 0] };
  let [time, still, squeeze, touching, steps] = [clock, 0, 0, false, 0];
  const signalAt = (s: number): Driver['signal'] => {
    const next = route.legs.find((l) => l.turn && l.to > s + 2 && l.to < s + 45 && (l.turn.kind === 'left' || l.turn.kind === 'right'));
    return shifts.find((it) => it.from < s + 30 && it.to > s + 5)?.way ?? (next?.turn!.kind as Driver['signal']) ?? null;
  };
  /** dt초 동안 둘레가 움직인다. */
  const watch = (car: Car, dt: number, s: number) => {
    me.box = car.box;
    me.speed = car.speed;
    me.signal = manner ? car.signal : signalAt(s);
    crowd.advance(dt, time, me);
    time += dt;
    steps++;
    still = car.speed === 0 ? still + dt : 0;
    result.still = Math.max(result.still, still);
    for (const other of crowd.cars.list) result.others = Math.max(result.others, other.still);
    result.around[0] += crowd.cars.list.length;
    result.around[1] += crowd.people.list.length;
    const hit = crowd.hit(car.box);
    if (hit && !touching) result.touched.push(say(car, `${hit === 'car' ? '다른 차' : `사람(${crowd.people.hit(car.box)?.mode})`}에 닿음(내 빠르기 ${car.speed.toFixed(1)}m/s)`, time - clock));
    touching = hit !== null;
    if (steps % 2 === 0) result.clashes.push(...clashesIn(crowd, map.bounds, time - clock));
    each(crowd, car, time, s);
  };
  /** 멈춰야 하는 곳까지 남은 거리(m) */
  const roomAt = (s: number, car: Car, seconds: number): number => {
    let room = law.stop(s, car, time - clock);
    for (const { id, at, half, p } of zebras) {
      const edge = at - half - s - BODY.front;
      if (edge < -0.5 || edge > Math.min(room, 45)) continue;
      // 급히 서도 횡단보도에 한참 올라설 만큼 가까우면 그대로 지나간다.
      if (edge + 0.6 > (car.speed * car.speed) / 14 && crowd.people.crossing(id, p[0], p[1])) room = Math.min(room, Math.max(0, edge - 0.7));
    }
    // 내 길 바로 앞의 사람
    const near = crowd.people.list.filter(({ x, y }) => Math.hypot(x - car.x, y - car.y) < BODY.front + 9);
    for (let d = 0; near.length && d < Math.min(room, 7); d += 0.7) {
      const met = meets(boxAt(path, s + d), near, [0.8, 0.5]) || (d < 3 && still < 6 && meets(onward(car, d), near, [0.45, 0.3]));
      if (met) room = Math.min(room, Math.max(0, d - 0.7));
    }
    // 옆 차로가 비지 않았으면 옮겨 가기 전에 기다린다.
    const shift = shifts.find((it) => it.from > s && it.from < s + 45);
    if (shift && besideMe(car, shift.way, crowd.cars.list)) room = Math.min(room, shift.from - s - 0.5);
    // 오래 막혀 있으면 좁은 틈으로도 천천히 지나간다.
    if (still > 4) squeeze = seconds + 6;
    return Math.min(room, blockedAt(path, s, car, crowd.cars.list, Math.min(60, room + 4), seconds < squeeze ? 0.12 : 0.35));
  };
  result.trip = drive(ground, start, route.path, {
    top: manner?.top ?? limitsOn(map, route),
    limit: 2400,
    park: true,
    begin: (car) => manner?.begin(crowd, car, (seconds) => watch(car, seconds, 0)),
    stop: (s, car, seconds) => {
      const room = roomAt(s, car, seconds);
      manner?.halt(car, room);
      if (manner) car.signal = manner.signal(s);
      return room;
    },
    watch,
  });
  result.around = [result.around[0] / steps, result.around[1] / steps];
  return result;
}

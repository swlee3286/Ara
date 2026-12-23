/** 키보드만 눌러서 차로를 따라가는 로봇. 사람처럼 0.1초마다 한 번씩 누를 키를 정한다. */
import { Car, steerLimit, WHEELBASE, type Ground, type Pedals } from '../src/car/car';
import type { Start } from '../src/car/start';
import { bezier, dist, nearest, lengthOf, wrapAngle } from '../src/map/geom';
import type { MapData, Pt, Pt3, Turn } from '../src/map/types';

const EVERY = 0.1;
/** 굽은 길에서 옆으로 쏠리는 세기를 이만큼(m/s²)으로 묶는다. */
const SWAY = 1.6;

/** 차로를 따라 이어지는 길. 교차로마다 kinds의 차례대로 돌고, 그쪽으로 갈 수 없으면 갈 수 있는 쪽으로 간다. */
export function routeFrom(map: MapData, start: Start, kinds: Turn['kind'][], length: number): Pt3[] {
  const path: Pt3[] = [];
  let lane = map.lanes[start.lane];
  let turned = 0;
  while (lengthOf(path) < length) {
    path.push(...lane.pts);
    const ways = map.turns.filter((t) => t.from === lane.id && t.kind !== 'uturn');
    if (!ways.length) break;
    const turn = ways.find((t) => t.kind === kinds[turned % kinds.length]) ?? ways[turned % ways.length];
    if (ways.length > 1) turned++;
    const next = map.lanes[turn.to];
    path.push(...bezier(lane.pts[lane.pts.length - 1], turn.ctrl, next.pts[0], 12).slice(1, -1));
    lane = next;
  }
  // 겹친 점은 방향을 알 수 없으므로 뺀다.
  return path.filter((p, i) => i === 0 || dist(p, path[i - 1]) > 0.05);
}

/** 길을 고른 간격으로 잘라 두고, 어느 자리의 점과 방향이든 바로 찾는다. */
class Track {
  private static readonly STEP = 0.25;
  readonly length: number;
  private readonly x: number[] = [];
  private readonly y: number[] = [];
  private readonly way: number[] = [];

  constructor(path: readonly Pt3[]) {
    const { STEP } = Track;
    let left = 0;
    let far = 0;
    for (let i = 1; i < path.length; i++) {
      const [a, b] = [path[i - 1], path[i]];
      const length = dist(a, b);
      const way = Math.atan2(b[1] - a[1], b[0] - a[0]);
      for (; left < length; left += STEP) {
        this.x.push(a[0] + ((b[0] - a[0]) * left) / length);
        this.y.push(a[1] + ((b[1] - a[1]) * left) / length);
        this.way.push(way);
      }
      left -= length;
      far += length;
    }
    this.length = far;
  }

  private index(d: number): number {
    return Math.min(this.x.length - 1, Math.max(0, Math.round(d / Track.STEP)));
  }

  at(d: number): Pt {
    const i = this.index(d);
    return [this.x[i], this.y[i]];
  }

  heading(d: number): number {
    return this.way[this.index(d)];
  }

  /** s에서 앞으로 가며 p와 가까워지는 동안 찾은 가장 가까운 자리와 그 거리 */
  closest(s: number, p: Pt): [s: number, d: number] {
    let [best, near] = [Infinity, this.index(s)];
    for (let i = near; i < this.x.length && i <= near + 4 / Track.STEP; i++) {
      const d = (this.x[i] - p[0]) ** 2 + (this.y[i] - p[1]) ** 2;
      if (d < best) [best, near] = [d, i];
    }
    return [near * Track.STEP, Math.sqrt(best)];
  }
}

export interface Trip {
  /** 달린 거리(m)와 걸린 시간(초) */
  distance: number;
  seconds: number;
  /** 뒷바퀴 축이 길의 가운데에서 가장 멀리 벗어난 거리와 그 자리 */
  off: number;
  worst: string;
  bump: string | null;
  /** 길 끝에 차를 세우고 시동까지 껐는지 */
  parked: boolean;
}

interface Style {
  /** 낼 수 있는 가장 빠른 속도(m/s). 길의 s 지점마다 다를 수 있다. */
  top: number | ((s: number) => number);
  /** 이보다 오래 걸리면 그만둔다(초). */
  limit?: number;
  /** 시동을 걸고 떠나기 바로 앞에 부른다. */
  begin?: (car: Car) => void;
  /** 움직일 때마다 알린다. */
  watch?: (car: Car, dt: number, s: number) => void;
  /** 길의 s 지점에 있을 때 앞 범퍼에서 멈춰야 하는 선까지 남은 거리(m). 멈출 곳이 없으면 Infinity */
  stop?: (s: number, car: Car, seconds: number) => number;
  /** 길 끝에 차를 세우고 시동을 끌지 */
  park?: boolean;
}

/** 길의 끝에 닿거나 부딪히거나 시간이 다 될 때까지 달린다. */
export function drive(ground: Ground, start: Start, path: Pt3[], { top, limit = 600, begin = () => {}, watch = () => {}, stop = () => Infinity, park = false }: Style): Trip {
  const car = new Car(ground);
  car.place(start);
  const track = new Track(path);
  const total = track.length;
  const pedals: Pedals = { gas: false, brake: true, left: false, right: false };
  car.toggleEngine();
  car.belt = true;
  car.advance(0.5, pedals);
  car.shift('D');
  begin(car);
  car.parking = false;
  const fastest = typeof top === 'number' ? () => top : top;
  const trip: Trip = { distance: 0, seconds: 0, off: 0, worst: '', bump: null, parked: false };
  let s = nearest(path.slice(0, 40), [car.x, car.y]).s;
  while (trip.seconds < limit && (s < total - 8 || (park && car.speed > 0))) {
    // 지나온 길과 겹치는 곳에서 헷갈리지 않게 바로 앞만 살핀다.
    let off = 0;
    [s, off] = track.closest(s, [car.x, car.y]);
    if (off > trip.off) [trip.off, trip.worst] = [off, `(${Math.round(car.x)}, ${Math.round(car.y)}) ${Math.round(car.speed * 3.6)}km/h`];

    // 앞의 한 점을 향해 핸들을 돌린다.
    const ahead = 2.6 + car.speed * 0.55;
    const goal = track.at(s + ahead);
    const angle = wrapAngle(Math.atan2(goal[1] - car.y, goal[0] - car.x) - car.heading);
    const want = Math.atan((2 * WHEELBASE * Math.sin(angle)) / Math.max(ahead, dist(goal, [car.x, car.y])));
    const slack = steerLimit(car.speed) * 0.06;
    pedals.left = want > car.steer + slack;
    pedals.right = want < car.steer - slack;

    // 앞의 굽은 정도와 제한속도, 멈출 곳에 맞춰 빠르기를 정한다.
    const room = Math.min(stop(s, car, trip.seconds), park ? total - s : Infinity);
    let fast = Math.sqrt(2 * 1.8 * Math.max(0, room - 1.5));
    for (let q = 0; q < 8 + car.speed * 2.6; q += 3) {
      const bend = Math.abs(wrapAngle(track.heading(s + q + 6) - track.heading(s + q))) / 6;
      const slow = Math.min(fastest(s + q) ** 2, SWAY / Math.max(bend, 1e-4));
      fast = Math.min(fast, Math.sqrt(slow + 2 * 1.6 * Math.max(0, q - 3)));
    }
    pedals.brake = car.speed > fast + 0.5 || room < 2;
    pedals.gas = !pedals.brake && car.speed < fast - 0.4;
    const bump = car.advance(EVERY, pedals);
    trip.seconds += EVERY;
    watch(car, EVERY, s);
    if (bump) {
      trip.bump = `${bump.what} (${Math.round(car.x)}, ${Math.round(car.y)}) ${Math.round(bump.speed * 3.6)}km/h`;
      break;
    }
  }
  trip.distance = car.distance;
  if (park) {
    car.parking = true;
    car.shift('P');
    car.toggleEngine();
    trip.parked = car.parked && s > total - 8;
  }
  return trip;
}

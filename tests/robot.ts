/** 키보드만 눌러서 차로를 따라가는 로봇. 사람처럼 0.1초마다 한 번씩 누를 키를 정한다. */
import { Car, steerLimit, WHEELBASE, type Ground, type Pedals } from '../src/car/car';
import type { Start } from '../src/car/start';
import { along, bezier, dist, nearest, lengthOf, wrapAngle } from '../src/map/geom';
import type { MapData, Pt3, Turn } from '../src/map/types';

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

/** 길 위의 한 점을 빨리 찾게 여러 토막으로 잘라 둔다. */
function pieces(path: Pt3[]): (d: number) => ReturnType<typeof along> {
  const STEP = 40;
  const list: { from: number; pts: Pt3[] }[] = [];
  for (let i = 0, far = 0; i < path.length - 1; i += STEP) {
    const pts = path.slice(i, i + STEP + 1);
    list.push({ from: far, pts });
    far += lengthOf(pts);
  }
  return (d) => {
    let i = 0;
    while (i < list.length - 1 && list[i + 1].from <= d) i++;
    return along(list[i].pts, d - list[i].from);
  };
}

export interface Trip {
  /** 달린 거리(m)와 걸린 시간(초) */
  distance: number;
  seconds: number;
  /** 뒷바퀴 축이 길의 가운데에서 가장 멀리 벗어난 거리와 그 자리 */
  off: number;
  worst: string;
  bump: string | null;
}

/** 길의 끝에 닿거나 부딪히거나 시간이 다 될 때까지 달린다. 움직일 때마다 watch에 알린다. */
export function drive(ground: Ground, start: Start, path: Pt3[], top: number, limit = 600, watch: (car: Car, dt: number) => void = () => {}): Trip {
  const car = new Car(ground);
  car.place(start);
  const total = lengthOf(path);
  const at = pieces(path);
  const pedals: Pedals = { gas: false, brake: true, left: false, right: false };
  car.toggleEngine();
  car.belt = true;
  car.advance(0.5, pedals);
  car.shift('D');
  car.parking = false;
  const trip: Trip = { distance: 0, seconds: 0, off: 0, worst: '', bump: null };
  let s = nearest(path.slice(0, 40), [car.x, car.y]).s;
  while (trip.seconds < limit && s < total - 8) {
    // 지나온 길과 겹치는 곳에서 헷갈리지 않게 바로 앞만 살핀다.
    let best = Infinity;
    for (let q = s; q < s + 4; q += 0.25) {
      const d = dist(at(q).p, [car.x, car.y]);
      if (d < best) [best, s] = [d, q];
    }
    if (best > trip.off) [trip.off, trip.worst] = [best, `(${Math.round(car.x)}, ${Math.round(car.y)}) ${Math.round(car.speed * 3.6)}km/h`];

    // 앞의 한 점을 향해 핸들을 돌린다.
    const ahead = 2.6 + car.speed * 0.55;
    const goal = at(Math.min(total, s + ahead)).p;
    const angle = wrapAngle(Math.atan2(goal[1] - car.y, goal[0] - car.x) - car.heading);
    const want = Math.atan((2 * WHEELBASE * Math.sin(angle)) / Math.max(ahead, dist(goal, [car.x, car.y])));
    const slack = steerLimit(car.speed) * 0.06;
    pedals.left = want > car.steer + slack;
    pedals.right = want < car.steer - slack;

    // 앞의 굽은 정도에 맞춰 빠르기를 정한다.
    let fast = top;
    for (let q = 0; q < 8 + car.speed * 2.6; q += 3) {
      const [a, b] = [s + q, s + q + 6].map((v) => at(Math.min(total, v)).heading);
      const bend = Math.abs(wrapAngle(b - a)) / 6;
      fast = Math.min(fast, Math.sqrt(SWAY / Math.max(bend, 1e-4) + 2 * 1.6 * Math.max(0, q - 3)));
    }
    pedals.gas = car.speed < fast - 0.4;
    pedals.brake = car.speed > fast + 0.8;
    const bump = car.advance(EVERY, pedals);
    trip.seconds += EVERY;
    watch(car, EVERY);
    if (bump) {
      trip.bump = `${bump.what} (${Math.round(car.x)}, ${Math.round(car.y)}) ${Math.round(bump.speed * 3.6)}km/h`;
      break;
    }
  }
  trip.distance = car.distance;
  return trip;
}

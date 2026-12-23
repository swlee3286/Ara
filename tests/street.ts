/**
 * 길가에 서서 다른 차와 사람을 지켜보는 눈. 움직임을 만든 코드가 스스로 적어 둔 값이 아니라,
 * 지도와 신호등, 그리고 차와 사람이 실제로 있는 자리만 보고 규칙을 지키는지 다시 잰다.
 */
import { along, distToSegment } from '../src/map/geom';
import { crossingEnds, speedParts, widthOf } from '../src/map/marks';
import type { Shapes } from '../src/map/shapes';
import type { MapData, Pt3, StopLine } from '../src/map/types';
import type { Vehicle } from '../src/traffic/cars';
import type { Crowd } from '../src/traffic/crowd';
import type { Person } from '../src/traffic/people';
import { permission, walkAt, type Approach, type Signal, type Walk } from '../src/traffic/signals';

interface Post extends Pick<StopLine, 'road' | 'junction' | 'rule'> {
  p: Pt3;
  heading: number;
  half: number;
  signal: Signal | null;
  approach: Approach | null;
}

interface Zebra {
  ends: [Pt3, Pt3];
  half: number;
  light: { signal: Signal; walk: Walk } | null;
}

/** 앞 범퍼 가운데 */
const nose = ({ x, y, heading, size }: Vehicle): [number, number] => [x + Math.cos(heading) * size.front, y + Math.sin(heading) * size.front];
const say = (who: { x: number; y: number }, what: string, time: number): string => `${Math.round(time)}초 ${what} (${Math.round(who.x)}, ${Math.round(who.y)})`;

export class Watcher {
  readonly wrong: string[] = [];
  /** 신호등이 있는 정지선을 지나간 차와, 횡단보도를 건너기 시작한 사람의 수 */
  passed = 0;
  crossed = 0;
  private readonly posts: Post[];
  private readonly zebras: Zebra[];
  /** 차마다 바로 앞에 본 앞 범퍼의 자리와, 마지막으로 멈춰 있던 자리 */
  private readonly before = new Map<Vehicle, { x: number; y: number; halt: [number, number] | null }>();
  private walking = new Set<Person>();

  constructor(
    private readonly map: MapData,
    private readonly shapes: Shapes,
  ) {
    const { roads, stopLines, crosswalks, laneWidth } = map;
    const { signals } = shapes;
    this.posts = stopLines
      .filter((l) => l.rule !== 'yield')
      .map(({ road, dir, s, junction, rule }) => {
        const { p, heading } = along(roads[road].pts, s);
        const signal = rule === 'signal' ? (signals.find((g) => (junction >= 0 ? g.junction === junction : g.junction < 0 && g.walks[0].crosswalks.some((c) => c.road === road && Math.abs(c.s - s) < 10))) ?? null) : null;
        const approach = signal?.approaches.find((a) => a.road === road && a.dir === dir) ?? null;
        return { road, junction, rule, p, heading: dir === 1 ? heading : heading + Math.PI, half: widthOf(roads[road], laneWidth) / 2, signal, approach };
      });
    this.zebras = crosswalks.map((c) => {
      const signal = signals.find((g) => g.walks.some((w) => w.crosswalks.includes(c)));
      return { ends: crossingEnds(map, c), half: c.width / 2, light: signal ? { signal, walk: signal.walks.find((w) => w.crosswalks.includes(c))! } : null };
    });
  }

  /** time에 dt초를 움직인 뒤의 모습을 본다. clock은 신호 시계 */
  look({ cars, people }: Crowd, dt: number, clock: number, time: number): void {
    for (const car of cars.list) this.lookAtCar(car, dt, clock, time);
    for (const car of this.before.keys()) if (!cars.list.includes(car)) this.before.delete(car);
    const now = new Set<Person>();
    for (const person of people.list) {
      const { x, y, mode } = person;
      if (!this.shapes.walls.clear(x, y, 0.05)) this.wrong.push(say(person, `벽이나 기둥 안에 있음(${mode})`, time));
      if (mode !== 'cross') {
        // 건너는 중이 아닌 사람은 차도에 있으면 안 된다.
        if (this.shapes.roads.clearance(x, y, 0.5) < -0.3) this.wrong.push(say(person, `차도에 서 있음(${mode})`, time));
        continue;
      }
      now.add(person);
      if (!this.walking.has(person)) this.stepOff(person, clock, time);
    }
    this.walking = now;
  }

  private lookAtCar(car: Vehicle, dt: number, clock: number, time: number): void {
    const [x, y] = nose(car);
    const old = this.before.get(car);
    const halt: [number, number] | null = car.speed === 0 ? [x, y] : (old?.halt ?? null);
    this.before.set(car, { x, y, halt });
    if (!old) return;
    const { roads } = this.shapes;
    const [, , east, north] = this.map.bounds;
    if (Math.abs(car.x) < east && Math.abs(car.y) < north && !roads.junctionAt(car.x, car.y)) {
      // 갈라지는 곳에서는 두 도로가 겹쳐 있으므로 빠른 쪽에 맞춘다.
      const on = [...new Set([...roads.near(car.x, car.y, 1)].map((piece) => piece.road.id))].flatMap((id) => roads.at(car.x, car.y, car.z, 0.6, id) ?? []);
      const limit = Math.max(...on.map(({ road, s }) => speedParts(road).find((p) => s >= p.from && s <= p.to)?.speed ?? Infinity));
      if (!on.length && !roads.at(car.x, car.y, car.z, 0.6)) this.wrong.push(say(car, `${car.make}가 길 밖에 있음`, time));
      else if (on.length && car.speed * 3.6 > limit + 5) this.wrong.push(say(car, `${car.make}가 제한속도 ${limit}에서 ${Math.round(car.speed * 3.6)}km/h`, time));
    }
    for (const post of this.posts) {
      const [dx, dy] = [x - post.p[0], y - post.p[1]];
      if (Math.abs(dx) > 25 || Math.abs(dy) > 25 || Math.abs(car.z - post.p[2]) > 2 || Math.cos(car.heading - post.heading) < 0.7) continue;
      const [c, s] = [Math.cos(post.heading), Math.sin(post.heading)];
      const was = (old.x - post.p[0]) * c + (old.y - post.p[1]) * s;
      if (was >= 0 || dx * c + dy * s < 0 || Math.abs(dx * s - dy * c) > post.half) continue;
      // 정지선 옆에 붙은 우회전 차로로 빠지는 차는 이 선을 지나는 것이 아니다.
      if (!car.chain.some(({ lane, from, strip }) => lane?.lane.road === post.road && from < car.head && from + strip.length > car.head - 6)) continue;
      const kind = car.chain.find((piece) => piece.turn?.turn.junction === post.junction && piece.from + piece.strip.length > car.head)?.turn!.turn.kind ?? 'straight';
      const far = halt ? Math.hypot(x - halt[0], y - halt[1]) : Infinity;
      const says = post.approach ? [clock, clock + dt].map((t) => permission(post.signal!, post.approach!, kind, t)) : ['afterStop'];
      if (post.approach) this.passed++;
      if (says.some((v) => v === 'go' || v === 'yellow') || (says.includes('afterStop') && far < 4)) continue;
      this.wrong.push(say(car, `${car.make}가 ${post.rule === 'stop' ? '멈추지 않고 일시정지를' : kind === 'right' ? '멈추지 않고 적색에 우회전을' : '적색 신호를'} 지나감`, time));
    }
  }

  /** 가장 가까운 횡단보도와 거기서 벗어난 거리 */
  private zebraAt({ x, y }: Person): { zebra: Zebra; out: number } | null {
    let best: { zebra: Zebra; out: number } | null = null;
    for (const zebra of this.zebras) {
      const [a, b] = zebra.ends;
      if (Math.abs(a[0] - x) > 60 || Math.abs(a[1] - y) > 60) continue;
      const out = distToSegment([x, y], a, b) - zebra.half;
      if (!best || out < best.out) best = { zebra, out };
    }
    return best;
  }

  /** 차도로 내려서기 시작한 사람 */
  private stepOff(person: Person, clock: number, time: number): void {
    this.crossed++;
    const near = this.zebraAt(person);
    if (!near || near.out > 4) this.wrong.push(say(person, '횡단보도가 아닌 곳에서 건너기 시작함', time));
    else if (near.zebra.light && walkAt(near.zebra.light.signal, near.zebra.light.walk, clock).lamp !== 'go') this.wrong.push(say(person, '보행 신호가 켜지지 않았는데 건너기 시작함', time));
  }

  /** 건너는 사람은 횡단보도 안에 있어야 한다. 횡단보도에 선 차를 돌아갈 때만 조금 벗어난다. */
  strays({ people, cars }: Crowd): number {
    return people.list.filter((p) => p.mode === 'cross' && this.shapes.roads.clearance(p.x, p.y, 0.5) < -0.3 && (this.zebraAt(p)?.out ?? 9) > (cars.list.some((c) => Math.hypot(c.x - p.x, c.y - p.y) < 14) ? 3.6 : 1)).length;
  }
}

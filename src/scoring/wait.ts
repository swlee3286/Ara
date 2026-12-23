/** 멈춰 있는 동안: 기어를 중립에 두기, 갈 수 있을 때 바로 가기, 교차로 안에서 막혀 서지 않기 */
import type { TurnKind } from '../map/types';
import type { Mark, Moment, Rule } from './moment';
import type { Stop } from './ways';

/** 기어를 D나 R에 둔 채 멈춰 있어도 되는 시간(초) */
const NEUTRAL = 10;
/** 녹색인데, 또는 앞이 비었는데 가만히 있어도 되는 시간(초) */
const GREEN = 5;
const FREE = 20;
/** 교차로 안에서 앞차에 막혀 이만큼(초) 서 있으면 꼬리를 문 것이다. */
const BLOCK = 3;
/** 앞차나 사람이 이만큼(m) 안에 있으면 기다리는 것이다. */
const AHEAD = 12;
/** 신호를 기다리는 것으로 보는 정지선까지의 거리(m)와, 선을 넘어 서 있어도 되는 거리 */
const LINE = { near: 12, wait: 45, past: 6 };
/** 신호 없는 교차로에서는 이만큼(m) 안에서 움직이는 차가 있으면 기다리는 것이다. */
const CROSS = { near: 18, car: 50, speed: 1 };

export class Wait implements Rule {
  /** 이미 출발했는지 */
  private gone = false;
  private idle = 0;
  private green = 0;
  private free = 0;
  private stuck = 0;
  /** 이번에 멈춘 동안 이미 감점했는지 */
  private told = false;
  /** 이 교차로에서 이미 감점했는지 */
  private blocked = false;

  watch(now: Moment, mark: Mark): void {
    const { v, dt, car, plan } = now;
    if (Math.abs(now.run) > 0.3) this.gone = true;
    if (!now.inside) this.blocked = false;
    if (v !== 0) {
      this.idle = this.green = this.free = this.stuck = 0;
      this.told = false;
      return;
    }
    if (plan.arrived) return;

    const before = this.idle;
    this.idle = this.gone && (car.gear === 'D' || car.gear === 'R') ? before + dt : 0;
    if (before < NEUTRAL && this.idle >= NEUTRAL) mark('neutral', '10초 넘게 멈춰 있으면서 기어를 N(3)이나 P(1)로 바꾸지 않았어요.');

    this.block(now, mark);
    // 처음에는 시동을 걸고 떠날 준비를 다 한 때부터 센다.
    if (this.told || !(this.gone || (car.engine && car.gear === 'D' && !car.parking))) return;
    const line = this.line(now);
    const go = line ? this.signal(now, line) : 'none';
    const clear = !now.ahead || now.ahead.gap > AHEAD;
    this.green = go === 'go' && clear && !this.walkers(now) ? this.green + dt : 0;
    if (this.green >= GREEN) {
      this.told = true;
      mark('delay', '갈 수 있는 신호로 바뀌었는데 5초 넘게 출발하지 않았어요.');
      return;
    }
    this.free = go !== 'wait' && clear && !this.walkers(now) && !this.traffic(now, line) ? this.free + dt : 0;
    if (this.free < FREE) return;
    this.told = true;
    mark('late', '갈 수 있는데 20초 넘게 출발하지 않았어요.');
  }

  /** 멈춰서 보고 있는 정지선 */
  private line({ way, nose }: Moment): Stop | null {
    return way?.stops.find((s) => s.q > nose - LINE.past && s.q < nose + LINE.wait) ?? null;
  }

  /** go: 맨 앞에서 보고 있는 신호가 내가 갈 쪽으로 켜져 있다, wait: 신호를 기다린다, none: 신호와 상관없다. */
  private signal({ way, nose, u, plan, lamp, clock, ways, leaving }: Moment, { q, ask, junction }: Stop): 'go' | 'wait' | 'none' {
    // 옆길로 빠지는 중이면 큰길의 신호를 따르지 않는다.
    if (leaving) return 'wait';
    if (!ask) return 'none';
    const plans = junction >= 0 ? plan.kindAt(junction) : 'straight';
    const lane = way!.laneAt(u);
    const own = ways.from(way!).filter((t) => ways.map.lanes[t.from].index === lane).map((t) => t.kind);
    // 안내와 다른 쪽으로 가려고 기다릴 수도 있다. 방향지시등이 꺼져 있으면 직진하려는 것인지, 켜는 것을 잊은 것인지 알 수 없다.
    const side = lamp?.side;
    const meant = own.filter((kind) => (side === 'left' ? kind === 'left' || kind === 'uturn' : side ? kind === side : kind === 'straight' || kind === plans));
    const able = meant.length ? meant : own;
    const kinds: TurnKind[] = plans && (junction < 0 || (side && able.includes(plans))) ? [plans] : able;
    // 우회전은 건너는 사람과 차를 보고 가야 하므로 재촉하지 않는다.
    if (!kinds.length || kinds.includes('right') || !kinds.every((kind) => ask(kind, clock) === 'go')) return 'wait';
    return q - nose < LINE.near ? 'go' : 'none';
  }

  /** 앞쪽 횡단보도를 누가 건너고 있는지 */
  private walkers({ way, nose, front, around }: Moment): boolean {
    return way !== null && way.zebras.some((z) => z.to > nose && z.from < nose + 25 && around.passing(z.id, front.x, front.y, 8).some(({ gap }) => gap > -2 && gap < 8));
  }

  /** 신호 없는 교차로 앞이나 교차로 안에서, 지나가는 차를 기다리는지 */
  private traffic({ way, nose, inside, around, front }: Moment, line: Stop | null): boolean {
    const near = inside !== null || (way !== null && way.to - nose < CROSS.near) || (line !== null && !line.ask && line.q - nose < CROSS.near);
    return near && around.cars.some((c) => Math.abs(c.speed) > CROSS.speed && Math.hypot(c.x - front.x, c.y - front.y) < CROSS.car);
  }

  /** 신호 있는 교차로 안에서 앞차에 막혀 서 있다. */
  private block({ inside, ahead, plan, lamp, dt }: Moment, mark: Mark): void {
    const right = lamp?.side === 'right' || (inside && plan.kindAt(inside.junction.id) === 'right');
    const behind = ahead?.what === 'car' && ahead.gap < 7 && Math.abs(ahead.speed) < 0.5;
    if (!inside?.junction.signal || !inside.from || right || !behind || this.blocked) {
      this.stuck = 0;
      return;
    }
    this.stuck += dt;
    if (this.stuck < BLOCK) return;
    this.blocked = true;
    mark('block', '앞이 막혔는데 교차로에 들어가서 멈췄어요. 빠져나갈 자리가 있을 때 들어가세요.');
  }
}

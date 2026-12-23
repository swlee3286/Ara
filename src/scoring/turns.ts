/**
 * 교차로에서 도는 방법: 방향지시등, 도는 차로, 서행, 우회전할 때 오른쪽 살피기.
 *
 * 교차로를 다 지난 뒤에 어디로 갔는지 보고 판정한다. 교통섬 옆길로 도는 것은 옆길에 들어설 때부터 나올 때까지를 한 번으로 본다.
 */
import type { Side } from '../car/car';
import { along, wrapAngle } from '../map/geom';
import type { Junction, TurnKind } from '../map/types';
import { SIGNAL } from './lanes';
import type { Lamp, Mark, Moment, Rule } from './moment';
import type { Passage } from './track';
import type { Way, Ways } from './ways';

const degrees = Math.PI / 180;
/** 이만큼은 꺾여야 돈 것으로 본다. 길 안내도 같은 각도부터 알려 준다. */
const BEND = 24 * degrees;
/** 천천히 돌고 옆을 살펴야 하는 회전. 양 끝의 이만큼은 빠르기를 보지 않는다. */
const CURVE = { least: 40 * degrees, ends: 15 * degrees };
/** 돌 때의 빠르기(km/h)와 봐주는 시간(초) */
const SLOW = { top: 30, seconds: 0.3 };
/** 우회전하기 이만큼(초) 전부터 오른쪽을 살핀 것을 친다. */
const LOOK = 6;
/** 이보다 긴(m) 옆길은 램프라서 도는 것으로 보지 않는다. */
const RAMP = 130;
/** 길에 들어선 뒤 이만큼(m) 가는 동안은 방향지시등을 새로 켜지 않아도 된다. 출발한 길에서는 왼쪽 방향지시등을 켜고 나온다. */
const FRESH = { turned: 8, started: 20 };

const SAY = { straight: '직진', left: '좌회전', right: '우회전', uturn: '유턴' } as const;
type Real = keyof typeof SAY;

/** 교차로에 들어설 때의 차 */
interface Entry {
  from: Way;
  lane: number;
  heading: number;
  seconds: number;
  run: number;
  lamp: Lamp | null;
  gone: Moment['gone'];
  /** 이 길에서 방향지시등을 켜고 달릴 수 있던 거리(m). 0보다 작으면 켤 틈이 없었다. */
  room: number;
}

/** 도는 동안의 방향과 빠르기 */
interface Sample {
  turned: number;
  speed: number;
  dt: number;
}

/** 두 길 사이에서 어떻게 도는지. 지도에 없는 회전이면 꺾인 각도로 짐작한다. */
export function kindOf(ways: Ways, from: Way, to: Way): { kind: TurnKind; bend: number; known: boolean } {
  const end = from.lanes.length ? along(from.lanes[0].pts, Infinity).heading : from.heading(from.to);
  const begin = to.lanes.length ? along(to.lanes[0].pts, 3).heading : to.heading(to.from + 3);
  const bend = wrapAngle(begin - end);
  const [turn] = ways.between(from, to);
  if (turn) return { kind: turn.kind, bend, known: true };
  const kind = from.road === to.road || Math.abs(bend) > 2.6 ? 'uturn' : Math.abs(bend) < 0.6 ? 'straight' : bend > 0 ? 'left' : 'right';
  return { kind, bend, known: false };
}

export class Turns implements Rule {
  private entry: Entry | null = null;
  /** 바로 앞 교차로에 들어설 때의 차. 갈라지는 곳에서 어느 길로 갔는지 고쳐 보게 되면 다시 쓴다. */
  private came: { entry: Entry; junction: Junction } | null = null;
  /** 교통섬 옆길로 도는 중이면 들어설 때의 차 */
  private slip: Entry | null = null;
  private samples: Sample[] = [];

  watch(now: Moment, mark: Mark): void {
    const { way, passage, v, dt, car, inside } = now;
    if (passage) this.leave(now, passage, mark);
    const base = this.slip ?? (inside ? this.entry : null);
    if (base) this.samples.push({ turned: Math.abs(wrapAngle(car.heading - base.heading)), speed: Math.round(v * 3.6), dt });
    else this.samples = [];
    // 길을 벗어날 때의 모습이 필요하므로 길 위에 있는 동안 줄곧 적어 둔다.
    const { run, seconds, u, lamp, gone, since } = now;
    if (way) this.entry = { from: way, lane: way.laneAt(u), heading: car.heading, seconds, run, lamp, gone, room: since === Infinity ? run - FRESH.started : since - FRESH.turned };
  }

  private leave(now: Moment, { from, to, junction }: Passage, mark: Mark): void {
    const again = this.came?.entry.from === from && this.came.junction === junction;
    const entry = again ? this.came!.entry : this.entry;
    this.came = null;
    if (!from || !entry || entry.from !== from) {
      this.slip = null;
      return;
    }
    if (junction) this.came = { entry, junction };
    const { kind, bend, known } = kindOf(now.ways, from, to);
    const [leaving, joining] = [to.road.link && !from.road.link, from.road.link && !to.road.link];
    const turned = (kind === 'left' || kind === 'right' || kind === 'uturn') && !from.road.link && (Math.abs(bend) >= BEND || leaving);
    if (junction) {
      if (turned && junction.kind !== 'joint') {
        this.signal(entry, kind, now, mark);
        this.lane(now.ways, entry, to, kind, known, mark);
        if (!leaving) this.curve(now, entry, to, mark);
      } else if (known && kind === 'straight' && junction.kind === 'cross') this.lane(now.ways, entry, to, kind, known, mark);
    } else if (from.openings.length) this.signal(entry, 'uturn', now, mark);

    if (joining && this.slip && now.run - this.slip.run < RAMP) this.curve(now, this.slip, to, mark);
    if (leaving) this.slip = entry;
    else if (!to.road.link) this.slip = null;
  }

  /** 방향지시등을 30m 전부터 켰는지 */
  private signal({ lamp, gone, run, room }: Entry, kind: Exclude<Real, 'straight'>, now: Moment, mark: Mark): void {
    const side: Side = kind === 'right' ? 'right' : 'left';
    if (room < 0) return;
    const need = Math.max(0, Math.min(SIGNAL.before, room) - SIGNAL.spare);
    const name = side === 'left' ? '왼쪽 방향지시등(Z)' : '오른쪽 방향지시등(C)';
    if (lamp?.side === side) {
      if (run - lamp.run < need) mark('tardy', `${SAY[kind]}하기 ${Math.max(0, Math.round(run - lamp.run))}m 전에야 ${name}을 켰어요. 30m 전에는 켜야 해요.`);
    } else if (gone?.side === side && run - gone.off.run < 40 && gone.off.run - gone.run >= need) mark('brief', `${SAY[kind]}하기 전에 ${name}을 껐어요.`);
    else if (now.lamp?.side === side) mark('tardy', `${SAY[kind]}을 시작한 뒤에야 ${name}을 켰어요. 30m 전에는 켜야 해요.`);
    else mark('silent', `${name}을 켜지 않고 ${SAY[kind]}했어요.`);
  }

  /** 그쪽으로 갈 수 있는 차로에서 갔는지 */
  private lane(ways: Ways, { from, lane }: Entry, to: Way, kind: Real, known: boolean, mark: Mark): void {
    if (!to.lanes.length) return;
    if (!known) mark('entry', `${SAY[kind]}할 수 없는 곳에서 ${SAY[kind]}했어요.`);
    else if (!ways.between(from, to).some((t) => ways.map.lanes[t.from].index === lane)) mark('entry', `${lane + 1}차로에서는 ${SAY[kind]}할 수 없어요. 노면의 화살표를 보고 미리 차로를 옮기세요.`);
  }

  /** 천천히 돌았는지, 우회전하면서 오른쪽을 살폈는지 */
  private curve(now: Moment, base: Entry, to: Way, mark: Mark): void {
    const bend = wrapAngle(to.heading(to.from + 3) - base.from.heading(base.from.to));
    const far = Math.abs(bend);
    if (far < CURVE.least) return;
    const kind = far > 2.6 ? 'uturn' : bend > 0 ? 'left' : 'right';
    if (kind === 'right' && now.sinceLook('right') > now.seconds - base.seconds + LOOK) mark('corner', '우회전하기 전에 오른쪽(E)을 보지 않았어요.');
    const fast = this.samples.filter(({ turned, speed }) => turned > CURVE.ends && turned < far - CURVE.ends && speed > SLOW.top);
    if (fast.reduce((sum, { dt }) => sum + dt, 0) < SLOW.seconds) return;
    mark('rush', `시속 ${Math.max(...fast.map(({ speed }) => speed))}km로 ${SAY[kind]}했어요. 시속 ${SLOW.top}km 이하로 돌아야 해요.`);
  }
}

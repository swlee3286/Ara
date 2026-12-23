/** 차가 어느 도로를 달리고 있는지 따라간다. 교차로를 지나는 동안에는 어느 길에서 들어왔는지 기억한다. */
import { along, bezier, dist, nearest, wrapAngle } from '../map/geom';
import type { Junction } from '../map/types';
import type { Spot, Way, Ways } from './ways';

/** 따라가는 점과 차가 향한 쪽 */
export interface Point {
  x: number;
  y: number;
  z: number;
  heading: number;
}

/** 다른 길로 옮겨 간 일 */
export interface Passage {
  /** 어디서 왔는지. 모르면 null */
  from: Way | null;
  to: Way;
  /** 지나온 교차로. 도로 가운데에서 차를 돌렸으면 null */
  junction: Junction | null;
}

/** 도로에서 이만큼(m) 벗어나면 다른 도로를 찾는다. */
const AWAY = 3;
/** 갈라지는 곳을 지난 뒤 이만큼(m) 가는 동안은 어느 쪽 길인지 다시 살핀다. */
const FORK = 90;
/**
 * 큰길이 갈라지고 금방 다음 교차로가 나오는 곳에서는, 거기 들어선 것처럼 보이다가 옆길로 빠지기도 한다.
 * 옆길이 시작하고 near(m) 안에서 옆길과 어긋난 정도가 off보다 작으면 옆길로 간 것이다.
 */
const SLIP = { near: 10, off: 0.9 };
/** 옆길로 도는 선과 어긋난 정도가 off보다 작고, 큰길의 차로보다 more 넘게 잘 맞으면 돌고 있는 것이다. */
const CURVE = { off: 1.2, more: 0.3 };
/** 도로와 이만큼(라디안) 넘게 어긋나 있으면 그 길로 들어선 것이 아니다. 이만큼 돌아서면 거꾸로 가는 것이다. */
const ASKEW = 1.3;
const TURNED = 1.75;

export class Track {
  /** 달리고 있는 길. 교차로 안이거나 도로 밖이면 null */
  way: Way | null = null;
  /** 지나고 있는 교차로와 들어온 길 */
  inside: { junction: Junction; from: Way | null } | null = null;
  /** 길의 어디쯤인지 */
  spot: Spot = { q: 0, u: 0 };
  /** 지금 길로 들어온 교차로와 그 앞의 길. 길이 금방 끝나면 다음 교차로 안에서도 기억해 둔다. */
  private origin: { junction: Junction; from: Way | null } | null = null;

  constructor(private readonly ways: Ways) {}

  /** 처음부터 다시 찾는다. */
  place(p: Point): void {
    this.way = this.inside = this.origin = null;
    const { roads } = this.ways;
    const found = roads.at(p.x, p.y, p.z, 0.8) ?? roads.at(p.x, p.y, p.z, AWAY);
    if (!found) return;
    const ahead = this.ways.of(found.road.id, 1);
    const way = Math.abs(wrapAngle(p.heading - ahead.heading(found.s))) <= Math.PI / 2 ? ahead : this.ways.of(found.road.id, -1);
    this.spot = way.at(p.x, p.y, p.z)!;
    if (this.spot.q < way.from) this.inside = { junction: way.before, from: null };
    else if (this.spot.q > way.to) this.inside = { junction: way.after, from: way };
    else this.way = way;
  }

  /** 조금 움직인 뒤의 자리. 다른 길로 옮겨 갔으면 알려 준다. */
  move(p: Point): Passage | null {
    if (this.way) {
      const left = this.leave(p, this.way);
      if (left !== undefined) return left;
    }
    if (this.inside) return this.enter(p, this.inside);
    if (!this.way) this.place(p);
    return null;
  }

  /** 길을 달리고 있을 때. 그대로 달리거나 교차로로 들어가면 undefined */
  private leave(p: Point, way: Way): Passage | null | undefined {
    const spot = way.at(p.x, p.y, p.z);
    if (!spot || spot.u > way.width + AWAY || spot.u < -way.facing - AWAY) {
      this.place(p);
      return null;
    }
    this.spot = spot;
    if (Math.abs(wrapAngle(p.heading - way.heading(spot.q))) > TURNED) {
      const back = this.ways.of(way.road.id, way.dir === 1 ? -1 : 1);
      this.way = back;
      this.origin = null;
      this.spot = back.at(p.x, p.y, p.z)!;
      return { from: way, to: back, junction: null };
    }
    if (spot.q > way.to) {
      this.inside = { junction: way.after, from: way };
      this.way = null;
      if (way.to - way.from > FORK) this.origin = null;
      return undefined;
    }
    const { origin } = this;
    if (!origin || spot.q > way.from + FORK) return null;
    // 갈라지는 곳에서는 두 길이 겹쳐 있어, 멀어진 뒤에야 어느 쪽으로 가는지 알 수 있다.
    const own = this.offness(way, p);
    const other = this.best(p, origin.junction, way);
    if (!other || other.off > own - 0.6) return null;
    [this.way, this.spot] = [other.way, other.way.at(p.x, p.y, p.z)!];
    return { ...origin, to: other.way };
  }

  /** 교차로 안에 있을 때 */
  private enter(p: Point, inside: { junction: Junction; from: Way | null }): Passage | null {
    const { junction, from } = inside;
    const found = this.best(p, junction);
    const { origin } = this;
    const slip = origin && origin.junction !== junction ? this.best(p, origin.junction) : null;
    if (origin && slip?.way.road.link && slip.off < Math.min(SLIP.off, (found?.off ?? Infinity) - 0.6)) {
      const spot = slip.way.at(p.x, p.y, p.z)!;
      if (spot.q < slip.way.from + SLIP.near) {
        [this.way, this.spot, this.inside] = [slip.way, spot, null];
        return { ...origin, to: slip.way };
      }
    }
    if (found) {
      [this.way, this.spot] = [found.way, found.way.at(p.x, p.y, p.z)!];
      this.origin = inside;
      this.inside = null;
      return { from, to: found.way, junction };
    }
    // 이어진 길을 놓친 채 멀리 왔으면 처음부터 다시 찾는다.
    const size = Math.max(6, ...junction.polygon.map((q) => dist(q, junction.p)));
    if (dist([p.x, p.y], junction.p) > size + 25) this.place(p);
    return null;
  }

  /** 막 갈라진 옆길로 돌고 있는지. 옆길은 큰길과 한동안 겹쳐 있어 도는 선에 가까운지로 가린다. */
  slipping(p: Point): boolean {
    const { origin, ways, way } = this;
    if (!origin?.from || way?.road.link) return false;
    const { from } = origin;
    const most = Math.min(CURVE.off, way ? this.offness(way, p) - CURVE.more : Infinity);
    return ways.leaving(origin.junction.id).some(
      (to) =>
        to.road.link &&
        ways.between(from, to).some((turn) => {
          const [a, b] = [ways.map.lanes[turn.from].pts, ways.map.lanes[turn.to].pts];
          const curve = [...bezier(a[a.length - 1], turn.ctrl, b[0], 12), ...b.slice(1)];
          const { s, d } = nearest(curve, [p.x, p.y]);
          return d + Math.abs(wrapAngle(p.heading - along(curve, s).heading)) * 2 < most;
        }),
    );
  }

  /** 교차로에서 나가는 길 가운데 지금 자리와 가장 잘 맞는 것 */
  private best(p: Point, { id }: Junction, except?: Way): { way: Way; off: number } | null {
    let best: { way: Way; off: number } | null = null;
    for (const way of this.ways.leaving(id)) {
      if (way === except) continue;
      const off = this.offness(way, p);
      if (off < (best?.off ?? Infinity)) best = { way, off };
    }
    return best;
  }

  /** 길의 차로와 어긋난 정도. 그 길 위가 아니면 Infinity */
  private offness(way: Way, p: Point): number {
    const spot = way.at(p.x, p.y, p.z, 1.5);
    if (!spot || spot.q <= way.from || spot.q > way.to) return Infinity;
    const turn = Math.abs(wrapAngle(p.heading - way.heading(spot.q)));
    if (turn > ASKEW) return Infinity;
    const side = way.lanes.length ? Math.abs(spot.u - way.middleOf(way.laneAt(spot.u))) : 4;
    return side + turn * 2;
  }
}

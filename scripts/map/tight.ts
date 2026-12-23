/**
 * 교차로에서 만나지 않는데도 서로 겹칠 만큼 붙어 있는 차로와 회전을 찾는다.
 * 합류부와 교차로가 아주 가까이 있는 몇 곳뿐이다. 다른 차끼리 여기서 겹치지 않도록 한쪽 길로는 다니지 않게 한다.
 */
import type { MapData, Pt3 } from '../../src/map/types';
import { Net, type Strip } from '../../src/traffic/strips';

/** 가운데 선끼리 이보다 가까우면 나란히 지날 수 없다(m). */
const CLOSE = 1.9;
/** 같은 교차로에서 이만큼 안쪽이면 그 교차로에서 차례를 지키므로 괜찮다(m). */
const SHARED = 29;
const CELL = 4;

/** 차로나 회전 위의 한 점 */
interface Spot {
  p: Pt3;
  key: number;
  /** 이어진 교차로와 거기까지의 거리 */
  ends: [junction: number, away: number][];
}

export function tightSpots(map: MapData): MapData['tight'] {
  const net = new Net(map, []);
  const cells = new Map<string, Spot[]>();
  const spots: Spot[] = [];
  const add = (key: number, strip: Strip, ends: (s: number) => Spot['ends']) => {
    for (let s = 0; s <= strip.length; s++) {
      const spot: Spot = { p: strip.spot(s, [0, 0, 0]), key, ends: ends(s) };
      spots.push(spot);
      const id = `${Math.floor(spot.p[0] / CELL)},${Math.floor(spot.p[1] / CELL)}`;
      const cell = cells.get(id);
      if (cell) cell.push(spot);
      else cells.set(id, [spot]);
    }
  };
  const turnKey = map.lanes.length;
  for (const lane of map.lanes) {
    if (!net.open[lane.id]) continue;
    const { from, to } = map.roads[lane.road];
    const [a, b] = lane.dir === 1 ? [from, to] : [to, from];
    const { strip } = net.lane(lane.id);
    add(lane.id, strip, (s) => [[a, s], [b, strip.length - s]]);
  }
  for (const turn of net.exits.flat()) if (net.open[turn.from]) add(turnKey + turn.id, net.turn(turn.id).strip, () => [[turn.junction, 0]]);

  const found = { lanes: new Set<number>(), turns: new Set<number>() };
  const shut = (key: number) => (key < turnKey ? found.lanes.has(key) : found.turns.has(key - turnKey));
  for (const a of spots) {
    const [cx, cy] = [Math.floor(a.p[0] / CELL), Math.floor(a.p[1] / CELL)];
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        for (const b of cells.get(`${cx + i},${cy + j}`) ?? []) {
          if (b.key <= a.key || Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1]) > CLOSE || Math.abs(a.p[2] - b.p[2]) > 2.5) continue;
          if (shut(a.key) || shut(b.key)) continue;
          if (a.ends.some(([p, d]) => d < SHARED && b.ends.some(([q, e]) => p === q && e < SHARED))) continue;
          // 번호가 큰 쪽을 막는다. 회전이 차로보다 뒤라서, 차로와 회전이 붙어 있으면 회전을 막는다.
          if (b.key < turnKey) found.lanes.add(b.key);
          else found.turns.add(b.key - turnKey);
        }
      }
    }
  }
  return { lanes: [...found.lanes].sort((a, b) => a - b), turns: [...found.turns].sort((a, b) => a - b) };
}

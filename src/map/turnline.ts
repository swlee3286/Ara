/** 교차로에서 도는 길의 선. 다른 차가 따라 달리는 길, 코스를 그린 선, 옆길로 돌고 있는지 가리는 셈이 모두 같은 선을 쓴다. */
import { along, bezier, nearest } from './geom';
import type { MapData, Pt3, Turn } from './types';

/** 선 하나를 나누는 수 */
const STEPS = 24;
/** 나란히 가는 두 길의 가운데 선 사이. 버스 두 대가 스치지 않을 만큼(m) */
const ABREAST = 3.1;

function curve({ lanes }: MapData, { from, to, ctrl }: Turn): Pt3[] {
  const [a, b] = [lanes[from].pts, lanes[to].pts];
  return bezier(a[a.length - 1], ctrl, b[0], STEPS);
}

/** 바깥 차로에서 옆길로 빠지는 길이 옆 차로에서 곧장 가는 길에 너무 붙으면 가운데를 바깥쪽으로 조금 민다. */
function drawn(map: MapData, turn: Turn): Pt3[] {
  const { lanes, turns } = map;
  const path = curve(map, turn);
  if (turn.kind !== 'right') return path;
  const own = lanes[turn.from];
  const inner = turns.find(({ junction, kind, from, to }) => junction === turn.junction && kind === 'straight' && to !== turn.to && lanes[from].road === own.road && lanes[from].dir === own.dir && lanes[from].index === own.index - 1);
  if (!inner) return path;
  const other = [...curve(map, inner), ...lanes[inner.to].pts.slice(1)];
  const push = path.map(([x, y], i) => {
    const { s, d } = nearest(other, [x, y]);
    const { heading } = along(other, s);
    // 양 끝은 차로에 이어져 있으므로 그대로 둔다.
    const short = Math.max(0, ABREAST - d) * Math.min(1, (3 * i) / STEPS, (3 * (STEPS - i)) / STEPS);
    return [Math.sin(heading) * short, -Math.cos(heading) * short];
  });
  const even = (i: number, axis: number) => [-2, -1, 0, 1, 2].reduce((sum, k) => sum + (push[i + k]?.[axis] ?? 0), 0) / 5;
  return path.map(([x, y, z], i) => [x + even(i, 0), y + even(i, 1), z]);
}

/** 한 번 셈한 선은 적어 두고 다시 쓴다. */
const known = new WeakMap<MapData, Map<number, readonly Pt3[]>>();

/** 이 회전을 따라 도는 선. 앞 차로의 끝에서 다음 차로의 처음까지이다. */
export function turnLine(map: MapData, turn: Turn): readonly Pt3[] {
  let lines = known.get(map);
  if (!lines) known.set(map, (lines = new Map()));
  let line = lines.get(turn.id);
  if (!line) lines.set(turn.id, (line = drawn(map, turn)));
  return line;
}

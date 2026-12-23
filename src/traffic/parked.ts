/** 주차장에 세워 둔 차 */
import { BAYS, BLOCK, besides, spotIn, type Bay } from '../map/lot';
import { random } from '../map/random';
import { Vehicle } from './cars';
import { MAKES, type Make } from './makes';

/** 칸이 차 있는 비율과, 그 가운데 앞으로 들어가 세운 비율 */
const FULL = 0.72;
const NOSE_IN = 0.16;
/** 반듯하지 않게 세운 정도: 옆으로 치우친 거리와 덜 들어간 거리(m), 비뚤어진 각도(라디안) */
const SLOPPY = { side: 0.12, short: 0.14, turn: 0.022 };
/** 연습할 칸의 앞뒤에 나란히 세운 차가 비켜 주는 거리(m) */
const YIELD = 0.3;
/** 바퀴가 고임목에 닿았을 때 고임목 면에서 축까지의 거리를 바퀴 반지름과 턱의 높이로 구한다. */
const reach = (wheel: number): number => Math.sqrt(wheel ** 2 - (wheel - BLOCK.high) ** 2);

const COMMON: readonly Make[] = ['sedan', 'suv', 'suv', 'sedan', 'mini', 'sedan', 'suv', 'van', 'mini', 'truck'];
const PAINTS = ['#eceeee', '#17191c', '#53585e', '#eceeee', '#a9adb1', '#24344f', '#17191c', '#53585e', '#eceeee', '#8d1f24', '#3e6d9c', '#b9ae98'];
const LORRIES = ['#2f5fa8', '#eceeee'];

/** 칸에 차 한 대를 세운다. r은 0~1의 값을 차례로 내준다. target의 옆 칸이면 반듯하게, 조금 비켜 세운다. */
function park(bay: Bay, r: () => number, target: Bay | null): Vehicle {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(r() * list.length)];
  let make = pick(COMMON);
  // 나란히 세우는 칸에는 길고 큰 차를 세우지 않는다.
  if (bay.kind === 'parallel' && (make === 'truck' || make === 'van')) make = 'sedan';
  const { front, back, base, wheel } = MAKES[make];
  const car = new Vehicle(make, pick(make === 'truck' ? LORRIES : PAINTS), 1000 + Math.floor(r() * 9000), 0);
  const neat = target ? 0.4 : 1;
  const side = (r() * 2 - 1) * SLOPPY.side * neat;
  const short = r() * SLOPPY.short;
  // 앞으로 들어가면 꼬리가 칸 밖으로 나오는 긴 차는 뒤로 들어가 세운다.
  const nose = bay.kind === 'reverse' && make !== 'van' && make !== 'truck' && r() < NOSE_IN;
  const touch = -bay.long / 2 + BLOCK.from + reach(wheel);
  const end = Math.max(touch, back - bay.long / 2 + 0.05);
  // 나란히 세우는 칸에서는 연습할 칸에서 먼 쪽으로 붙인다.
  const apart = target ? Math.sign((bay.p[0] - target.p[0]) * Math.cos(bay.heading) + (bay.p[1] - target.p[1]) * Math.sin(bay.heading)) * YIELD : 0;
  const out = bay.kind === 'parallel' ? (back - front) / 2 + apart : nose ? touch + base : Math.min(end + short, Math.max(end, bay.long / 2 - front - 0.05));
  const [x, y] = spotIn(bay, out, side);
  Object.assign(car, { x, y, heading: bay.heading + (nose ? Math.PI : 0) + (r() * 2 - 1) * SLOPPY.turn * neat, parked: true });
  return car;
}

/** 주차장을 채운다. 연습할 칸은 비우고, 그 양옆에는 반드시 차를 세운다. 같은 번호면 늘 같은 모습이다. */
export function fillLot(seed: number, target: Bay | null = null): Vehicle[] {
  const near = target ? new Set(besides(target)) : null;
  return BAYS.flatMap((bay) => {
    const r = random(seed * 977 + bay.id * 31 + 5);
    const beside = near?.has(bay) ?? false;
    const full = r() < (bay.blue ? 0.4 : FULL) || beside;
    return full && bay !== target ? [park(bay, r, beside ? target : null)] : [];
  });
}

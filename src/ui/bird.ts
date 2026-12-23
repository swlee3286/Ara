/** 위에서 본 주차장 그림. 요즘 차의 어라운드 뷰처럼 내 차 둘레를 보여 준다. */
import { BODY, TYRE, WHEELBASE, type Gear, type Pose } from '../car/car';
import { BAYS, BLOCK, blockOf, GARDENS, PAVED, PLAZA, spotIn, TREES, WALK, type Bay } from '../map/lot';
import type { Pt } from '../map/types';
import type { Box } from '../map/walls';
import { follow, placeOf, spotOf, type Leg, type Spot } from '../park/path';

/** 그림에 넣을 것 */
export interface Sight {
  /** 세울 칸 */
  bay: Bay;
  car: Pose & { steer: number; gear: Gear; brake: number; engine: boolean };
  parked: readonly { box: Box; paint: string }[];
  /** 앞으로 가야 하는 길. 보여 주지 않으려면 빈 목록 */
  legs: readonly Leg[];
  /** 뒤에 있는 것까지의 거리(m). 멀거나 재지 않으면 null */
  behind: number | null;
}

/** 보는 자리. p가 그림의 (x, y)에 오고 up 쪽이 위로 간다. scale은 1m를 몇 픽셀로 그리는지 */
export interface Look {
  p: Pt;
  up: number;
  scale: number;
  x: number;
  y: number;
}

const COLORS = {
  ground: '#6b7078',
  tar: '#3b4148',
  lawn: '#4d7a45',
  paving: '#8d8a83',
  line: '#e9ecee',
  blue: '#2563a8',
  block: '#d9a92b',
  tree: 'rgba(62, 110, 52, 0.85)',
  target: 'rgba(255, 201, 40, 0.34)',
  edge: '#ffc928',
  path: '#58c4ff',
  bend: '#ffe08a',
  mine: '#f7f9fb',
  glass: '#2b3946',
  tyre: '#15191d',
};
/** 그림의 가운데에서 이보다 먼 것은 그리지 않는다(m). */
const FAR = 17;
/** 지금 핸들대로 가면 지나갈 자리를 이만큼 앞까지 그린다(m). */
const AHEAD = 3.4;

const ring = (ctx: CanvasRenderingContext2D, pts: readonly Pt[], closed = true): void => {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  if (closed) ctx.closePath();
};

/** 모서리가 둥근 네모의 길. 앞쪽의 폭은 nose만큼 좁다. */
function hull(ctx: CanvasRenderingContext2D, back: number, front: number, side: number, round: number, nose = 0): void {
  ctx.beginPath();
  ctx.moveTo(back + round, -side);
  ctx.arcTo(front, -side + nose, front, 0, round);
  ctx.lineTo(front, side - nose - round);
  ctx.arcTo(front, side - nose, back, side, round);
  ctx.arcTo(back, side, back, 0, round);
  ctx.arcTo(back, -side, front, -side, round);
  ctx.closePath();
}

/** 그 자리와 방향을 기준으로 그린다. x는 앞, y는 왼쪽 */
function from(ctx: CanvasRenderingContext2D, { x, y, heading }: { x: number; y: number; heading: number }, draw: () => void): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(heading);
  draw();
  ctx.restore();
}

/** 유리: 앞유리와 뒷유리. 길이가 다른 차도 같은 비율로 그린다. */
function panes(ctx: CanvasRenderingContext2D, back: number, front: number, side: number): void {
  const long = front - back;
  const at = (t: number) => back + long * t;
  ctx.fillStyle = COLORS.glass;
  for (const [a, b, wide, narrow] of [[0.6, 0.71, 0.76, 0.86], [0.14, 0.23, 0.82, 0.74]]) {
    ring(ctx, [[at(a), -side * wide], [at(b), -side * narrow], [at(b), side * narrow], [at(a), side * wide]]);
    ctx.fill();
  }
}

/** 칸의 선과 고임목 */
function paintBay(ctx: CanvasRenderingContext2D, bay: Bay): void {
  const [f, s] = [bay.long / 2, bay.wide / 2];
  const at = (out: number, left: number) => spotIn(bay, out, left);
  if (bay.blue) {
    ring(ctx, [at(-f, -s), at(f, -s), at(f, s), at(-f, s)]);
    ctx.fillStyle = COLORS.blue;
    ctx.fill();
  }
  ctx.strokeStyle = COLORS.line;
  ctx.lineWidth = 0.12;
  // 드나드는 쪽은 비운다. 나란히 세우는 칸은 연석 쪽이 빈다.
  ring(ctx, bay.kind === 'parallel' ? [at(-f, -s), at(-f, s), at(f, s), at(f, -s)] : [at(f, -s), at(-f, -s), at(-f, s), at(f, s)], false);
  ctx.stroke();
  if (bay.kind === 'parallel') return;
  const { a, b } = blockOf(bay);
  ctx.strokeStyle = COLORS.block;
  ctx.lineWidth = BLOCK.deep;
  ring(ctx, [a, b], false);
  ctx.stroke();
}

/** 토막들을 따라가며 뒷바퀴 축이 지나는 자리 */
function trace(start: Spot, legs: readonly Leg[]): Spot[] {
  const spots = [start];
  let at = start;
  for (const leg of legs) {
    const steps = Math.max(1, Math.ceil(leg.length / 0.3));
    for (let i = 1; i <= steps; i++) spots.push(follow(at, leg, (leg.length * i) / steps));
    at = spots[spots.length - 1];
  }
  return spots;
}

/** 앞바퀴가 이만큼(라디안) 꺾이면 바퀴가 뚜렷이 보인다. */
const TURNED = 0.12;

/** 내 차. 핸들을 돌리면 앞바퀴를 차체 위에 겹쳐 그려 얼마나 꺾였는지 보인다. */
function paintCar(ctx: CanvasRenderingContext2D, { steer, gear, brake, engine }: Sight['car']): void {
  const { front, back, side } = BODY;
  hull(ctx, -back, front, side, 0.42, 0.06);
  ctx.fillStyle = COLORS.mine;
  ctx.fill();
  ctx.strokeStyle = '#10151a';
  ctx.lineWidth = 0.07;
  ctx.stroke();
  panes(ctx, -back, front, side);
  // 전조등과 제동등, 후진등
  const lamp = (x: number, color: string) => {
    ctx.fillStyle = color;
    for (const y of [side - 0.42, -side + 0.14]) ctx.fillRect(x, y, 0.14, 0.28);
  };
  lamp(front - 0.24, engine ? '#ffdf6b' : '#9aa6b1');
  lamp(-back + 0.1, brake > 0.05 ? '#ff2d2d' : gear === 'R' && engine ? '#ffffff' : '#a03434');
  ctx.fillStyle = COLORS.tyre;
  ctx.globalAlpha = Math.min(1, Math.abs(steer) / TURNED);
  for (const y of [TYRE.track, -TYRE.track]) from(ctx, { x: WHEELBASE, y, heading: steer }, () => ctx.fillRect(-0.34, -0.12, 0.68, 0.24));
  ctx.globalAlpha = 1;
}

/** 지금 핸들대로 가면 차의 양옆이 지나갈 자리 */
function bends({ steer, gear, engine }: Sight['car']): Pt[][] {
  const way = !engine ? 0 : gear === 'R' ? -1 : gear === 'D' ? 1 : 0;
  if (!way) return [];
  const bend = Math.tan(steer) / WHEELBASE;
  const end = way > 0 ? BODY.front : -BODY.back;
  return [1, -1].map((hand) =>
    Array.from({ length: 13 }, (_, i): Pt => {
      const d = (way * AHEAD * i) / 12;
      const turn = bend * d;
      const [x, y] = Math.abs(bend) < 1e-4 ? [d, 0] : [Math.sin(turn) / bend, (1 - Math.cos(turn)) / bend];
      return [x + Math.cos(turn) * end - Math.sin(turn) * hand * BODY.side, y + Math.sin(turn) * end + Math.cos(turn) * hand * BODY.side];
    }),
  );
}

/** 지도의 자리를 그림의 픽셀로 옮기는 셈: [a, b, c, d, e, f]이면 x는 a·X + c·Y + e, y는 b·X + d·Y + f */
export function matrixOf({ p, up, scale, x, y }: Look, ratio: number): [number, number, number, number, number, number] {
  const [c, s] = [Math.cos(up) * scale * ratio, Math.sin(up) * scale * ratio];
  return [s, -c, -c, -s, x * ratio - s * p[0] + c * p[1], y * ratio + c * p[0] + s * p[1]];
}

/** 그림을 그린다. 자리는 모두 지도의 좌표로 적고, 돌리고 옮기는 일은 그림판에 맡긴다. */
export function paintSight(ctx: CanvasRenderingContext2D, { bay, car, parked, legs, behind }: Sight, look: Look, ratio: number): void {
  const { p } = look;
  const { width, height } = ctx.canvas;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = COLORS.ground;
  ctx.fillRect(0, 0, width, height);
  ctx.setTransform(...matrixOf(look, ratio));
  const near = (q: Pt, more = 0) => Math.hypot(q[0] - p[0], q[1] - p[1]) < FAR + more;
  for (const [areas, color] of [[PAVED, COLORS.tar], [[PLAZA], COLORS.paving], [GARDENS, COLORS.lawn]] as const) {
    ctx.fillStyle = color;
    for (const pts of areas) {
      ring(ctx, pts);
      ctx.fill();
    }
  }
  ctx.strokeStyle = COLORS.line;
  ctx.lineWidth = 0.45;
  for (const walk of WALK) {
    ring(ctx, walk, false);
    ctx.stroke();
  }
  for (const one of BAYS) if (near(one.p)) paintBay(ctx, one);

  const [f, w] = [bay.long / 2, bay.wide / 2];
  ring(ctx, [spotIn(bay, -f, -w), spotIn(bay, f, -w), spotIn(bay, f, w), spotIn(bay, -f, w)]);
  ctx.fillStyle = COLORS.target;
  ctx.fill();
  ctx.strokeStyle = COLORS.edge;
  ctx.lineWidth = 0.16;
  ctx.stroke();

  for (const { box, paint } of parked) {
    if (!near([box.x, box.y], 3)) continue;
    from(ctx, box, () => {
      hull(ctx, -box.back, box.front, box.side, 0.4, 0.05);
      ctx.fillStyle = paint;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.lineWidth = 0.05;
      ctx.stroke();
      panes(ctx, -box.back, box.front, box.side);
    });
  }
  ctx.fillStyle = COLORS.tree;
  for (const tree of TREES) {
    if (!near(tree, 3)) continue;
    ctx.beginPath();
    ctx.arc(tree[0], tree[1], 1.5, 0, Math.PI * 2);
    ctx.fill();
  }

  if (legs.length) {
    const start = spotOf(bay, car);
    const at = (spot: Spot) => placeOf(bay, spot).p;
    ctx.strokeStyle = COLORS.path;
    ctx.lineCap = 'round';
    ctx.lineWidth = 0.15;
    const [now, rest] = [trace(start, legs.slice(0, 1)), legs.slice(1)];
    const stand = now[now.length - 1];
    ctx.globalAlpha = 0.7;
    ctx.setLineDash([0.05, 0.42]);
    ring(ctx, trace(stand, rest).map(at), false);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.setLineDash([]);
    ring(ctx, now.map(at), false);
    ctx.stroke();
    // 이번 토막이 끝나는 자리에 선 내 차
    const { p: [gx, gy], heading } = placeOf(bay, stand);
    from(ctx, { x: gx, y: gy, heading }, () => {
      hull(ctx, -BODY.back, BODY.front, BODY.side, 0.42, 0.06);
      ctx.fillStyle = 'rgba(88, 196, 255, 0.16)';
      ctx.fill();
      ctx.setLineDash([0.32, 0.2]);
      ctx.lineWidth = 0.09;
      ctx.stroke();
      ctx.setLineDash([]);
    });
    ctx.lineCap = 'butt';
  }

  from(ctx, car, () => {
    ctx.strokeStyle = COLORS.bend;
    ctx.lineWidth = 0.09;
    for (const pts of bends(car)) {
      ring(ctx, pts, false);
      ctx.stroke();
    }
    paintCar(ctx, car);
    if (behind === null) return;
    // 뒤에 있는 것이 가까울수록 붉다.
    ctx.strokeStyle = behind < 0.6 ? '#ff4a3d' : '#ffb02e';
    ctx.lineWidth = 0.13;
    for (const d of [0.25, 0.5, 0.75]) {
      if (d > behind + 0.1) continue;
      ctx.beginPath();
      ctx.arc(-BODY.back + 1.1, 0, 1.1 + d, Math.PI - 0.62, Math.PI + 0.62);
      ctx.stroke();
    }
  });
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

/** 움직이는 것이 앞을 볼 때 보일 자리에 있는지, 거울에 비칠 자리에 있는지. 화면 코드를 쓰지 않는다. */

/** 보는 자리와 차의 방향, 눈이 보는 방향, 보이는 넓이의 절반(라디안), 후방 카메라를 켰는지 */
export interface View {
  x: number;
  y: number;
  heading: number;
  gaze: number;
  half: number;
  camera: boolean;
}

/** 보는 쪽마다 거기서 보일 것만 따로 담아 그린다. */
export const SIDES = ['front', 'back'] as const;
export type Side = (typeof SIDES)[number];

/** 거울 셋에 비치는 넓이의 절반과, 후방 카메라까지 켰을 때의 절반. 사이드미러는 바깥쪽을 조금 더 비춘다. */
const MIRRORED = 0.62;
const FILMED = 1.02;

/** 크기가 size(m)인 것이 (dx, dy)만큼 떨어져 있을 때 way 쪽으로 half만큼 벌린 넓이에 걸리는지 */
function within(dx: number, dy: number, way: number, half: number, size: number): boolean {
  const [c, s] = [Math.cos(way), Math.sin(way)];
  const ahead = dx * c + dy * s;
  return ahead > -size && Math.abs(dy * c - dx * s) * Math.cos(half) - ahead * Math.sin(half) < size;
}

export function seenFrom(side: Side, { x, y, heading, gaze, half, camera }: View, at: { x: number; y: number }, size: number): boolean {
  return side === 'front' ? within(at.x - x, at.y - y, gaze, half, size) : within(at.x - x, at.y - y, heading + Math.PI, camera ? FILMED : MIRRORED, size);
}

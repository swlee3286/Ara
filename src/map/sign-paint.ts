/** 표지판 그림. 가로 4칸, 세로 4칸으로 나눈 무늬 한 장에 모아 그린다. 칸의 자리는 roadsigns.ts의 SIGNS와 같다. */
import type { Brush } from './brush';
import { LIMITS, SIGNS } from './roadsigns';

const RED = '#d0202a';
const BLUE = '#1450a3';
const INK = '#16181b';
const WHITE = '#fafaf8';

/** 칸 전체를 칠해 두면 멀리서 줄여 볼 때 옆 칸의 색이 번지지 않는다. */
function backing(b: Brush, [x, y, w, h]: readonly number[], color: string): void {
  b.rect(x - 0.04, y - 0.04, w + 0.08, h + 0.08, color);
}

function disc(b: Brush, x: number, y: number, radius: number, color: string): void {
  b.ctx.fillStyle = color;
  b.ctx.beginPath();
  b.ctx.arc(x, y, radius, 0, Math.PI * 2);
  b.ctx.fill();
}

function shape(b: Brush, points: readonly (readonly [number, number])[], color: string): void {
  b.ctx.fillStyle = color;
  b.ctx.beginPath();
  for (const [x, y] of points) b.ctx.lineTo(x, y);
  b.ctx.closePath();
  b.ctx.fill();
}

/** 걷는 사람. (x, y)는 발밑 가운데, k는 키 */
export function walker(ctx: CanvasRenderingContext2D, x: number, y: number, k: number, color: string, walking = true): void {
  const at = (u: number, v: number): [number, number] => [x + u * k, y + v * k];
  ctx.strokeStyle = ctx.fillStyle = color;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.arc(...at(0.02, 0.9), 0.095 * k, 0, Math.PI * 2);
  ctx.fill();
  const limb = (width: number, ...points: [number, number][]) => {
    ctx.lineWidth = width * k;
    ctx.beginPath();
    for (const [u, v] of points) ctx.lineTo(...at(u, v));
    ctx.stroke();
  };
  limb(0.17, [0, 0.68], [0, 0.48]);
  if (walking) {
    limb(0.095, [0, 0.46], [0.13, 0.27], [0.2, 0.04]);
    limb(0.095, [0, 0.46], [-0.06, 0.25], [-0.21, 0.05]);
    limb(0.075, [0.02, 0.72], [0.17, 0.6], [0.25, 0.48]);
    limb(0.075, [-0.02, 0.72], [-0.14, 0.58], [-0.2, 0.44]);
  } else {
    for (const s of [-1, 1]) {
      limb(0.1, [s * 0.045, 0.46], [s * 0.05, 0.04]);
      limb(0.07, [s * 0.09, 0.73], [s * 0.14, 0.44]);
    }
  }
}

export function paintSigns(b: Brush): void {
  const { ctx } = b;
  b.fill('#9aa0a4');
  for (const limit of LIMITS) {
    const { cell } = SIGNS[`speed${limit}`];
    const [x, y] = [cell[0] + 0.46, cell[1] + 0.46];
    backing(b, cell, RED);
    disc(b, x, y, 0.362, WHITE);
    b.text(String(limit), x, y - 0.015, 0.52, INK, 0.62);
  }

  const stop = SIGNS.stop.cell;
  const [sx, sy] = [stop[0] + 0.46, stop[1] + 0.46];
  backing(b, stop, RED);
  ctx.strokeStyle = WHITE;
  ctx.lineWidth = 0.026;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) * Math.PI) / 4;
    ctx.lineTo(sx + Math.cos(a) * 0.455, sy + Math.sin(a) * 0.455);
  }
  ctx.closePath();
  ctx.stroke();
  b.text('정지', sx, sy + 0.07, 0.36, WHITE, 0.72);
  b.text('STOP', sx, sy - 0.22, 0.17, WHITE, 0.6);

  const turn = SIGNS.uturn.cell;
  const [ux, uy] = [turn[0] + 0.46, turn[1] + 0.46];
  backing(b, turn, BLUE);
  ctx.strokeStyle = WHITE;
  ctx.lineWidth = 0.1;
  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.moveTo(ux + 0.15, uy - 0.27);
  ctx.lineTo(ux + 0.15, uy + 0.08);
  ctx.arc(ux, uy + 0.08, 0.15, 0, Math.PI);
  ctx.lineTo(ux - 0.15, uy - 0.05);
  ctx.stroke();
  shape(b, [[ux - 0.3, uy - 0.04], [ux, uy - 0.04], [ux - 0.15, uy - 0.27]], WHITE);

  const no = SIGNS.noEntry.cell;
  const [nx, ny] = [no[0] + 0.46, no[1] + 0.46];
  backing(b, no, RED);
  b.rect(nx - 0.32, ny - 0.1, 0.64, 0.15, WHITE);
  b.text('진입금지', nx, ny + 0.18, 0.13, WHITE, 0.6);

  const cross = SIGNS.crosswalk.cell;
  const [cx, cy] = [cross[0] + 0.46, cross[1]];
  backing(b, cross, BLUE);
  shape(b, [[cx - 0.36, cy + 0.1], [cx + 0.36, cy + 0.1], [cx + 0.02, cy + 0.72], [cx - 0.02, cy + 0.72]], WHITE);
  for (let i = -2; i <= 2; i++) b.rect(cx + i * 0.13 - 0.035, cy + 0.12, 0.07, 0.075, INK);
  walker(ctx, cx, cy + 0.19, 0.4, INK);

  const note = SIGNS.uturnNote.cell;
  backing(b, note, INK);
  b.rect(note[0] + 0.025, note[1] + 0.025, note[2] - 0.05, note[3] - 0.05, WHITE);
  b.text('좌회전 시', note[0] + 0.46, note[1] + 0.155, 0.19, INK, 0.8);

  const over = SIGNS.schoolEnd.cell;
  backing(b, over, INK);
  b.rect(over[0] + 0.02, over[1] + 0.02, over[2] - 0.04, over[3] - 0.04, WHITE);
  b.text('어린이보호구역', over[0] + 0.46, over[1] + 0.31, 0.12, INK, 0.84);
  b.text('해제', over[0] + 0.46, over[1] + 0.13, 0.18, RED, 0.8);

  const school = SIGNS.school.cell;
  const [x, y, w] = school;
  backing(b, school, '#f7c51d');
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.018;
  ctx.strokeRect(x + 0.02, y + 0.02, w - 0.04, school[3] - 0.04);
  // 어른과 아이가 손잡고 걷는 그림
  shape(b, [[x + 0.24, y + 0.95], [x + w - 0.24, y + 0.95], [x + w - 0.24, y + 1.2], [x + w / 2, y + 1.35], [x + 0.24, y + 1.2]], BLUE);
  walker(ctx, x + w / 2 + 0.07, y + 0.98, 0.27, WHITE);
  walker(ctx, x + w / 2 - 0.1, y + 0.98, 0.19, WHITE);
  b.text('어린이', x + w / 2, y + 0.84, 0.17, INK, 0.8);
  b.text('보호구역', x + w / 2, y + 0.66, 0.17, INK, 0.8);
  disc(b, x + w / 2, y + 0.3, 0.25, RED);
  disc(b, x + w / 2, y + 0.3, 0.195, WHITE);
  b.text('30', x + w / 2, y + 0.293, 0.27, INK, 0.34);
}

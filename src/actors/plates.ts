/** 번호판과 행선판의 그림. 지어낸 번호를 한 장에 늘어놓고 차마다 하나씩 골라 붙인다. */
import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace, type Texture } from 'three';
import { random } from '../map/random';

/** 가로와 세로로 늘어놓은 장수. 아래에서부터 자가용의 흰 번호판, 택시와 버스의 노란 번호판, 마지막 줄은 버스 행선판과 택시등이다. */
export const PLATE_GRID = [4, 17] as const;
export const PLATES = (PLATE_GRID[0] * (PLATE_GRID[1] - 1)) / 2;
/** 행선판과 택시등이 있는 칸 */
export const SIGN_CELL = { bus: PLATES * 2, taxi: PLATES * 2 + 1 } as const;
const SIZE = [256, 54] as const;

const OWN = [...'가나다라마거너더러머버서어저고노도로모보소오조구누두루무부수우주'];
const HIRED = [...'바사아자'];

/** 뒷자리가 0으로 시작하는 번호는 실제로는 쓰지 않으므로, 누구의 번호와도 같지 않다. */
export function plateSheet(sharp: number): Texture {
  const next = random(515);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)];
  const digits = (n: number) => Array.from({ length: n }, () => Math.floor(next() * 10)).join('');
  const [w, h] = SIZE;
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [w * PLATE_GRID[0], h * PLATE_GRID[1]];
  const ctx = canvas.getContext('2d')!;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 40px "Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", "NanumGothic", sans-serif';
  const write = (cell: number, back: string, ink: string, text: string): [number, number] => {
    const [x, y] = [(cell % PLATE_GRID[0]) * w, (PLATE_GRID[1] - 1 - Math.floor(cell / PLATE_GRID[0])) * h];
    ctx.fillStyle = back;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = ink;
    ctx.fillText(text, x + w / 2, y + h / 2 + 2, w - 24);
    return [x, y];
  };
  for (let i = 0; i < PLATES * 2; i++) {
    const hired = i >= PLATES;
    const text = hired ? `${1 + Math.floor(next() * 8)}${digits(1)}${pick(HIRED)} 0${digits(3)}` : `${1 + Math.floor(next() * 6)}${digits(2)}${pick(OWN)} 0${digits(3)}`;
    const [x, y] = write(i, hired ? '#e9b52b' : '#f2f3f1', '#17191b', text);
    ctx.strokeStyle = '#26282b';
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 4, y + 4, w - 8, h - 8);
  }
  write(SIGN_CELL.bus, '#0c0d0e', '#ffa31a', '시내버스');
  write(SIGN_CELL.taxi, '#f6f1dc', '#23262a', 'TAXI');
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = sharp;
  return texture;
}

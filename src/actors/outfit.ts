/** 사람마다의 옷차림. 사람에게 적힌 번호(look)로 정해서 같은 사람은 늘 같은 옷을 입는다. */
import { pack, rgb } from '../map/mesh';
import { random } from '../map/random';
import type { Person } from '../traffic/people';
import { WEAR } from './person-shape';

export interface Outfit {
  /** 있는 것마다 1, 2, 4, …를 더한 값 */
  wears: number;
  /** 소매가 짧으면 1, 다리를 드러냈으면 2를 더하고, 윗옷 모양의 번호(COATS)에 4를 곱해 더한 값 */
  cut: number;
  phone: boolean;
  /** 몸에 견준 머리의 크기와 어깨의 폭 */
  head: number;
  broad: number;
  /** 칠의 차례(살, 머리카락, 윗옷, 아래옷, 신발, 가방)마다의 색. 숫자 하나에 담는다. */
  colors: [skin: number, hair: number, top: number, bottom: number, shoes: number, bag: number];
}

/** 윗옷의 모양: 무늬 없는 것, 앞이 트인 겉옷, 가로줄 무늬, 가슴에 그림이 있는 것, 단추가 있는 셔츠 */
export const COATS = { plain: 0, open: 1, striped: 2, print: 3, buttoned: 4 } as const;

const SKINS = ['#eec3a4', '#e8b896', '#e0ae8b', '#f2cdb2'];
const HAIRS = ['#1d1917', '#241d1a', '#2b211c', '#3d2a20', '#5a3d2a'];
const GREYS = ['#8d8b88', '#b9b7b3', '#5d5a57', '#d3d1cc'];
const TOPS = ['#f1f0ec', '#f1f0ec', '#24324d', '#1f2124', '#1f2124', '#8f959b', '#a9bfd2', '#d9c9a8', '#dcb7b5', '#6a7355', '#98383c', '#c9a24e', '#b3a9c2', '#557077', '#5f413a', '#cfd3cd'];
const BOTTOMS = ['#34486a', '#26344f', '#22252b', '#22252b', '#b9a67f', '#6f7479', '#5d7ea6', '#4a4238'];
const SKIRTS = ['#22252b', '#27314b', '#b7a27c', '#7c3a40', '#6f7479', '#dcd6ca', '#c39c9e'];
const SHOES = ['#f0efec', '#f0efec', '#1e1f22', '#5a4334', '#8b9096'];
const BAGS = ['#22252a', '#6b4b34', '#8f959b', '#3c4a63', '#b99a6b', '#7a2e35'];
const SCHOOL = ['#d83a3a', '#2c7bd0', '#f0a62c', '#7a5bd2', '#2f9e68', '#e87aa4'];

/** 색 하나를 숫자 하나로. 셰이더에서 다시 셋으로 나눈다. */
export function packed(hex: string): number {
  const [r, g, b] = pack(rgb(hex)).map((v) => Math.min(255, Math.floor(v)));
  return r * 65536 + g * 256 + b;
}

export function outfitOf({ look, age }: Pick<Person, 'look' | 'age'>): Outfit {
  const next = random(look + 11);
  const pick = (list: readonly string[]): number => packed(list[Math.floor(next() * list.length)]);
  const chance = (p: number): boolean => next() < p;
  const [child, old] = [age === 'child', age === 'old'];
  const woman = chance(0.5);
  const wears = new Set<keyof typeof WEAR>(['always']);
  const hat = chance(old ? 0.35 : child ? 0.3 : 0.1);
  wears.add(woman ? (chance(old ? 0.15 : 0.6) ? 'longHair' : chance(0.6) ? 'bun' : 'shortHair') : 'shortHair');
  if (hat && !wears.has('bun')) wears.add('cap');
  const skirt = woman && chance(old ? 0.15 : 0.32);
  if (skirt) wears.add('skirt');
  if (child ? chance(0.8) : chance(0.2)) wears.add('backpack');
  else if (chance(woman ? 0.4 : 0.12)) wears.add('shoulderBag');
  else if (chance(0.14)) wears.add('handBag');
  const phone = !old && chance(child ? 0.08 : 0.2);
  if (phone) wears.add('phone');
  const shorts = !skirt && chance(child ? 0.45 : old ? 0.03 : 0.12);
  const coat = COATS[chance(0.28) ? 'open' : chance(0.16) ? 'striped' : chance(0.22) ? 'print' : chance(0.2) ? 'buttoned' : 'plain'];
  const short = coat === COATS.open ? chance(0.1) : chance(old ? 0.25 : 0.55);
  return {
    wears: [...wears].reduce((sum, name) => sum + 2 ** WEAR[name], 0),
    cut: (short ? 1 : 0) + (shorts || skirt ? 2 : 0) + coat * 4,
    phone,
    head: child ? 1.22 : 1,
    broad: child ? 0.94 : woman ? 0.86 + next() * 0.06 : 0.98 + next() * 0.12,
    colors: [pick(SKINS), pick(old ? GREYS : HAIRS), pick(TOPS), pick(skirt ? SKIRTS : BOTTOMS), pick(SHOES), pick(child ? SCHOOL : BAGS)],
  };
}

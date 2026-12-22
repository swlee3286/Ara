/** 상가의 가게들. 길을 보는 벽을 4m쯤 되는 칸으로 나눠 가게를 넣고, 칸마다 유리창과 간판을 단다. */
import type { Cells } from './cells';
import { dist, nearest } from './geom';
import { ROOMS, type Layer } from './layers';
import { rgb, shade, type MeshBuilder, type Rgb } from './mesh';
import { random } from './random';
import { inventHall, inventShop, livesUpstairs, namedShop, type Shop } from './trades';
import type { Building, Place, Pt, Pt3 } from './types';
import { roughWidth, type Writing } from './writing';

/** 가게 한 칸의 폭과 한 층의 높이 */
const UNIT = 4;
const FLOOR = 3;
const STEEL = rgb('#8f9396');
const BANDS = ['#e9e6df', '#3a3d42', '#d3cdc1', '#5b5148', '#f4f3ef', '#2c3b4d', '#7c8186'].map(rgb);

export const unitsOf = (length: number): number => Math.max(1, Math.round(length / UNIT));

/** 가게가 늘어선 벽 하나 */
interface Front {
  a: Pt;
  b: Pt;
  /** 바깥쪽 방향 */
  n: Pt;
  length: number;
  units: number;
}

export interface Hall {
  building: Building;
  seed: number;
  middle: Pt;
  /** 가게가 있는 층수 */
  levels: number;
  wall: Rgb;
  /** 유리로 덮인 건물 */
  glass: boolean;
  /** 간판을 가지런히 맞춰 단 새 상가 */
  tidy: boolean;
  fronts: Front[];
  /** 지도에 이름이 있는 가게가 든 칸. 열쇠는 `벽,층,칸` */
  taken: Map<string, Shop>;
}

const key = (front: number, floor: number, unit: number): string => `${front},${floor},${unit}`;

export class Arcade {
  private readonly halls = new Map<Building, Hall>();

  add(building: Building, rest: Omit<Hall, 'building' | 'fronts' | 'taken'>): Hall {
    const hall: Hall = { building, ...rest, fronts: [], taken: new Map() };
    this.halls.set(building, hall);
    return hall;
  }

  /** 지도에 있는 가게를 가장 가까운 빈칸에 넣는다. 자리가 없으면 false */
  host(building: Building, place: Place): boolean {
    const hall = this.halls.get(building);
    if (!hall?.fronts.length) return false;
    const { fronts, levels, taken } = hall;
    const f = fronts.map(({ a, b }, i) => ({ i, d: nearest([a, b], place.p).d })).sort((x, y) => x.d - y.d)[0].i;
    const { a, b, length, units } = fronts[f];
    const wish = Math.min(units - 1, Math.floor((nearest([a, b], place.p).s / length) * units));
    const r = random(Math.round(place.p[0] * 31 + place.p[1] * 17));
    const up = levels > 1 && livesUpstairs(place);
    const start = up ? 1 + Math.floor(r() * Math.min(levels - 1, 4)) : 0;
    for (let k = 0; k < levels; k++) {
      const floor = (start + k) % levels;
      for (let step = 0; step < units * 2; step++) {
        const unit = wish + (step % 2 ? -1 : 1) * Math.ceil(step / 2);
        if (unit < 0 || unit >= units || taken.has(key(f, floor, unit))) continue;
        taken.set(key(f, floor, unit), namedShop(place, r));
        return true;
      }
    }
    return false;
  }

  /** 남은 칸을 가게로 채우고 유리창과 간판을 단다. */
  open(cells: Cells<MeshBuilder>, boards: Cells<MeshBuilder>): Writing[] {
    const out: Writing[] = [];
    for (const hall of this.halls.values()) {
      if (hall.fronts.length) new Dresser(hall, cells.at(...hall.middle), boards.at(...hall.middle), out).dress();
    }
    return out;
  }
}

/** 상가 하나에 가게를 채워 넣는 사람 */
class Dresser {
  private readonly r: () => number;
  /** 새 상가의 띠 간판 색. 글자를 벽에 바로 붙인 상가는 null */
  private readonly band: Rgb;
  private readonly bare: boolean;

  constructor(
    private readonly hall: Hall,
    private readonly walls: MeshBuilder,
    private readonly boards: MeshBuilder,
    private readonly out: Writing[],
  ) {
    this.r = random(hall.seed);
    this.band = this.pick(BANDS);
    this.bare = hall.glass || (hall.tidy && this.r() < 0.5);
  }

  private pick<T>(list: readonly T[]): T {
    return list[Math.floor(this.r() * list.length)];
  }

  dress(): void {
    const { hall, r } = this;
    const { fronts, levels, tidy, taken } = hall;
    fronts.forEach((front, f) => {
      const each = front.length / front.units;
      if (tidy) this.slab(front, 0.02, front.length - 0.02, 2.06, 2.92, 0.22, this.band);
      for (let unit = 0; unit < front.units; unit++) {
        const shop = taken.get(key(f, 0, unit)) ?? inventShop(false, r);
        this.room(front, unit, shop);
        this.sign(front, (unit + 0.5) * each, each, 0, shop);
      }
      const words: Shop[] = [];
      for (let floor = 1; floor < levels; floor++) {
        for (let unit = 0; unit < front.units; ) {
          const known = taken.get(key(f, floor, unit));
          // 위층에는 여러 칸을 터서 쓰는 곳이 많다.
          let span = known ? 1 : Math.min(this.pick([1, 1, 1, 2, 2, 3]), front.units - unit);
          for (let k = 1; k < span; k++) if (taken.has(key(f, floor, unit + k))) span = k;
          const shop = known ?? inventShop(true, r);
          if (known || r() < (floor < 4 ? 0.86 : 0.66)) {
            this.sign(front, (unit + span / 2) * each, each * Math.min(span, 1.6), floor, shop);
            words[floor] ??= shop;
          }
          unit += span;
        }
      }
      if (front.length > 7 && r() < (tidy ? 0.5 : 0.85)) this.flags(front, words);
    });
    this.title();
  }

  /** 벽을 따라 s만큼, 벽에서 d만큼 떨어진 자리 */
  private at({ a, b, n, length }: Front, s: number, d: number, z: number): Pt3 {
    const t = s / length;
    return [a[0] + (b[0] - a[0]) * t + n[0] * d, a[1] + (b[1] - a[1]) * t + n[1] * d, z];
  }

  /** 1층 유리창 */
  private room(front: Front, unit: number, { room }: Shop): void {
    const { length, units } = front;
    const [s0, s1] = [(length * unit) / units, (length * (unit + 1)) / units];
    const i = ROOMS.indexOf(room);
    const layer = (['shopBase1', 'shopBase2', 'shopBase3'] as const)[Math.floor(i / 3)];
    this.walls.quad([this.at(front, s0, 0, 0), this.at(front, s1, 0, 0), this.at(front, s1, 0, FLOOR), this.at(front, s0, 0, FLOOR)], {
      color: shade(this.hall.wall, 0.8),
      top: this.hall.wall,
      layer,
      uv: [(i % 3) / 3, 0, ((i % 3) + 1) / 3, 1],
    });
  }

  /** 벽 앞으로 나온 판 */
  private slab(front: Front, s0: number, s1: number, z0: number, z1: number, out: number, color: Rgb, layer: Layer = 'board'): void {
    const at = (s: number, d: number, z: number) => this.at(front, s, d, z);
    const { boards } = this;
    const [side, under] = [shade(color, 0.7), shade(STEEL, 0.6)];
    boards.quad([at(s0, out, z0), at(s1, out, z0), at(s1, out, z1), at(s0, out, z1)], { color, layer });
    boards.quad([at(s0, out, z1), at(s1, out, z1), at(s1, 0, z1), at(s0, 0, z1)], { color: STEEL });
    boards.quad([at(s0, 0, z0), at(s1, 0, z0), at(s1, out, z0), at(s0, out, z0)], { color: under });
    boards.quad([at(s0, 0, z0), at(s0, out, z0), at(s0, out, z1), at(s0, 0, z1)], { color: side });
    boards.quad([at(s1, out, z0), at(s1, 0, z0), at(s1, 0, z1), at(s1, out, z1)], { color: side });
  }

  private write(front: Front, text: string, s: number, d: number, z: number, size: number, width: number, color: Rgb, { face }: Pick<Shop, 'face'> = {}): void {
    const { a, b } = front;
    this.out.push({ text, p: this.at(front, s, d + 0.03, z), right: Math.atan2(b[1] - a[1], b[0] - a[0]), size, width, color, face });
  }

  /** 가게 이름이 적힌 간판 */
  private sign(front: Front, s: number, wide: number, floor: number, shop: Shop): void {
    const { r, bare, band } = this;
    const { tidy, glass } = this.hall;
    const { name, small, board } = shop;
    const ground = floor === 0;
    // 새 상가 1층은 띠 간판을 함께 쓴다. 위층은 벽에 글자만 붙이거나 같은 색 판을 단다.
    const own = !tidy && !glass;
    const flat = !own && (ground || bare);
    const z0 = floor * FLOOR + (ground ? 2.06 : 0.2);
    const tall = ground ? 0.88 : glass ? 0.5 : 0.8;
    const width = wide - (ground ? 0.12 : 0.6);
    const out = ground ? 0.24 : 0.14;
    const back = own ? board : glass && !ground ? null : ground || !bare ? band : this.hall.wall;
    if (!flat) this.slab(front, s - width / 2, s + width / 2, z0, z0 + tall, out, back ?? board);
    const bright = back ? back[0] * 0.3 + back[1] * 0.6 + back[2] * 0.1 > 0.3 : false;
    const ink = own ? shop.ink : bright ? shop.light : shop.dark;
    const d = flat ? (ground ? 0.22 : 0.02) : out;
    const middle = z0 + tall / 2;
    const room = width - 0.4;
    const kind = small && !glass ? r() : 1;
    if (kind < 0.5) {
      // 이름 아래에 작은 글씨
      this.write(front, name, s, d, middle + tall * 0.12, tall * 0.56, room, ink, shop);
      this.write(front, small, s, d, z0 + tall * 0.17, tall * 0.18, room, ink);
    } else if (kind < 0.66 && own && width > 3) {
      // 왼쪽에 색이 뒤바뀐 네모와 짧은 말
      const box = tall * 1.15;
      this.slab(front, s - width / 2 + 0.06, s - width / 2 + 0.06 + box, z0 + 0.06, z0 + tall - 0.06, out + 0.02, shop.ink, 'plain');
      this.write(front, shop.word, s - width / 2 + 0.06 + box / 2, out + 0.02, middle, tall * 0.4, box - 0.1, board, shop);
      this.write(front, name, s + box / 2, d, middle, tall * 0.6, room - box, ink, shop);
    } else this.write(front, name, s, d, middle, tall * (ground ? 0.64 : 0.6), room, ink, shop);
    // 창문에 크게 붙인 글자
    if (!ground && !glass && r() < 0.12 && shop.word.length < 5) {
      this.write(front, [...shop.word].join('  '), s, 0, floor * FLOOR + 1.95, 0.55, Math.min(3, wide - 0.6), this.pick(WINDOW_INKS), { face: 'heavy' });
    }
  }

  /** 벽 끝에 층층이 튀어나온 간판. 길을 따라 달리면 정면으로 보인다. */
  private flags(front: Front, shops: readonly Shop[]): void {
    const { n, length } = front;
    const heading = Math.atan2(n[1], n[0]);
    const s = this.r() < 0.5 ? 0.4 : length - 0.4;
    shops.slice(0, 7).forEach((shop, floor) => {
      if (!shop) return;
      const p = this.at(front, s, 0.72, floor * FLOOR + 0.62);
      this.boards.box(p, heading, 0.56, 0.1, 0.96, { color: this.hall.tidy ? this.band : shop.board, top: STEEL, bottom: true });
      const bright = this.band[1] > 0.3;
      const ink = this.hall.tidy ? (bright ? shop.light : shop.dark) : shop.ink;
      const size = Math.min(0.46, 1 / roughWidth(shop.word, 1));
      for (const right of [heading, heading + Math.PI]) {
        const [nx, ny] = [Math.sin(right), -Math.cos(right)];
        this.out.push({ text: shop.word, p: [p[0] + nx * 0.13, p[1] + ny * 0.13, p[2] + 0.48], right, size, width: 1, color: ink, face: shop.face });
      }
    });
  }

  /** 옥상 난간에 붙인 건물 이름 */
  private title(): void {
    const { building, fronts } = this.hall;
    const known = building.name.replace(/\s*\(.*\)\s*$/, '');
    if (building.height < 8 || (!known && this.r() < 0.5)) return;
    const name = known || inventHall(this.r);
    const front = fronts.reduce((a, b) => (b.length > a.length ? b : a));
    const size = front.length > 45 && known ? 0.95 : 0.78;
    const width = Math.min(front.length - 1, roughWidth(name, size));
    const s = this.r() < 0.4 ? front.length / 2 : front.length - width / 2 - 0.8;
    this.write(front, name, Math.max(width / 2 + 0.3, s), 0, building.height + 0.5, size, width, rgb('#2a3037'), { face: 'heavy' });
  }
}

const WINDOW_INKS = ['#fbfaf4', '#fbfaf4', '#f4d03c', '#ff8a5c', '#9fd6ff'].map(rgb);

/** 벽 하나의 정보를 만든다. */
export const frontOf = (a: Pt, b: Pt, n: Pt): Front => {
  const length = dist(a, b);
  return { a, b, n, length, units: unitsOf(length) };
};

/** 게임 안의 차와 사람, 길 안내를 채점관이 보는 모양으로 바꾼다. */
import type { Guide } from '../course/guide';
import type { Walls } from '../map/walls';
import type { Crowd } from '../traffic/crowd';
import type { Around, Plan } from './moment';

export const aroundOf = ({ cars, people }: Crowd, walls: Walls): Around => ({
  cars: cars.list,
  people: people.list,
  passing: (zebra, x, y, within) => people.passing(zebra, x, y, within),
  wall: (box) => {
    const wall = walls.hit(box);
    return wall !== null && !wall.end;
  },
});

export const planOf = (guide: Guide): Plan => ({
  get arrived() {
    return guide.arrived;
  },
  get left() {
    return guide.left.distance;
  },
  get back() {
    return guide.back;
  },
  kindAt: (junction) => guide.kindAt(junction),
  passes: (road) => guide.passes(road),
});

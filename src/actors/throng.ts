/** 걷는 사람 그리기. 모두 한 모양을 나눠 쓰고, 멀수록 단순한 모양으로 그린다. */
import { PlaneGeometry, type IUniform } from 'three';
import { LAYER } from '../map/mesh';
import type { Light } from '../map/light';
import { THRONG, type Person } from '../traffic/people';
import { Flock, type Grade } from './flock';
import { poseOf } from './gait';
import { outfitOf, type Outfit } from './outfit';
import { BODILY, MOVED, personSkin } from './person-skin';
import { personShape, TALL } from './person-shape';
import { sunShadeSkin, underShadeSkin } from './shade';
import { seenFrom, SIDES, type Side, type View } from './view';

const ROOM = THRONG.most + 10;
/** 고운 모양과 보통 모양으로 그리는 거리(m). 보통 모양은 아무리 덜어 내도 near까지는 쓴다. */
const REACH = { fine: 30, rough: 55, near: 12 };
/** 땅에 눕힌 그늘을 그리는 거리(m) */
const SHADE = 120;
/** 거울은 작으므로 이만큼 멀리 있는 것처럼 그린다. */
const SMALL = 1.8;
/** 몸과 땅에 진 그늘이 차지하는 크기(m) */
const SIZE = 3;

const DRESS = ['dress', 'extra'] as const;

type Crew = Record<Grade | 'shade' | 'under', Flock>;

export class Throng {
  /** 보는 쪽마다의 사람들 */
  readonly crews: Record<Side, Crew>;
  private readonly outfits = new WeakMap<Person, Outfit>();

  constructor(light: Light, tint: IUniform, mark: number, order: { near: number; sun: number; under: number }) {
    const skin = personSkin(light);
    const shapes = { fine: personShape('fine'), rough: personShape('rough'), far: personShape('far') };
    const laid = sunShadeSkin(light, tint, mark, {
      head: MOVED,
      body: `
        foot = vec3(place.xy, 0.0);
        spot = worn(${LAYER}) ? standing(moved(position, 1.0)) : foot;`,
    });
    const dim = underShadeSkin(
      {
        head: 'attribute vec4 place;\nattribute vec4 build;',
        body: `
          size = vec3(0.15, 0.15, 0.17) * build.x;
          vAt = position.xy * (size.xy + size.z);
          spot = vec3(place.xy + vAt, 0.015);`,
      },
      0.55,
    );
    const plane = new PlaneGeometry(2, 2);
    const body = (grade: Grade) => new Flock(shapes[grade], skin, [...BODILY, ...DRESS], ROOM, order.near);
    const crew = (): Crew => ({
      fine: body('fine'),
      rough: body('rough'),
      far: body('far'),
      shade: new Flock(shapes.far, laid, BODILY, ROOM, order.sun),
      under: new Flock(plane, dim, ['place', 'build'], ROOM, order.under),
    });
    this.crews = { front: crew(), back: crew() };
  }

  flocks(side: Side): Flock[] {
    return Object.values(this.crews[side]);
  }

  /** 지금 자리의 사람을 담는다. time은 흐르는 시계(초), detail은 고운 모양으로 그리는 거리의 배, plain이면 땅에 눕힌 그늘을 그리지 않는다. */
  update(people: readonly Person[], view: View, time: number, detail: number, plain: boolean): void {
    const all = SIDES.flatMap((side) => this.flocks(side));
    for (const flock of all) flock.count = 0;
    for (const person of people) {
      const from = SIDES.filter((side) => seenFrom(side, view, person, SIZE));
      if (!from.length) continue;
      const outfit = this.outfit(person);
      const { hip, knee, ankle, shoulder, elbow, yaw, nod, lean, lift } = poseOf(person, time, outfit.phone);
      const size = person.tall / TALL;
      const place = [person.x, person.y, lift * size, person.heading];
      const limbs = [hip[0], knee[0], hip[1], knee[1], shoulder[0], elbow[0], shoulder[1], elbow[1], ankle[0], ankle[1], yaw, nod];
      const build = [size, outfit.head, lean, outfit.wears];
      const [skin, hair, top, bottom, shoes, bag] = outfit.colors;
      const dress = [skin, hair, top, bottom, shoes, bag, outfit.cut, outfit.broad];
      const away = Math.hypot(person.x - view.x, person.y - view.y);
      for (const side of from) {
        const crew = this.crews[side];
        const d = side === 'back' ? away * SMALL : away;
        const grade = d < REACH.fine * detail ? 'fine' : d < REACH.near + REACH.rough * detail ? 'rough' : 'far';
        crew[grade].put(place, limbs, build, dress);
        if (!plain && d < SHADE) crew.shade.put(place, limbs, build);
        crew.under.put(place, build);
      }
    }
    for (const flock of all) flock.done();
  }

  private outfit(person: Person): Outfit {
    let outfit = this.outfits.get(person);
    if (!outfit) this.outfits.set(person, (outfit = outfitOf(person)));
    return outfit;
  }
}

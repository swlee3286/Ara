/** 걷는 사람 그리기. 모두 한 모양을 나눠 쓰고, 가까운 사람만 고운 모양으로 그린다. */
import { PlaneGeometry, type IUniform, type Mesh } from 'three';
import { LAYER } from '../map/mesh';
import type { Light } from '../map/light';
import type { Person } from '../traffic/people';
import { Flock } from './flock';
import { poseOf } from './gait';
import { outfitOf, type Outfit } from './outfit';
import { BODILY, MOVED, personSkin } from './person-skin';
import { personShape, TALL } from './person-shape';
import { sunShadeSkin, underShadeSkin } from './shade';

const ROOM = 200;
/** 고운 모양으로 그리는 거리와, 땅에 눕힌 그늘을 그리는 거리(m) */
const FINE = 30;
const SHADE = 120;

const DRESS = ['dress', 'extra'] as const;

export class Throng {
  readonly flocks: Flock[];
  private readonly fine: Flock;
  private readonly rough: Flock;
  private readonly shade: Flock;
  private readonly under: Flock;
  private readonly outfits = new WeakMap<Person, Outfit>();

  constructor(light: Light, tint: IUniform, mark: number, order: { near: number; sun: number; under: number }) {
    const skin = personSkin(light);
    const rough = personShape(false);
    this.fine = new Flock(personShape(true), skin, [...BODILY, ...DRESS], ROOM, order.near);
    this.rough = new Flock(rough, skin, [...BODILY, ...DRESS], ROOM, order.near);
    const laid = sunShadeSkin(light, tint, mark, {
      head: MOVED,
      body: `
        foot = vec3(place.xy, 0.0);
        spot = worn(${LAYER}) ? standing(moved(position, 1.0)) : foot;`,
    });
    this.shade = new Flock(rough, laid, BODILY, ROOM, order.sun);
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
    this.under = new Flock(new PlaneGeometry(2, 2), dim, ['place', 'build'], ROOM, order.under);
    this.flocks = [this.fine, this.rough, this.shade, this.under];
  }

  get meshes(): Mesh[] {
    return this.flocks.map((flock) => flock.mesh);
  }

  /** 지금 자리의 사람을 담는다. (x, y)는 보는 사람의 자리, time은 흐르는 시계(초), detail은 고운 모양으로 그리는 거리의 배, plain이면 땅에 눕힌 그늘을 그리지 않는다. */
  update(people: readonly Person[], x: number, y: number, time: number, detail: number, plain: boolean): void {
    for (const flock of this.flocks) flock.count = 0;
    for (const person of people) {
      const outfit = this.outfit(person);
      const { hip, knee, ankle, shoulder, elbow, yaw, nod, lean, lift } = poseOf(person, time, outfit.phone);
      const size = person.tall / TALL;
      const place = [person.x, person.y, lift * size, person.heading] as const;
      const build = [size, outfit.head, lean, outfit.wears] as const;
      const body = [place, [hip[0], knee[0], hip[1], knee[1]], [shoulder[0], elbow[0], shoulder[1], elbow[1]], [ankle[0], ankle[1], yaw, nod], build] as const;
      const [skin, hair, top, bottom, shoes, bag] = outfit.colors;
      const d = Math.hypot(person.x - x, person.y - y);
      (d < FINE * detail ? this.fine : this.rough).put(...body, [skin, hair, top, bottom], [shoes, bag, outfit.cut, outfit.broad]);
      if (!plain && d < SHADE) this.shade.put(...body);
      this.under.put(place, build);
    }
    for (const flock of this.flocks) flock.done();
  }

  private outfit(person: Person): Outfit {
    let outfit = this.outfits.get(person);
    if (!outfit) this.outfits.set(person, (outfit = outfitOf(person)));
    return outfit;
  }
}

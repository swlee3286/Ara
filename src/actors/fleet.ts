/** 다른 차 그리기. 종류마다 한 번에 그리고, 가까운 차만 고운 모양으로 그린다. */
import { PlaneGeometry, Vector4, type IUniform, type Mesh } from 'three';
import type { Light } from '../map/light';
import { rgb, type Rgb } from '../map/mesh';
import type { Vehicle } from '../traffic/cars';
import { MAKES } from '../traffic/makes';
import { carShape, DOORS, shapeOf, type Shape } from './car-shape';
import { carSkin, LAMPS, POSED, SIGNS } from './car-skin';
import { Flock } from './flock';
import { plateSheet, PLATES } from './plates';
import { sunShadeSkin, underShadeSkin } from './shade';

/** 한 번에 그릴 수 있는 가장 많은 수 */
const ROOM = 48;
/** 고운 모양으로 그리는 거리(m) */
const FINE = 46;
/** 방향지시등이 한 번 켜지거나 꺼져 있는 시간(초) */
const BLINK = 0.36;
/** 속도가 이만큼(m/s²) 넘게 줄거나 서 있으면 브레이크등을 켠다. */
const BRAKING = 0.7;

const SHAPES: readonly Shape[] = ['mini', 'sedan', 'suv', 'van', 'truck', 'bus'];
const TRAITS = ['place', 'pose', 'coat'] as const;

/** 몸체 바로 아래의 어두운 자리 */
const UNDER = `
  attribute vec4 place;
  attribute vec4 pose;
  attribute vec4 coat;
  vec2 turned(vec2 v, float a) {
    return vec2(cos(a) * v.x - sin(a) * v.y, sin(a) * v.x + cos(a) * v.y);
  }`;

export class Fleet {
  readonly flocks: Flock[];
  private readonly fine = new Map<Shape, Flock>();
  private readonly rough = new Map<Shape, Flock>();
  private readonly shade = new Map<Shape, Flock>();
  private readonly under: Flock;
  private readonly colors = new Map<string, Rgb>();

  constructor(light: Light, tint: IUniform, mark: number, sharp: number, order: { near: number; sun: number; under: number }) {
    const plates = { value: plateSheet(sharp) };
    for (const shape of SHAPES) {
      const { base, wheel, side } = MAKES[shape];
      const form = { value: new Vector4(base, wheel, wheel + 0.055, side) };
      const skin = carSkin(light, form, { value: new Vector4(...DOORS[shape]) }, plates);
      const rough = carShape(shape, false);
      this.fine.set(shape, new Flock(carShape(shape, true), skin, TRAITS, ROOM, order.near));
      this.rough.set(shape, new Flock(rough, skin, TRAITS, ROOM, order.near));
      const laid = sunShadeSkin(light, tint, mark, {
        head: POSED,
        body: `
          foot = place.xyz;
          up = headed(up);
          spot = headed(position) + foot;
          if (uv.y > 8.5) spot = foot;`,
        uniforms: { form },
      });
      this.shade.set(shape, new Flock(rough, laid, TRAITS, ROOM, order.sun));
    }
    // 차 아래의 자리는 종류를 가리지 않고 한꺼번에 그린다. coat에 앞뒤 끝과 반쪽 폭을 담는다.
    const dim = underShadeSkin(
      {
        head: UNDER,
        body: `
          vec2 middle = vec2((coat.x - coat.y) * 0.5, 0.0);
          size = vec3((coat.x + coat.y) * 0.5 - 0.1, coat.z - 0.08, 0.34);
          vAt = position.xy * (size.xy + size.z);
          vec2 at = middle + vAt;
          spot = vec3(at.x * cos(pose.x), at.y, at.x * sin(pose.x));
          spot = vec3(turned(spot.xy, place.w), spot.z + 0.015) + place.xyz;`,
      },
      0.3,
    );
    this.under = new Flock(new PlaneGeometry(2, 2), dim, TRAITS, ROOM, order.under);
    this.flocks = [...this.fine.values(), ...this.rough.values(), ...this.shade.values(), this.under];
  }

  get meshes(): Mesh[] {
    return this.flocks.map((flock) => flock.mesh);
  }

  /** 지금 자리의 차를 담는다. (x, y)는 보는 사람의 자리, time은 깜빡이의 시계(초), detail은 고운 모양으로 그리는 거리의 배, plain이면 땅에 눕힌 그늘을 그리지 않는다. */
  update(cars: readonly Vehicle[], x: number, y: number, time: number, detail: number, plain: boolean): void {
    for (const flock of this.flocks) flock.count = 0;
    for (const car of cars) {
      const shape = shapeOf(car.make);
      const { front, back, side, wheel } = car.size;
      const place = [car.x, car.y, car.z, car.heading] as const;
      const pose = [car.pitch, Math.max(-0.02, Math.min(0.02, -car.accel * 0.0045)), car.steer, (car.s / wheel) % (Math.PI * 2)] as const;
      const [r, g, b] = this.color(car.paint);
      const near = Math.hypot(car.x - x, car.y - y) < FINE * detail;
      (near ? this.fine : this.rough).get(shape)!.put(place, pose, [r, g, b, stateOf(car, time)]);
      if (!plain) this.shade.get(shape)!.put(place, pose, [0, 0, 0, 0]);
      this.under.put(place, pose, [front, back, side, 0]);
    }
    for (const flock of this.flocks) flock.done();
  }

  private color(hex: string): Rgb {
    let color = this.colors.get(hex);
    if (!color) this.colors.set(hex, (color = rgb(hex)));
    return color;
  }
}

/** 켜진 등과 번호판의 번호 */
function stateOf({ make, plate, speed, accel, signal, back }: Vehicle, time: number): number {
  const lit = signal && Math.floor(time / BLINK + (plate % 10) / 5) % 2 === 0;
  const hired = make === 'taxi' || make === 'bus';
  const extra = make === 'taxi' || (make === 'truck' && plate % 5 < 2);
  return (
    (accel < -BRAKING || (speed < 0.1 && back <= 0) ? LAMPS.brake : 0) +
    (lit && signal === 'left' ? LAMPS.left : 0) +
    (lit && signal === 'right' ? LAMPS.right : 0) +
    (back > 0 ? LAMPS.reverse : 0) +
    (extra ? LAMPS.extra : 0) +
    ((plate % PLATES) + (hired ? PLATES : 0)) * SIGNS
  );
}

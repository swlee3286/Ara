/** 다른 차 그리기. 종류마다 한 번에 그리고, 멀수록 단순한 모양으로 그린다. */
import { PlaneGeometry, Vector4, type IUniform } from 'three';
import type { Light } from '../map/light';
import { rgb, type Rgb } from '../map/mesh';
import type { Vehicle } from '../traffic/cars';
import { MAKES } from '../traffic/makes';
import { carShape, DOORS, shapeOf, type Shape } from './car-shape';
import { carSkin, LAMPS, POSED, SIGNS } from './car-skin';
import { Flock, type Grade } from './flock';
import { plateSheet, PLATES } from './plates';
import { sunShadeSkin, underShadeSkin } from './shade';
import { seenFrom, SIDES, type Side, type View } from './view';

/** 한 번에 그릴 수 있는 가장 많은 수 */
const ROOM = 96;
/** 고운 모양과 보통 모양으로 그리는 거리(m). 보통 모양은 아무리 덜어 내도 near까지는 쓴다. */
const REACH = { fine: 46, rough: 80, near: 20 };
/** 거울은 작으므로 이만큼 멀리 있는 것처럼 그린다. */
const SMALL = 1.8;
/** 가장 긴 차와 땅에 진 그늘이 차지하는 크기(m) */
const SIZE = 10;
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

type Crew = { shapes: Record<Shape, Record<Grade | 'shade', Flock>>; under: Flock };

export class Fleet {
  /** 보는 쪽마다의 차들 */
  private readonly crews: Record<Side, Crew>;
  private readonly colors = new Map<string, Rgb>();

  constructor(light: Light, tint: IUniform, mark: number, sharp: number, order: { near: number; sun: number; under: number }) {
    const plates = { value: plateSheet(sharp) };
    const kits = SHAPES.map((shape) => {
      const { base, wheel, side } = MAKES[shape];
      const form = { value: new Vector4(base, wheel, wheel + 0.055, side) };
      const skin = carSkin(light, form, { value: new Vector4(...DOORS[shape]) }, plates);
      const forms = { fine: carShape(shape, 'fine'), rough: carShape(shape, 'rough'), far: carShape(shape, 'far') };
      const laid = sunShadeSkin(light, tint, mark, {
        head: POSED,
        body: `
          foot = place.xyz;
          up = headed(up);
          spot = headed(position) + foot;
          if (uv.y > 8.5) spot = foot;`,
        uniforms: { form },
      });
      const body = (grade: Grade) => new Flock(forms[grade], skin, TRAITS, ROOM, order.near);
      return [shape, () => ({ fine: body('fine'), rough: body('rough'), far: body('far'), shade: new Flock(forms.far, laid, TRAITS, ROOM, order.sun) })] as const;
    });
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
    const plane = new PlaneGeometry(2, 2);
    const crew = (): Crew => ({ shapes: Object.fromEntries(kits.map(([shape, make]) => [shape, make()])) as Crew['shapes'], under: new Flock(plane, dim, TRAITS, ROOM, order.under) });
    this.crews = { front: crew(), back: crew() };
  }

  flocks(side: Side): Flock[] {
    const { shapes, under } = this.crews[side];
    return [...Object.values(shapes).flatMap((kit) => Object.values(kit)), under];
  }

  /** 지금 자리의 차를 담는다. time은 깜빡이의 시계(초), detail은 고운 모양으로 그리는 거리의 배, plain이면 땅에 눕힌 그늘을 그리지 않는다. */
  update(cars: readonly Vehicle[], view: View, time: number, detail: number, plain: boolean): void {
    const all = SIDES.flatMap((side) => this.flocks(side));
    for (const flock of all) flock.count = 0;
    for (const car of cars) {
      const { front, back, side: half, wheel } = car.size;
      const place = [car.x, car.y, car.z, car.heading];
      const pose = [car.pitch, Math.max(-0.02, Math.min(0.02, -car.accel * 0.0045)), car.steer, (car.s / wheel) % (Math.PI * 2)];
      const coat = [...this.color(car.paint), stateOf(car, time)];
      const away = Math.hypot(car.x - view.x, car.y - view.y);
      for (const side of SIDES) {
        if (!seenFrom(side, view, car, SIZE)) continue;
        const { shapes, under } = this.crews[side];
        const kit = shapes[shapeOf(car.make)];
        const d = side === 'back' ? away * SMALL : away;
        const grade = d < REACH.fine * detail ? 'fine' : d < REACH.near + REACH.rough * detail ? 'rough' : 'far';
        kit[grade].put(place, pose, coat);
        if (!plain) kit.shade.put(place, pose);
        under.put(place, pose, [front, back, half]);
      }
    }
    for (const flock of all) flock.done();
  }

  private color(hex: string): Rgb {
    let color = this.colors.get(hex);
    if (!color) this.colors.set(hex, (color = rgb(hex)));
    return color;
  }
}

/** 켜진 등과 번호판의 번호 */
function stateOf({ make, plate, speed, accel, signal, back, parked }: Vehicle, time: number): number {
  const lit = signal && Math.floor(time / BLINK + (plate % 10) / 5) % 2 === 0;
  const hired = make === 'taxi' || make === 'bus';
  const extra = make === 'taxi' || (make === 'truck' && plate % 5 < 2);
  return (
    (accel < -BRAKING || (speed < 0.1 && back <= 0 && !parked) ? LAMPS.brake : 0) +
    (lit && signal === 'left' ? LAMPS.left : 0) +
    (lit && signal === 'right' ? LAMPS.right : 0) +
    (back > 0 ? LAMPS.reverse : 0) +
    (extra ? LAMPS.extra : 0) +
    ((plate % PLATES) + (hired ? PLATES : 0)) * SIGNS
  );
}

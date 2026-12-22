/** 운전 화면. 차를 움직이고 눈과 거울의 카메라를 차에 맞춰 풍경을 그린다. */
import { PerspectiveCamera, Quaternion, Vector3, WebGLRenderer } from 'three';
import { Car, WHEELBASE, type Pose } from '../car/car';
import { Keys, type Press } from '../car/keys';
import { Surface } from '../car/surface';
import { Letters } from '../map/letters';
import { HORIZON } from '../map/sky';
import { bakeLight } from '../map/fine/light';
import { paintFine } from '../map/fine/paint';
import { paintTextures } from '../map/textures';
import { World, type Shapes } from '../map/world';
import { Cockpit, EYE, GAZE } from './cockpit';
import { Hud } from './hud';
import { aim, Mirrors } from './mirrors';
import { Quality } from './quality';

const degrees = Math.PI / 180;
/** Q, E로 고개를 돌리는 각도 */
const TURN = 72 * degrees;
/** 좌우로 보이는 넓이 */
const WIDE = 90 * degrees;
/** 방향지시등이 한 번 켜지거나 꺼져 있는 시간(초) */
const BLINK = 0.36;

const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);

export class Drive {
  readonly car: Car;
  private readonly renderer: WebGLRenderer;
  private readonly world: World;
  private readonly mirrors = new Mirrors();
  private readonly cockpit: Cockpit;
  private readonly hud = new Hud();
  private readonly keys: Keys;
  private readonly quality = new Quality();
  private readonly outer = new PerspectiveCamera(60, 1, 0.4, 12000);
  private readonly inner = new PerspectiveCamera(60, 1, 0.04, 9);
  private last = 0;
  private running = false;
  private stale = true;
  /** 고개를 돌린 각도와 차체가 쏠린 각도 */
  private look = 0;
  private dive = 0;
  private roll = 0;
  private blink = 0;
  private stuck = 0;
  private road = '';
  private roadAge = 1;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly shapes: Shapes,
    /** Esc를 눌렀을 때 */
    onPause: () => void,
    /** 고운 화면. 그리는 일이 두 배쯤 많다. */
    fine = false,
  ) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, stencil: true, powerPreference: 'high-performance' });
    this.renderer.autoClear = false;
    this.renderer.setClearColor(HORIZON);
    const sharp = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    const letters = new Letters(shapes.writings.map((w) => w.text), sharp);
    this.renderer.shadowMap.enabled = fine;
    if (fine) {
      const textures = paintFine(sharp);
      this.world = new World(shapes, textures.color, letters, { textures, light: bakeLight(this.renderer), sharp });
    } else this.world = new World(shapes, paintTextures(sharp), letters);
    this.cockpit = new Cockpit(this.mirrors.textures);
    this.car = new Car(new Surface(shapes.roads, shapes.terrain, shapes.walls));
    this.keys = new Keys((press) => (press.do === 'pause' ? onPause() : this.press(press)));
    this.resize();
    window.addEventListener('resize', () => this.resize());
    this.world.warm(this.renderer, this.outer);
    requestAnimationFrame(this.frame);
  }

  /** 차를 옮긴다. ready이면 안전벨트와 시동은 그대로 둔다. */
  place(pose: Pose, ready = false): void {
    this.car.place(pose, ready);
    Object.assign(this, { look: 0, dive: 0, roll: 0, roadAge: 1 });
    this.stale = true;
  }

  run(): void {
    this.running = this.keys.active = true;
    this.last = performance.now();
    this.hud.show(true);
  }

  pause(): void {
    this.running = this.keys.active = false;
    this.keys.release();
    this.hud.show(false);
  }

  private press(press: Exclude<Press, { do: 'pause' }>): void {
    const { car, hud } = this;
    switch (press.do) {
      case 'belt':
        car.belt = !car.belt;
        return;
      case 'parking':
        car.parking = !car.parking;
        return;
      case 'signal':
        car.toggleSignal(press.side);
        this.blink = 0;
        return;
      case 'engine':
      case 'shift': {
        const why = press.do === 'engine' ? car.toggleEngine() : car.shift(press.gear);
        if (why) hud.refuse(why);
      }
    }
  }

  private resize(): void {
    const { scale, range } = this.quality.now;
    const [w, h] = [Math.max(1, window.innerWidth), Math.max(1, window.innerHeight)];
    this.renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio || 1) * scale);
    this.renderer.setSize(w, h, false);
    this.world.range = range;
    // 창이 넓을 때는 좌우로 보이는 넓이를, 좁을 때는 위아래로 보이는 넓이를 지킨다.
    const aspect = w / h;
    const tall = 2 * Math.atan(Math.tan(WIDE / 2) / Math.max(1.45, aspect));
    for (const camera of [this.outer, this.inner]) {
      camera.fov = tall / degrees;
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    }
    this.stale = true;
  }

  private readonly frame = (now: number): void => {
    requestAnimationFrame(this.frame);
    const ms = now - this.last;
    this.last = now;
    if (this.running) {
      if (this.quality.measure(ms)) this.resize();
      this.move(Math.min(0.1, Math.max(0, ms / 1000)));
    }
    if (this.running || this.stale) this.draw();
  };

  private move(dt: number): void {
    const { car, hud } = this;
    const { pedals } = this.keys;
    const bump = car.advance(dt, pedals);
    if (bump) {
      hud.bump(bump, car.gear);
      this.dive -= Math.min(0.06, bump.speed * 0.008);
    }
    this.stuck = pedals.gas && car.speed === 0 && !bump ? this.stuck + dt : 0;
    if (this.stuck > 0.6) {
      hud.explain(car);
      this.stuck = -2.5;
    }

    const ease = (rate: number) => 1 - Math.exp(-dt * rate);
    const side = this.keys.look;
    this.look += ((side === 'left' ? TURN : side === 'right' ? -TURN : 0) - this.look) * ease(11);
    this.dive += (car.accel * 0.0032 - this.dive) * ease(7);
    this.roll += (((car.speed ** 2 * Math.tan(car.steer)) / WHEELBASE) * 0.0055 - this.roll) * ease(6);
    this.blink += dt;

    this.roadAge += dt;
    if (this.roadAge > 0.2) {
      this.roadAge = 0;
      this.road = this.roadName();
    }
    hud.update(car, this.road);
  }

  private roadName(): string {
    const { x, y, z, heading } = this.car;
    const [fx, fy] = [x + Math.cos(heading) * 2, y + Math.sin(heading) * 2];
    const junction = Math.abs(z) < 0.5 ? this.shapes.roads.junctionAt(fx, fy) : null;
    if (junction?.named) return junction.name;
    const spot = this.shapes.roads.at(fx, fy, z, 1);
    return spot ? spot.road.name : junction ? this.road : '';
  }

  private draw(): void {
    const { car, renderer, outer, inner } = this;
    const at = new Vector3(car.x, car.y, car.z);
    const body = new Quaternion()
      .setFromAxisAngle(Z, car.heading)
      .multiply(new Quaternion().setFromAxisAngle(Y, -car.pitch - this.dive))
      .multiply(new Quaternion().setFromAxisAngle(X, this.roll));
    const head = aim(GAZE.yaw * (1 - Math.abs(this.look) / TURN) + this.look, GAZE.pitch);
    outer.position.set(EYE.x, EYE.y, EYE.z).applyQuaternion(body).add(at);
    outer.quaternion.copy(body).multiply(head);
    inner.quaternion.copy(head);

    const lit = car.signal && Math.floor(this.blink / BLINK) % 2 === 0 ? car.signal : null;
    this.cockpit.update(car.steer, car.heading, { ...car, speed: car.speed * 3.6, lit });
    this.world.update(outer.position.x, outer.position.y, outer.position.z, car.heading);
    this.mirrors.draw(renderer, this.world, at, body, car.heading, this.stale);
    renderer.clear();
    renderer.render(this.world.scene, outer);
    renderer.clearDepth();
    renderer.render(this.cockpit.scene, inner);
    this.stale = false;
  }

  /** 시험과 문제 찾기에 쓰는 숫자 */
  get stats(): { calls: number; triangles: number } {
    const { calls, triangles } = this.renderer.info.render;
    return { calls, triangles };
  }

  get size(): { width: number; height: number } {
    return { width: this.canvas.width, height: this.canvas.height };
  }
}

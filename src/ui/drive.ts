/** 운전 화면. 차를 움직이고 눈과 거울의 카메라를 차에 맞춰 풍경을 그린다. 시험 코스에서는 채점관이, 주차 연습에서는 선생님이 함께 탄다. */
import { PerspectiveCamera, Quaternion, Vector3, WebGLRenderer } from 'three';
import { BODY, Car, CREEP, WHEELBASE, type Bump, type Pose, type Side } from '../car/car';
import { Keys, type Press } from '../car/keys';
import { Surface } from '../car/surface';
import type { Course } from '../course/course';
import { Guide, type Goal } from '../course/guide';
import { Router } from '../course/route';
import { GOAL_WORD } from '../map/goalpost';
import { Letters } from '../map/letters';
import { BAYS } from '../map/lot';
import { random } from '../map/random';
import type { RoadIndex } from '../map/roads';
import type { Shapes } from '../map/shapes';
import { HORIZON } from '../map/sky';
import { World } from '../map/world';
import type { Story } from '../park/judge';
import { Lesson, SLOW, startOf, type Astray, type Drill } from '../park/lesson';
import { Pupil } from '../park/robot';
import { aroundOf, planOf } from '../scoring/game';
import { isFail } from '../scoring/items';
import { Judge, type Note, type Sheet } from '../scoring/judge';
import type { Around, Plan, Scene } from '../scoring/moment';
import { Ways } from '../scoring/ways';
import type { Heard } from '../sound/desk';
import type { Driver } from '../traffic/cars';
import { Crowd } from '../traffic/crowd';
import { Board } from './board';
import { CoachCard, type Practice } from './coach';
import { Cockpit } from './cockpit';
import { CabinLight } from './finish';
import { Hud } from './hud';
import { aim, inFront, Mirrors, onTop } from './mirrors';
import type { Mode } from './mode';
import { Quality, type Picture } from './quality';
import { EYE, GAZE } from './shell';
import { Sound } from './sound';
import { Voice } from './voice';

const degrees = Math.PI / 180;
/** Q, E로 고개를 돌리는 각도 */
const TURN = 72 * degrees;
/** 좌우로 보이는 넓이 */
const WIDE = 90 * degrees;
/** 방향지시등이 한 번 켜지거나 꺼져 있는 시간(초) */
const BLINK = 0.36;
/** 1초에 120번, 144번 바뀌는 화면에서는 한 번씩 걸러 그린다. 이보다 빨리 다시 그리지 않는다(1000분의 1초). */
const SOON = 9;

/** 그래픽 장치의 이름. 예: ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002504) Direct3D11 vs_5_0 ps_5_0, D3D11) */
function deviceOf(gl: WebGLRenderingContext | WebGL2RenderingContext): string {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
}

/** 그래픽 장치를 쓰지 않고 셈으로만 그리는 브라우저인지. 그러면 아주 느리다. */
const UNAIDED = /swiftshader|llvmpipe|basic render/i;
/** 이름에서 사람이 알아볼 부분만 남긴다. */
const shortName = (device: string): string => device.replace(/^ANGLE \([^,]*, ?/, '').replace(/ \(0x.*| Direct3D.*|, .*$/, '');

/** 후방 감지기가 알리는 거리(m)들. 이보다 멀면 알리지 않는다. 살피는 폭은 차보다 조금 좁다. */
const NEAR = [0.3, 0.5, 0.8, 1.2];
const SENSED = { side: 0.8, every: 0.08 };

/** 칸에 바르게 들어오지 않은 채 시동을 껐을 때 하는 말 */
const ASTRAY: Record<Astray, string> = {
  away: '아직 칸 밖이에요. 시동을 다시 켜고 노란 칸 안에 세워 주세요.',
  nose: '앞으로 들어왔어요. 시동을 다시 켜고 뒤로 들어와 세워 주세요.',
};

/** 채점하지 않을 때 살핀 쪽 */
const UNSEEN: ReadonlySet<Side> = new Set();

const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);

export class Drive {
  readonly car: Car;
  readonly router: Router;
  readonly guide: Guide;
  readonly voice = new Voice();
  readonly sound = new Sound();
  /** 시험 코스를 달리는 방법과 채점관, 가족 대결이면 달리는 사람의 이름. 자유롭게 달리는 중이면 null */
  exam: { mode: Mode; judge: Judge; racer: string } | null = null;
  /** 하고 있는 주차 연습. 없으면 null */
  practice: Practice | null = null;
  /** 그래픽 장치의 이름 */
  readonly device: string;
  private readonly renderer: WebGLRenderer;
  private readonly board: Board;
  private readonly world: World;
  /** 다른 차와 걷는 사람 */
  readonly crowd: Crowd;
  private readonly around: Around;
  private readonly plan: Plan;
  private readonly roads: RoadIndex;
  private readonly mirrors: Mirrors;
  private readonly cockpit: Cockpit;
  private readonly hud = new Hud();
  private readonly coach = new CoachCard();
  private readonly surface: Surface;
  private readonly ways: Ways;
  private readonly keys: Keys;
  private readonly quality = new Quality(() => this.cost());
  private readonly outer = new PerspectiveCamera(60, 1, 0.4, 12000);
  private readonly inner = new PerspectiveCamera(60, 1, 0.04, 9);
  private last = 0;
  private running = false;
  /** 화면 한 장에 걸리는 시간을 고르게 다듬은 값(1000분의 1초). 아직 달리지 않았으면 0 */
  private pace = 0;
  /** 처음 달릴 때 한 번만 보여 주는 말을 했는지 */
  private greeted = false;
  private stale = true;
  /** 고개를 돌린 각도와 차체가 쏠린 각도 */
  private look = 0;
  private dive = 0;
  private roll = 0;
  private blink = 0;
  private stuck = 0;
  private road = '';
  private roadAge = 1;
  /** 후진할 때 뒤에 있는 것까지의 거리(m)와, 그것을 잰 뒤 지난 시간. 멀거나 후진하지 않으면 null */
  private behind: number | null = null;
  private sensed = 0;
  /** 칸 밖에서 시동을 껐다고 말했는지 */
  private warned = false;
  /** 출발한 뒤 달린 거리(m)와 시간(초) */
  trip = { distance: 0, seconds: 0 };
  /** 신호가 돈 시간(초). 할 때마다 다른 때에서 시작하고, 멈춰 있는 동안에는 신호도 멈춘다. */
  private time = Math.random() * 600;
  /** 다른 차와 사람을 고르는 주사위 */
  private dice = Math.random;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    shapes: Shapes,
    private readonly on: {
      /** Esc를 눌렀을 때 */
      pause: () => void;
      /** 목적지를 고르려고 할 때 */
      goal: () => void;
      /** 목적지나 시험 코스의 도착 지점에 닿았을 때 */
      arrive: () => void;
      /** 시험이 끝났을 때. 다 달리고 차를 세웠거나, 실전에서 실격했다. */
      finish: () => void;
      /** 주차 연습에서 칸에 차를 세우고 시동을 껐을 때 */
      parked: () => void;
      /** 그래픽 장치에 탈이 나서 그림이 끊겼을 때. 자꾸 끊기면 true */
      lost: () => boolean;
    },
  ) {
    const smooth = !this.quality.now.plain;
    const context = canvas.getContext('webgl2', { alpha: false, antialias: smooth, stencil: true, powerPreference: 'high-performance' }) ?? undefined;
    // 세 점의 값이 모두 같을 때만 flat을 쓰므로 어느 점의 값을 쓰든 같다. 첫 점의 값을 쓰게 해야 윈도우에서 삼각형마다 셈을 더 하지 않는다.
    const flat = context?.getExtension('WEBGL_provoking_vertex') as { provokingVertexWEBGL(mode: number): void; FIRST_VERTEX_CONVENTION_WEBGL: number } | null | undefined;
    flat?.provokingVertexWEBGL(flat.FIRST_VERTEX_CONVENTION_WEBGL);
    this.renderer = new WebGLRenderer({ canvas, context });
    this.board = new Board(this.renderer, smooth);
    this.device = deviceOf(this.renderer.getContext());
    this.renderer.autoClear = false;
    this.renderer.setClearColor(HORIZON);
    const sharp = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    const letters = new Letters([...shapes.writings, GOAL_WORD], sharp);
    this.world = new World(this.renderer, shapes, letters, sharp);
    this.roads = shapes.roads;
    const cabin = new CabinLight(this.renderer);
    this.mirrors = new Mirrors(this.world.light, cabin.ride);
    this.cockpit = new Cockpit(cabin, this.world.light, this.mirrors.textures, shapes.roads.map, sharp);
    this.crowd = new Crowd(shapes, () => this.dice());
    this.around = aroundOf(this.crowd, shapes.walls);
    this.ways = new Ways(shapes.roads, shapes.signals);
    this.surface = new Surface(shapes.roads, shapes.terrain, shapes.walls, this.crowd, shapes.stops);
    this.car = new Car(this.surface);
    this.router = new Router(shapes.roads.map);
    this.guide = new Guide(this.router, shapes.roads, (text) => this.tell(text), on.arrive);
    this.plan = planOf(this.guide);
    this.keys = new Keys((press) => (press.do === 'pause' ? on.pause() : press.do === 'goal' ? on.goal() : this.press(press)));
    this.resize();
    window.addEventListener('resize', () => this.resize());
    // 그래픽 장치에 탈이 나거나 절전에서 깨어나면 올려 둔 것이 모두 사라진다. 되살아나더라도 처음부터 다시 열어야 한다.
    canvas.addEventListener('webglcontextlost', () => {
      this.pause();
      if (on.lost()) this.quality.ease();
    });
    this.world.warm(this.outer);
    requestAnimationFrame(this.frame);
  }

  /** 차를 옮긴다. ready이면 달리던 중이라 안전벨트와 시동은 그대로 둔다. */
  place(pose: Pose, ready = false): void {
    const { car, exam } = this;
    car.place(pose, ready);
    if (!ready) this.trip = { distance: 0, seconds: 0 };
    Object.assign(this, { look: 0, dive: 0, roll: 0, roadAge: 1, behind: null });
    this.guide.moved(car);
    this.crowd.reset(this.driver, this.time);
    exam?.judge.place(car, ready);
    this.hud.begin(this.practice || exam?.mode === 'real' ? 'none' : exam && !ready ? 'exam' : 'plain');
    this.stale = true;
  }

  /** 다른 차와 사람이 알아야 하는 내 차 */
  private get driver(): Driver {
    const { box, speed, signal, engine, gear } = this.car;
    return { box, speed, signal, idle: !engine || gear === 'P' };
  }

  /** 지금 불이 들어와 있는 방향지시등 */
  private get lit(): Side | null {
    return Math.floor(this.blink / BLINK) % 2 === 0 ? this.car.signal : null;
  }

  /** 지금 들려야 하는 것 */
  private get heard(): Heard {
    return { car: this.car, lit: this.lit !== null, others: this.crowd.cars.list, speaking: this.voice.speaking, behind: this.behind };
  }

  /** 채점과 주차 연습을 그만두고, 목적지를 정해 안내를 시작한다. null이면 안내도 그만둔다. 갈 수 없는 곳이면 false */
  head(goal: Goal | null): boolean {
    this.exam = null;
    this.dice = Math.random;
    this.teach(null);
    this.hud.score('');
    this.stale = true;
    if (goal) return this.guide.begin(goal, this.car);
    this.guide.stop();
    this.voice.hush();
    return true;
  }

  /**
   * 시험 코스의 출발 지점에 차를 세우고 안내와 채점을 시작한다. 달리다 만 자리(pose)와 남은 토막의 수(left), 하던 채점을 주면 거기서 잇는다.
   * 가족 대결이면 달리는 사람의 이름과, 모두 같은 신호에서 같은 차와 사람 사이로 출발하게 하는 숫자(seed)를 준다.
   */
  tour({ start, goal, route }: Course, mode: Mode, from?: { pose: Pose; left: number; sheet: Sheet }, race?: { racer: string; seed: number }): void {
    this.head(null);
    if (race) {
      this.dice = random(race.seed);
      this.time = race.seed % 600;
    }
    // 달린 길이 있으면 이미 출발한 것이다.
    const moving = from !== undefined && from.sheet.trail.length > 1;
    if (moving) this.car.belt = this.car.engine = true;
    this.exam = { mode, judge: new Judge(this.ways, this.around, (note) => this.mark(note), from?.sheet), racer: race?.racer ?? '' };
    this.place(from?.pose ?? start, moving);
    this.guide.follow(goal, route, this.car, from ? Math.max(0, route.legs.length - from.left) : 0);
  }

  /** 주차 연습을 시작한다. demo이면 선생님이 시범을 보인다. 하다 만 자리(pose)와 있었던 일(story)을 주면 거기서 잇는다. */
  park(drill: Drill, { help, demo }: { help: boolean; demo: boolean }, from?: { pose: Pose; story: Story }): void {
    this.head(null);
    const { car, crowd } = this;
    crowd.fill(drill.seed, BAYS[drill.bay]);
    this.teach({ lesson: new Lesson(drill, crowd.parked.map(({ box }) => box), from?.story), help, pupil: demo ? new Pupil() : null });
    this.place(from?.pose ?? startOf(drill), true);
    // 주차만 연습하도록 시동까지 걸어 둔다.
    Object.assign(car, { engine: true, belt: true, parking: false });
    this.trip = { distance: 0, seconds: 0 };
  }

  /** 하고 있는 주차 연습에서 할 일을 알려 줄지 바꾼다. */
  set help(help: boolean) {
    if (!this.practice) return;
    this.practice.help = help;
    this.coach.begin(this.practice);
    if (!help) this.voice.hush();
  }

  /** 주차 선생님을 태우거나 내리게 한다. 선생님이 있으면 차가 천천히 굴러간다. */
  private teach(practice: Practice | null): void {
    if (!practice && !this.practice) return;
    if (!practice) this.crowd.fill(1);
    this.practice = practice;
    this.warned = false;
    this.car.creep = practice ? SLOW : { D: CREEP.speed, R: CREEP.speed };
    this.world.aim(practice?.lesson.bay ?? null);
    this.coach.begin(practice);
  }

  /** 감점이나 실격을 알린다. 까닭은 연습할 때만 보여 준다. */
  private mark(note: Note): void {
    this.sound.notice(isFail(note.id) ? 'fail' : 'fault');
    if (this.exam?.mode === 'practice') this.hud.mark(note, this.time);
  }

  /** 운전하는 화면에 짧게 알린다. */
  say(text: string): void {
    this.hud.say(text);
  }

  /** 안내를 소리와 글자로 알린다. */
  private tell(text: string): void {
    this.voice.say(text);
    this.hud.caption(text);
  }

  /** 그림을 얼마나 곱게 그릴지 */
  get picture(): Picture {
    return this.quality.picture;
  }

  set picture(picture: Picture) {
    this.quality.picture = picture;
    this.resize();
  }

  /** 얼마나 부드럽게 그리고 있었는지 */
  get report(): string {
    return this.pace ? `1초에 ${Math.round(1000 / this.pace)}장 · 그림 단계 ${this.quality.step} · ${shortName(this.device)}` : '';
  }

  /** 이 브라우저에서는 느릴 수밖에 없을 때 어떻게 하면 되는지. 괜찮으면 빈 글자 */
  get advice(): string {
    return UNAIDED.test(this.device)
      ? '브라우저가 그래픽 카드를 쓰지 않아 느려요. 브라우저 설정의 "시스템"에서 "그래픽 가속 사용"을 켜고, 브라우저 창을 모두 닫았다가 다시 열어 주세요.'
      : '';
  }

  /** 지금 단계로 많아야 count장을 그려 보고 한 장에 걸리는 시간(1000분의 1초)을 잰다. 처음 몇 장은 준비하느라 느릴 수 있어 가장 빠른 것을 쓴다. */
  private cost(count = 4): number {
    const gl = this.renderer.getContext();
    // 한 점을 읽어 오면 그리기가 다 끝날 때까지 기다린다.
    const wait = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    wait();
    const times: number[] = [];
    const begin = performance.now();
    while (times.length < count && performance.now() - begin < 400) {
      const from = performance.now();
      this.draw();
      wait();
      times.push(performance.now() - from);
    }
    return Math.min(...times);
  }

  /** 이 컴퓨터에 알맞은 단계에서 시작한다. 그래픽 장치를 쓰지 못하면 재어 볼 것도 없이 가장 가벼운 단계로 한다. */
  private tryOut(): void {
    this.quality.guess(this.advice ? Infinity : this.cost(7));
    this.resize();
  }

  run(): void {
    if (this.quality.curious) this.tryOut();
    this.running = this.keys.active = true;
    this.last = performance.now();
    this.hud.show(true);
    this.sound.start(this.heard);
    if (this.greeted || this.practice) return;
    this.greeted = true;
    if (!this.guide.goal) this.hud.caption('N을 누르면 네비게이션 목적지를 고를 수 있어요.');
    if (this.advice) this.hud.say(this.advice, 9);
  }

  pause(): void {
    this.running = this.keys.active = false;
    this.voice.hush();
    this.sound.stop();
    this.keys.release();
    this.hud.show(false);
  }

  private press(press: Exclude<Press, { do: 'pause' | 'goal' }>): void {
    const { car, hud } = this;
    if (this.practice?.pupil && press.do !== 'voice') {
      hud.say('시범을 보여 주고 있어요. 직접 하려면 Esc를 누르세요.');
      return;
    }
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
      case 'voice':
        this.voice.on = !this.voice.on;
        hud.say(!this.voice.on ? '안내 음성을 껐어요.' : this.voice.able ? '안내 음성을 켰어요.' : '이 컴퓨터에는 한국어 목소리가 없어 글자로만 알려 드려요.');
        return;
      case 'engine':
      case 'shift': {
        const why = press.do === 'engine' ? car.toggleEngine() : car.shift(press.gear, this.keys.pedals.brake);
        if (why) hud.refuse(why);
      }
    }
  }

  private resize(): void {
    const { scale, ...detail } = this.quality.now;
    const [w, h] = [Math.max(1, window.innerWidth), Math.max(1, window.innerHeight)];
    this.renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio || 1) * scale);
    this.renderer.setSize(w, h, false);
    for (const part of [this.world, this.mirrors, this.cockpit]) part.tune(detail);
    this.coach.rate = detail.plain ? 8 : 15;
    // 좌우로 보이는 넓이를 지킨다. 창이 아주 좁거나 넓으면 위아래로 보이는 넓이를 지켜 계기판이 잘리지 않게 한다.
    const aspect = w / h;
    const tall = 2 * Math.atan(Math.tan(WIDE / 2) / Math.min(2.05, Math.max(1.45, aspect)));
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
    if (ms < SOON) return;
    this.last = now;
    if (this.running) {
      if (ms < 400) this.pace += (ms - this.pace) * (this.pace ? 0.05 : 1);
      if (this.quality.measure(ms)) this.resize();
      this.move(Math.min(0.1, Math.max(0, ms / 1000)));
    }
    if (this.running || this.stale) this.draw(ms / 1000);
  };

  private move(dt: number): void {
    const { car, hud, practice } = this;
    const pedals = practice?.pupil ? practice.pupil.follow(practice.lesson.task, car, dt) : this.keys.pedals;
    const bump = car.advance(dt, pedals);
    if (bump) {
      hud.bump(bump, car.gear);
      this.sound.bump(bump.speed, bump.what !== 'wall' && bump.what !== 'car');
      if (bump.what === 'person') this.crowd.people.startle(car.box);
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
    this.crowd.advance(dt, this.time, this.driver);
    this.time += dt;
    this.trip.seconds += dt;
    this.trip.distance += Math.abs(car.speed) * dt;

    this.roadAge += dt;
    if (this.roadAge > 0.2) {
      this.guide.update(car, Math.min(1, this.roadAge));
      this.roadAge = 0;
      this.road = this.roadName();
    }
    const looks = this.keys.glances();
    const { exam } = this;
    if (exam) this.watch(exam, { car, looks, bump, clock: this.time, plan: this.plan }, dt);
    this.sense(dt);
    if (practice) this.guard(practice, bump, dt);
    hud.update(car, this.road, this.guide.arrived, exam?.judge.seen ?? UNSEEN, this.time);
    hud.guide(this.guide, car.speed * 3.6);
    this.sound.update(dt, this.heard);
  }

  /** 채점관이 dt초 동안의 운전을 본다. */
  private watch({ mode, judge, racer }: NonNullable<Drive['exam']>, scene: Scene, dt: number): void {
    judge.watch(scene, dt);
    const failed = judge.failed && mode === 'practice';
    this.hud.score(`${racer && `${racer} · `}${mode === 'real' ? '실전' : `${failed ? '실격 · ' : ''}${judge.score}점`}`, failed);
    if (!judge.done && !(mode === 'real' && judge.failed)) return;
    if (judge.done) this.sound.notice('done');
    this.on.finish();
  }

  /** 주차 선생님이 dt초 동안의 운전을 보고 다음에 할 일을 알려 준다. 시동을 끄면 끝난다. */
  private guard(practice: Practice, bump: Bump | null, dt: number): void {
    const { car, crowd, behind, hud } = this;
    const { lesson } = practice;
    const { crash, curb } = lesson.story;
    lesson.watch(car, bump, dt);
    if (!crash && lesson.story.crash) {
      hud.say('부딪혔어요! 실격이에요. 그래도 끝까지 세워 보세요.', 5);
      this.sound.notice('fail');
    } else if (!curb && lesson.story.curb && lesson.bay.kind === 'parallel') hud.say('바퀴가 연석에 닿았어요. 조금 떨어져야 해요.', 4);
    const words = this.coach.update(practice, car, { parked: crowd.parked, behind }, dt);
    if (words) {
      this.sound.notice(lesson.task.act === 'stop' ? 'halt' : 'cue');
      this.voice.say(words);
    }
    if (car.engine) {
      this.warned = false;
      return;
    }
    const astray = lesson.astray(car);
    if (!astray) {
      this.sound.notice('done');
      this.on.parked();
    } else if (!this.warned) {
      this.warned = true;
      hud.say(ASTRAY[astray], 6);
    }
  }

  /** 후진 기어를 넣어 후방 카메라와 감지기가 켜졌는지 */
  private get backing(): boolean {
    return this.car.engine && this.car.gear === 'R';
  }

  /** 후진하는 동안 뒤에 있는 것까지의 거리를 잰다. */
  private sense(dt: number): void {
    const { car } = this;
    this.sensed += dt;
    if (!this.backing) this.behind = null;
    else if (this.sensed > SENSED.every) {
      this.sensed = 0;
      this.behind = NEAR.find((far) => !['curb', null].includes(this.surface.blocked({ ...car.box, side: SENSED.side, back: BODY.back + far }))) ?? null;
    }
  }

  private roadName(): string {
    const { x, y, z, heading } = this.car;
    const [fx, fy] = [x + Math.cos(heading) * 2, y + Math.sin(heading) * 2];
    const junction = Math.abs(z) < 0.5 ? this.roads.junctionAt(fx, fy) : null;
    if (junction?.named) return junction.name;
    const spot = this.roads.at(fx, fy, z, 1);
    return spot ? spot.road.name : junction ? this.road : '';
  }

  private draw(dt = 0): void {
    const { car, renderer, outer, inner } = this;
    const at = new Vector3(car.x, car.y, car.z);
    const body = new Quaternion()
      .setFromAxisAngle(Z, car.heading)
      .multiply(new Quaternion().setFromAxisAngle(Y, -car.pitch - this.dive))
      .multiply(new Quaternion().setFromAxisAngle(X, this.roll));
    const yaw = GAZE.yaw * (1 - Math.abs(this.look) / TURN) + this.look;
    const head = aim(yaw, GAZE.pitch);
    outer.position.set(EYE.x, EYE.y, EYE.z).applyQuaternion(body).add(at);
    outer.quaternion.copy(body).multiply(head);
    inner.quaternion.copy(head);

    const { lit } = this;
    const { gear, engine, belt, parking, signal } = car;
    this.cockpit.update(outer.position, body, car.heading, car.steer, { speed: car.speed * 3.6, gas: car.gas, gear, engine, belt, parking, signal, lit }, dt);
    this.cockpit.navi.bare = this.exam?.mode === 'real';
    this.cockpit.navi.update(car, this.guide, this.road, this.running ? dt : 0, this.stale);
    this.world.mark(this.guide.end);
    this.world.update(outer.position.x, outer.position.y, outer.position.z, car.heading);
    this.world.signal(this.time);
    const half = Math.atan(Math.tan((outer.fov * degrees) / 2) * outer.aspect);
    this.world.populate(this.crowd.vehicles, this.crowd.people.list, { x: outer.position.x, y: outer.position.y, heading: car.heading, gaze: car.heading + yaw, half, camera: this.backing }, this.time);
    this.mirrors.draw(renderer, this.world, at, body, this.look, this.backing ? car.steer : null, this.stale);
    this.board.draw(!this.quality.now.plain, () => {
      renderer.clear();
      this.cockpit.trim(inner);
      inFront(renderer, this.cockpit.scene, inner, this.world.scene, outer);
      if (!this.quality.now.plain) onTop(renderer, this.cockpit.glass, inner);
    });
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

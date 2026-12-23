/**
 * 채점관. 시험 코스를 달리는 동안 줄곧 지켜보며 감점과 실격을 때, 자리, 빠르기, 까닭과 함께 적는다.
 * 화면은 모른다. 화면은 적힌 것을 읽어 보여 주기만 한다.
 */
import type { Side } from '../car/car';
import type { Pt } from '../map/types';
import { Finish } from './finish';
import { FAILS, FAULTS, FULL, isFail, PASS, type FailId, type FaultId } from './items';
import { Lanes } from './lanes';
import { Lines } from './lines';
import { Moment, type Around, type Mark, type Rule, type Scene } from './moment';
import { Pace } from './pace';
import { Space } from './space';
import { Start } from './start';
import { Turns } from './turns';
import { Wait } from './wait';
import type { Ways } from './ways';

/** 감점이나 실격 하나 */
export interface Note {
  id: FaultId | FailId;
  /** 깎인 점수. 실격이면 0 */
  points: number;
  /** 시작한 뒤 지난 시간(초) */
  time: number;
  /** 그때 있던 자리와 도로 이름 */
  p: Pt;
  place: string;
  /** 그때의 빠르기(km/h) */
  speed: number;
  why: string;
}

export type Verdict = 'pass' | 'low' | 'fail';

/** 결과표에 쓰는 것. 그림이 끊겨 다시 열 때도 이것만 남기면 이어서 채점할 수 있다. */
export interface Sheet {
  notes: Note[];
  /** 달린 길 */
  trail: Pt[];
  /** 달린 시간(초) */
  seconds: number;
}

/** 달린 길을 이만큼(m)마다 적는다. */
const STRIDE = 5;
/** 급출발과 급브레이크가 합쳐서 이만큼이면 실격이다. */
const ROUGH = 3;

export class Judge {
  readonly notes: Note[];
  readonly trail: Pt[];
  private readonly now: Moment;
  private rules: Rule[] = [];
  private start = new Start();
  private finish = new Finish();
  private readonly before: number;

  /** onMark는 감점이나 실격을 적을 때마다 부른다. sheet를 주면 하던 채점을 잇는다. */
  constructor(
    ways: Ways,
    around: Around,
    private readonly onMark: (note: Note) => void = () => {},
    sheet?: Sheet,
  ) {
    this.now = new Moment(ways, around);
    this.notes = sheet?.notes ?? [];
    this.trail = sheet?.trail ?? [];
    this.before = sheet?.seconds ?? 0;
  }

  get score(): number {
    return Math.max(0, FULL - this.notes.reduce((sum, { points }) => sum + points, 0));
  }

  get failed(): boolean {
    return this.notes.some(({ id }) => isFail(id));
  }

  get verdict(): Verdict {
    return this.failed ? 'fail' : this.score >= PASS ? 'pass' : 'low';
  }

  /** 차를 세우고 마무리까지 했는지 */
  get done(): boolean {
    return this.finish.done;
  }

  /** 출발하기 전에 살핀 쪽 */
  get seen(): ReadonlySet<Side> {
    return this.start.seen;
  }

  get sheet(): Sheet {
    return { notes: this.notes, trail: this.trail, seconds: this.before + this.now.seconds };
  }

  /** 차를 출발 지점에 놓았다. moving이면 이미 출발한 뒤라 출발할 때의 일은 다시 보지 않는다. */
  place(car: Scene['car'], moving = false): void {
    this.now.place(car, moving);
    this.start = new Start(moving);
    this.finish = new Finish();
    this.rules = [this.start, new Lanes(), new Turns(), new Lines(), new Pace(), new Wait(), new Space(this.now.ways), this.finish];
  }

  /** dt초 동안 움직인 뒤의 모습을 본다. */
  watch(scene: Scene, dt: number): void {
    const { now, trail } = this;
    now.step(scene, dt);
    const { x, y } = scene.car;
    const last = trail.at(-1);
    if (!last || Math.hypot(x - last[0], y - last[1]) >= STRIDE) trail.push([round(x), round(y)]);
    for (const rule of this.rules) rule.watch(now, this.mark);
  }

  private readonly mark: Mark = (id, why) => {
    const { car, way, inside, seconds, v } = this.now;
    const place = (way ?? inside?.from)?.road.name ?? '';
    const note: Note = {
      id,
      points: isFail(id) ? 0 : FAULTS[id].points,
      time: this.before + seconds,
      p: [round(car.x), round(car.y)],
      place: inside?.junction.named ? inside.junction.name : place,
      speed: Math.round(Math.abs(v) * 3.6),
      why,
    };
    this.notes.push(note);
    this.onMark(note);
    if (id !== 'launch' && id !== 'jolt') return;
    const rough = this.notes.filter((n) => n.id === 'launch' || n.id === 'jolt').length;
    if (rough === ROUGH) this.mark('rough', FAILS.rough.rule);
  };
}

const round = (v: number): number => Math.round(v * 10) / 10;

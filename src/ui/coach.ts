/** 주차 연습을 하는 동안의 화면: 지금 할 일 한 줄과, 위에서 본 그림 */
import { BODY, type Car } from '../car/car';
import { nameOf } from '../park/coach';
import { kindOf, type Lesson } from '../park/lesson';
import type { Pupil } from '../park/robot';
import { wordsOf } from '../park/words';
import { paintSight, type Sight } from './bird';
import { el, find } from './dom';

/** 하고 있는 주차 연습 */
export interface Practice {
  lesson: Lesson;
  /** 할 일을 알려 주고 위에서 본 그림을 보여 줄지 */
  help: boolean;
  /** 시범을 보이는 운전자. 사람이 운전하면 null */
  pupil: Pupil | null;
}

/** {↓}처럼 적은 것을 키 모양으로 바꾼다. */
export const keyed = (text: string): (Node | string)[] => text.split(/[{}]/).map((part, i) => (i % 2 ? el('kbd', {}, part) : part));

export const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

/** 그림의 폭이 담는 거리(m) */
const WIDE = 17.5;
/** 가는 쪽이 넓게 보이도록 내 차를 그림의 가운데에서 이만큼(높이에 견준 비율) 옮긴다. */
const SHIFT = 0.13;
/** 도움말 없이 할 때 줄곧 보이는 말 */
const ALONE = { reverse: '노란 칸에 뒤로 들어가 세우고 시동을 끄세요', parallel: '노란 칸에 나란히 세우고 시동을 끄세요' };

export class CoachCard {
  private readonly hud = find('#hud');
  private readonly root = find('#coach');
  private readonly bird = find('#bird');
  private readonly canvas = el('canvas');
  private readonly state = el('p');
  private readonly line = el('p');
  private readonly why = el('span');
  private readonly bar = el('i');
  private readonly far = el('span');
  private readonly gauge = el('div', { className: 'gauge' }, this.bar, this.far);
  private readonly badge = el('em', {}, '시범');
  /** 위에서 본 그림을 1초에 몇 번 그리는지 */
  rate = 15;
  private said = '';
  /** 이번에 가야 하는 거리(m)와, 막대에 적은 것 */
  private whole = 0;
  private gauged = '';
  private stated = '';
  private age = Infinity;
  private shift = 0;

  constructor() {
    this.root.replaceChildren(this.line, el('small', {}, this.badge, this.why), this.gauge);
    this.bird.replaceChildren(this.canvas, this.state);
  }

  /** 연습을 시작한다. null이면 그만둔다. */
  begin(practice: Practice | null): void {
    this.hud.classList.toggle('lesson', practice !== null);
    this.root.hidden = this.bird.hidden = practice === null;
    if (!practice) return;
    const { help, lesson, pupil } = practice;
    this.canvas.hidden = !help;
    this.badge.hidden = !pupil;
    this.gauge.hidden = !help;
    this.root.classList.toggle('plain', !help);
    Object.assign(this, { said: '', whole: 0, gauged: '', stated: '', age: Infinity, shift: 0 });
    if (help) return;
    this.line.replaceChildren(ALONE[kindOf(lesson.drill)]);
    this.why.textContent = '';
  }

  /** dt초가 지난 뒤의 모습으로 바꾼다. 새로 시킨 일이 있으면 목소리로 할 말을 돌려준다. */
  update({ lesson, help, pupil }: Practice, car: Car, around: Pick<Sight, 'parked' | 'behind'>, dt: number): string | null {
    const { seconds, turns } = lesson.story;
    const state = `시간 ${clock(seconds)} · 앞뒤로 바꾼 횟수 ${turns}번`;
    if (state !== this.stated) this.state.textContent = this.stated = state;
    if (!help) return null;
    const { task, coach, bay } = lesson;
    const goes = task.act === 'keep' || task.act === 'go';
    const name = nameOf(task);
    const fresh = name !== this.said;
    if (fresh) this.whole = 0;
    if (goes) this.whole = Math.max(this.whole, task.left);
    const full = task.act === 'turn' ? Math.max(0, car.wheel * task.wheel) : goes && this.whole > 0.05 ? Math.min(1, task.left / this.whole) : 0;
    const gauged = `${full.toFixed(2)}${goes ? `${Math.max(0, task.left).toFixed(1)}m` : ''}`;
    if (gauged !== this.gauged) {
      this.gauged = gauged;
      this.bar.style.transform = `scaleX(${full.toFixed(3)})`;
      this.far.textContent = gauged.slice(4);
      this.gauge.classList.toggle('on', goes || task.act === 'turn');
    }
    this.age += dt;
    this.shift += ((car.gear === 'R' ? -SHIFT : SHIFT) - this.shift) * (1 - Math.exp(-dt * 3));
    if (this.age > 1 / this.rate) {
      this.age = 0;
      this.look({ bay, car, legs: coach.plan?.legs ?? [], ...around });
    }
    if (!fresh) return null;
    this.said = name;
    const words = wordsOf(task, bay.kind, turns === 0);
    this.line.replaceChildren(...keyed(words.text));
    this.why.textContent = words.why || (pupil ? 'Esc를 누르면 그만 볼 수 있어요.' : '');
    this.root.classList.toggle('halt', task.act === 'stop');
    return words.voice;
  }

  private look(sight: Sight): void {
    const { canvas } = this;
    const [w, h] = [canvas.clientWidth, canvas.clientHeight];
    if (!w || !h) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const [width, height] = [Math.round(w * ratio), Math.round(h * ratio)];
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    const { x, y, heading } = sight.car;
    const middle = (BODY.front - BODY.back) / 2;
    paintSight(canvas.getContext('2d')!, sight, { p: [x + Math.cos(heading) * middle, y + Math.sin(heading) * middle], up: heading, scale: w / WIDE, x: w / 2, y: h * (0.5 + this.shift) }, ratio);
  }
}

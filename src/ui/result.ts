/** 결과표. 합격인지 크게 보여 주고, 감점한 까닭을 목록과 달린 길 지도에서 함께 볼 수 있게 한다. */
import { spaced } from '../course/course';
import { MapPainter } from '../map/plan';
import type { MapData, Pt } from '../map/types';
import { View } from '../map/view';
import { nextOf, type Duel } from '../scoring/duel';
import { FULL, isFail, nameOf, PASS } from '../scoring/items';
import type { Judge, Note } from '../scoring/judge';
import { driver, feat, ranking, type Exam, type Family } from '../scoring/records';
import { button, el, find } from './dom';
import { ranks } from './duel';
import { license } from './family';
import { MODES, type Mode } from './mode';
import { meters } from './navi';

/** 결과표에 적을 것 */
export interface Outcome {
  mode: Mode;
  /** 시험 코스의 번호 */
  number: string;
  judge: Pick<Judge, 'notes' | 'trail' | 'score' | 'verdict'>;
  /** 달린 거리(m)와 시간(초) */
  trip: { distance: number; seconds: number };
  /** 끝까지 달리지 않고 그만두었는지 */
  stopped: boolean;
  /** 기록에 남긴 시험과 가족의 기록. 끝까지 달리지 않았으면 null */
  record: { exam: Exam; family: Family } | null;
  /** 가족 대결에서 달린 것이면 지금까지의 대결과 달린 사람의 이름 */
  duel: { now: Duel; racer: string } | null;
}

export interface ResultActions {
  /** 새 코스로 달리기 */
  course: () => void;
  /** 같은 코스를 처음부터 다시 */
  restart: () => void;
  /** 처음 화면으로 */
  home: () => void;
  /** 이름 없이 본 시험에 이름을 적는다. */
  sign: () => void;
  /** 가족 대결에서 다음 차례나 순위로 넘어가기 */
  next: () => void;
}

/** 지도 위 번호 점의 지름과, 겹치지 않게 띄우는 거리(픽셀) */
const DOT = 26;
/** 목록에서 고른 곳을 이만큼 가까이 본다(1m를 몇 픽셀로 그리는지). */
const NEAR = 1.3;
/** 결과표가 뜬 뒤 이만큼은 Enter를 받지 않는다. 운전하며 누르던 키로 넘어가지 않게 한다(1000분의 1초). */
const CALM = 900;

const lasted = (seconds: number): string => {
  const s = Math.round(seconds);
  return s < 60 ? `${s}초` : `${Math.floor(s / 60)}분 ${s % 60}초`;
};

/** 가장 크게 적을 말과 그 까닭 */
export function headline({ judge, stopped, duel }: Pick<Outcome, 'judge' | 'stopped' | 'duel'>): { kind: 'pass' | 'low' | 'fail' | 'stopped'; title: string; text: string } {
  const { score, verdict, notes } = judge;
  if (verdict === 'fail') {
    const names = [...new Set(notes.filter(({ id }) => isFail(id)).map(({ id }) => nameOf(id)))];
    return { kind: 'fail', title: '실격', text: `실격한 까닭: ${names.join(', ')}. 점수와 상관없이 실격이에요.` };
  }
  if (stopped) {
    const text = duel ? '끝까지 달린 사람 다음 순위가 돼요. 그만두거나 실격한 사람끼리는 더 멀리 간 사람이 앞이에요.' : '코스를 끝까지 달려야 합격인지 알 수 있어요. 점수는 여기까지 달린 것만 셌고, 기록에는 남지 않아요.';
    return { kind: 'stopped', title: '중간에 그만둠', text };
  }
  if (verdict === 'pass') return { kind: 'pass', title: '합격', text: score === FULL ? '감점이 하나도 없어요. 아주 잘했어요!' : `${PASS}점 이상이면 합격이에요.` };
  return { kind: 'low', title: '불합격', text: `${PASS}점 이상이어야 합격이에요. ${PASS - score}점이 모자랐어요.` };
}

/** 서로 gap보다 가까운 점을 오른쪽으로 밀어 겹치지 않게 한다. */
export function spread(points: readonly Pt[], gap: number): Pt[] {
  const placed: Pt[] = [];
  for (const [x, y] of points) {
    let at = x;
    for (let hit = true; hit; ) {
      const other = placed.find((p) => Math.abs(p[1] - y) < gap && Math.abs(p[0] - at) < gap - 0.5);
      hit = other !== undefined;
      if (other) at = other[0] + gap;
    }
    placed.push([at, y]);
  }
  return placed;
}

export class Result {
  private readonly root = find('#result');
  private readonly canvas = el('canvas', {});
  private readonly sheet = el('div', { className: 'sheet' });
  private readonly dots = el('div', { className: 'dots' });
  private readonly start = el('div', { className: 'flag start', textContent: '출발' });
  private readonly end = el('div', { className: 'flag' });
  private readonly bubble = el('div', { className: 'bubble', hidden: true });
  private painter: MapPainter | null = null;
  private readonly view: View;
  private outcome: Outcome | null = null;
  private chosen = -1;
  private ratio = 1;
  private queued = false;
  /** 화면의 크기가 정해지면 달린 길이 다 보이게 할지 */
  private fresh = false;

  constructor(
    private readonly map: MapData,
    private readonly actions: ResultActions,
  ) {
    const area = el('div', { className: 'plan' }, this.canvas, this.start, this.end, this.dots, this.bubble);
    this.view = new View(this.canvas, [map.bounds[2], map.bounds[3]], () => this.redraw(), () => this.choose(-1));
    const zoom = (factor: number) => () => this.view.zoomAt([this.view.width / 2, this.view.height / 2], factor);
    this.root.append(
      this.sheet,
      el('div', { className: 'ground' }, area, el('div', { className: 'zoom' }, button('+', zoom(1.6)), button('−', zoom(1 / 1.6)), button('전체', () => this.showAll()))),
    );
    new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (!width || !height) return;
      this.ratio = Math.min(2, window.devicePixelRatio || 1);
      this.canvas.width = Math.round(width * this.ratio);
      this.canvas.height = Math.round(height * this.ratio);
      this.view.resize(width, height);
      if (this.fresh) this.showAll();
      this.fresh = false;
      this.redraw();
    }).observe(area);
  }

  show(outcome: Outcome): void {
    const { mode, number, judge, trip, stopped, duel } = outcome;
    const { kind, title, text } = headline(outcome);
    const { actions } = this;
    this.outcome = outcome;
    this.painter ??= new MapPainter(this.canvas, this.map);
    this.painter.route = judge.trail.length > 1 ? judge.trail : null;
    const next = duel && nextOf(duel.now);
    const main = duel ? button(next ? `다음은 ${next} 차례` : '순위 보기', actions.next, 'main') : button('새 코스로 달리기', actions.course, 'main');
    const heading = el('h1', { tabIndex: -1 }, title);
    this.sheet.replaceChildren(
      el(
        'header',
        { className: kind },
        el('small', {}, `${duel ? `가족 대결 · ${duel.racer}` : MODES[mode].name} · 코스 ${spaced(number)}`),
        el('div', {}, heading, el('p', { className: 'score' }, el('b', {}, String(judge.score)), '점')),
        el('p', {}, text),
        el('small', {}, `달린 거리 ${meters(trip.distance)} · 걸린 시간 ${lasted(trip.seconds)}`),
      ),
      el(
        'div',
        { className: 'notes' },
        ...this.record(outcome),
        el('ol', {}, ...judge.notes.map((note, i) => el('li', {}, this.row(note, i)))),
        // 만점으로 합격했으면 위에서 이미 말했다.
        stopped && !judge.notes.length && el('p', {}, '감점한 곳이 없어요.'),
      ),
      el('div', { className: 'buttons' }, main, !duel && button('같은 코스 다시', actions.restart), button('처음 화면으로', actions.home)),
    );
    this.dots.replaceChildren(
      ...judge.notes.map(({ id }, i) => button(String(i + 1), () => this.choose(this.chosen === i ? -1 : i), isFail(id) ? 'dot fail' : 'dot')),
    );
    this.end.textContent = kind === 'stopped' || kind === 'fail' ? '끝난 곳' : '도착';
    this.choose(-1);
    this.fresh = true;
    this.open();
    // 화면의 크기가 그대로이면 다시 재지 않으므로 바로 맞춘다.
    if (this.view.width > 1) requestAnimationFrame(() => this.showAll());
    heading.focus();
    setTimeout(() => document.activeElement === heading && main.focus(), CALM);
  }

  /** 다른 화면에 갔다가 돌아와 보던 결과를 다시 보인다. */
  open(): void {
    this.root.hidden = false;
    this.redraw();
  }

  hide(): void {
    this.root.hidden = true;
  }

  /** 펼친 까닭을 접는다. */
  close(): void {
    this.choose(-1);
  }

  /** 이 시험이 기록에서 어떤 뜻인지: 처음 딴 면허, 새 최고 점수, 대결이나 같은 코스를 달린 가족의 순위 */
  private record({ record, mode, number, duel }: Outcome): HTMLElement[] {
    const race = duel ? [el('div', { className: 'record rank' }, el('small', {}, nextOf(duel.now) ? '지금까지의 순위' : '모두 달렸어요'), ...ranks(duel.now, duel.racer))] : [];
    if (!record) return race;
    const { exam, family } = record;
    const me = driver(family);
    if (!me) return [el('div', { className: 'record' }, el('p', {}, '이름을 고르면 이 시험이 기록에 남아요.'), button('이름 고르기', this.actions.sign))];
    const { first, beaten } = feat(me, exam);
    const places = ranking(family, number);
    return [
      ...(first ? [el('div', { className: 'license' }, ...license(me).parts)] : []),
      ...(beaten === null ? [] : [el('p', { className: 'record new' }, el('b', {}, '새 최고 점수!'), ` ${me.name}의 ${MODES[mode].name} 최고 점수가 ${beaten}점에서 ${exam.score}점이 됐어요.`)]),
      ...race,
      ...(duel || places.length < 2
        ? []
        : [
            el(
              'div',
              { className: 'record rank' },
              el('small', {}, '이 코스를 달린 가족'),
              ...places.map(({ place, name, exam: { score, verdict } }) => el('p', { className: name === me.name ? 'me' : '' }, el('i', {}, String(place)), el('b', {}, name), verdict === 'fail' ? '실격' : `${score}점`)),
            ),
          ]),
    ];
  }

  private row({ id, points, why, time, place, speed }: Note, i: number): HTMLElement {
    const fail = isFail(id);
    const row = button('', () => {
      this.choose(i);
      this.view.flyTo(this.outcome!.judge.notes[i].p, Math.max(NEAR, this.view.camera.k));
    });
    row.append(
      el('i', { className: fail ? 'fail' : '' }, String(i + 1)),
      el('b', {}, nameOf(id)),
      el('em', {}, fail ? '실격' : `−${points}`),
      el('span', {}, why),
      el('small', {}, [lasted(time), place, `시속 ${speed}km`].filter(Boolean).join(' · ')),
    );
    return row;
  }

  /** 감점 하나를 골라 까닭을 펼친다. -1이면 접는다. */
  private choose(i: number): void {
    this.chosen = i;
    [...this.sheet.querySelectorAll('ol button')].forEach((row, k) => {
      row.classList.toggle('on', k === i);
      if (k === i) row.scrollIntoView({ block: 'nearest' });
    });
    [...this.dots.children].forEach((dot, k) => dot.classList.toggle('on', k === i));
    const note = this.outcome?.judge.notes[i];
    this.bubble.hidden = !note;
    if (note) this.bubble.replaceChildren(el('b', {}, nameOf(note.id), el('em', {}, isFail(note.id) ? '실격' : `−${note.points}`)), note.why);
    this.redraw();
  }

  /** 달린 길이 다 보이게 한다. */
  private showAll(): void {
    const { trail } = this.outcome!.judge;
    if (trail.length > 1) this.view.fit(trail, [64, 48, 48, 48]);
    else if (trail.length) this.view.flyTo(trail[0], NEAR);
  }

  private redraw(): void {
    if (this.queued || this.root.hidden || !this.outcome) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      this.painter!.draw(this.view, this.ratio);
      this.pin();
    });
  }

  /** 지도 위의 표시를 제자리에 놓는다. */
  private pin(): void {
    const { notes, trail } = this.outcome!.judge;
    const at = (p: Pt) => this.view.toScreen(p);
    const move = (node: Element, [x, y]: Pt, more = 'translate(-50%, -100%)') => ((node as HTMLElement).style.transform = `translate(${x}px, ${y}px) ${more}`);
    const points = spread(notes.map(({ p }) => at(p)), DOT);
    points.forEach((p, i) => move(this.dots.children[i], p, ''));
    this.start.hidden = this.end.hidden = trail.length < 2;
    if (trail.length > 1) {
      move(this.start, at(trail[0]));
      move(this.end, at(trail[trail.length - 1]));
    }
    const p = points[this.chosen];
    if (!p) return;
    // 말풍선이 화면 밖으로 나가지 않게 한다.
    const half = this.bubble.offsetWidth / 2 + 8;
    const x = Math.min(this.view.width - half, Math.max(half, p[0]));
    const below = p[1] < this.bubble.offsetHeight + DOT;
    move(this.bubble, [x, p[1] + (below ? DOT * 0.8 : -DOT * 0.8)], `translate(-50%, ${below ? '0' : '-100%'})`);
  }
}

/** 가족 대결의 화면: 누가 달릴지 고르기, 차례 알리기, 순위 발표. 하던 대결은 이 컴퓨터의 이 브라우저에만 저장한다. */
import { spaced } from '../course/course';
import { again, clean, enough, later, LEAST, nextOf, percent, played, remaining, standings, toDuel, type Duel, type Turn } from '../scoring/duel';
import { isFail, nameOf } from '../scoring/items';
import { enterMatch, join, LONGEST, tallyMatch, tidy, type Mode } from '../scoring/records';
import { clock } from './coach';
import { button, el, find } from './dom';
import { face, type Book } from './family';
import { MODES } from './mode';

const SAVED = 'ara.duel';
/** 시상대에 오르는 사람의 수 */
const STAGE = 3;
/** 순위를 발표한 뒤 이만큼은 Enter를 받지 않는다(1000분의 1초). */
const CALM = 900;

export interface DuelActions {
  /** 이 방법으로 겨룰 코스 고르기 */
  course: (mode: Mode) => void;
  /** 이 번호의 코스가 있는지 */
  known: (number: string) => boolean;
  /** 다음에 달릴 사람이 출발할 자리에 차를 세워 둔다. */
  ready: (duel: Duel, name: string) => void;
  /** 이 사람이 달린다. */
  ride: (name: string) => void;
  /** 차례나 순위를 소리로 알린다. cheer이면 축하하는 소리도 낸다. */
  announce: (text: string, cheer: boolean) => void;
  /** 처음 화면으로 */
  home: () => void;
}

/** 한 사람의 결과를 짧게 */
const resultOf = (turn: Turn): string =>
  clean(turn) ? `${turn.score}점` : `${turn.verdict === 'fail' ? '실격' : '그만둠'} · ${turn.done ? `${turn.score}점` : `코스의 ${percent(turn)}%`}`;

/** 지금까지의 순위를 한 사람에 한 줄씩. me는 돋보이게 할 사람 */
export const ranks = (duel: Duel, me = ''): HTMLElement[] =>
  standings(duel).map(({ place, turn }) => el('p', { className: turn.name === me ? 'me' : '' }, el('i', {}, String(place)), el('b', {}, turn.name), resultOf(turn)));

/** 누가 이겼는지 크게 적을 말과 그 까닭, 소리 내어 읽을 말 */
export function winners(duel: Duel): { title: string; text: string; voice: string } {
  const top = standings(duel).filter(({ place }) => place === 1).map(({ turn }) => turn);
  const names = top.map(({ name }) => name).join(', ');
  const [first] = top;
  if (!clean(first)) {
    const why = first.done ? '점수가 가장 높은' : '가장 멀리 간';
    return { title: `${names} 1위!`, text: `모두 실격하거나 그만두었어요. 그래도 ${why} 사람이 1위예요.`, voice: `합격한 사람은 없지만, 1위는 ${names}입니다.` };
  }
  const { score } = first;
  return top.length > 1
    ? { title: `${names} 공동 우승!`, text: `${score}점으로 똑같아요. 한 번 더 겨뤄 볼까요?`, voice: `공동 우승입니다. ${names}, 축하합니다!` }
    : { title: `${names} 우승!`, text: score === 100 ? '감점이 하나도 없어요. 아주 잘했어요!' : `${score}점으로 가장 잘 달렸어요.`, voice: `우승은 ${names}입니다. 축하합니다!` };
}

export class DuelScreen {
  private readonly root = find('#duel');
  private duel: Duel | null = null;
  private mode: Mode = 'real';
  /** 달릴 사람. 고른 차례대로 */
  private chosen: string[] = [];
  /** 대결하기 전에 운전하던 사람. 이름 없이 달렸으면 null, 대결하느라 바꾸지 않았으면 undefined */
  host: string | null | undefined;
  /** 고르지 않고 돌아갈 곳. 차례나 순위를 보고 있으면 null */
  private back: (() => void) | null = null;

  constructor(
    private readonly book: Book,
    private readonly actions: DuelActions,
  ) {
    try {
      this.duel = toDuel(JSON.parse(localStorage.getItem(SAVED) ?? 'null'));
    } catch {
      // 저장이 막힌 브라우저에서는 창을 닫을 때까지만 이어서 할 수 있다.
    }
  }

  get now(): Duel | null {
    return this.duel;
  }

  /** 하던 대결에서 다음에 달릴 사람. 하던 대결이 없으면 null */
  get waiting(): string | null {
    const { duel } = this;
    return duel && this.actions.known(duel.course) ? nextOf(duel) : null;
  }

  /** 순위를 다시 볼 수 있는 지난 대결 */
  private get last(): Duel | null {
    const { duel } = this;
    return duel && !nextOf(duel) && this.actions.known(duel.course) ? duel : null;
  }

  private keep(duel: Duel): Duel {
    this.duel = duel;
    try {
      localStorage.setItem(SAVED, JSON.stringify(duel));
    } catch {
      // 저장하지 못해도 창을 닫을 때까지는 이어서 할 수 있다.
    }
    return duel;
  }

  /** 하던 대결이 있으면 다음 차례를, 없으면 누가 달릴지 고르는 화면을 연다. */
  open(back: () => void): void {
    if (this.waiting) this.next();
    else this.setUp(back);
  }

  /** 고르던 화면을 다시 보인다. */
  show(): void {
    this.root.hidden = false;
  }

  hide(): void {
    this.root.hidden = true;
  }

  /** 화면을 닫고, 대결하기 전에 운전하던 사람으로 되돌린다. */
  leave(): void {
    this.hide();
    const { host } = this;
    if (host !== undefined) this.book.change((family) => ({ ...family, who: host }));
    this.host = undefined;
  }

  /** 고르지 않고 돌아간다. 차례나 순위를 보고 있으면 그대로 둔다. */
  close(): void {
    const { back } = this;
    if (!back) return;
    this.hide();
    back();
  }

  /** 고른 사람들이 이 코스로 겨룬다. */
  begin(course: string): void {
    this.keep({ course, mode: this.mode, seed: seed(), names: this.chosen, turns: [] });
    this.next();
  }

  /** 한 사람이 다 달렸다. 마지막 사람이면 순위를 저마다의 기록에 적는다. */
  took(turn: Turn): void {
    if (!this.duel) return;
    const before = this.duel;
    const duel = this.keep(played(before, turn));
    if (duel !== before && !nextOf(duel)) this.settle(duel);
  }

  private settle(duel: Duel): void {
    const at = Math.max(...duel.turns.map((turn) => turn.at));
    this.book.change((family) => enterMatch(family, at, standings(duel).map(({ place, turn: { name } }) => ({ name, place }))));
  }

  /** 다음 차례를 알린다. 모두 달렸으면 순위를 보인다. */
  next(): void {
    const { duel } = this;
    if (!duel) return;
    this.back = null;
    const name = nextOf(duel);
    if (name) this.call(duel, name);
    else this.crown(duel);
  }

  /** 누가 달릴지 고른다. */
  private setUp(back: () => void): void {
    this.back = back;
    const people = this.book.now.people.map(({ name }) => name);
    const before = this.duel?.names.filter((name) => people.includes(name)) ?? [];
    this.chosen = before.length >= LEAST ? before : people;
    this.mode = this.duel?.mode ?? 'real';
    this.choose();
  }

  private choose(typing = false): void {
    const { people } = this.book.now;
    const go = button('코스 고르기', () => {
      this.hide();
      this.actions.course(this.mode);
    }, 'main');
    const hint = el('small');
    const picks = people.map(({ name }) => {
      const turn = el('i');
      const pick = button('', () => {
        this.chosen = this.chosen.includes(name) ? this.chosen.filter((other) => other !== name) : [...this.chosen, name];
        mark();
      }, 'racer');
      pick.append(turn, el('b', {}, name));
      return { name, pick, turn };
    });
    const mark = () => {
      for (const { name, pick, turn } of picks) {
        const at = this.chosen.indexOf(name);
        pick.setAttribute('aria-pressed', String(at >= 0));
        turn.textContent = at >= 0 ? String(at + 1) : '';
      }
      const lack = this.chosen.length < LEAST;
      go.disabled = lack;
      hint.textContent = lack ? '두 사람 이상 골라 주세요.' : `${this.chosen.join(' → ')} 차례로 달려요.`;
    };
    const input = el('input', { type: 'text', placeholder: people.length ? '다른 이름 더하기' : '예: 아빠', maxLength: LONGEST, autocomplete: 'off', spellcheck: false });
    input.setAttribute('aria-label', '새 이름');
    const form = el('form', { className: 'more' }, input, el('button', { type: 'submit', textContent: '더하기' }));
    form.onsubmit = (event) => {
      event.preventDefault();
      const name = tidy(input.value);
      if (!name) return input.focus();
      this.book.change((family) => ({ ...join(family, name), who: family.who }));
      if (!this.chosen.includes(name)) this.chosen = [...this.chosen, name];
      this.choose(true);
    };
    mark();
    const { last } = this;
    this.draw(
      'wide',
      el('div', { className: 'title' }, el('h1', {}, '가족 대결'), last && button('지난 순위', () => this.next()), button('돌아가기', () => this.close())),
      el('p', {}, '같은 코스를 차례로 달리고 점수로 순위를 매겨요. 모두 똑같은 신호에서, 똑같은 차들 사이로 출발해요.'),
      el('h2', {}, '누가 달릴까요?', el('small', {}, people.length ? '달릴 차례대로 누르세요.' : '이름이나 별명을 적어 주세요.')),
      el('div', { className: 'racers' }, ...picks.map(({ pick }) => pick), form),
      this.ways(),
      el('div', { className: 'foot' }, go, hint),
    );
    if (typing || people.length < LEAST) this.root.querySelector('input')!.focus();
    else go.focus();
  }

  /** 실전처럼 할지 연습처럼 할지 고르는 줄 */
  private ways(): HTMLElement {
    const small = el('small');
    const choices = (['real', 'practice'] as const).map((mode) => {
      const choice = button(`${MODES[mode].name}처럼`, () => {
        this.mode = mode;
        mark();
      });
      return [mode, choice] as const;
    });
    const mark = () => {
      for (const [mode, choice] of choices) choice.setAttribute('aria-pressed', String(mode === this.mode));
      small.textContent = MODES[this.mode].about;
    };
    mark();
    return el('div', { className: 'choices' }, el('span', {}, '방법'), el('div', {}, ...choices.map(([, choice]) => choice)), small);
  }

  /** 다음에 달릴 사람을 부른다. */
  private call(duel: Duel, name: string): void {
    const { names, turns, course, mode } = duel;
    const { actions } = this;
    const go = button('출발하기', () => {
      if (this.host === undefined) this.host = this.book.now.who;
      this.hide();
      actions.ride(name);
    }, 'main');
    const postpone = button('나중에 하기', () => {
      this.keep(later(duel));
      this.next();
    });
    const finish = button('여기서 끝내기', () => {
      this.settle(this.keep(enough(duel)));
      this.next();
    });
    const anew = button('새로 하기', () => this.setUp(actions.home));
    this.draw(
      'call',
      el('small', {}, `가족 대결 · ${names.length}명 가운데 ${names.indexOf(name) + 1}번째`),
      el('span', { className: 'photo' }, face()),
      el('h1', {}, `${name} 차례`),
      el('p', {}, `키보드를 ${name}에게 넘겨 주세요.`),
      el('p', { className: 'place' }, `${MODES[mode].name}처럼 · 코스 `, el('b', {}, spaced(course))),
      turns.length > 0 && el('div', { className: 'record rank' }, el('small', {}, '지금까지의 순위'), ...ranks(duel)),
      el('div', { className: 'buttons' }, go, remaining(duel) > 1 && postpone, turns.length < LEAST ? anew : finish, button('처음 화면으로', actions.home)),
    );
    actions.ready(duel, name);
    go.focus();
    actions.announce(`${name} 차례입니다.`, false);
  }

  /** 순위를 발표한다. */
  private crown(duel: Duel): void {
    const places = standings(duel);
    const { title, text, voice } = winners(duel);
    const heading = el('h1', { tabIndex: -1 }, title);
    const main = button('같은 코스로 한 번 더', () => {
      this.keep(again(duel, seed()));
      this.next();
    }, 'main');
    // 1위가 가운데에, 2위가 왼쪽에 선다.
    const stage = places.slice(0, STAGE).map(({ place, turn }, i) => el('li', { className: `at${i + 1} place${Math.min(STAGE, place)}` }, el('span', { className: 'photo' }, face()), el('b', {}, turn.name), el('em', {}, resultOf(turn)), el('i', {}, String(place))));
    const wins = this.book.now.people.flatMap((person) => {
      const { won } = tallyMatch(person);
      return won ? [`${person.name} ${won}번`] : [];
    });
    this.draw(
      'wide crown',
      el('header', {}, el('small', {}, `가족 대결 · ${MODES[duel.mode].name}처럼 · 코스 ${spaced(duel.course)}`), heading, el('p', {}, text)),
      el('ol', { className: `podium of${stage.length}` }, ...stage),
      el('ul', { className: 'board' }, ...places.map(({ place, turn }) => this.line(place, turn))),
      wins.length > 0 && el('p', { className: 'wins' }, '지금까지 1위: ', el('b', {}, wins.join(' · '))),
      el('div', { className: 'buttons' }, main, button('새 코스로 한 번 더', () => this.setUp(this.actions.home)), button('처음 화면으로', this.actions.home)),
    );
    heading.focus();
    // 사람이 많아 화면이 길면 버튼이 아래에 있다. 시상대가 가려지지 않게 화면은 그대로 둔다.
    setTimeout(() => document.activeElement === heading && main.focus({ preventScroll: true }), CALM);
    this.actions.announce(voice, true);
  }

  /** 한 사람의 결과와 틀린 것 */
  private line(place: number, turn: Turn): HTMLElement {
    const counts = new Map<string, number>();
    for (const id of turn.wrong) {
      const name = isFail(id) ? `${nameOf(id)}(실격)` : nameOf(id);
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    const wrong = [...counts].map(([name, count]) => (count > 1 ? `${name} ${count}번` : name)).join(', ');
    return el('li', {}, el('i', {}, String(place)), el('b', {}, turn.name), el('em', {}, resultOf(turn)), el('small', {}, `걸린 시간 ${clock(Math.round(turn.seconds))}`), el('span', {}, wrong || '틀린 것이 없어요!'));
  }

  private draw(kind: string, ...parts: (HTMLElement | false | null)[]): void {
    this.root.replaceChildren(el('div', { className: `card ${kind}` }, ...parts));
    this.root.hidden = false;
    this.root.scrollTop = 0;
  }
}

/** 대결마다 다른 신호와 다른 차들 */
const seed = (): number => 1 + Math.floor(Math.random() * 9999);

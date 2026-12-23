/** 누가 운전하는지 고르는 화면. 사람마다 면허증 한 장이 있고, 그 위에 기록이 적혀 있다. */
import { nameOf } from '../scoring/items';
import { driver, join, LATELY, leave, licensed, LONGEST, NOBODY, often, parse, tally, tallyMatch, tallyPark, tidy, type Family, type Person, type Tally } from '../scoring/records';
import { button, el, find } from './dom';
import { icon } from './icons';
import { KINDS, MODES } from './mode';

/** 이 컴퓨터의 이 브라우저에만 저장한다. */
const SAVED = 'ara.family';

/** 가족 기록부. 저장이 막힌 브라우저에서는 창을 닫을 때까지만 기억한다. */
export class Book {
  private family = this.read();
  private kept = true;

  constructor() {
    // 저장할 수 있는지 처음에 한 번 해 본다.
    this.change((family) => family);
  }

  get now(): Family {
    return this.family;
  }

  /** 지금 운전하는 사람. 이름 없이 달리면 null */
  get who(): Person | null {
    return driver(this.family);
  }

  /** 창을 닫아도 기록이 남는지 */
  get lasting(): boolean {
    return this.kept;
  }

  /** 다른 탭에서 적은 것을 덮어쓰지 않게 새로 읽어서 바꾼다. 누가 운전하는지는 탭마다 따로이다. */
  change(step: (family: Family) => Family): void {
    const { who } = this.family;
    this.family = step(this.kept ? { ...this.read(), who } : this.family);
    try {
      localStorage.setItem(SAVED, JSON.stringify(this.family));
    } catch {
      this.kept = false;
    }
  }

  private read(): Family {
    try {
      return parse(localStorage.getItem(SAVED));
    } catch {
      return NOBODY;
    }
  }
}

const date = (at: number): string => {
  const day = new Date(at);
  return `${day.getFullYear()}. ${day.getMonth() + 1}. ${day.getDate()}.`;
};

/** 한 가지 방법으로 본 시험을 한 줄로. 아직 보지 않았으면 빈 글자 */
export const summary = ({ taken, passed, best }: Tally): string => (taken ? `${best === null ? '' : `최고 ${best}점 · `}${taken}번 중 ${passed}번 합격` : '');

/** 두 가지 주차의 최고 점수를 한 줄로. 아직 하지 않았으면 빈 글자 */
export const parkSummary = (person: Person): string =>
  (['reverse', 'parallel'] as const)
    .flatMap((kind) => {
      const { taken, best } = tallyPark(person, kind);
      return taken ? [`${KINDS[kind].name.split(' ')[0]} ${best === null ? '실격' : `최고 ${best}점`}`] : [];
    })
    .join(' · ');

/** 가족 대결에서 1위를 한 횟수. 아직 하지 않았으면 빈 글자 */
export function matchSummary(person: Person): string {
  const { taken, won } = tallyMatch(person);
  return taken ? `${taken}번 중 ${won ? `1위 ${won}번` : '아직 1위 없음'}` : '';
}

/** 면허증 사진 자리의 사람 그림 */
export const face = (): SVGSVGElement => icon([{ d: 'M12 3.500a5 5 0 0 1 0 10a5 5 0 0 1 0-10M1.500 24c0-6 4.500-8.500 10.500-8.500s10.500 2.500 10.500 8.500z' }], 0);

/** 면허증에 적는 것. 실전에서 합격하기 전에는 연습 면허이다. */
export function license(person: Person): { learner: boolean; parts: HTMLElement[] } {
  const since = licensed(person);
  const wrong = often(person);
  return {
    learner: since === null,
    parts: [
      el('span', { className: 'band' }, '우리 동네 ', el('b', {}, since === null ? '연습 면허' : '운전 면허')),
      el('span', { className: 'photo' }, face()),
      el('span', { className: 'name' }, el('b', {}, person.name), since === null ? '실전에서 합격하면 운전 면허가 나와요.' : `${date(since)} 합격`),
      ...(['real', 'practice'] as const).map((mode) => el('span', { className: 'line' }, el('i', { className: mode }, MODES[mode].name), summary(tally(person, mode)) || '아직 안 봤어요')),
      ...(person.parks.length ? [el('span', { className: 'line' }, el('i', { className: 'park' }, '주차'), parkSummary(person))] : []),
      ...(person.matches.length ? [el('span', { className: 'line' }, el('i', { className: 'duel' }, '대결'), matchSummary(person))] : []),
      ...(person.exams.length
        ? [el('span', { className: 'often' }, el('small', {}, `자주 틀리는 것 (최근 ${LATELY}번)`), ...(wrong.length ? wrong.map(({ id, count }) => el('span', {}, nameOf(id), el('em', {}, `${count}번`))) : [el('span', {}, '틀린 것이 없어요!')]))]
        : []),
    ],
  };
}

/** 화면을 열 때 정하는 것 */
export interface Asking {
  /** 운전할 사람을 골랐다. */
  done: () => void;
  /** 고르지 않고 돌아갈 곳. 없으면 꼭 골라야 한다. */
  back?: () => void;
}

export class FamilyScreen {
  private readonly root = find('#family');
  private asking: Asking = { done() {} };

  constructor(private readonly book: Book) {}

  open(asking: Asking): void {
    this.asking = asking;
    this.draw();
    this.root.hidden = false;
    this.root.scrollTop = 0;
    // 지난번에 운전한 사람을 바로 고를 수 있게 한다.
    const { people, who } = this.book.now;
    const picks = this.root.querySelectorAll<HTMLElement>('.pick');
    (picks[people.findIndex(({ name }) => name === who)] ?? picks[0] ?? this.root.querySelector('input')).focus();
  }

  hide(): void {
    this.root.hidden = true;
    this.root.replaceChildren();
  }

  /** 고르지 않고 돌아간다. */
  close(): void {
    const { back } = this.asking;
    if (!back) return;
    this.hide();
    back();
  }

  private choose(name: string | null): void {
    this.book.change((family) => (name === null ? { ...family, who: null } : join(family, name)));
    this.hide();
    this.asking.done();
  }

  private draw(): void {
    const { people } = this.book.now;
    this.root.replaceChildren(
      el(
        'div',
        { className: people.length ? 'card wide' : 'card first' },
        el('div', { className: 'title' }, el('h1', {}, '누가 운전할까요?'), this.asking.back ? button('돌아가기', () => this.close()) : null),
        el('ul', { className: 'people' }, ...people.map((person) => this.card(person)), this.blank(people.length > 0)),
        el(
          'div',
          { className: 'foot' },
          button('이름 없이 달리기', () => this.choose(null)),
          el('small', {}, this.book.lasting ? '이름과 기록은 이 컴퓨터의 이 브라우저에만 남아요.' : '이 브라우저는 저장을 막아 두어서, 창을 닫으면 이름과 기록이 사라져요.'),
        ),
      ),
    );
  }

  private card(person: Person): HTMLElement {
    const { name, exams } = person;
    const { learner, parts } = license(person);
    const pick = button('', () => this.choose(name), 'pick');
    pick.append(...parts);
    const card = el('li', { className: learner ? 'license learner' : 'license' }, pick);
    const drop = button('지우기', () => this.ask(card, name, exams.length), 'drop');
    drop.setAttribute('aria-label', `${name} 지우기`);
    card.append(drop);
    return card;
  }

  /** 지우기 전에 한 번 더 묻는다. */
  private ask(card: HTMLElement, name: string, count: number): void {
    const keep = button('그만두기', () => {
      this.draw();
      this.root.querySelector<HTMLElement>('.pick')!.focus();
    });
    const drop = button('지우기', () => {
      this.book.change((family) => leave(family, name));
      this.draw();
      this.root.querySelector<HTMLElement>('.pick, input')!.focus();
    }, 'danger');
    const text = count ? `시험 기록 ${count}개도 함께 지워지고, 되돌릴 수 없어요.` : '아직 시험 기록은 없어요.';
    card.replaceChildren(el('div', { className: 'sure' }, el('p', {}, el('b', {}, name), ' 면허증을 지울까요?'), el('p', {}, text), el('div', {}, keep, drop)));
    keep.focus();
  }

  /** 새 이름을 적는 빈 면허증 */
  private blank(more: boolean): HTMLElement {
    const input = el('input', { type: 'text', placeholder: '예: 아빠', maxLength: LONGEST, autocomplete: 'off', spellcheck: false });
    input.setAttribute('aria-label', '새 이름');
    const form = el('form', {}, el('b', {}, more ? '다른 사람' : '이름이나 별명을 적어 주세요'), input, el('button', { type: 'submit', className: 'main', textContent: '이 이름으로 하기' }));
    form.onsubmit = (event) => {
      event.preventDefault();
      if (tidy(input.value)) this.choose(input.value);
      else input.focus();
    };
    return el('li', { className: 'license blank' }, form);
  }
}

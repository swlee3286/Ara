/** 주차 연습을 고르는 화면과, 다 세운 뒤의 결과. 둘 다 위에서 본 그림을 함께 보여 준다. */
import { BAYS, spotIn, type BayKind } from '../map/lot';
import { FULL, PASS, SLIPS, type Marks, type Story } from '../park/judge';
import { firstDrill, kindOf, Lesson, otherDrill, startOf, type Drill } from '../park/lesson';
import { driver, featPark, tallyPark, type Family, type Park } from '../scoring/records';
import { fillLot } from '../traffic/parked';
import { paintSight, type Look, type Sight } from './bird';
import { clock } from './coach';
import { button, el, find } from './dom';
import { summary } from './family';
import { KINDS } from './mode';

const BOTH = ['reverse', 'parallel'] as const;
/** 시범을 다 본 뒤에 보여 주는 차례 */
const STEPS: Record<BayKind, string[]> = {
  reverse: [
    '노란 칸을 지나 차 뒤가 칸보다 앞에 갈 때까지 가서 멈춰요.',
    '기어를 R에 두고 핸들을 칸 쪽으로 끝까지 돌려요.',
    '그대로 천천히 뒤로 가다가 차가 칸과 나란해지면 핸들을 풀어요.',
    '곧게 뒤로 들어가 고임목 앞에서 멈춰요.',
    '주차 브레이크, 기어 P, 시동 끄기 순서로 마쳐요.',
  ],
  parallel: [
    '노란 칸 앞에 선 차와 나란히 서서 멈춰요.',
    '기어를 R에 두고 핸들을 칸 쪽으로 끝까지 돌려 뒤로 가요.',
    '차가 비스듬히 반쯤 들어가면 핸들을 반대로 끝까지 돌려요.',
    '차 앞까지 들어가 칸과 나란해지면 멈춰요.',
    '주차 브레이크, 기어 P, 시동 끄기 순서로 마쳐요.',
  ],
};

/** 결과에 적을 것 */
export interface Outcome {
  drill: Drill;
  marks: Marks;
  story: Story;
  help: boolean;
  /** 시범을 보인 것인지 */
  demo: boolean;
  /** 다 세운 모습 */
  sight: Sight;
  /** 기록에 남긴 연습과 가족의 기록. 시범이면 null */
  record: { park: Park; family: Family } | null;
}

export interface ParkActions {
  /** 연습을 시작한다. demo이면 시범을 본다. */
  begin: (drill: Drill, demo: boolean) => void;
  /** 처음 화면으로 */
  home: () => void;
  /** 이름 없이 한 연습에 이름을 적는다. */
  sign: () => void;
}

/** 가장 크게 적을 말과 그 까닭 */
export function verdict({ marks: { score, passed, failed }, help, demo }: Pick<Outcome, 'marks' | 'help' | 'demo'>): { kind: 'pass' | 'low' | 'fail' | 'stopped'; title: string; text: string } {
  if (demo) return { kind: 'stopped', title: '시범 끝', text: '이제 직접 해 보세요. 같은 자리에서 시작하고, 할 일을 하나씩 알려 줄게요.' };
  if (failed) return { kind: 'fail', title: '실격', text: '부딪히면 점수와 상관없이 실격이에요. 그래도 끝까지 세워 봤으니 한 번 더 해 보세요.' };
  if (passed) return { kind: 'pass', title: '합격', text: `${score === FULL ? '감점이 하나도 없어요. 아주 잘했어요!' : `${PASS}점 이상이면 합격이에요.`}${help ? ' 이제 도움말을 끄고도 해 보세요.' : ''}` };
  return { kind: 'low', title: '불합격', text: `${PASS}점 이상이어야 합격이에요. ${PASS - score}점이 모자랐어요.` };
}

/** 그림판에 그린다. 크기는 화면에 놓인 뒤에 정해진다. */
function paint(canvas: HTMLCanvasElement, sight: Sight, look: (w: number, h: number) => Look): void {
  requestAnimationFrame(() => {
    const [w, h] = [canvas.clientWidth, canvas.clientHeight];
    if (!w || !h) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    Object.assign(canvas, { width: Math.round(w * ratio), height: Math.round(h * ratio) });
    paintSight(canvas.getContext('2d')!, sight, look(w, h), ratio);
  });
}

/** 결과가 뜬 뒤 이만큼은 Enter를 받지 않는다. 시동을 끄던 키로 넘어가지 않게 한다(1000분의 1초). */
const CALM = 900;
const cm = (m: number): string => `${Math.round(Math.abs(m) * 100)}cm`;

export class ParkScreen {
  private readonly root = find('#park');
  /** 돌아갈 곳. 결과를 보고 있으면 null */
  private back: (() => void) | null = null;

  constructor(
    private readonly actions: ParkActions,
    /** 할 일을 알려 줄지. 다음에 켤 때도 그대로이다. */
    private readonly wish: { help: boolean },
  ) {}

  /** 무엇을 연습할지 고른다. */
  open(family: Family, back: () => void): void {
    this.back = back;
    const me = driver(family);
    const close = button('돌아가기', () => this.close());
    this.draw(
      el(
        'div',
        { className: 'card wide' },
        el('div', { className: 'title' }, el('h1', {}, '주차 연습'), close),
        el('p', {}, `마트 주차장의 노란 칸에 차를 세워요. 100점에서 깎고 ${PASS}점 이상이면 합격이에요.`),
        el('div', { className: 'drills' }, ...BOTH.map((kind) => this.card(kind, me ? summary(tallyPark(me, kind)) : ''))),
        this.helps(),
        this.rules(),
      ),
    );
    this.root.querySelector<HTMLElement>('.drills .main')!.focus();
  }

  /** 고르는 카드. 그림에는 처음 연습하는 칸과 가는 길을 그린다. */
  private card(kind: BayKind, record: string): HTMLElement {
    const drill = firstDrill(kind);
    const bay = BAYS[drill.bay];
    const parked = fillLot(drill.seed, bay);
    const car = { ...startOf(drill), speed: 0, steer: 0, wheel: 0, gear: 'D' as const, brake: 0, engine: true, parking: false, creep: { D: 1, R: 1 } };
    const { coach } = new Lesson(drill, parked.map(({ box }) => box));
    coach.update(car, 0);
    const canvas = el('canvas');
    // 달리는 길이 가로로 놓이게 돌린다.
    const [out, along] = kind === 'reverse' ? [2.9, -1.2] : [-0.2, 1.5];
    paint(canvas, { bay, car, parked, legs: coach.plan?.legs ?? [], behind: null }, (w, h) => ({ p: spotIn(bay, out, along), up: car.heading + Math.PI / 2, scale: w / 20.5, x: w / 2, y: h / 2 }));
    return el(
      'div',
      { className: `drill ${kind}` },
      canvas,
      el('h2', {}, KINDS[kind].name),
      el('p', {}, KINDS[kind].about),
      el('small', {}, record || '아직 안 해 봤어요'),
      el('div', {}, button('해 보기', () => this.actions.begin(drill, false), 'main'), button('시범 보기', () => this.actions.begin(drill, true))),
    );
  }

  /** 도움말을 켜고 끄는 줄 */
  private helps(): HTMLElement {
    const small = el('small');
    const choices = ([[true, '켜기'], [false, '끄기']] as const).map(([on, text]) => {
      const choice = button(text, () => {
        this.wish.help = on;
        mark();
      });
      return [on, choice] as const;
    });
    const mark = () => {
      for (const [on, choice] of choices) choice.setAttribute('aria-pressed', String(on === this.wish.help));
      small.textContent = this.wish.help ? '할 일을 하나씩 알려 주고 위에서 본 그림을 보여 줘요.' : '거울과 후방 카메라만 보고 세워요. 진짜 주차와 같아요.';
    };
    mark();
    return el('div', { className: 'choices' }, el('span', {}, '도움말'), el('div', {}, ...choices.map(([, choice]) => choice)), small);
  }

  private rules(): HTMLElement {
    return el('details', { className: 'rules' }, el('summary', {}, '채점 기준'), el('ul', {}, ...Object.values(SLIPS).map(({ name, rule, only }) => el('li', {}, el('b', {}, only ? `${name} (${KINDS[only].name})` : name), el('span', {}, rule)))));
  }

  /** 다 세운 뒤의 결과 */
  show(outcome: Outcome): void {
    const { drill, marks, story, help, demo, sight, record } = outcome;
    const { begin, home } = this.actions;
    const kind = kindOf(drill);
    const other = kind === 'reverse' ? 'parallel' : 'reverse';
    const { kind: tone, title, text } = verdict(outcome);
    const { bay } = sight;
    this.back = null;
    const heading = el('h1', { tabIndex: -1 }, title);
    const again = () => begin(drill, false);
    const next = () => begin(otherDrill(kind, drill, Math.random), false);
    const alone = () => {
      this.wish.help = false;
      next();
    };
    const show = () => begin(drill, true);
    // 합격했으면 다음 것을, 아니면 같은 것을 다시 해 보게 한다.
    const main = marks.passed && !demo ? button('다른 칸에서 하기', next, 'main') : button(demo ? '직접 해 보기' : '같은 칸 다시', again, 'main');
    const second = demo ? button('시범 다시 보기', show) : !marks.passed ? button('시범 보기', show) : help ? button('도움말 끄고 하기', alone) : button('같은 칸 다시', again);
    const canvas = el('canvas');
    // 세워 둔 차의 앞이 위로 가게 한다.
    paint(canvas, sight, (w, h) => ({ p: bay.p, up: bay.heading, scale: h / (bay.long + 2.6), x: w / 2, y: h / 2 }));
    const { left, right, turn } = marks.fit;
    const gap = (side: string, room: number, line: string) => el('span', { className: `${side} ${room < -0.04 ? 'out' : ''}` }, el('small', {}, `${line}까지`), room < 0 ? `${cm(room)} 넘음` : cm(room));
    const fact = (name: string, value: string) => el('div', {}, el('dt', {}, name), el('dd', {}, value));
    this.draw(
      el(
        'div',
        { className: 'card wide parked' },
        el('figure', {}, canvas, gap('left', left, bay.kind === 'parallel' ? '길 쪽 선' : '왼쪽 선'), gap('right', right, bay.kind === 'parallel' ? '연석' : '오른쪽 선')),
        el(
          'div',
          { className: 'sheet' },
          el(
            'header',
            { className: tone },
            el('small', {}, `${KINDS[kind].name}${demo ? '' : help ? ' · 도움말 보며' : ' · 도움말 없이'}`),
            el('div', {}, heading, el('p', { className: 'score' }, el('b', {}, String(marks.score)), '점')),
            el('p', {}, text),
          ),
          el('dl', {}, fact('걸린 시간', clock(story.seconds)), fact('앞뒤로 바꾼 횟수', `${story.turns}번`), fact('비뚤어진 각도', `${Math.abs((turn * 180) / Math.PI).toFixed(1)}도`)),
          el(
            'div',
            { className: 'notes' },
            ...this.record(record),
            ...(demo ? [el('ol', { className: 'steps' }, ...STEPS[kind].map((text) => el('li', {}, text)))] : []),
            el('ol', {}, ...marks.slips.map(({ id, points, why }) => el('li', {}, el('p', {}, el('b', {}, SLIPS[id].name), el('em', { className: points ? '' : 'fail' }, points ? `−${points}` : '실격'), el('span', {}, why))))),
          ),
        ),
        el('div', { className: 'buttons' }, main, second, button(`${KINDS[other].name} 하기`, () => begin(firstDrill(other), false)), button('처음 화면으로', home)),
      ),
    );
    heading.focus();
    setTimeout(() => document.activeElement === heading && main.focus(), CALM);
  }

  /** 이 연습이 기록에서 어떤 뜻인지 */
  private record(record: Outcome['record']): HTMLElement[] {
    if (!record) return [];
    const { park, family } = record;
    const me = driver(family);
    if (!me) return [el('div', { className: 'record' }, el('p', {}, '이름을 고르면 이 연습이 기록에 남아요.'), button('이름 고르기', this.actions.sign))];
    const { alone, beaten } = featPark(me, park);
    const news = (title: string, text: string) => el('p', { className: 'record new' }, el('b', {}, title), ` ${text}`);
    return [
      ...(alone ? [news('도움말 없이 합격!', '이제 거울과 카메라만 보고도 세울 수 있어요.')] : []),
      ...(beaten === null ? [] : [news('새 최고 점수!', `${me.name}의 ${KINDS[park.kind].name} 최고 점수가 ${beaten}점에서 ${park.score}점이 됐어요.`)]),
    ];
  }

  private draw(card: HTMLElement): void {
    this.root.replaceChildren(card);
    this.root.hidden = false;
    this.root.scrollTop = 0;
  }

  hide(): void {
    this.root.hidden = true;
    this.root.replaceChildren();
  }

  /** 고르지 않고 돌아간다. 결과를 보고 있으면 그대로 둔다. */
  close(): void {
    const { back } = this;
    if (!back) return;
    this.hide();
    back();
  }
}

/** 위에서 본 지도에서 출발 지점이나 네비게이션의 목적지, 시험 코스를 고르는 화면 */
import type { Pose } from '../car/car';
import type { Start, Starts } from '../car/start';
import { gradeOf, spaced, type Course } from '../course/course';
import type { Goal } from '../course/guide';
import type { Route } from '../course/route';
import { along, centroid, compass, dist } from '../map/geom';
import { MapPainter } from '../map/plan';
import type { MapData, Pt } from '../map/types';
import { View } from '../map/view';
import { button, el, find } from './dom';
import { MODES, type Mode } from './mode';
import { meters } from './navi';

interface Spot {
  name: string;
  kind: string;
  p: Pt;
}

const LABELS = { station: '역', school: '학교', apartment: '아파트', public: '관공서', park: '공원', peak: '산' };

/** 이름으로 찾을 수 있는 곳. 같은 이름은 한 번만 넣는다. */
function spotsOf(map: MapData): Spot[] {
  const spots = new Map<string, Spot>();
  const add = (name: string, kind: string, p: Pt) => {
    if (name && !spots.has(name)) spots.set(name, { name, kind, p });
  };
  for (const l of map.labels) add(l.name, LABELS[l.kind], l.p);
  for (const j of map.junctions) if (j.named && j.kind === 'cross') add(j.name, '교차로', [j.p[0], j.p[1]]);
  for (const road of [...map.roads].sort((a, b) => b.length - a.length)) {
    const { p } = along(road.pts, road.length / 2);
    add(road.name, '도로', [p[0], p[1]]);
  }
  for (const a of map.areas) if (a.name && a.kind === 'apartment') add(a.name, '아파트', centroid(a.pts));
  for (const place of map.places) add(place.name, place.kind === 'subway' ? '출입구' : '가게', place.p);
  for (const b of map.buildings) if (!/^\d+동?$/.test(b.name)) add(b.name, '건물', centroid(b.pts));
  for (const stop of map.busStops) add(stop.name, '정류장', stop.p);
  return [...spots.values()];
}

/** 고른 목적지와 거기까지 가는 길 */
export interface Trip {
  goal: Goal;
  route: Route;
  /** 누른 자리에서 목적지까지의 거리(m). 길이 이어지지 않는 곳을 누르면 멀어진다. */
  off: number;
}

export interface PickerActions {
  /** 출발 지점을 정했을 때 */
  start: (start: Start) => void;
  /** 지금 자리에서 그곳까지 가는 길을 찾는다. 갈 수 없으면 null */
  plan: (p: Pt, name: string) => Trip | null;
  /** 목적지를 정했을 때 */
  goal: (trip: Trip) => void;
  /** 시험 코스를 새로 하나 만든다. 출발 지점에서 만들 수 없으면 null */
  another: () => Course | null;
  /** 번호로 시험 코스를 찾는다. 없는 번호면 null */
  find: (number: string) => Course | null;
  /** 이 코스를 가장 잘 달린 가족. 아직 없으면 빈 글자 */
  champion: (number: string) => string;
  /** 연습이나 실전을 할 시험 코스를 정했을 때 */
  course: (course: Course, mode: Mode) => void;
  /** 시험 코스를 고르다가 출발 지점을 바꾸려 할 때 */
  move: () => void;
  cancel: () => void;
}

const PLACES = '역, 아파트, 학교, 도로 이름으로 찾기';
const TITLES = {
  start: ['어디에서 출발할까요?', '지도에서 도로를 누르세요. 끌면 움직이고 휠로 확대합니다.', PLACES],
  goal: ['어디로 갈까요?', '지도에서 갈 곳을 누르거나 이름으로 찾으세요.', PLACES],
  course: ['시험 코스 고르기', '파란 길을 따라 달립니다. 번호가 같으면 코스도 같으니 가족과 번호를 나누면 같은 코스로 겨룰 수 있어요.', '코스 번호로 찾기'],
} as const;
/** 갖추지 못한 조건을 알리는 말. 코스의 단계(gradeOf)로 찾는다. */
const LACKING = ['', '이 근처에서는 3~5km인 코스가 없어 길이가 달라요.', '이 근처에서는 차로를 바꿀 곳이 적어요.', '이 근처에서는 신호 교차로가 적어요.'];

const plain = (text: string): string => text.replace(/\s+/g, '').toLowerCase();
const digitsOf = (text: string): string => text.replace(/\D/g, '');

export class Picker {
  private readonly root = find('#picker');
  private readonly canvas = el('canvas', {});
  private readonly painter: MapPainter;
  private readonly view: View;
  private readonly arrow = el('div', { className: 'marker start', hidden: true });
  private readonly here = el('div', { className: 'marker here', hidden: true });
  private readonly flag = el('div', { className: 'flag', hidden: true, textContent: '도착' });
  private readonly title = el('h1');
  private readonly hint = el('p');
  private readonly input = el('input', { type: 'search', autocomplete: 'off' });
  private readonly results = el('ul', { className: 'results' });
  private readonly card = el('div', { className: 'chosen' });
  private readonly cancel: HTMLButtonElement;
  private spots: Spot[] | null = null;
  private mode: keyof typeof TITLES = 'start';
  private start: Start | null = null;
  /** 도착하는 곳과 거기까지 가는 길 */
  private end: Pt | null = null;
  private course: Course | null = null;
  /** 시험 코스로 연습을 할지 실전을 할지 */
  private exam: Mode = 'practice';
  private go = '';
  /** 최근에 달린 코스. 새것부터 */
  private recent: readonly Course[] = [];
  private car: Pose | null = null;
  private ratio = 1;
  private queued = false;
  /** 화면을 처음 열어 크기가 정해지면 할 일 */
  private first: (() => void) | null = null;

  constructor(
    private readonly map: MapData,
    private readonly starts: Starts,
    private readonly actions: PickerActions,
  ) {
    this.painter = new MapPainter(this.canvas, map);
    const area = el('div', { className: 'plan' }, this.canvas, this.here, this.arrow, this.flag);
    this.view = new View(this.canvas, [map.bounds[2], map.bounds[3]], () => this.redraw(), (s) => this.choose(this.view.toMap(s)));
    this.cancel = button('돌아가기', () => actions.cancel(), 'back');
    const zoom = (factor: number) => () => this.view.zoomAt([this.view.width / 2, this.view.height / 2], factor);
    this.root.append(
      area,
      el(
        'header',
        {},
        this.title,
        this.hint,
        el('div', { className: 'search' }, this.input, this.results),
      ),
      el('div', { className: 'zoom' }, button('+', zoom(1.6)), button('−', zoom(1 / 1.6)), button('전체', () => this.view.showAll())),
      this.card,
      this.cancel,
    );
    this.input.oninput = () => (this.mode === 'course' ? this.lookUp() : this.search());
    this.input.onkeydown = (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      // 다음 화면으로 넘어갈 때 같은 Enter로 시동이 걸리거나 그 화면의 버튼까지 눌리지 않게 한다.
      e.stopPropagation();
      e.preventDefault();
      const touring = this.mode === 'course';
      // 번호를 적다 말았거나 잘못 적었으면 시작하지 않는다.
      if (touring && this.input.value && digitsOf(this.input.value) !== this.course?.number) return;
      // 찾은 것이 있으면 맨 위의 것을 고르고, 이미 골랐으면 그대로 시작한다.
      const found = touring ? null : this.results.querySelector('button');
      (found ?? this.card.querySelector<HTMLButtonElement>('.main'))?.click();
    };
    new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (!width || !height) return;
      this.ratio = Math.min(2, window.devicePixelRatio || 1);
      this.canvas.width = Math.round(width * this.ratio);
      this.canvas.height = Math.round(height * this.ratio);
      this.view.resize(width, height);
      this.first?.();
      this.first = null;
      this.redraw();
    }).observe(area);
  }

  /** 지도를 옮긴다. 아직 화면의 크기를 모르면 알게 될 때까지 기다린다. */
  private aim(move: () => void): void {
    if (this.view.width > 1) requestAnimationFrame(move);
    else this.first = move;
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  private show(mode: keyof typeof TITLES, car: Pose | null, cancellable: boolean): void {
    this.root.hidden = false;
    this.mode = mode;
    this.car = car;
    this.cancel.hidden = !cancellable;
    [this.title.textContent, this.hint.textContent, this.input.placeholder] = TITLES[mode];
    this.input.value = '';
    this.results.replaceChildren();
    this.start = this.end = this.course = null;
  }

  /** 출발 지점을 고른다. car가 있으면 지금 자리도 보여 준다. */
  open(start: Start | null, car: Pose | null, cancellable: boolean): void {
    this.show('start', car, cancellable);
    this.set(start);
    const look = car ?? start;
    if (look) this.aim(() => this.view.jump({ x: look.x, y: look.y, k: Math.max(1.1, this.view.camera.k) }));
  }

  /** 목적지를 고른다. 이미 정해 둔 곳이 있으면 거기까지 가는 길부터 보여 준다. */
  seek(goal: Pick<Goal, 'p' | 'name'> | null, car: Pose): void {
    this.show('goal', car, true);
    this.head(goal && this.actions.plan(goal.p, goal.name), goal !== null);
    this.aim(() => (this.end ? this.showRoute() : this.view.jump({ x: car.x, y: car.y, k: 0.45 })));
    this.input.focus();
  }

  /** 연습이나 실전, 가족 대결(duel)을 할 시험 코스를 고른다. 새로 만든 코스를 먼저 보여 준다. */
  tour(recent: readonly Course[], mode: Mode, duel = false): void {
    this.exam = mode;
    this.go = duel ? '이 코스로 대결하기' : MODES[mode].go;
    this.show('course', null, true);
    this.title.textContent = `${duel ? '가족 대결' : MODES[mode].name}: ${TITLES.course[0]}`;
    this.recent = recent;
    this.offer(this.actions.another());
    this.listRecent();
    this.card.querySelector<HTMLButtonElement>('.main')?.focus();
  }

  /** 길 전체가 글상자들 사이에 보이게 한다. */
  private showRoute(): void {
    const { route } = this.painter;
    const wide = this.view.width > 900;
    if (route) this.view.fit(route, [wide ? 60 : 200, 70, 130, wide ? 420 : 60]);
  }

  close(): void {
    this.root.hidden = true;
  }

  private choose(p: Pt, name = ''): void {
    if (this.mode === 'goal') {
      this.head(this.actions.plan(p, name), true);
      return;
    }
    const start = this.mode === 'start' ? this.starts.near(p) : null;
    if (start) this.set(start);
  }

  /** 시험 코스 하나를 보여 준다. */
  private offer(course: Course | null): void {
    const { actions } = this;
    this.course = course;
    this.start = course?.start ?? null;
    this.end = course?.goal.p ?? null;
    this.painter.route = course?.route.path ?? null;
    if (!course) {
      this.card.replaceChildren(el('p', {}, '여기서는 시험 코스를 만들 수 없어요. 큰길과 가까운 곳에서 출발해 주세요.'), button('출발 지점 바꾸기', actions.move, 'main'));
    } else {
      const { number, start, route, facts } = course;
      const lacking = LACKING[gradeOf(course)[0]];
      const champion = actions.champion(number);
      const uturn = facts.uturn ? ` · 유턴 ${facts.uturn}번` : '';
      this.card.replaceChildren(
        el(
          'p',
          {},
          '코스 ',
          el('b', { className: 'number' }, spaced(number)),
          ` ${meters(route.length)} · 약 ${Math.max(1, Math.round(route.seconds / 60))}분`,
          el('small', {}, `${this.map.roads[start.road].name || '이름 없는 길'}에서 출발`),
          el('small', {}, `좌회전 ${facts.left}번 · 우회전 ${facts.right}번${uturn} · 신호 교차로 ${facts.signals}곳 · 차로 변경 ${facts.changes}번`),
          lacking !== '' && el('small', {}, lacking),
          champion !== '' && el('small', { className: 'champion' }, champion),
        ),
        button('다른 코스', () => {
          this.input.value = '';
          this.offer(actions.another() ?? course);
          this.listRecent();
          // 키보드로 고를 때 거푸 누를 수 있게 한다.
          this.card.querySelector('button')?.focus();
        }),
        button(this.go, () => actions.course(course, this.exam), 'main'),
      );
      this.aim(() => this.showRoute());
    }
    this.redraw();
  }

  private listRecent(): void {
    const rows = this.recent.map((course) => {
      const row = button(spaced(course.number), () => {
        this.input.value = '';
        this.offer(course);
      });
      row.append(el('small', {}, `${this.map.roads[course.start.road].name || '이름 없는 길'} · ${meters(course.route.length)}`));
      return el('li', {}, row);
    });
    this.results.replaceChildren(...(rows.length ? [el('li', { className: 'none' }, '최근에 달린 코스'), ...rows] : []));
  }

  /** 적은 번호의 코스를 보여 준다. */
  private lookUp(): void {
    const digits = digitsOf(this.input.value);
    if (!this.input.value) this.listRecent();
    else if (digits.length < 8) this.results.replaceChildren(el('li', { className: 'none' }, '숫자 여덟 개를 모두 적어 주세요.'));
    else {
      const course = this.actions.find(digits);
      this.results.replaceChildren(...(course ? [] : [el('li', { className: 'none' }, '없는 번호예요. 숫자를 다시 확인해 주세요.')]));
      if (course) this.offer(course);
    }
  }

  /** 목적지와 거기까지 가는 길을 보여 준다. */
  private head(trip: Trip | null, asked: boolean): void {
    this.end = trip?.goal.p ?? null;
    this.painter.route = trip?.route.path ?? null;
    if (!trip) {
      this.card.replaceChildren(el('p', {}, asked ? '지금 자리에서 그곳으로 가는 길을 찾지 못했어요.' : '아직 고르지 않았어요.'));
    } else {
      const { length, seconds } = trip.route;
      this.card.replaceChildren(
        el(
          'p',
          {},
          el('b', {}, trip.goal.name),
          ` ${meters(length)} · 약 ${Math.max(1, Math.round(seconds / 60))}분`,
          trip.off > 200 && el('small', {}, '그곳까지는 길이 이어지지 않아 가장 가까운 곳으로 안내해요.'),
        ),
        button('안내 시작', () => this.actions.goal(trip), 'main'),
      );
    }
    this.redraw();
  }

  private set(start: Start | null): void {
    this.start = start;
    this.painter.route = this.end = null;
    if (!start) {
      this.card.replaceChildren(el('p', {}, '아직 고르지 않았어요.'));
    } else {
      const other = this.starts.opposite(start);
      const turn = button('반대 방향으로', () => this.set(other));
      turn.disabled = !other;
      this.card.replaceChildren(
        el('p', {}, el('b', {}, this.map.roads[start.road].name || '이름 없는 길'), ` ${compass(start.heading)}으로 출발`),
        turn,
        button('여기로 정하기', () => this.actions.start(start), 'main'),
      );
    }
    this.redraw();
  }

  private search(): void {
    this.spots ??= spotsOf(this.map);
    const word = plain(this.input.value);
    const found = word
      ? this.spots
          .map((spot) => ({ spot, at: plain(spot.name).indexOf(word) }))
          .filter(({ at }) => at >= 0)
          .sort((a, b) => a.at - b.at || a.spot.name.length - b.spot.name.length)
          .slice(0, 8)
      : [];
    this.results.replaceChildren(
      ...found.map(({ spot }) => {
        const row = button('', () => {
          this.results.replaceChildren();
          this.input.value = spot.name;
          this.choose(spot.p, spot.name);
          if (this.end) this.showRoute();
          else this.view.flyTo(spot.p, 1.6);
        });
        row.append(spot.name, el('small', {}, spot.kind));
        return el('li', {}, row);
      }),
    );
    if (word && !found.length) this.results.replaceChildren(el('li', { className: 'none' }, '찾는 이름이 지도에 없어요.'));
  }

  private redraw(): void {
    if (this.queued || !this.isOpen) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      this.painter.draw(this.view, this.ratio);
      this.pin(this.arrow, this.start);
      this.pin(this.here, this.car);
      this.flag.hidden = !this.end;
      if (this.end) {
        const [x, y] = this.view.toScreen(this.end);
        this.flag.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
      }
    });
  }

  private pin(marker: HTMLElement, at: Pose | null): void {
    // 지금 자리와 출발 지점이 같으면 하나만 보인다.
    marker.hidden = !at || (marker === this.here && !!this.start && dist([this.start.x, this.start.y], [at.x, at.y]) < 1);
    if (!at) return;
    const [x, y] = this.view.toScreen([at.x, at.y]);
    marker.style.transform = `translate(${x}px, ${y}px) rotate(${-at.heading}rad)`;
  }
}

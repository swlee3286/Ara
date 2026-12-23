/** 위에서 본 지도에서 출발 지점이나 네비게이션의 목적지를 고르는 화면 */
import type { Pose } from '../car/car';
import type { Start, Starts } from '../car/start';
import type { Goal } from '../course/guide';
import type { Route } from '../course/route';
import { along, centroid, compass, dist } from '../map/geom';
import { MapPainter } from '../map/plan';
import type { MapData, Pt } from '../map/types';
import { View } from '../map/view';
import { button, el, find } from './dom';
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
  cancel: () => void;
}

const TITLES = {
  start: ['어디에서 출발할까요?', '지도에서 도로를 누르세요. 끌면 움직이고 휠로 확대합니다.'],
  goal: ['어디로 갈까요?', '지도에서 갈 곳을 누르거나 이름으로 찾으세요.'],
} as const;

const plain = (text: string): string => text.replace(/\s+/g, '').toLowerCase();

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
  private readonly input = el('input', { type: 'search', placeholder: '역, 아파트, 학교, 도로 이름으로 찾기', autocomplete: 'off' });
  private readonly results = el('ul', { className: 'results' });
  private readonly card = el('div', { className: 'chosen' });
  private readonly cancel: HTMLButtonElement;
  private spots: Spot[] | null = null;
  private mode: keyof typeof TITLES = 'start';
  private start: Start | null = null;
  private trip: Trip | null = null;
  private car: Pose | null = null;
  private ratio = 1;
  private queued = false;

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
    this.input.oninput = () => this.search();
    this.input.onkeydown = (e) => {
      // 찾은 것이 있으면 맨 위의 것을 고르고, 이미 골랐으면 그대로 시작한다.
      if (e.key === 'Enter' && !e.isComposing) (this.results.querySelector('button') ?? this.card.querySelector<HTMLButtonElement>('.main'))?.click();
    };
    new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (!width || !height) return;
      this.ratio = Math.min(2, window.devicePixelRatio || 1);
      this.canvas.width = Math.round(width * this.ratio);
      this.canvas.height = Math.round(height * this.ratio);
      this.view.resize(width, height);
      this.redraw();
    }).observe(area);
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  private show(mode: keyof typeof TITLES, car: Pose | null, cancellable: boolean): void {
    this.root.hidden = false;
    this.mode = mode;
    this.car = car;
    this.cancel.hidden = !cancellable;
    [this.title.textContent, this.hint.textContent] = TITLES[mode];
    this.input.value = '';
    this.results.replaceChildren();
    this.start = this.trip = null;
  }

  /** 출발 지점을 고른다. car가 있으면 지금 자리도 보여 준다. */
  open(start: Start | null, car: Pose | null, cancellable: boolean): void {
    this.show('start', car, cancellable);
    this.set(start);
    const look = car ?? start;
    if (look) requestAnimationFrame(() => this.view.jump({ x: look.x, y: look.y, k: Math.max(1.1, this.view.camera.k) }));
  }

  /** 목적지를 고른다. 이미 정해 둔 곳이 있으면 거기까지 가는 길부터 보여 준다. */
  seek(goal: Goal | null, car: Pose): void {
    this.show('goal', car, true);
    this.head(goal && this.actions.plan(goal.p, goal.name), goal !== null);
    requestAnimationFrame(() => (this.trip ? this.view.fit(this.trip.route.path, 130) : this.view.jump({ x: car.x, y: car.y, k: 0.45 })));
    this.input.focus();
  }

  close(): void {
    this.root.hidden = true;
  }

  private choose(p: Pt, name = ''): void {
    if (this.mode === 'goal') {
      this.head(this.actions.plan(p, name), true);
      return;
    }
    const start = this.starts.near(p);
    if (start) this.set(start);
  }

  /** 목적지와 거기까지 가는 길을 보여 준다. */
  private head(trip: Trip | null, asked: boolean): void {
    this.trip = trip;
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
    this.painter.route = null;
    if (!start) {
      this.card.replaceChildren(el('p', {}, '아직 고르지 않았어요.'));
    } else {
      const other = this.starts.opposite(start);
      const turn = button('반대 방향으로', () => this.set(other));
      turn.disabled = !other;
      this.card.replaceChildren(
        el('p', {}, el('b', {}, this.map.roads[start.road].name || '이름 없는 길'), ` ${compass(start.heading)}으로 출발`),
        turn,
        button('여기서 출발', () => this.actions.start(start), 'main'),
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
          if (this.trip) this.view.fit(this.trip.route.path, 130);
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
      this.flag.hidden = !this.trip;
      if (this.trip) {
        const [x, y] = this.view.toScreen(this.trip.goal.p);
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

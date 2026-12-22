/** 옆 패널(휴대폰에서는 아래쪽): 확인할 곳, 추정한 도로, 보는 법, 누른 곳 설명 */
import { compass } from '../map/geom';
import { totalLanes, type Selection } from '../map/plan';
import { COLORS } from '../map/plan-style';
import type { Junction, MapData, Road, Source } from '../map/types';
import { CHECK_GROUPS, ROAD_CLASSES, SOURCE_NAMES, TURN_NAMES } from './style';
import type { BlockedTurn, Check, CheckKind, Estimate, Review } from './types';

export interface PanelActions {
  openCheck: (index: number) => void;
  openEstimate: (estimate: Estimate) => void;
  toggleBuildings: (show: boolean) => void;
  close: () => void;
}

type Child = Node | string | null | false;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c): c is Node | string => c !== null && c !== false));
  return node;
}

const meters = (m: number): string => (m >= 1000 ? `${(m / 1000).toFixed(1)}km` : `${Math.round(m)}m`);

const BLOCK_REASONS: Record<BlockedTurn['why'], string> = {
  restriction: '지도에 금지 표시',
  slip: '옆 우회전 길로 감',
  centerline: '신호등이 없는 큰길이라 중앙선을 넘을 수 없음',
  sharp: '너무 급하게 꺾임',
};

/** 파일로 열면 클립보드 기능이 막혀 있을 수 있어 옛 방식도 준비한다. */
async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const box = el('textarea', { value: text });
    document.body.append(box);
    box.select();
    const ok = document.execCommand('copy');
    box.remove();
    return ok;
  }
}

function codeRow(label: string, code: string): HTMLElement {
  const button = el('button', { type: 'button', className: 'copy', textContent: '복사' });
  button.onclick = async () => {
    button.textContent = (await copy(code)) ? '복사됨' : '복사 안 됨';
    setTimeout(() => (button.textContent = '복사'), 1500);
  };
  return el('p', { className: 'code' }, `${label} `, el('b', {}, code), button);
}

const TABS = { checks: '확인할 곳', guesses: '추정한 도로', help: '보는 법' } as const;
type Tab = keyof typeof TABS;

export class Panel {
  private tab: Tab = 'checks';
  private detail: HTMLElement | null = null;
  private showBuildings = true;
  private readonly root = document.querySelector<HTMLElement>('#panel')!;
  private readonly tabs = document.querySelector<HTMLElement>('#tabs')!;
  private readonly content = document.querySelector<HTMLElement>('#content')!;
  private readonly fold = document.querySelector<HTMLButtonElement>('#fold')!;
  private readonly scroll = { checks: 0, guesses: 0, help: 0 };

  constructor(
    private readonly map: MapData,
    private readonly review: Review,
    private readonly actions: PanelActions,
  ) {
    this.fold.onclick = () => this.open(!this.root.classList.contains('open'));
    this.open(false);
    this.render();
  }

  open(open: boolean): void {
    this.root.classList.toggle('open', open);
    this.fold.textContent = open ? '접기' : '목록 열기';
    this.fold.setAttribute('aria-expanded', String(open));
  }

  private render(): void {
    this.tabs.replaceChildren(
      ...(Object.keys(TABS) as Tab[]).map((tab) => {
        const count = tab === 'checks' ? ` ${this.review.checks.length}` : '';
        const button = el('button', { type: 'button', textContent: TABS[tab] + count });
        button.setAttribute('aria-pressed', String(tab === this.tab && !this.detail));
        button.onclick = () => {
          this.tab = tab;
          this.detail = null;
          this.actions.close();
          this.open(true);
          this.render();
        };
        return button;
      }),
    );
    if (this.detail) {
      this.content.replaceChildren(this.detail);
      this.content.scrollTop = 0;
      return;
    }
    const views = { checks: () => this.checks(), guesses: () => this.guesses(), help: () => this.help() };
    this.content.replaceChildren(...views[this.tab]());
    this.content.scrollTop = this.scroll[this.tab];
    this.content.onscroll = () => {
      if (!this.detail) this.scroll[this.tab] = this.content.scrollTop;
    };
  }

  private checks(): HTMLElement[] {
    const groups = new Map<CheckKind, [Check, number][]>();
    this.review.checks.forEach((c, i) => groups.set(c.kind, [...(groups.get(c.kind) ?? []), [c, i]]));
    return [...groups].map(([kind, list]) => {
      const { title, help } = CHECK_GROUPS[kind];
      return el(
        'section',
        { className: 'group' },
        el('h2', {}, title, el('span', {}, ` ${list.length}곳`)),
        el('p', { className: 'help' }, help),
        el(
          'ul',
          {},
          ...list.map(([check, i]) => {
            const row = el(
              'button',
              { type: 'button', className: 'row' },
              el('i', {}, String(i + 1)),
              el('span', {}, el('b', {}, check.title), check.why ? el('small', {}, check.why) : null),
            );
            row.onclick = () => this.actions.openCheck(i);
            return el('li', {}, row);
          }),
        ),
      );
    });
  }

  private guesses(): HTMLElement[] {
    const { estimates } = this.review;
    const big = (e: Estimate) => e.cls === 'secondary' || e.cls === 'tertiary';
    const table = (title: string, rows: Estimate[]) =>
      el(
        'section',
        { className: 'group' },
        el('h2', {}, title),
        el(
          'ul',
          {},
          ...rows.map((e) => {
            const value = (text: string, unit: string, guessed: number) => {
              const share = guessed / e.length;
              return el(
                'small',
                {},
                `${unit} ${text}`,
                share > 0.05 ? el('em', {}, share > 0.95 ? '모두 추정' : `${meters(guessed)} 추정`) : null,
              );
            };
            const row = el(
              'button',
              { type: 'button', className: 'row' },
              el(
                'span',
                {},
                el('b', {}, e.name || `이름 없는 ${ROAD_CLASSES[e.cls]}`, el('span', {}, ` ${meters(e.length)}`)),
                value(`${e.laneText}차로`, '왕복', e.lanes),
                value(e.speedText, '시속', e.speed),
              ),
            );
            row.onclick = () => this.actions.openEstimate(e);
            return el('li', {}, row);
          }),
        ),
      );
    const guessed = estimates.filter((e) => e.lanes + e.speed > 0);
    return [
      el(
        'p',
        { className: 'help' },
        '지도에 값이 없어 규칙으로 정한 도로입니다. 추정한 길이가 긴 것부터 나옵니다. 실제와 다르면 도로 이름과 맞는 값을 알려 주세요.',
      ),
      table('큰 도로', guessed.filter(big)),
      table('작은 도로와 동네 길', guessed.filter((e) => !big(e) && e.length >= 400)),
    ];
  }

  private help(): HTMLElement[] {
    const item = (mark: Child, text: string) => el('li', { className: 'legend' }, mark, text);
    const swatch = (color: string, className = 'swatch') => {
      const box = el('i', { className });
      box.style.setProperty('--c', color);
      return box;
    };
    const buildings = el('input', { type: 'checkbox', checked: this.showBuildings });
    buildings.onchange = () => {
      this.showBuildings = buildings.checked;
      this.actions.toggleBuildings(buildings.checked);
    };
    const { all, children } = this.review.zones;
    return [
      el(
        'section',
        { className: 'group' },
        el('h2', {}, '조작'),
        el(
          'ul',
          { className: 'plain' },
          el('li', {}, '끌면 움직이고, 두 손가락이나 마우스 휠로 확대합니다.'),
          el('li', {}, '도로나 교차로를 누르면 값과 번호, 갈 수 있는 방향이 나옵니다.'),
          el('li', {}, '크게 확대하면 차선, 정지선, 횡단보도, 차로별 화살표가 보입니다.'),
        ),
      ),
      el(
        'section',
        { className: 'group' },
        el('h2', {}, '표시'),
        el(
          'ul',
          { className: 'plain' },
          item(swatch(COLORS.check, 'dot'), '확인할 곳 번호'),
          item(el('i', { className: 'signal' }), '신호등. 노란 테두리는 추정한 신호등'),
          item(swatch(COLORS.zone), `어린이보호구역 (${meters(all)}, 시속 30)`),
          item(swatch(COLORS.construction), '공사 중이라 뺀 도로'),
          item(swatch('#a9b1ba', 'swatch dashed'), '지하차도와 터널'),
          item(swatch('#2f7fd6', 'dot'), '버스정류장'),
        ),
        el(
          'p',
          { className: 'help' },
          `어린이보호구역은 모든 학교와 유치원 둘레 100m로 정했습니다. 초등학교와 유치원만 치면 ${meters(children)}입니다.`,
        ),
        el('label', {}, buildings, ' 건물 보기'),
      ),
    ];
  }

  showDetail(selection: Selection, check: number | null): void {
    const parts: HTMLElement[] = [];
    if (check !== null) {
      const { kind, title, why } = this.review.checks[check];
      parts.push(
        el(
          'div',
          { className: 'notice' },
          el('i', {}, String(check + 1)),
          el('span', {}, el('b', {}, `${CHECK_GROUPS[kind].title}: ${title}`), why ? el('small', {}, why) : null),
          el('small', {}, CHECK_GROUPS[kind].help),
        ),
      );
    }
    if (selection.junction !== undefined) parts.push(this.junction(this.map.junctions[selection.junction]));
    else if (selection.road !== undefined) parts.push(this.road(this.map.roads[selection.road]));
    const back = el('button', { type: 'button', className: 'back', textContent: '← 목록으로' });
    back.onclick = () => {
      this.detail = null;
      this.actions.close();
      this.render();
    };
    this.detail = el('div', { className: 'detail' }, back, ...parts);
    this.open(true);
    this.render();
  }

  hideDetail(): void {
    if (!this.detail) return;
    this.detail = null;
    this.render();
  }

  private junction(j: Junction): HTMLElement {
    const { lanes, turns } = this.map;
    const kinds = { cross: '교차로', merge: '합류·분기점', split: '왕복 도로가 나뉘는 곳', joint: '도로가 이어지는 곳', end: '막다른 길', edge: '지도 끝' };
    const signal =
      j.kind !== 'cross'
        ? ''
        : j.signal === null
          ? ' · 신호등 없음'
          : j.signal === 'osm'
            ? ' · 신호등 있음'
            : j.signal === 'rule'
              ? ' · 신호등 추정'
              : ' · 신호등 직접 넣음';
    const rows: HTMLElement[] = [];
    for (const arm of j.arms) {
      if (arm.in < 0) continue;
      const can = new Set(turns.filter((t) => t.junction === j.id && lanes[t.from].road === arm.in).map((t) => t.kind));
      const blocked = this.review.blocked.filter((b) => b.junction === j.id && b.from === arm.in && b.why !== 'slip');
      const names = (['left', 'straight', 'right', 'uturn', 'merge'] as const).filter((k) => can.has(k)).map((k) => TURN_NAMES[k]);
      const reasons = [...new Set(blocked.map((b) => `${TURN_NAMES[b.kind]} 안 됨: ${BLOCK_REASONS[b.why]}`))];
      rows.push(
        el(
          'li',
          {},
          el('b', {}, `${compass(arm.angle)} ${arm.name || '이름 없는 길'}에서`),
          el('span', {}, names.join(', ') || '갈 수 있는 방향 없음'),
          ...reasons.map((r) => el('small', {}, r)),
        ),
      );
    }
    return el(
      'div',
      {},
      el('h2', {}, j.name),
      el('p', { className: 'help' }, kinds[j.kind] + signal),
      j.kind === 'cross' || j.kind === 'merge' ? el('ul', { className: 'moves' }, ...rows) : null,
      j.osm.length ? codeRow('교차로 번호', j.osm[0]) : null,
    );
  }

  private road(road: Road): HTMLElement {
    const lanes = road.oneway && !road.dual ? `한 방향 ${road.lanes[0]}차로` : `왕복 ${totalLanes(road)}차로`;
    const src = (s: Source) => el('small', {}, SOURCE_NAMES[s]);
    const structures = { ground: '', bridge: '다리', tunnel: '터널이나 지하차도' };
    const notes = [
      road.link ? '연결로' : '',
      road.dual ? `왕복 분리 도로(반대쪽 차도와 ${Math.round(road.dual)}m)` : '',
      road.shared ? '1차로를 양방향이 함께 씀' : '',
      road.zones.length ? `어린이보호구역 ${meters(road.zones.reduce((s, [a, b]) => s + b - a, 0))}` : '',
      road.course ? '' : '지도 밖으로만 이어져 코스에서 제외',
    ].filter(Boolean);
    return el(
      'div',
      {},
      el('h2', {}, road.name || '이름 없는 길'),
      el('p', { className: 'help' }, `${ROAD_CLASSES[road.cls]} · ${meters(road.length)}${notes.map((n) => ` · ${n}`).join('')}`),
      ...road.spans.map((span) =>
        el(
          'div',
          { className: 'span' },
          el('p', {}, el('b', {}, lanes), src(span.lanesSrc)),
          el('p', {}, el('b', {}, `시속 ${span.speed}`), src(span.speedSrc)),
          structures[span.structure] ? el('p', {}, el('b', {}, structures[span.structure])) : null,
          codeRow('구간 번호', span.way),
        ),
      ),
    );
  }
}

/** 1단계 확인 화면: map.json을 위에서 본 그대로 그려 사람이 실제와 견주어 본다. */
import mapText from '../../map.json?raw';
import reviewText from '../../map-review.json?raw';
import { distToPolygon, nearest } from '../map/geom';
import { widthOf } from '../map/marks';
import { MapPainter, type Selection } from '../map/plan';
import { GUESS_STEPS, LANE_STEPS, SPEED_STEPS, type Mode } from '../map/plan-style';
import type { MapData, Pt } from '../map/types';
import { View } from '../map/view';
import { Panel } from './panel';
import { MODES } from './style';
import type { Review } from './types';

const map = JSON.parse(mapText) as MapData;
const review = JSON.parse(reviewText) as Review;
const find = <T extends Element>(selector: string): T => document.querySelector<T>(selector)!;

const canvas = find<HTMLCanvasElement>('#map canvas');
const painter = new MapPainter(canvas, map, review.checks);
find('#credit').textContent = map.attribution;

let queued = false;
let ratio = 1;
function redraw(): void {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    painter.draw(view, ratio);
  });
}

const view = new View(canvas, [map.bounds[2], map.bounds[3]], redraw, tap);

const panel = new Panel(map, review, {
  openCheck,
  openEstimate(estimate) {
    setMode('guess');
    view.flyTo(estimate.p, 0.6);
  },
  toggleBuildings(show) {
    painter.showBuildings = show;
    redraw();
  },
  close: () => select({}),
});

function select(selection: Selection): void {
  painter.selection = selection;
  redraw();
}

function openCheck(index: number): void {
  const check = review.checks[index];
  const selection = check.junction >= 0 ? { junction: check.junction } : {};
  select(selection);
  panel.showDetail(selection, index);
  // 패널이 열려 지도 크기가 바뀐 다음에 옮긴다.
  requestAnimationFrame(() => view.flyTo(check.p, { construction: 0.5, gap: 4, overpass: 3 }[check.kind as string] ?? 4.5));
}

/** 누른 곳에서 번호, 교차로, 도로 순서로 찾는다. */
function tap(screen: Pt): void {
  const marker = review.checks.findIndex((c) => {
    const s = view.toScreen(c.p);
    return Math.hypot(s[0] - screen[0], s[1] - screen[1]) < 14;
  });
  if (marker >= 0) {
    openCheck(marker);
    return;
  }
  const p = view.toMap(screen);
  const reach = 10 / view.camera.k;
  const junction = map.junctions.find(
    (j) => j.kind === 'cross' && j.polygon.length > 2 && distToPolygon(p, j.polygon) <= Math.min(reach, 4),
  );
  let selection: Selection = {};
  if (junction) selection = { junction: junction.id };
  else {
    let best = Infinity;
    for (const road of map.roads) {
      const d = nearest(road.pts, p).d - widthOf(road, map.laneWidth) / 2;
      if (d < Math.min(best, reach)) {
        best = d;
        selection = { road: road.id };
      }
    }
  }
  select(selection);
  if (selection.junction === undefined && selection.road === undefined) panel.hideDetail();
  else panel.showDetail(selection, null);
}

function setMode(mode: Mode): void {
  painter.mode = mode;
  for (const button of find('#modes').querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
  }
  const steps = { plain: [], lanes: LANE_STEPS, speed: SPEED_STEPS, guess: GUESS_STEPS }[mode];
  const legend = find<HTMLElement>('#legend');
  legend.replaceChildren(
    ...steps.map(({ color, label }) => {
      const item = document.createElement('span');
      item.textContent = label;
      item.style.setProperty('--c', color);
      return item;
    }),
  );
  if (mode === 'lanes' || mode === 'speed') {
    const note = document.createElement('span');
    note.className = 'dashed';
    note.textContent = '흰 점선은 추정';
    legend.append(note);
  }
  legend.hidden = steps.length === 0;
  redraw();
}

for (const [mode, name] of Object.entries(MODES)) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = name;
  button.dataset.mode = mode;
  button.onclick = () => setMode(mode as Mode);
  find('#modes').append(button);
}

find('#zoom').addEventListener('click', (e) => {
  const kind = (e.target as HTMLElement).dataset.zoom;
  if (kind === 'all') view.showAll();
  else if (kind) view.zoomAt([view.width / 2, view.height / 2], kind === 'in' ? 1.6 : 1 / 1.6);
});

new ResizeObserver(([entry]) => {
  const { width, height } = entry.contentRect;
  if (width === 0 || height === 0) return;
  ratio = Math.min(3, window.devicePixelRatio || 1);
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  view.resize(width, height);
  painter.draw(view, ratio);
}).observe(find('#map'));

setMode('plain');

/** 주소 끝에 #x,y,배율 을 붙이면 그 자리를 보여 준다. */
function openHash(): void {
  const [x, y, k] = location.hash.slice(1).split(',').map(Number);
  if (k > 0) view.jump({ x, y, k });
}
window.addEventListener('hashchange', openHash);
requestAnimationFrame(() => requestAnimationFrame(openHash));

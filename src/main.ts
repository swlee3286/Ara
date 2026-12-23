/** 게임의 시작. 동네를 만들고, 출발 지점을 고르고, 운전 화면과 메뉴를 오간다. */
import mapText from '../map.json?raw';
import type { Pose } from './car/car';
import { Starts, type Start } from './car/start';
import type { Goal } from './course/guide';
import { dist, nearest } from './map/geom';
import type { MapData, Pt } from './map/types';
import { buildShapes } from './map/shapes';
import { find } from './ui/dom';
import { Drive } from './ui/drive';
import { lost, notice, resume, troubled } from './ui/lost';
import { Menu } from './ui/menu';
import { Picker, type Trip } from './ui/picker';

/** 출발 지점과 목적지는 이 컴퓨터의 브라우저에만 저장한다. */
const SAVED = 'ara.start';
const SAVED_GOAL = 'ara.goal';

function loadStart(starts: Starts): Start | null {
  try {
    const { x, y, heading } = JSON.parse(localStorage.getItem(SAVED) ?? 'null') as Pose;
    return starts.near([x, y], { heading });
  } catch {
    return null;
  }
}

function saveStart({ x, y, heading }: Start): void {
  try {
    localStorage.setItem(SAVED, JSON.stringify({ x, y, heading }));
  } catch {
    // 저장이 막힌 브라우저에서는 켤 때마다 다시 고른다.
  }
}

function loadGoal(): { p: Pt; name: string } | null {
  try {
    const { p, name } = JSON.parse(localStorage.getItem(SAVED_GOAL) ?? 'null') as Goal;
    return Number.isFinite(p[0]) && Number.isFinite(p[1]) ? { p, name: String(name) } : null;
  } catch {
    return null;
  }
}

function saveGoal(goal: Goal | null): void {
  try {
    if (goal) localStorage.setItem(SAVED_GOAL, JSON.stringify({ p: goal.p, name: goal.name }));
    else localStorage.removeItem(SAVED_GOAL);
  } catch {
    // 저장이 막힌 브라우저에서는 켤 때마다 다시 고른다.
  }
}

/** 화면이 한 번 그려질 때까지 기다린다. */
const painted = (): Promise<void> => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 0)));

async function main(): Promise<void> {
  const loading = find('#loading');
  const map = JSON.parse(mapText) as MapData;
  find('#credit').textContent = map.attribution;
  const starts = new Starts(map);
  let start = loadStart(starts);
  await painted();

  let mode: 'menu' | 'drive' | 'pick' = 'menu';
  let started = false;
  let drive: Drive;
  try {
    drive = new Drive(find('#view'), buildShapes(map), {
      pause: () => escape(),
      goal: () => seek(),
      arrive: () => saveGoal(null),
      lost() {
        const { x, y, z, heading } = drive.car;
        return lost(started ? { x, y, z, heading } : null, `${drive.device} · 켜고 ${Math.round(performance.now() / 1000)}초 뒤`);
      },
    });
  } catch (error) {
    console.error(error);
    notice(
      '3D 화면을 열 수 없어요',
      troubled()
        ? '브라우저가 3D 그림을 잠시 막았어요. 브라우저 창을 모두 닫았다가 다시 열어 주세요.'
        : '크롬이나 엣지 최신 버전에서, 브라우저 설정의 "시스템"에 있는 "그래픽 가속 사용"을 켜고 다시 열어 주세요.',
    );
    return;
  }

  const place = (s: Start): string => map.roads[s.road].name || '이름 없는 길';
  const openMenu = (note = '') => {
    mode = 'menu';
    menu.show(started ? 'pause' : 'start', start ? place(start) : '', drive.guide.goal?.name ?? '', note);
  };
  const run = () => {
    mode = 'drive';
    started = true;
    menu.hide();
    drive.run();
  };
  const pause = () => {
    drive.pause();
    openMenu();
  };
  /** 고른 곳과 가장 가까운, 지금 자리에서 갈 수 있는 도로까지의 길 */
  const plan = (p: Pt, name: string): Trip | null => {
    const here = drive.guide.locate(drive.car, 60);
    if (!here) return null;
    const open = drive.router.reach(here);
    const spot = starts.near(p, { only: (l) => open.has(`${l.road}:${l.dir}`) });
    if (!spot) return null;
    const road = map.roads[spot.road];
    const goal: Goal = { road: road.id, s: nearest(road.pts, [spot.x, spot.y]).s, p: [spot.x, spot.y], name: name || road.name || '이름 없는 길' };
    const route = drive.router.find(here, goal, goal.name);
    return route && { goal, route, off: dist(p, goal.p) };
  };
  /** 목적지를 고르다가 그만두면 돌아갈 곳 */
  let back: () => void = openMenu;
  const seek = () => {
    back = mode === 'drive' ? run : openMenu;
    if (mode === 'drive') drive.pause();
    mode = 'pick';
    menu.hide();
    picker.seek(drive.guide.goal, drive.car);
  };
  const menu = new Menu({
    drive: run,
    restart() {
      if (start) drive.place(start);
      run();
    },
    rescue() {
      const { x, y, heading } = drive.car;
      const near = starts.near([x, y], { heading }) ?? start;
      if (near) drive.place(near, true);
      run();
    },
    pick() {
      back = openMenu;
      mode = 'pick';
      menu.hide();
      picker.open(start, started ? drive.car : null, true);
    },
    goal: seek,
    quit() {
      drive.head(null);
      saveGoal(null);
      openMenu();
    },
    voice: drive.voice,
    get picture() {
      return drive.picture;
    },
    set picture(picture) {
      drive.picture = picture;
    },
    get report() {
      return drive.report;
    },
  });
  const picker = new Picker(map, starts, {
    start(chosen) {
      start = chosen;
      saveStart(chosen);
      picker.close();
      drive.place(chosen);
      run();
    },
    plan,
    goal({ goal }) {
      picker.close();
      drive.head(goal);
      saveGoal(goal);
      run();
    },
    cancel() {
      picker.close();
      back();
    },
  });
  const escape = () => {
    if (mode === 'drive') pause();
    else if (mode === 'menu' && started) run();
    else if (mode === 'pick' && start) {
      picker.close();
      back();
    }
  };
  // 다른 창으로 옮겨 가면 차가 혼자 굴러가지 않게 멈춘다.
  window.addEventListener('blur', () => {
    if (mode === 'drive') pause();
  });

  loading.hidden = true;
  if (start) {
    const pose = resume();
    started = pose !== null;
    drive.place(pose ?? start);
    const saved = loadGoal();
    const trip = saved && plan(saved.p, saved.name);
    if (trip) drive.head(trip.goal);
    openMenu(started ? '3D 그림이 끊겨서 다시 열었어요. 달리던 자리에서 이어집니다.' : '');
  } else {
    mode = 'pick';
    picker.open(null, null, false);
  }
  Object.assign(window, { ara: { map, drive, starts } });
}

void main();

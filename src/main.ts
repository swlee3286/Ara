/** 게임의 시작. 동네를 만들고, 출발 지점을 고르고, 운전 화면과 메뉴를 오간다. */
import mapText from '../map.json?raw';
import type { Pose } from './car/car';
import { Starts, type Start } from './car/start';
import type { MapData } from './map/types';
import { buildShapes } from './map/shapes';
import { find } from './ui/dom';
import { Drive } from './ui/drive';
import { Menu } from './ui/menu';
import { Picker } from './ui/picker';

/** 출발 지점은 이 컴퓨터의 브라우저에만 저장한다. */
const SAVED = 'ara.start';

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
    drive = new Drive(find('#view'), buildShapes(map), () => escape());
  } catch (error) {
    console.error(error);
    loading.textContent =
      '3D 화면을 열 수 없어요. 크롬이나 엣지 최신 버전에서, 브라우저 설정의 "시스템"에 있는 "그래픽 가속 사용"을 켜고 다시 열어 주세요.';
    return;
  }

  const place = (s: Start): string => map.roads[s.road].name || '이름 없는 길';
  const openMenu = () => {
    mode = 'menu';
    menu.show(started ? 'pause' : 'start', start ? place(start) : '');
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
      mode = 'pick';
      menu.hide();
      picker.open(start, started ? drive.car : null, true);
    },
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
  const picker = new Picker(
    map,
    starts,
    (chosen) => {
      start = chosen;
      saveStart(chosen);
      picker.close();
      drive.place(chosen);
      run();
    },
    () => {
      picker.close();
      openMenu();
    },
  );
  const escape = () => {
    if (mode === 'drive') pause();
    else if (mode === 'menu' && started) run();
    else if (mode === 'pick' && start) {
      picker.close();
      openMenu();
    }
  };
  // 다른 창으로 옮겨 가면 차가 혼자 굴러가지 않게 멈춘다.
  window.addEventListener('blur', () => {
    if (mode === 'drive') pause();
  });

  loading.hidden = true;
  if (start) {
    drive.place(start);
    openMenu();
  } else {
    mode = 'pick';
    picker.open(null, null, false);
  }
  Object.assign(window, { ara: { map, drive, starts } });
}

void main();

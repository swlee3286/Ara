/** 게임의 시작. 동네를 만들고, 출발 지점과 시험 코스를 고르고, 운전 화면과 메뉴를 오간다. */
import mapText from '../map.json?raw';
import type { Pose } from './car/car';
import { Starts, type Start } from './car/start';
import { Courses, type Course } from './course/course';
import type { Goal } from './course/guide';
import { dist, nearest } from './map/geom';
import type { MapData, Pt } from './map/types';
import { buildShapes } from './map/shapes';
import { find } from './ui/dom';
import { Drive } from './ui/drive';
import { lost, notice, resume, troubled } from './ui/lost';
import { Menu, type Page } from './ui/menu';
import { Picker, type Trip } from './ui/picker';

/** 출발 지점과 목적지, 최근에 달린 코스의 번호는 이 컴퓨터의 브라우저에만 저장한다. */
const SAVED = { start: 'ara.start', goal: 'ara.goal', courses: 'ara.courses' };
/** 최근에 달린 코스를 이만큼 기억해 두고, 새 코스는 이것들과 덜 겹치게 만든다. */
const RECENT = 5;

/** 저장한 것이 없거나 읽을 수 없으면 null */
function load<T>(name: keyof typeof SAVED): T | null {
  try {
    return JSON.parse(localStorage.getItem(SAVED[name]) ?? 'null') as T | null;
  } catch {
    return null;
  }
}

function save(name: keyof typeof SAVED, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(SAVED[name]);
    else localStorage.setItem(SAVED[name], JSON.stringify(value));
  } catch {
    // 저장이 막힌 브라우저에서는 켤 때마다 다시 고른다.
  }
}

function loadStart(starts: Starts): Start | null {
  const { x, y, heading } = load<Partial<Pose>>('start') ?? {};
  return [x, y, heading].every(Number.isFinite) ? starts.near([x!, y!], { heading }) : null;
}

function loadGoal(): { p: Pt; name: string } | null {
  const { p, name = '' } = load<Partial<Goal>>('goal') ?? {};
  return Number.isFinite(p?.[0]) && Number.isFinite(p?.[1]) ? { p: p!, name: String(name) } : null;
}

const saveGoal = (goal: Goal | null): void => save('goal', goal && { p: goal.p, name: goal.name });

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
  let page: Page = 'start';
  /** 달리는 시험 코스. 자유롭게 달리는 중이면 null */
  let course: Course | null = null;
  let drive: Drive;
  try {
    drive = new Drive(find('#view'), buildShapes(map), {
      pause: () => escape(),
      goal: () => (course ? drive.say('시험 코스를 달리는 중이에요. 다른 곳으로 가려면 Esc를 누르세요.') : seek()),
      arrive() {
        if (!course) saveGoal(null);
      },
      finish() {
        drive.pause();
        openMenu('done');
      },
      lost() {
        const { x, y, z, heading } = drive.car;
        const { guide, trip } = drive;
        const ride = { pose: { x, y, z, heading }, course: course?.number ?? '', left: guide.remaining.length, guided: guide.goal !== null, trip };
        return lost(page === 'pause' ? ride : null, `${drive.device} · 켜고 ${Math.round(performance.now() / 1000)}초 뒤`);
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
  const courses = new Courses(drive.router, starts);

  const openMenu = (to: Page = page, note = '') => {
    mode = 'menu';
    page = to;
    menu.show({
      page,
      place: start ? map.roads[start.road].name || '이름 없는 길' : '',
      course: course?.number ?? '',
      goal: drive.guide.goal?.name ?? '',
      trip: drive.trip,
      note,
    });
  };
  const run = () => {
    mode = 'drive';
    page = 'pause';
    menu.hide();
    drive.run();
  };
  const pause = () => {
    drive.pause();
    openMenu('pause');
  };
  /** 출발 지점에 차를 세워 두고 처음 화면을 연다. */
  const home = () => {
    course = null;
    drive.head(null);
    if (start) drive.place(start);
    openMenu('start');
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
  /** 지도에서 고르다가 그만두면 돌아갈 곳 */
  let back: () => void = openMenu;
  /** 지도를 연다. */
  const pick = () => {
    back = mode === 'drive' ? run : () => openMenu();
    if (mode === 'drive') drive.pause();
    mode = 'pick';
    menu.hide();
  };
  const seek = () => {
    pick();
    picker.seek(drive.guide.goal ?? loadGoal(), drive.car);
  };
  const chooseStart = () => {
    if (mode !== 'pick') pick();
    picker.open(start, page === 'start' ? null : drive.car, start !== null);
  };

  const recent = (): string[] => (load<unknown[]>('courses') ?? []).map(String).slice(0, RECENT);
  /** 이번에 미리 보여 준 코스. 다시 보여 주지 않는다. */
  const seen = new Set<string>();
  const another = (): Course | null => {
    const made = start && (courses.make(start, { recent: recent(), skip: seen }) ?? courses.make(start));
    if (made) seen.add(made.number);
    return made;
  };
  const chooseCourse = () => {
    pick();
    picker.tour(recent().flatMap((number) => courses.find(number) ?? []));
  };

  const menu = new Menu({
    resume: run,
    free() {
      drive.head(null);
      run();
    },
    course: chooseCourse,
    restart() {
      if (course) drive.tour(course);
      else if (start) drive.place(start);
      run();
    },
    rescue() {
      const { x, y, heading } = drive.car;
      const near = starts.near([x, y], { heading }) ?? start;
      if (near) drive.place(near, true);
      run();
    },
    pick: chooseStart,
    goal: seek,
    quit() {
      drive.head(null);
      saveGoal(null);
      openMenu();
    },
    home,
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
    get advice() {
      return drive.advice;
    },
  });
  const picker = new Picker(map, starts, {
    start(chosen) {
      start = chosen;
      save('start', { x: chosen.x, y: chosen.y, heading: chosen.heading });
      seen.clear();
      picker.close();
      home();
    },
    plan,
    goal({ goal }) {
      picker.close();
      drive.head(goal);
      saveGoal(goal);
      run();
    },
    another,
    find: (number) => courses.find(number),
    course(chosen) {
      course = chosen;
      save('courses', [chosen.number, ...recent().filter((number) => number !== chosen.number)].slice(0, RECENT));
      picker.close();
      drive.tour(chosen);
      run();
    },
    move: chooseStart,
    cancel() {
      picker.close();
      back();
    },
  });
  const escape = () => {
    if (mode === 'drive') pause();
    else if (mode === 'menu' && page === 'pause') run();
    else if (mode === 'menu' && page === 'done') home();
    else if (mode === 'pick' && start) {
      picker.close();
      back();
    }
  };
  // 앞 화면에서 누른 Enter를 오래 누르고 있어도 다음 화면의 버튼까지 눌리지 않게 한다.
  window.addEventListener('keydown', (e) => {
    if (e.repeat && e.key === 'Enter' && e.target instanceof HTMLButtonElement) e.preventDefault();
  });
  // 다른 창으로 옮겨 가면 차가 혼자 굴러가지 않게 멈춘다.
  window.addEventListener('blur', () => {
    if (mode === 'drive') pause();
  });

  loading.hidden = true;
  const ride = start && resume();
  if (ride) {
    course = courses.find(ride.course);
    if (course) drive.tour(course, ride.pose, ride.left);
    else drive.place(ride.pose);
    drive.trip = ride.trip;
    const saved = ride.guided && !course ? loadGoal() : null;
    const trip = saved && plan(saved.p, saved.name);
    if (trip) drive.head(trip.goal);
    openMenu('pause', '3D 그림이 끊겨서 다시 열었어요. 달리던 자리에서 이어집니다.');
  } else if (start) {
    home();
  } else {
    chooseStart();
  }
  Object.assign(window, { ara: { map, drive, starts, courses } });
}

void main();

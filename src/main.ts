/** 게임의 시작. 동네를 만들고, 운전할 사람과 출발 지점, 시험 코스와 주차 연습, 가족 대결을 고르고, 운전 화면과 메뉴, 결과표를 오간다. */
import mapText from '../map.json?raw';
import type { Pose } from './car/car';
import { Starts, type Start } from './car/start';
import { Courses, type Course } from './course/course';
import type { Goal } from './course/guide';
import { dist, nearest } from './map/geom';
import type { MapData, Pt } from './map/types';
import { buildShapes } from './map/shapes';
import { isDrill, kindOf, otherDrill, type Drill } from './park/lesson';
import { enter, enterPark, join, ranking, tally, type Exam, type Park } from './scoring/records';
import { find } from './ui/dom';
import { Drive } from './ui/drive';
import { DuelScreen } from './ui/duel';
import { Book, FamilyScreen, matchSummary, parkSummary, summary } from './ui/family';
import { lost, notice, resume, troubled, type Ride } from './ui/lost';
import { Menu, type Page } from './ui/menu';
import { KINDS, type Mode } from './ui/mode';
import { ParkScreen } from './ui/park';
import { Picker, type Trip } from './ui/picker';
import { Result } from './ui/result';
import { title } from './ui/title';

/** 출발 지점과 목적지, 최근에 달린 코스의 번호, 주차 연습의 도움말을 켰는지는 이 컴퓨터의 브라우저에만 저장한다. */
const SAVED = { start: 'ara.start', goal: 'ara.goal', courses: 'ara.courses', park: 'ara.park' };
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

/** 넓은 길 아무 데나. 출발 지점을 고르기 전에 첫 화면 뒤에 보여 준다. */
function anywhere(map: MapData, starts: Starts): Start {
  const pick = () => starts.at(Math.floor(Math.random() * starts.count))!;
  let spot = pick();
  for (let i = 0; i < 60 && map.roads[spot.road].lanes[0] + map.roads[spot.road].lanes[1] < 6; i++) spot = pick();
  return spot;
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

  let screen: 'title' | 'family' | 'menu' | 'drive' | 'pick' | 'result' | 'park' | 'duel' = 'title';
  let page: Page = 'start';
  /** 달리는 시험 코스. 자유롭게 달리는 중이면 null */
  let course: Course | null = null;
  /** 주차 연습에서 세울 칸. 하지 않으면 null */
  let drill: Drill | null = null;
  /** 결과표를 어떻게 보게 되었는지. 다 달렸는지, 중간에 그만두었는지 */
  let ended: 'done' | 'stopped' = 'done';
  /** 결과에 보이는 시험이나 주차 연습을 마친 때. 이것으로 기록에서 찾는다. */
  let ending = 0;
  let drive: Drive;
  try {
    drive = new Drive(find('#view'), buildShapes(map), {
      pause: () => escape(),
      goal: () => (course || drill ? drive.say(`${course ? '시험 코스를 달리는' : '주차를 연습하는'} 중이에요. 다른 곳으로 가려면 Esc를 누르세요.`) : seek()),
      arrive() {
        if (!course) saveGoal(null);
      },
      finish: () => finish('done'),
      parked: () => parked(),
      lost() {
        const { x, y, z, heading } = drive.car;
        const { guide, trip, exam, practice } = drive;
        const ride: Ride = {
          pose: { x, y, z, heading },
          exam: exam && course && { number: course.number, left: guide.remaining.length, mode: exam.mode, race: exam.racer ? { racer: exam.racer, host: contest.host ?? null } : null, sheet: exam.judge.sheet, ended: screen === 'result' ? { how: ended, at: ending } : null },
          park: practice && drill && { drill, story: practice.lesson.story, help: practice.help, demo: practice.pupil !== null },
          guided: guide.goal !== null,
          trip,
        };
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
  const book = new Book();
  const family = new FamilyScreen(book);
  let help = load<{ help: boolean }>('park')?.help !== false;
  /** 주차 연습에서 할 일을 알려 줄지 */
  const wish = {
    get help() {
      return help;
    },
    set help(on) {
      help = on;
      save('park', { help });
    },
  };

  const openMenu = (to: Page = page, note = '') => {
    const { exam, practice } = drive;
    const { who } = book;
    const { waiting } = contest;
    screen = 'menu';
    page = to;
    menu.show({
      page,
      driver: who?.name ?? '',
      records: {
        practice: who ? summary(tally(who, 'practice')) : '',
        real: who ? summary(tally(who, 'real')) : '',
        park: who ? parkSummary(who) : '',
        duel: waiting ? `하던 대결: 다음은 ${waiting} 차례` : who ? matchSummary(who) : '',
      },
      place: start ? map.roads[start.road].name || '이름 없는 길' : '',
      // 실전에서는 점수를 마지막에 본다.
      exam: exam && course && { number: course.number, mode: exam.mode, racer: exam.racer, score: exam.mode === 'real' ? '' : `${exam.judge.score}점${exam.judge.failed ? ' (실격)' : ''}` },
      park: practice && { name: KINDS[practice.lesson.bay.kind].name, help: practice.help, demo: practice.pupil !== null },
      goal: drive.guide.goal?.name ?? '',
      note,
    });
  };
  const run = () => {
    screen = 'drive';
    page = 'pause';
    menu.hide();
    drive.run();
  };
  const pause = () => {
    drive.pause();
    openMenu('pause');
  };
  /** 시험을 마치고 결과표를 보여 준다. 끝까지 본 시험은 운전한 사람의 기록에, 가족 대결은 순위에 적는다. */
  const finish = (how: typeof ended, at = Date.now()) => {
    const { exam, trip, guide } = drive;
    if (!exam || !course) return;
    const { mode, judge, racer } = exam;
    const { number, route } = course;
    drive.pause();
    menu.hide();
    screen = 'result';
    ended = how;
    ending = at;
    const { score, verdict, notes, done } = judge;
    const wrong = notes.map(({ id }) => id);
    const taken: Exam | null = how === 'done' ? { at, mode, course: number, score, verdict, wrong } : null;
    if (taken) book.change((all) => enter(all, taken));
    if (racer) contest.took({ name: racer, at, score, verdict, done, far: 1 - guide.left.distance / route.length, seconds: trip.seconds, wrong });
    result.show({ mode, number, judge, trip, stopped: how === 'stopped', record: taken && { exam: taken, family: book.now }, duel: racer && contest.now ? { now: contest.now, racer } : null });
  };
  /** 주차 연습을 처음부터 한다. demo이면 시범을 본다. */
  const practice = (chosen: Drill, demo: boolean) => {
    [course, drill] = [null, chosen];
    parking.hide();
    drive.park(chosen, { help: demo || wish.help, demo });
    run();
  };
  /** 칸에 차를 세우고 시동을 껐다. 채점해서 보여 주고, 직접 한 것이면 운전한 사람의 기록에 적는다. */
  const parked = (at = Date.now()) => {
    if (!drive.practice || !drill) return;
    const { car, crowd, practice: { lesson, help, pupil } } = drive;
    drive.pause();
    screen = 'park';
    ending = at;
    const { bay, story } = lesson;
    const marks = lesson.grade(car);
    const park: Park | null = pupil ? null : { at, kind: bay.kind, help, score: marks.score, passed: marks.passed, crashed: marks.failed, seconds: story.seconds };
    if (park) book.change((all) => enterPark(all, park));
    parking.show({ drill, marks, story, help, demo: pupil !== null, sight: { bay, car, parked: crowd.parked, legs: [], behind: null }, record: park && { park, family: book.now } });
  };
  /** 고른 코스를 처음부터 달린다. */
  const tour = (chosen: Course, mode: Mode) => {
    [course, drill] = [chosen, null];
    result.hide();
    drive.tour(chosen, mode);
    run();
  };
  /** 출발 지점에 차를 세워 두고 처음 화면을 연다. */
  const home = () => {
    course = drill = null;
    result.hide();
    parking.hide();
    contest.leave();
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
  /** 보던 결과표로 돌아간다. */
  const reopen = () => {
    screen = 'result';
    result.open();
  };
  /** 대결할 사람을 고르던 화면으로 돌아간다. */
  const regroup = () => {
    screen = 'duel';
    contest.show();
  };
  /** 지도를 연다. */
  const pick = () => {
    back = screen === 'result' ? reopen : screen === 'drive' ? run : screen === 'duel' ? regroup : () => openMenu();
    if (screen === 'drive') drive.pause();
    screen = 'pick';
    menu.hide();
    result.hide();
  };
  const seek = () => {
    pick();
    picker.seek(drive.guide.goal ?? loadGoal(), drive.car);
  };
  const chooseStart = () => {
    if (screen !== 'pick') pick();
    picker.open(start, page === 'start' ? null : drive.car, start !== null);
  };

  /** 운전할 사람을 고른다. */
  const chooseDriver = (done: () => void, back?: () => void) => {
    screen = 'family';
    menu.hide();
    result.hide();
    parking.hide();
    family.open({ done, back });
  };

  const recent = (): string[] => (load<unknown[]>('courses') ?? []).map(String).slice(0, RECENT);
  /** 이번에 미리 보여 준 코스. 다시 보여 주지 않는다. */
  const seen = new Set<string>();
  const another = (): Course | null => {
    const made = start && (courses.make(start, { recent: recent(), skip: seen }) ?? courses.make(start));
    if (made) seen.add(made.number);
    return made;
  };
  /** 고르는 코스로 가족 대결을 할지 */
  let race = false;
  const chooseCourse = (mode: Mode, duel = false) => {
    race = duel;
    pick();
    picker.tour(recent().flatMap((number) => courses.find(number) ?? []), mode, duel);
  };
  /** 달리던 것을 처음부터 다시 */
  const restart = () => {
    if (course && drive.exam) return tour(course, drive.exam.mode);
    if (drill && drive.practice) return practice(drill, drive.practice.pupil !== null);
    if (start) drive.place(start);
    run();
  };

  const menu = new Menu({
    resume: run,
    free() {
      drive.head(null);
      run();
    },
    course: (mode) => chooseCourse(mode),
    park() {
      const from = page;
      menu.hide();
      screen = 'park';
      parking.open(book.now, () => openMenu(from));
    },
    duel() {
      menu.hide();
      screen = 'duel';
      contest.open(openMenu);
    },
    elsewhere: () => drill && practice(otherDrill(kindOf(drill), drill, Math.random), false),
    demo: (on) => drill && practice(drill, on),
    help(on) {
      wish.help = on;
      if (drive.practice) drive.help = on;
      openMenu();
    },
    restart,
    stop: () => finish('stopped'),
    rescue() {
      const { x, y, heading } = drive.car;
      const near = starts.near([x, y], { heading }) ?? start;
      if (near) drive.place(near, true);
      run();
    },
    driver: () => chooseDriver(openMenu, openMenu),
    pick: chooseStart,
    goal: seek,
    quit() {
      drive.head(null);
      saveGoal(null);
      openMenu();
    },
    home,
    sound: drive.sound,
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
    champion(number) {
      const [top] = ranking(book.now, number).filter(({ exam }) => exam.verdict !== 'fail');
      return top ? `이 코스의 가족 1위: ${top.name} ${top.exam.score}점` : '';
    },
    find: (number) => courses.find(number),
    course(chosen, mode) {
      save('courses', [chosen.number, ...recent().filter((number) => number !== chosen.number)].slice(0, RECENT));
      picker.close();
      if (!race) return tour(chosen, mode);
      screen = 'duel';
      contest.begin(chosen.number);
    },
    move: chooseStart,
    cancel() {
      picker.close();
      back();
    },
  });
  const contest: DuelScreen = new DuelScreen(book, {
    course: (mode) => chooseCourse(mode, true),
    known: (number) => courses.find(number) !== null,
    ready({ course: number, mode, seed }, racer) {
      [course, drill] = [courses.find(number), null];
      if (course) drive.tour(course, mode, undefined, { racer, seed });
    },
    ride(racer) {
      book.change((all) => join(all, racer));
      run();
      drive.say(`${racer} 차례예요. 준비되면 출발하세요!`);
    },
    announce(text, cheer) {
      if (cheer) drive.sound.cheer();
      drive.voice.say(text);
    },
    home,
  });
  const parking = new ParkScreen({ begin: practice, home, sign: () => chooseDriver(() => parked(ending), () => parked(ending)) }, wish);
  const result = new Result(map, {
    course: () => chooseCourse(drive.exam?.mode ?? 'practice'),
    restart,
    home,
    sign: () => chooseDriver(() => finish(ended, ending), reopen),
    next() {
      result.hide();
      screen = 'duel';
      page = 'start';
      contest.next();
    },
  });
  const escape = () => {
    if (screen === 'drive') pause();
    else if (screen === 'family') family.close();
    else if (screen === 'result') result.close();
    else if (screen === 'park') parking.close();
    else if (screen === 'duel') contest.close();
    else if (screen === 'menu') {
      if (!menu.back() && page === 'pause') run();
    } else if (screen === 'pick' && start) {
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
    if (screen === 'drive') pause();
  });

  loading.hidden = true;
  const ride = start && resume();
  if (ride) {
    const { pose, exam, park, guided } = ride;
    course = exam && courses.find(exam.number);
    if (exam?.race) contest.host = exam.race.host;
    if (exam && course) drive.tour(course, exam.mode, { pose, left: exam.left, sheet: exam.sheet }, exam.race && contest.now ? { racer: exam.race.racer, seed: contest.now.seed } : undefined);
    else if (park && isDrill(park.drill)) {
      drill = park.drill;
      drive.park(drill, park, { pose, story: park.story });
    } else drive.place(pose);
    drive.trip = ride.trip;
    const saved = guided && !course ? loadGoal() : null;
    const trip = saved && plan(saved.p, saved.name);
    if (trip) drive.head(trip.goal);
    page = 'pause';
    if (exam?.ended && course) finish(exam.ended.how, exam.ended.at);
    else openMenu('pause', '3D 그림이 끊겨서 다시 열었어요. 달리던 자리에서 이어집니다.');
  } else {
    drive.place(start ?? anywhere(map, starts));
    title(() => {
      chooseDriver(start ? home : chooseStart);
      // 소리를 만드는 동안 화면이 멈칫하지 않게, 다음 화면이 그려진 뒤에 만든다.
      void painted().then(() => drive.sound.wake());
    });
  }
  Object.assign(window, { ara: { map, drive, starts, courses } });
}

void main();

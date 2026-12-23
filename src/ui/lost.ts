/**
 * 3D 그림이 끊겼을 때 하는 일.
 * 그래픽 장치에 탈이 나면 브라우저는 3D 그림을 통째로 끄고 하얀 화면만 남긴다. 그때 달리던 자리를 적어 두고 스스로 다시 연다.
 * 자꾸 끊기면 그만두고, 까닭을 찾는 데 쓸 것을 화면에 적는다.
 */
import type { Pose } from '../car/car';
import type { Story } from '../park/judge';
import type { Drill } from '../park/lesson';
import type { Sheet } from '../scoring/judge';
import { button, el, find } from './dom';
import type { Mode } from './mode';

/** 이 탭에서만 기억한다. */
const SAVED = 'ara.lost';
/** 이 시간 안에 이보다 자주 끊기면 스스로 열기를 그만둔다(1000분의 1초). */
const WHILE = 180_000;
const LIMIT = 2;
/** 끊긴 뒤 다시 열기까지 브라우저가 그래픽 장치를 되살릴 틈(1000분의 1초) */
const WAIT = 1500;

/** 끊길 때 달리던 자리와 가던 곳 */
export interface Ride {
  pose: Pose;
  /**
   * 시험 코스의 번호와 남은 토막의 수, 달리는 방법, 하던 채점, 이미 끝내고 결과를 보던 중이었으면 어떻게 언제 끝냈는지. 자유롭게 달리는 중이면 null
   * race는 가족 대결에서 달리는 사람과, 대결하기 전에 운전하던 사람(이름 없이 달렸으면 null). 대결이 아니면 null
   */
  exam: { number: string; left: number; mode: Mode; race: { racer: string; host: string | null } | null; sheet: Sheet; ended: { how: 'done' | 'stopped'; at: number } | null } | null;
  /** 주차 연습의 칸과 그때까지 있었던 일, 도움말을 켰는지, 시범을 보던 중인지. 하지 않았으면 null */
  park: { drill: Drill; story: Story; help: boolean; demo: boolean } | null;
  /** 목적지로 안내하던 중인지 */
  guided: boolean;
  /** 달린 거리(m)와 시간(초) */
  trip: { distance: number; seconds: number };
}

interface Note {
  /** 끊긴 때 */
  times: number[];
  ride: Ride | null;
}

function read(): Note {
  try {
    const { times, ride } = JSON.parse(sessionStorage.getItem(SAVED) ?? '{}') as Partial<Note>;
    return { times: (times ?? []).filter((t) => Date.now() - t < WHILE), ride: ride ?? null };
  } catch {
    return { times: [], ride: null };
  }
}

/** 적어 두었으면 true. 적을 수 없으면 끝없이 다시 열 수 있으므로 스스로 열지 않는다. */
function write(note: Note): boolean {
  try {
    sessionStorage.setItem(SAVED, JSON.stringify(note));
    return true;
  } catch {
    return false;
  }
}

/** 조금 전에 그림이 끊겼는지 */
export const troubled = (): boolean => read().times.length > 0;

/** 끊기기 전에 달리던 것. 한 번만 돌려준다. */
export function resume(): Ride | null {
  const note = read();
  if (note.ride) write({ ...note, ride: null });
  return note.ride;
}

/** 브라우저 이름과 판. 예: Chrome 159 */
const browser = (): string => (/(Edg|Whale|OPR|SamsungBrowser|Firefox|Chrome|Safari)\/\d+/.exec(navigator.userAgent)?.[0] ?? '').replace('/', ' ');

/** 화면을 가리고 알린다. */
export function notice(title: string, text: string, details = ''): void {
  const cover = find('#loading');
  cover.replaceChildren(
    el(
      'div',
      { className: 'notice' },
      el('h1', {}, title),
      el('p', {}, text),
      details !== '' && button('다시 열기', () => location.reload(), 'main'),
      details !== '' && el('small', {}, `${details} · ${browser()}`),
    ),
  );
  cover.hidden = false;
}

/** 그림이 끊겼다. ride는 달리던 것, details는 까닭을 찾는 데 쓸 것. 조금 전에도 끊겼으면 true */
export function lost(ride: Ride | null, details: string): boolean {
  const times = [...read().times, Date.now()];
  if (!write({ times, ride }) || times.length > LIMIT) {
    notice('3D 그림이 자꾸 끊겨요', '브라우저 창을 모두 닫았다가 다시 열어 보세요. 그래도 끊기면 이 화면을 찍어서 보내 주세요.', details);
  } else {
    notice('3D 그림이 끊겼어요', '달리던 자리에서 다시 열고 있어요…');
    setTimeout(() => location.reload(), WAIT);
  }
  return times.length > 1;
}

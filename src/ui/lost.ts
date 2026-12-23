/**
 * 3D 그림이 끊겼을 때 하는 일.
 * 그래픽 장치에 탈이 나면 브라우저는 3D 그림을 통째로 끄고 하얀 화면만 남긴다. 그때 달리던 자리를 적어 두고 스스로 다시 연다.
 * 자꾸 끊기면 그만두고, 까닭을 찾는 데 쓸 것을 화면에 적는다.
 */
import type { Pose } from '../car/car';
import { button, el, find } from './dom';

/** 이 탭에서만 기억한다. */
const SAVED = 'ara.lost';
/** 이 시간 안에 이보다 자주 끊기면 스스로 열기를 그만둔다(1000분의 1초). */
const WHILE = 180_000;
const LIMIT = 2;
/** 끊긴 뒤 다시 열기까지 브라우저가 그래픽 장치를 되살릴 틈(1000분의 1초) */
const WAIT = 1500;

interface Note {
  /** 끊긴 때 */
  times: number[];
  /** 끊길 때 달리던 자리 */
  pose: Pose | null;
}

function read(): Note {
  try {
    const { times, pose } = JSON.parse(sessionStorage.getItem(SAVED) ?? '{}') as Partial<Note>;
    return { times: (times ?? []).filter((t) => Date.now() - t < WHILE), pose: pose ?? null };
  } catch {
    return { times: [], pose: null };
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

/** 끊기기 전에 달리던 자리. 한 번만 돌려준다. */
export function resume(): Pose | null {
  const note = read();
  if (note.pose) write({ ...note, pose: null });
  return note.pose;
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

/** 그림이 끊겼다. pose는 달리던 자리, details는 까닭을 찾는 데 쓸 것. 조금 전에도 끊겼으면 true */
export function lost(pose: Pose | null, details: string): boolean {
  const times = [...read().times, Date.now()];
  if (!write({ times, pose }) || times.length > LIMIT) {
    notice('3D 그림이 자꾸 끊겨요', '브라우저 창을 모두 닫았다가 다시 열어 보세요. 그래도 끊기면 이 화면을 찍어서 보내 주세요.', details);
  } else {
    notice('3D 그림이 끊겼어요', '달리던 자리에서 다시 열고 있어요…');
    setTimeout(() => location.reload(), WAIT);
  }
  return times.length > 1;
}

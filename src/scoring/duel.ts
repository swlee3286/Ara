/**
 * 가족 대결. 여러 사람이 같은 코스를 차례로 달리고 점수로 순위를 매긴다.
 * 어디에 저장하고 어떻게 보여 줄지는 화면이 정한다.
 */
import { FULL } from './items';
import type { Verdict } from './judge';
import { isItem, listOf, tidy, type Item, type Mode } from './records';

/** 한 사람이 달린 결과 */
export interface Turn {
  name: string;
  /** 마친 때(1970년부터 1000분의 1초) */
  at: number;
  score: number;
  verdict: Verdict;
  /** 도착 지점까지 가서 차를 세웠는지 */
  done: boolean;
  /** 코스를 얼마나 달렸는지(0에서 1) */
  far: number;
  /** 걸린 시간(초) */
  seconds: number;
  /** 틀린 항목. 두 번 틀렸으면 두 번 적는다. */
  wrong: Item[];
}

export interface Duel {
  /** 코스 번호 */
  course: string;
  /** 모두 같은 방법으로 달린다. */
  mode: Mode;
  /** 신호와 다른 차, 사람을 고르는 숫자. 모두 같은 신호에서, 같은 차와 사람 사이에서 출발하게 한다. */
  seed: number;
  /** 달리는 차례. 이미 달린 사람이 앞에 있다. */
  names: string[];
  /** 달린 결과. names와 차례가 같다. */
  turns: Turn[];
}

/** 겨루려면 이만큼은 있어야 한다. */
export const LEAST = 2;

/** 달린 만큼을 백분율로. 끝까지 가지 않았으면 많아야 99이다. */
export const percent = ({ done, far }: Pick<Turn, 'done' | 'far'>): number => (done ? 100 : Math.min(99, Math.max(0, Math.floor(far * 100))));

/** 실격하지 않고 끝까지 달렸는지 */
export const clean = ({ done, verdict }: Pick<Turn, 'done' | 'verdict'>): boolean => done && verdict !== 'fail';

/** 실격하지 않고 끝까지 달린 사람이 먼저이고, 그 안에서는 점수가 높은 사람이 먼저이다. 실격하거나 그만둔 사람끼리는 더 멀리 간 사람이 먼저이다. */
const order = (a: Turn, b: Turn): number => Number(clean(b)) - Number(clean(a)) || (clean(a) ? 0 : percent(b) - percent(a)) || b.score - a.score;

/** 지금까지의 순위. 비기면 같은 순위이다. */
export const standings = ({ turns }: Duel): { place: number; turn: Turn }[] =>
  [...turns].sort(order).map((turn) => ({ place: 1 + turns.filter((other) => order(other, turn) < 0).length, turn }));

/** 다음에 달릴 사람. 모두 달렸으면 null */
export const nextOf = ({ names, turns }: Duel): string | null => names[turns.length] ?? null;

/** 달린 결과를 적는다. 차례가 아닌 사람의 것이나 이미 적은 것은 버린다. */
export const played = (duel: Duel, turn: Turn): Duel => (turn.name === nextOf(duel) ? { ...duel, turns: [...duel.turns, turn] } : duel);

/** 아직 달리지 않은 사람의 수 */
export const remaining = ({ names, turns }: Duel): number => names.length - turns.length;

/** 다음 사람이 맨 나중에 달린다. */
export function later(duel: Duel): Duel {
  const { names, turns: { length: at } } = duel;
  return { ...duel, names: [...names.slice(0, at), ...names.slice(at + 1), ...names.slice(at, at + 1)] };
}

/** 남은 사람을 기다리지 않고 달린 사람끼리만 겨룬다. */
export const enough = (duel: Duel): Duel => ({ ...duel, names: duel.names.slice(0, duel.turns.length) });

/** 같은 사람들이 같은 코스로 한 번 더 한다. 처음 달린 사람은 맨 뒤로 간다. */
export const again = ({ names: [first, ...rest], ...duel }: Duel, seed: number): Duel => ({ ...duel, seed, names: [...rest, first], turns: [] });

function toTurn(value: unknown): Turn | null {
  const { name, at, score, verdict, done, far, seconds, wrong } = (value ?? {}) as Partial<Turn>;
  if (typeof name !== 'string' || typeof score !== 'number' || !(score >= 0 && score <= FULL)) return null;
  if (verdict !== 'pass' && verdict !== 'low' && verdict !== 'fail') return null;
  return { name, at: Number(at) || 0, score, verdict, done: done === true, far: Number(far) || 0, seconds: Number(seconds) || 0, wrong: Array.isArray(wrong) ? wrong.filter(isItem) : [] };
}

/** 저장해 둔 대결을 읽는다. 알아볼 수 없으면 null */
export function toDuel(value: unknown): Duel | null {
  const { course, mode, seed, names, turns } = (value ?? {}) as Partial<Duel>;
  if (typeof course !== 'string' || (mode !== 'practice' && mode !== 'real')) return null;
  const all = [...new Set(listOf(names, (name) => (typeof name === 'string' && tidy(name)) || null))];
  if (all.length < LEAST) return null;
  const empty: Duel = { course, mode, seed: Number(seed) || 1, names: all, turns: [] };
  return listOf(turns, toTurn).reduce(played, empty);
}

/**
 * 가족 기록. 끝까지 본 시험과 주차 연습, 가족 대결의 순위를 이름별로 모아 두고 최고 점수, 합격 횟수, 자주 틀리는 항목을 셈한다.
 * 어디에 저장하고 어떻게 보여 줄지는 화면이 정한다.
 */
import type { BayKind } from '../map/lot';
import { FAILS, FAULTS, FULL, type FailId, type FaultId } from './items';
import type { Verdict } from './judge';

/** 시험 코스를 달리는 두 가지 방법: 연습과 실전 */
export type Mode = 'practice' | 'real';
export type Item = FaultId | FailId;

/** 끝까지 본 시험 하나 */
export interface Exam {
  /** 마친 때(1970년부터 1000분의 1초) */
  at: number;
  mode: Mode;
  /** 코스 번호 */
  course: string;
  score: number;
  verdict: Verdict;
  /** 틀린 항목. 두 번 틀렸으면 두 번 적는다. */
  wrong: Item[];
}

/** 다 세우고 시동을 끈 주차 연습 하나 */
export interface Park {
  /** 마친 때(1970년부터 1000분의 1초) */
  at: number;
  kind: BayKind;
  /** 도움말을 보며 했는지 */
  help: boolean;
  score: number;
  passed: boolean;
  /** 부딪혀서 실격했는지 */
  crashed: boolean;
  /** 걸린 시간(초) */
  seconds: number;
}

/** 모두 달린 가족 대결 하나 */
export interface Match {
  /** 마친 때(1970년부터 1000분의 1초) */
  at: number;
  place: number;
  /** 함께 겨룬 사람의 수 */
  among: number;
}

export interface Person {
  name: string;
  /** 먼저 본 시험부터 */
  exams: Exam[];
  /** 먼저 한 주차 연습부터 */
  parks: Park[];
  /** 먼저 한 가족 대결부터 */
  matches: Match[];
}

export interface Family {
  people: Person[];
  /** 지금 운전하는 사람. 이름 없이 달리면 null */
  who: string | null;
}

export const NOBODY: Family = { people: [], who: null };
/** 이름은 이만큼까지 쓴다(글자). */
export const LONGEST = 8;
/** 한 사람의 시험과 주차 연습, 가족 대결을 이만큼까지 남긴다. */
const KEEP = 300;
/** 자주 틀리는 항목은 최근 시험 이만큼에서 이만큼을 고른다. 옛날 실수가 끝없이 남지 않게 한다. */
export const LATELY = 10;
const OFTEN = 3;

/** 앞뒤의 빈칸을 없애고 길이를 맞춘 이름 */
export const tidy = (name: string): string => [...name.normalize('NFC').replace(/\s+/g, ' ').trim()].slice(0, LONGEST).join('').trim();

export const isItem = (id: unknown): id is Item => typeof id === 'string' && (Object.hasOwn(FAULTS, id) || Object.hasOwn(FAILS, id));

function toExam(value: unknown): Exam | null {
  const { at, mode, course, score, verdict, wrong } = (value ?? {}) as Partial<Exam>;
  if (typeof score !== 'number' || !(score >= 0 && score <= FULL)) return null;
  if (mode !== 'practice' && mode !== 'real') return null;
  if (verdict !== 'pass' && verdict !== 'low' && verdict !== 'fail') return null;
  return { at: Number(at) || 0, mode, course: String(course ?? ''), score, verdict, wrong: Array.isArray(wrong) ? wrong.filter(isItem) : [] };
}

function toPark(value: unknown): Park | null {
  const { at, kind, help, score, passed, crashed, seconds } = (value ?? {}) as Partial<Park>;
  if (typeof score !== 'number' || !(score >= 0 && score <= FULL)) return null;
  if (kind !== 'reverse' && kind !== 'parallel') return null;
  return { at: Number(at) || 0, kind, help: help !== false, score, passed: passed === true, crashed: crashed === true, seconds: Number(seconds) || 0 };
}

function toMatch(value: unknown): Match | null {
  const { at, place, among } = (value ?? {}) as Partial<Match>;
  return typeof place === 'number' && typeof among === 'number' && place >= 1 && place <= among ? { at: Number(at) || 0, place, among } : null;
}

export const listOf = <T>(value: unknown, read: (item: unknown) => T | null): T[] => (Array.isArray(value) ? value : []).flatMap((item) => read(item) ?? []);

/** 저장해 둔 글을 읽는다. 알아볼 수 없는 것은 버린다. */
export function parse(text: string | null): Family {
  try {
    const { people, who } = (JSON.parse(text ?? 'null') ?? {}) as Partial<Family>;
    const found = new Map<string, Person>();
    for (const person of Array.isArray(people) ? (people as unknown[]) : []) {
      const { name, exams, parks, matches } = (person ?? {}) as Partial<Person>;
      const clean = typeof name === 'string' ? tidy(name) : '';
      if (clean && !found.has(clean)) found.set(clean, { name: clean, exams: listOf(exams, toExam), parks: listOf(parks, toPark), matches: listOf(matches, toMatch) });
    }
    return { people: [...found.values()], who: typeof who === 'string' && found.has(who) ? who : null };
  } catch {
    return NOBODY;
  }
}

/** 이 이름으로 운전한다. 처음 보는 이름이면 가족에 넣는다. */
export function join(family: Family, text: string): Family {
  const name = tidy(text);
  if (!name) return family;
  const known = family.people.some((person) => person.name === name);
  return { people: known ? family.people : [...family.people, { name, exams: [], parks: [], matches: [] }], who: name };
}

/** 이름과 그 기록을 지운다. */
export const leave = ({ people, who }: Family, name: string): Family => ({ people: people.filter((person) => person.name !== name), who: who === name ? null : who });

/** 지금 운전하는 사람. 이름 없이 달리면 null */
export const driver = ({ people, who }: Family): Person | null => people.find(({ name }) => name === who) ?? null;

/** 목록 끝에 더한다. 같은 때에 마친 것은 이미 적은 것이다. */
const added = <T extends { at: number }>(list: T[], one: T): T[] => (list.some(({ at }) => at === one.at) ? list : [...list, one].slice(-KEEP));
/** 한 사람의 기록만 바꾼다. */
const only = ({ people, who }: Family, name: string | null, change: (person: Person) => Person): Family => ({ people: people.map((person) => (person.name === name ? change(person) : person)), who });

/** 방금 끝낸 시험이나 주차 연습을 지금 운전하는 사람의 기록에 적는다. */
export const enter = (family: Family, exam: Exam): Family => only(family, family.who, (person) => ({ ...person, exams: added(person.exams, exam) }));
export const enterPark = (family: Family, park: Park): Family => only(family, family.who, (person) => ({ ...person, parks: added(person.parks, park) }));
/** 모두 달린 가족 대결의 순위를 저마다의 기록에 적는다. at은 마친 때 */
export const enterMatch = (family: Family, at: number, places: readonly { name: string; place: number }[]): Family =>
  places.reduce((all, { name, place }) => only(all, name, (person) => ({ ...person, matches: added(person.matches, { at, place, among: places.length }) })), family);

/** 한 사람이 한 가지 방법으로 본 시험을 셈한 것 */
export interface Tally {
  /** 시험을 본 횟수 */
  taken: number;
  passed: number;
  /** 실격하지 않은 시험의 최고 점수. 없으면 null */
  best: number | null;
}

const best = (scores: readonly number[]): number | null => (scores.length ? Math.max(...scores) : null);

export function tally({ exams }: Person, mode: Mode): Tally {
  const taken = exams.filter((exam) => exam.mode === mode);
  return { taken: taken.length, passed: taken.filter(({ verdict }) => verdict === 'pass').length, best: best(taken.filter(({ verdict }) => verdict !== 'fail').map(({ score }) => score)) };
}

/** 한 가지 주차를 연습한 것을 셈한다. 부딪힌 연습은 합격이 아니므로 최고 점수에도 넣지 않는다. */
export function tallyPark({ parks }: Person, kind: BayKind): Tally {
  const taken = parks.filter((park) => park.kind === kind);
  return { taken: taken.length, passed: taken.filter(({ passed }) => passed).length, best: best(taken.filter(({ crashed }) => !crashed).map(({ score }) => score)) };
}

/** 가족 대결을 한 횟수와 1위를 한 횟수 */
export const tallyMatch = ({ matches }: Person): { taken: number; won: number } => ({ taken: matches.length, won: matches.filter(({ place }) => place === 1).length });

/** 요즘 자주 틀리는 항목. 많이 틀린 것부터, 횟수가 같으면 점수가 큰 것부터(실격이 가장 크다) */
export function often({ exams }: Person): { id: Item; count: number }[] {
  const counts = new Map<Item, number>();
  for (const id of exams.slice(-LATELY).flatMap(({ wrong }) => wrong)) counts.set(id, (counts.get(id) ?? 0) + 1);
  const weight = (id: Item): number => (id in FAULTS ? FAULTS[id as FaultId].points : FULL);
  return [...counts].map(([id, count]) => ({ id, count })).sort((a, b) => b.count - a.count || weight(b.id) - weight(a.id)).slice(0, OFTEN);
}

/** 실전에서 처음 합격한 때. 아직이면 null */
export const licensed = ({ exams }: Person): number | null => exams.find(({ mode, verdict }) => mode === 'real' && verdict === 'pass')?.at ?? null;

/** 이 시험으로 이룬 것: 처음으로 면허를 땄는지, 최고 점수를 넘었으면 그전의 최고 점수 */
export function feat(person: Person, exam: Exam): { first: boolean; beaten: number | null } {
  const { best } = tally({ ...person, exams: person.exams.filter(({ at }) => at < exam.at) }, exam.mode);
  return { first: licensed(person) === exam.at, beaten: best !== null && exam.verdict !== 'fail' && exam.score > best ? best : null };
}

/** 이 연습으로 이룬 것: 도움말 없이 처음 합격했는지, 최고 점수를 넘었으면 그전의 최고 점수 */
export function featPark(person: Person, park: Park): { alone: boolean; beaten: number | null } {
  const before = { ...person, parks: person.parks.filter(({ at, kind }) => at < park.at && kind === park.kind) };
  const { best } = tallyPark(before, park.kind);
  return { alone: park.passed && !park.help && !before.parks.some(({ help, passed }) => passed && !help), beaten: best !== null && !park.crashed && park.score > best ? best : null };
}

/** 실격이 아닌 것이 먼저, 그다음은 점수가 높은 것이 먼저 */
const better = (a: Exam, b: Exam): number => Number(a.verdict === 'fail') - Number(b.verdict === 'fail') || (a.verdict === 'fail' ? 0 : b.score - a.score);

/** 같은 코스를 달린 가족의 순위. 사람마다 가장 잘한 시험 하나로 겨루고, 비기면 같은 순위이다. */
export function ranking({ people }: Family, course: string): { place: number; name: string; exam: Exam }[] {
  const bests = people.flatMap(({ name, exams }) => {
    const [exam] = exams.filter((it) => it.course === course).sort(better);
    return exam ? [{ name, exam }] : [];
  });
  return bests.sort((a, b) => better(a.exam, b.exam)).map((it) => ({ place: 1 + bests.filter((other) => better(other.exam, it.exam) < 0).length, ...it }));
}

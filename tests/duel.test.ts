/** 가족 대결: 순위 매기기, 차례 바꾸기, 저장해 둔 대결 읽기, 순위를 발표하는 말 */
import { describe, expect, it } from 'vitest';
import { again, enough, later, nextOf, percent, played, remaining, standings, toDuel, type Duel, type Turn } from '../src/scoring/duel';
import { driver, enterMatch, join, leave, NOBODY, parse, tallyMatch, type Family } from '../src/scoring/records';
import { winners } from '../src/ui/duel';

const turn = (name: string, score: number, more: Partial<Turn> = {}): Turn => ({ name, at: 1000, score, verdict: score >= 70 ? 'pass' : 'low', done: true, far: 1, seconds: 400, wrong: [], ...more });
const failed = (name: string, score: number, far: number, done = false): Turn => turn(name, score, { verdict: 'fail', far, done });
const stopped = (name: string, score: number, far: number): Turn => turn(name, score, { far, done: false });
const duel = (names: string[], turns: Turn[] = []): Duel => ({ course: '20631592', mode: 'real', seed: 7, names, turns });
const run = (...turns: Turn[]): Duel => turns.reduce(played, duel(turns.map(({ name }) => name)));
const places = (now: Duel) => standings(now).map(({ place, turn: { name } }) => `${place} ${name}`);

describe('가족 대결의 순위', () => {
  it('끝까지 달린 사람은 점수로 순위를 매긴다. 불합격이어도 점수대로이다', () => {
    expect(places(run(turn('아빠', 85), turn('엄마', 97), turn('나', 62)))).toEqual(['1 엄마', '2 아빠', '3 나']);
  });

  it('비기면 같은 순위이고, 그다음 사람은 그만큼 밀린다. 먼저 달린 사람이 앞에 적힌다', () => {
    expect(places(run(turn('아빠', 85), turn('엄마', 90), turn('나', 90), turn('동생', 85), turn('이모', 40)))).toEqual(['1 엄마', '1 나', '3 아빠', '3 동생', '5 이모']);
  });

  it('실격하거나 그만둔 사람은 점수가 높아도 끝까지 달린 사람 다음이고, 그 안에서는 멀리 간 순서이다', () => {
    const all = run(failed('아빠', 100, 0.2), stopped('엄마', 93, 0.7), turn('나', 41), failed('동생', 100, 0.7), stopped('이모', 100, 0.05));
    // 똑같이 70%를 갔으면 점수가 높은 사람이 앞이다.
    expect(places(all)).toEqual(['1 나', '2 동생', '3 엄마', '4 아빠', '5 이모']);
  });

  it('연습처럼 달리면 실격하고도 끝까지 갈 수 있다. 도중에 끝난 사람보다 앞이고, 실격하지 않은 사람보다는 뒤이다', () => {
    expect(places(run(failed('아빠', 60, 0.998, true), failed('엄마', 90, 0.998), turn('나', 30)))).toEqual(['1 나', '2 아빠', '3 엄마']);
  });

  it('화면에 적는 만큼만 가린다. 1%도 차이 나지 않게 갔으면 점수를 본다', () => {
    expect(places(run(failed('아빠', 80, 0.436), failed('엄마', 80, 0.431), failed('나', 93, 0.43)))).toEqual(['1 나', '2 아빠', '2 엄마']);
    expect([percent({ done: false, far: 0.9999 }), percent({ done: true, far: 0.99 }), percent({ done: false, far: -0.01 }), percent({ done: false, far: 0.295 })]).toEqual([99, 100, 0, 29]);
  });
});

describe('가족 대결의 차례', () => {
  it('고른 차례대로 한 번씩만 달린다', () => {
    let now = duel(['아빠', '엄마', '나']);
    expect(nextOf(now)).toBe('아빠');
    // 차례가 아닌 사람의 결과는 받지 않는다.
    expect(played(now, turn('엄마', 90))).toBe(now);
    now = played(now, turn('아빠', 80));
    // 그림이 끊겨 결과표를 다시 열어도 두 번 세지 않는다.
    expect(played(now, turn('아빠', 80))).toBe(now);
    expect([nextOf(now), remaining(now)]).toEqual(['엄마', 2]);
    now = played(played(now, turn('엄마', 90)), turn('나', 70));
    expect([nextOf(now), remaining(now)]).toEqual([null, 0]);
    expect(played(now, turn('나', 100))).toBe(now);
  });

  it('나중에 달리기로 하면 남은 사람 맨 뒤로 간다', () => {
    const now = played(duel(['아빠', '엄마', '나', '동생']), turn('아빠', 80));
    expect(later(now).names).toEqual(['아빠', '나', '동생', '엄마']);
    expect(later(later(later(now))).names).toEqual(now.names);
    // 혼자 남았으면 그대로이다.
    const last = played(played(later(now), turn('나', 80)), turn('동생', 80));
    expect(later(last).names).toEqual(last.names);
  });

  it('남은 사람을 기다리지 않고 끝낼 수 있다', () => {
    const now = enough(played(played(duel(['아빠', '엄마', '나']), turn('아빠', 80)), turn('엄마', 90)));
    expect(nextOf(now)).toBeNull();
    expect(places(now)).toEqual(['1 엄마', '2 아빠']);
  });

  it('한 번 더 하면 처음 달린 사람이 맨 뒤로 가고, 신호와 차들이 바뀐다', () => {
    const next = again(run(turn('아빠', 80), turn('엄마', 90), turn('나', 70)), 8);
    expect(next).toEqual({ ...duel(['엄마', '나', '아빠']), seed: 8 });
  });
});

describe('저장해 둔 가족 대결', () => {
  it('저장한 그대로 읽는다', () => {
    const now = later(played(duel(['아빠', '엄마', '나']), turn('아빠', 80, { wrong: ['silent', 'silent', 'signal'] })));
    expect(toDuel(JSON.parse(JSON.stringify(now)))).toEqual(now);
  });

  it('알아볼 수 없는 것은 버린다', () => {
    const good = duel(['아빠', '엄마']);
    for (const bad of [null, 3, '아빠', {}, { ...good, course: 5 }, { ...good, mode: 'free' }, { ...good, names: '아빠' }, { ...good, names: ['아빠'] }, { ...good, names: ['아빠', '아빠', ' ', 4] }]) expect(toDuel(bad)).toBeNull();
    const messy = { ...good, seed: '?', turns: [null, { name: '아빠' }, { ...turn('아빠', 80), score: 500 }, { ...turn('아빠', 80), verdict: '?' }, { ...turn('아빠', 80), wrong: ['silent', '모르는 것', 'toString'], seconds: 'x' }, turn('아빠', 90), turn('모르는 사람', 90)] };
    expect(toDuel(messy)).toEqual({ ...good, seed: 1, turns: [turn('아빠', 80, { wrong: ['silent'], seconds: 0 })] });
  });
});

describe('가족 대결의 기록', () => {
  const family = (): Family => ['아빠', '엄마', '나'].reduce(join, NOBODY);
  const settle = (all: Family, at: number, now: Duel) => enterMatch(all, at, standings(now).map(({ place, turn: { name } }) => ({ name, place })));

  it('순위를 저마다의 기록에 적고, 지금 운전하는 사람은 그대로 둔다', () => {
    let all = settle(family(), 5000, run(turn('아빠', 80), turn('엄마', 90)));
    expect(all.people.map(({ matches }) => matches)).toEqual([[{ at: 5000, place: 2, among: 2 }], [{ at: 5000, place: 1, among: 2 }], []]);
    expect(all.who).toBe('나');
    // 같은 대결을 다시 적어도 한 번만 센다.
    all = settle(all, 5000, run(turn('아빠', 80), turn('엄마', 90)));
    all = settle(all, 6000, run(turn('아빠', 80), turn('엄마', 90), turn('나', 90)));
    expect(all.people.map(tallyMatch)).toEqual([{ taken: 2, won: 0 }, { taken: 2, won: 2 }, { taken: 1, won: 1 }]);
    expect(parse(JSON.stringify(all))).toEqual(all);
  });

  it('기록에서 지운 사람은 건너뛴다', () => {
    const all = settle(leave(family(), '엄마'), 5000, run(turn('아빠', 80), turn('엄마', 90)));
    expect(all.people.map(({ name, matches }) => [name, matches.length])).toEqual([['아빠', 1], ['나', 0]]);
  });

  it('대결이 없던 때의 기록과 깨진 기록도 읽는다', () => {
    const old = parse(JSON.stringify({ people: [{ name: '아빠', exams: [], parks: [] }], who: '아빠' }));
    expect(driver(old)).toEqual({ name: '아빠', exams: [], parks: [], matches: [] });
    const broken = parse(JSON.stringify({ people: [{ name: '아빠', matches: [null, { place: 0, among: 2 }, { place: 3, among: 2 }, { place: '1', among: 2 }, { at: 9, place: 1, among: 2 }] }], who: '아빠' }));
    expect(driver(broken)!.matches).toEqual([{ at: 9, place: 1, among: 2 }]);
  });
});

describe('순위를 발표하는 말', () => {
  it('혼자 이겼을 때와 비겼을 때, 만점일 때를 나눠 말한다', () => {
    expect(winners(run(turn('아빠', 80), turn('엄마', 90)))).toEqual({ title: '엄마 우승!', text: '90점으로 가장 잘 달렸어요.', voice: '우승은 엄마입니다. 축하합니다!' });
    expect(winners(run(turn('아빠', 80), turn('엄마', 100))).text).toContain('감점이 하나도 없어요');
    expect(winners(run(turn('아빠', 90), turn('엄마', 90), turn('나', 20)))).toMatchObject({ title: '아빠, 엄마 공동 우승!', text: '90점으로 똑같아요. 한 번 더 겨뤄 볼까요?' });
  });

  it('모두 실격하거나 그만두면 우승이라고 하지 않고, 왜 1위인지 말한다', () => {
    const far = winners(run(failed('아빠', 100, 0.3), stopped('엄마', 90, 0.6)));
    expect(far).toMatchObject({ title: '엄마 1위!', text: expect.stringContaining('가장 멀리 간') });
    expect(far.voice).not.toContain('우승');
    expect(winners(run(failed('아빠', 80, 1, true), failed('엄마', 90, 1, true)))).toMatchObject({ title: '엄마 1위!', text: expect.stringContaining('점수가 가장 높은') });
  });
});

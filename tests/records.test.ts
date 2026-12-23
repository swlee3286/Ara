/** 가족 기록 */
import { describe, expect, it } from 'vitest';
import type { FailId, FaultId } from '../src/scoring/items';
import type { Verdict } from '../src/scoring/judge';
import { driver, enter, enterPark, feat, featPark, join, LATELY, leave, licensed, NOBODY, often, parse, ranking, tally, tallyPark, tidy, type Exam, type Family, type Mode, type Park } from '../src/scoring/records';

let clock = 0;
const exam = (score: number, verdict: Verdict, { mode = 'real', course = '20631592', wrong = [] }: { mode?: Mode; course?: string; wrong?: (FaultId | FailId)[] } = {}): Exam => ({ at: ++clock, mode, course, score, verdict, wrong });
/** 이름마다 시험을 차례로 본 가족. 마지막 사람이 운전하고 있다. */
const family = (records: Record<string, Exam[]>): Family => Object.entries(records).reduce((all, [name, exams]) => exams.reduce(enter, join(all, name)), NOBODY);
const person = (exams: Exam[]) => driver(family({ 아빠: exams }))!;

describe('가족 기록', () => {
  it('이름을 다듬는다', () => {
    expect(tidy('  우리   아빠 ')).toBe('우리 아빠');
    expect(tidy('아주아주아주긴이름입니다')).toBe('아주아주아주긴이');
    expect(tidy('   ')).toBe('');
    // 맥에서 자모로 풀려 들어온 글자도 같은 이름이다.
    expect(tidy('아빠'.normalize('NFD'))).toBe('아빠');
  });

  it('이름을 넣고 고르고 지운다', () => {
    let all = join(join(NOBODY, '아빠'), ' 엄마 ');
    expect(all.people.map(({ name }) => name)).toEqual(['아빠', '엄마']);
    expect(all.who).toBe('엄마');
    // 이미 있는 이름이면 그 사람을 고른다.
    all = join(enter(all, exam(80, 'pass')), '아빠');
    expect(all.people).toHaveLength(2);
    expect(driver(all)!.name).toBe('아빠');
    expect(join(all, '  ')).toBe(all);
    // 다른 사람을 지워도 고른 사람은 그대로이다.
    expect(leave(all, '엄마')).toEqual({ people: [{ name: '아빠', exams: [], parks: [], matches: [] }], who: '아빠' });
    expect(leave(all, '아빠').who).toBeNull();
    expect(driver(leave(all, '아빠'))).toBeNull();
  });

  it('지금 운전하는 사람에게만 적고, 이름 없이 달리면 적지 않는다', () => {
    const all = enter(join(join(NOBODY, '아빠'), '엄마'), exam(90, 'pass'));
    expect(all.people.map(({ exams }) => exams.length)).toEqual([0, 1]);
    const nobody = { ...all, who: null };
    expect(enter(nobody, exam(70, 'pass'))).toEqual(nobody);
  });

  it('최고 점수와 합격 횟수를 실전과 연습으로 나눠 센다', () => {
    const me = person([
      exam(65, 'low'),
      exam(93, 'pass'),
      // 실격한 시험의 점수는 최고 점수가 아니다.
      exam(100, 'fail'),
      exam(86, 'pass'),
      exam(100, 'pass', { mode: 'practice' }),
    ]);
    expect(tally(me, 'real')).toEqual({ taken: 4, passed: 2, best: 93 });
    expect(tally(me, 'practice')).toEqual({ taken: 1, passed: 1, best: 100 });
    expect(tally(person([]), 'real')).toEqual({ taken: 0, passed: 0, best: null });
    expect(tally(person([exam(95, 'fail')]), 'real')).toEqual({ taken: 1, passed: 0, best: null });
  });

  it('자주 틀리는 항목 세 개를 많이 틀린 것부터 보인다', () => {
    const me = person([exam(60, 'low', { wrong: ['silent', 'silent', 'neutral', 'jolt'] }), exam(80, 'fail', { mode: 'practice', wrong: ['silent', 'blind', 'signal', 'neutral'] })]);
    // 횟수가 같으면 점수가 큰 것부터. 실격이 가장 크다.
    expect(often(me)).toEqual([{ id: 'silent', count: 3 }, { id: 'neutral', count: 2 }, { id: 'signal', count: 1 }]);
    expect(often(person([exam(100, 'pass')]))).toEqual([]);
    // 이제 틀리지 않는 것은 빠진다.
    const grown = person([exam(80, 'pass', { wrong: ['blind', 'blind'] }), ...Array.from({ length: LATELY }, () => exam(95, 'pass', { wrong: ['neutral'] }))]);
    expect(often(grown)).toEqual([{ id: 'neutral', count: LATELY }]);
  });

  it('실전에서 처음 합격한 때를 안다', () => {
    const first = exam(75, 'pass');
    expect(licensed(person([exam(100, 'pass', { mode: 'practice' }), exam(60, 'low'), exam(90, 'fail')]))).toBeNull();
    expect(licensed(person([exam(60, 'low'), first, exam(90, 'pass')]))).toBe(first.at);
  });

  it('처음 딴 면허와 새 최고 점수를 알아본다', () => {
    const exams = [exam(80, 'low'), exam(75, 'pass'), exam(75, 'pass'), exam(100, 'fail'), exam(99, 'pass', { mode: 'practice' }), exam(88, 'pass')];
    const me = person(exams);
    // 처음 본 시험은 견줄 것이 없다. 실격한 시험은 점수가 높아도 최고 점수가 아니고, 연습은 따로 견준다.
    expect(exams.map((it) => feat(me, it))).toEqual([
      { first: false, beaten: null },
      { first: true, beaten: null },
      { first: false, beaten: null },
      { first: false, beaten: null },
      { first: false, beaten: null },
      { first: false, beaten: 80 },
    ]);
  });

  it('같은 시험을 두 번 적지 않는다', () => {
    const it = exam(80, 'pass');
    const all = enter(family({ 아빠: [exam(70, 'pass'), it] }), it);
    expect(driver(all)!.exams).toHaveLength(2);
  });

  it('같은 코스를 달린 가족의 순위를 매긴다', () => {
    const all = family({
      아빠: [exam(79, 'pass'), exam(88, 'pass', { mode: 'practice' }), exam(100, 'pass', { course: '1' })],
      엄마: [exam(95, 'fail'), exam(88, 'pass')],
      나: [exam(100, 'fail')],
      형: [exam(65, 'low')],
      동생: [exam(90, 'pass', { course: '1' })],
    });
    expect(ranking(all, '20631592').map(({ place, name, exam: { score } }) => [place, name, score])).toEqual([[1, '아빠', 88], [1, '엄마', 88], [3, '형', 65], [4, '나', 100]]);
    expect(ranking(all, '1').map(({ name }) => name)).toEqual(['아빠', '동생']);
    expect(ranking(all, '없는 코스')).toEqual([]);
  });

  it('저장했다가 읽으면 그대로이고, 망가진 것은 버린다', () => {
    const all = family({ 아빠: [exam(79, 'pass', { wrong: ['silent'] })], 엄마: [] });
    expect(parse(JSON.stringify(all))).toEqual(all);
    for (const text of [null, '', '{', 'null', '3', '[]', '{"people":3}', '{"people":[null,5,{"name":7},{"name":" "}]}']) expect(parse(text), String(text)).toEqual(NOBODY);
    const broken = { people: [{ name: '아빠', exams: [null, { score: 'x' }, { ...exam(80, 'pass'), wrong: ['silent', '모르는 것', 3, 'toString'] }, { ...exam(80, 'pass'), verdict: '?' }] }, { name: '아빠', exams: [] }], who: '없는 사람' };
    const read = parse(JSON.stringify(broken));
    expect(read.who).toBeNull();
    expect(read.people).toHaveLength(1);
    expect(read.people[0].exams.map(({ wrong }) => wrong)).toEqual([['silent']]);
  });

  it('시험이 아주 많아도 끝없이 쌓이지 않는다', () => {
    const many = person(Array.from({ length: 330 }, (_, i) => exam(i % 100, 'pass')));
    expect(many.exams).toHaveLength(300);
    expect(many.exams.at(-1)!.score).toBe(29);
  });
});

describe('주차 연습의 기록', () => {
  const park = (score: number, more: Partial<Park> = {}): Park => ({ at: ++clock, kind: 'reverse', help: true, score, passed: score >= 80, crashed: false, seconds: 40, ...more });
  const parker = (parks: Park[]) => driver(parks.reduce(enterPark, join(NOBODY, '아빠')))!;

  it('후진 주차와 평행 주차를 따로 세고, 부딪힌 연습은 최고 점수에 넣지 않는다', () => {
    const me = parker([park(70), park(95), park(100, { crashed: true, passed: false }), park(85, { kind: 'parallel' })]);
    expect(tallyPark(me, 'reverse')).toEqual({ taken: 3, passed: 1, best: 95 });
    expect(tallyPark(me, 'parallel')).toEqual({ taken: 1, passed: 1, best: 85 });
    // 시험 기록에는 섞이지 않는다.
    expect(tally(me, 'practice').taken).toBe(0);
  });

  it('도움말 없이 처음 합격한 것과 새 최고 점수를 알아본다', () => {
    const parks = [park(90), park(85, { help: false }), park(95, { help: false }), park(100, { crashed: true, passed: false }), park(80, { kind: 'parallel', help: false })];
    const me = parker(parks);
    expect(parks.map((it) => featPark(me, it))).toEqual([
      { alone: false, beaten: null },
      { alone: true, beaten: null },
      { alone: false, beaten: 90 },
      { alone: false, beaten: null },
      { alone: true, beaten: null },
    ]);
  });

  it('저장했다가 읽으면 그대로이고, 주차 연습이 생기기 전의 기록도 읽는다', () => {
    const all = enterPark(join(NOBODY, '아빠'), park(90));
    expect(parse(JSON.stringify(all))).toEqual(all);
    // 같은 연습을 두 번 적지 않는다.
    expect(enterPark(all, all.people[0].parks[0])).toEqual(all);
    const old = parse(JSON.stringify({ people: [{ name: '엄마', exams: [exam(80, 'pass')] }], who: '엄마' }));
    expect(old.people[0]).toMatchObject({ name: '엄마', parks: [] });
    expect(old.people[0].exams).toHaveLength(1);
    const broken = parse(JSON.stringify({ people: [{ name: '나', exams: [], parks: [null, { score: 90 }, { ...park(90), kind: '?' }, { ...park(500) }, park(75)] }], who: '나' }));
    expect(broken.people[0].parks.map(({ score }) => score)).toEqual([75]);
  });
});

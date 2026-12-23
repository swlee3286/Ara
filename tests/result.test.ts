/** 결과표에 적는 말과 지도 위 번호 점의 자리 */
import { describe, expect, it } from 'vitest';
import type { Pt } from '../src/map/types';
import type { Duel } from '../src/scoring/duel';
import type { FailId, FaultId } from '../src/scoring/items';
import type { Note, Verdict } from '../src/scoring/judge';
import { headline, spread, type Outcome } from '../src/ui/result';

const note = (id: FaultId | FailId, points: number): Note => ({ id, points, time: 1, p: [0, 0], place: '', speed: 0, why: '' });
const told = (score: number, verdict: Verdict, notes: Note[] = [], stopped = false, duel: Outcome['duel'] = null) => headline({ judge: { score, verdict, notes, trail: [] }, stopped, duel });

describe('결과표', () => {
  it('합격, 불합격, 실격, 중간에 그만둔 것을 나눠 적는다', () => {
    expect(told(100, 'pass')).toMatchObject({ kind: 'pass', title: '합격', text: expect.stringContaining('하나도 없어요') });
    expect(told(70, 'pass', [note('blind', 10)])).toMatchObject({ kind: 'pass', title: '합격', text: expect.stringContaining('70점 이상') });
    expect(told(63, 'low', [note('blind', 10)])).toMatchObject({ kind: 'low', title: '불합격', text: expect.stringContaining('7점이 모자랐어요') });
    expect(told(93, 'fail', [note('corner', 7), note('signal', 0), note('signal', 0), note('belt', 0)])).toMatchObject({ kind: 'fail', title: '실격', text: '실격한 까닭: 신호 위반, 안전벨트 미착용. 점수와 상관없이 실격이에요.' });
    expect(told(93, 'pass', [note('corner', 7)], true)).toMatchObject({ kind: 'stopped', title: '중간에 그만둠' });
    // 가족 대결에서는 순위가 어떻게 되는지 알려 준다.
    const now: Duel = { course: '20631592', mode: 'real', seed: 1, names: ['아빠', '엄마'], turns: [] };
    expect(told(93, 'pass', [], true).text).toContain('기록에는 남지 않아요');
    expect(told(93, 'pass', [], true, { now, racer: '아빠' })).toMatchObject({ kind: 'stopped', text: expect.stringContaining('끝까지 달린 사람 다음 순위') });
    // 실격한 뒤에 그만두었으면 실격이다.
    expect(told(100, 'fail', [note('crash', 0)], true).kind).toBe('fail');
  });

  it('한곳에 몰린 번호 점은 겹치지 않게 옆으로 띄운다', () => {
    const points: Pt[] = [[100, 100], [100, 100], [110, 95], [300, 100], [126, 100], [100, 180]];
    const placed = spread(points, 26);
    expect(placed).toHaveLength(points.length);
    placed.forEach((a, i) => {
      for (const b of placed.slice(i + 1)) expect(Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]))).toBeGreaterThanOrEqual(25.5);
    });
    // 혼자 있는 점은 제자리에 둔다.
    expect(placed[0]).toEqual([100, 100]);
    expect(placed[3]).toEqual([300, 100]);
    expect(placed[5]).toEqual([100, 180]);
  });
});

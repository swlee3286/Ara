/** 시험 코스를 달리는 두 가지 방법을 화면에 적는 말 */
import type { Mode } from '../scoring/records';

export type { Mode };

export const MODES: Record<Mode, { name: string; about: string; go: string }> = {
  practice: { name: '연습', about: '틀리면 그 자리에서 까닭을 알려 줘요. 실격이어도 계속 달려요.', go: '이 코스로 연습하기' },
  real: { name: '실전', about: '진짜 시험처럼 감점 소리만 나요. 실격하면 바로 끝나요.', go: '이 코스로 시험 보기' },
};

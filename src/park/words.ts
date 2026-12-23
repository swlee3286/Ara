/** 선생님이 시키는 일을 화면에 적을 말과 목소리로 할 말로 바꾼다. */
import type { BayKind } from '../map/lot';
import type { Task } from './coach';
import type { Wheel } from './path';

export interface Words {
  /** 할 일. 누를 키는 {←}처럼 중괄호로 싼다. */
  text: string;
  /** 어떻게, 왜 하는지. 없으면 빈 글자 */
  why: string;
  /** 목소리로 할 짧은 말. 말하지 않을 것이면 빈 글자 */
  voice: string;
}

const KEY: Record<Wheel, string> = { 1: '{←}', 0: '', [-1]: '{→}' };
const WAY: Record<Wheel, string> = { 1: '왼쪽', 0: '', [-1]: '오른쪽' };

/** 이 토막을 왜 가는지. first이면 연습을 시작하고 처음 가는 것 */
function reason({ gear, wheel }: Task, kind: BayKind, first: boolean): string {
  if (gear > 0) return wheel ? '앞으로 나가며 차를 바로잡아요.' : !first ? '앞으로 조금 나가 자리를 만들어요.' : kind === 'reverse' ? '노란 칸을 지나 앞으로 나가요.' : '노란 칸 앞의 차와 나란히 설 때까지 가요.';
  if (!wheel) return first ? '뒤로 조금 물러나요.' : '뒤로 곧게 들어가요.';
  if (kind === 'reverse') return '차 뒤가 칸으로 들어가게 돌아요.';
  return wheel < 0 ? '차 뒤를 칸 쪽으로 넣어요.' : '차 앞도 칸 안으로 넣어요.';
}

/** first이면 연습을 시작하고 아직 가는 쪽을 바꾸지 않았다. */
export function wordsOf(task: Task, kind: BayKind, first: boolean): Words {
  const { act, gear, wheel, danger } = task;
  const [key, way] = [KEY[wheel], WAY[wheel]];
  const why = reason(task, kind, first);
  const where = gear > 0 ? '앞으로' : '뒤로';
  switch (act) {
    case 'start':
      return { text: '{Enter} 시동을 켜세요', why: '', voice: '시동을 켜세요.' };
    case 'stop':
      return { text: '{↓} 멈추세요', why: danger ? '이대로 가면 부딪혀요!' : '', voice: '멈추세요.' };
    case 'gear':
      return gear > 0 ? { text: '{↓}를 누른 채 {4} 기어를 D로', why, voice: '기어를 디에 넣으세요.' } : { text: '{↓}를 누른 채 {2} 기어를 R로', why, voice: '기어를 알에 넣으세요.' };
    case 'free':
      return { text: '{Space} 주차 브레이크를 푸세요', why: '', voice: '주차 브레이크를 푸세요.' };
    case 'turn':
      return { text: `{↓}를 누른 채 ${key} 핸들을 ${way} 끝까지`, why, voice: `핸들을 ${way} 끝까지 돌리세요.` };
    case 'release':
      return { text: '핸들을 놓으세요', why: '화살표 키에서 손을 떼면 핸들이 저절로 풀려요.', voice: '핸들을 놓으세요.' };
    case 'go':
      return { text: wheel ? `${key}는 누른 채 {↓}만 떼세요` : '{↓}를 떼세요', why: `저절로 천천히 ${where} 가요. ${why}`, voice: wheel ? `핸들을 잡은 채 천천히 ${where} 가세요.` : `천천히 ${where} 가세요.` };
    case 'keep':
      return { text: wheel ? `${key}를 누른 채 그대로 가세요` : '그대로 가세요', why, voice: '' };
    case 'touch':
      return { text: `${key}를 살짝 누르세요`, why: '차를 칸과 나란하게 맞춰요.', voice: `${way}으로 살짝.` };
    case 'lock':
      return { text: '{Space} 주차 브레이크를 거세요', why: '다 들어왔어요!', voice: '주차 브레이크를 거세요.' };
    case 'park':
      return { text: '{↓}를 누른 채 {1} 기어를 P로', why: '', voice: '기어를 피에 두세요.' };
    case 'off':
      return { text: '{Enter} 시동을 끄세요', why: '', voice: '시동을 끄세요.' };
    case 'done':
      return { text: '다 세웠어요!', why: '', voice: '' };
    case 'lost':
      return { text: '조금 움직여 보세요', why: '여기서는 들어가는 길을 찾지 못했어요. 자리를 옮기면 다시 알려 줄게요.', voice: '조금 움직여 보세요.' };
  }
}

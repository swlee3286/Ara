/** 벽이나 간판에 쓸 글자의 자리. 실제 글자 모양은 화면을 그릴 때 만든다. */
import type { Rgb } from './mesh';
import type { Pt3 } from './types';

/** 글씨체. 없으면 보통 고딕이다. heavy는 더 굵은 글씨, brush는 붓글씨 느낌 */
export type Face = 'heavy' | 'brush';

export interface Writing {
  text: string;
  /** 글자 가운데 */
  p: Pt3;
  /** 읽는 사람이 볼 때 오른쪽 방향(라디안) */
  right: number;
  /** 글자 높이(m) */
  size: number;
  /** 이보다 길면 줄여서 맞춘다. */
  width: number;
  color: Rgb;
  /** 글자 뒤에 대는 판의 색. 없으면 벽에 바로 쓴다. */
  board?: Rgb;
  face?: Face;
  /** 멀리서도 보여야 하는 큰 글자 */
  far?: boolean;
  /** 위에서 아래로 쓴다. 이때 width는 쓰지 않는다. */
  down?: boolean;
  /** 노면에 눕혀 쓴다. 달리면서 읽도록 앞뒤로 길게 늘인다. */
  flat?: boolean;
}

/** 세로로 쓸 때 글자 하나가 차지하는 높이(글자 높이의 배) */
export const DOWN_STEP = 1.06;

/** 판에 쓰는 글자가 대략 차지하는 폭. 한글은 높이만큼, 숫자와 영어는 절반쯤이다. */
export const roughWidth = (text: string, size: number): number =>
  [...text].reduce((sum, c) => sum + (/[ -~]/.test(c) ? (c === ' ' ? 0.32 : 0.6) : 0.95), 0) * size;

/** 확인 화면에만 쓰는 자료(map-review.json). 게임은 읽지 않는다. */
import type { Pt, RoadClass } from '../map/types';

/**
 * arms: 이름과 갈래 수가 다른 교차로, turn: 못 가는 방향이 있는 큰 교차로, lone: 교차로가 아닌 곳의 신호등,
 * close: 가까이 붙은 큰 교차로, signal: 신호등을 추정한 교차로, merged: 하나로 묶은 교차로, roundabout: 회전교차로,
 * overpass: 입체 교차, gap: 끊긴 것 같은 길, construction: 공사 중이라 뺀 도로
 */
export type CheckKind =
  | 'arms'
  | 'turn'
  | 'lone'
  | 'close'
  | 'signal'
  | 'merged'
  | 'roundabout'
  | 'overpass'
  | 'gap'
  | 'construction';

/** 실제와 다를 수 있어 사람이 봐야 하는 곳. 목록 순서가 화면에 보이는 번호다. */
export interface Check {
  kind: CheckKind;
  title: string;
  why: string;
  p: Pt;
  /** 관련 교차로 번호. 없으면 -1 */
  junction: number;
}

/** 도로 이름별로 추정한 값이 얼마나 되는지. 길이는 m이고 왕복 분리 도로는 한 번만 센다. */
export interface Estimate {
  name: string;
  cls: RoadClass;
  length: number;
  /** 규칙으로 추정한 길이 */
  lanes: number;
  speed: number;
  /** 지금 쓰고 있는 값. 예: "4", "4~6" */
  laneText: string;
  speedText: string;
  p: Pt;
}

/** 교차로에서 막아 둔 방향 */
export interface BlockedTurn {
  junction: number;
  /** 들어오는 도로와 나가는 도로 번호 */
  from: number;
  to: number;
  kind: 'straight' | 'left' | 'right' | 'uturn' | 'merge';
  why: 'restriction' | 'slip' | 'centerline' | 'sharp';
}

export interface Review {
  checks: Check[];
  estimates: Estimate[];
  blocked: BlockedTurn[];
  /** 어린이보호구역 길이(m). children은 초등학교, 특수학교, 유치원, 어린이집만 셌을 때 */
  zones: { all: number; children: number };
}

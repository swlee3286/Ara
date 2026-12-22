/** 지도에 없는 값을 정하는 규칙(기획서 4장)과 도로 모양에 쓰는 치수 */
import type { BuildingKind, RoadClass } from '../../src/map/types';

export const LANE_WIDTH = 3.2;

/** 차로 수는 왕복 기준. oneway는 한 방향으로만 그려진 도로의 차로 수 */
export const ROAD_RULES: Record<RoadClass, { lanes: number; oneway: number; speed: number }> = {
  secondary: { lanes: 4, oneway: 2, speed: 50 },
  tertiary: { lanes: 2, oneway: 2, speed: 50 },
  residential: { lanes: 2, oneway: 1, speed: 30 },
  unclassified: { lanes: 2, oneway: 1, speed: 30 },
};

/** 연결로는 지도에 차로 수가 적힌 두 곳이 모두 1차로라서 1차로로 본다. */
export const LINK_LANES = 1;

export const SCHOOL_ZONE = {
  distance: 100,
  speed: 30,
  /** 경계 없이 점으로만 표시된 학교는 이만큼을 학교 터로 본다. */
  pointRadius: 50,
};

export const LEVEL_HEIGHT = 3;
export const LEVELS: Record<BuildingKind, number> = {
  apartment: 15,
  shop: 4,
  house: 2,
  factory: 2,
  school: 4,
  public: 3,
  frame: 8,
  other: 2,
};

/** 교차로 묶기 */
export const CLUSTER = {
  /** 왕복 분리 도로에서 이 거리 안에 있는 교차 노드는 한 교차로 */
  dual: 30,
  /** 넓은 중앙분리대를 가로지르는 짧은 도로의 양 끝은 이 거리까지 한 교차로 */
  median: 45,
  /** 그 밖의 도로는 교차로 노면이 서로 닿을 만큼 가까울 때만 묶는다(옆길 폭에 더하는 여유) */
  gap: 6,
  /** 교통섬 옆길의 갈림점을 찾는 거리 */
  slip: 75,
};

/** 정지선과 횡단보도. 교차로 모서리에서 바깥쪽으로 순서대로 잰다. */
export const CROSSING = { gap: 1, stopGap: 2.5 };
/** 횡단보도 폭(m). 위성사진에서 재어 보니 차로가 많은 길일수록 넓다. 앞의 것이 놓일 자리가 없으면 다음 것을 쓴다. */
export const crossingWidths = (lanes: number): number[] => (lanes >= 6 ? [8, 6, 4] : lanes >= 4 ? [6, 4] : [4]);

/** 지하차도와 고가도로가 다른 도로와 엇갈리는 곳의 높이 차이와 오르막 기울기 */
export const HEIGHT = { clearance: 5.5, grade: 0.06 };

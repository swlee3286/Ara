/** 위에서 본 지도의 색과 단계 */
import type { AreaKind, BuildingKind, RoadClass, Source, Span, TurnKind } from './types';

export const COLORS = {
  outside: '#dcdfd8',
  ground: '#f3f4ef',
  asphalt: '#6d7783',
  service: '#dfe1dc',
  construction: '#b9a88a',
  path: '#d6cdbd',
  stream: '#8fc3e0',
  centerLine: '#f5c53b',
  paint: '#ffffff',
  zone: '#e5887a',
  check: '#c22f6b',
  selected: '#111827',
  text: '#1f2933',
};

export const AREA_COLORS: Record<AreaKind, string> = {
  apartment: '#eff0e8',
  site: '#e9e3d6',
  bare: '#efe9da',
  paved: '#eae9e4',
  wood: '#c3dcb8',
  grass: '#dbe7c9',
  park: '#cfe5bd',
  school: '#f3e7bf',
  parking: '#e5e7ea',
  pitch: '#c4e0c6',
  water: '#a9d3ea',
};

export const BUILDING_COLORS: Record<BuildingKind, string> = {
  apartment: '#d3cabd',
  shop: '#e3c6a4',
  house: '#d9ccd2',
  factory: '#c8d0d7',
  school: '#e4d08a',
  public: '#bfd2e6',
  frame: '#c9b49a',
  other: '#d6d6d1',
};

export const ROAD_COLORS: Record<RoadClass, string> = {
  secondary: '#4c5866',
  tertiary: '#6d7783',
  unclassified: '#959ea8',
  residential: '#959ea8',
};

export const TURN_COLORS: Record<TurnKind, string> = {
  straight: '#e8ecf1',
  left: '#7cc0ff',
  right: '#ffa25e',
  uturn: '#45e0b8',
  merge: '#e8ecf1',
};

export interface Step {
  color: string;
  label: string;
  has: (value: number) => boolean;
}

export type Mode = 'plain' | 'lanes' | 'speed' | 'guess';

const upTo = (max: number, min = 0) => (v: number) => v > min && v <= max;

/** 차로 수는 왕복 기준 */
export const LANE_STEPS: Step[] = [
  { color: '#6aabf1', label: '1~2차로', has: upTo(2) },
  { color: '#2f7fd6', label: '3~4차로', has: upTo(4, 2) },
  { color: '#1b5fb4', label: '5~6차로', has: upTo(6, 4) },
  { color: '#0e3d7e', label: '7차로 이상', has: upTo(99, 6) },
];

export const SPEED_STEPS: Step[] = [
  { color: '#ec8b50', label: '30', has: upTo(30) },
  { color: '#c65d1b', label: '50', has: upTo(50, 30) },
  { color: '#93400b', label: '60', has: upTo(60, 50) },
  { color: '#5c2504', label: '80', has: upTo(200, 60) },
];

/** 차로 수와 제한속도 가운데 덜 확실한 쪽을 따른다. 0: 지도 값, 1: 같은 이름 도로, 2: 추정 */
export const GUESS_STEPS: Step[] = [
  { color: '#8b95a1', label: '지도에 적힌 값', has: (v) => v === 0 },
  { color: '#ec8b50', label: '같은 이름 도로를 따름', has: (v) => v === 1 },
  { color: '#b34708', label: '추정', has: (v) => v === 2 },
];

const DOUBT: Record<Source, number> = { osm: 0, override: 0, name: 1, rule: 2 };

export const doubt = ({ lanesSrc, speedSrc }: Span): number => Math.max(DOUBT[lanesSrc], DOUBT[speedSrc]);

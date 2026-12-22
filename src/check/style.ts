/** 확인 화면의 색과 이름 */
import type { AreaKind, BuildingKind, RoadClass, Source, Span, TurnKind } from '../map/types';
import type { CheckKind } from './types';

export const COLORS = {
  outside: '#dcdfd8',
  ground: '#f3f4ef',
  asphalt: '#6d7783',
  service: '#dfe1dc',
  construction: '#b9a88a',
  stream: '#8fc3e0',
  centerLine: '#f5c53b',
  paint: '#ffffff',
  zone: '#e5887a',
  check: '#c22f6b',
  selected: '#111827',
  text: '#1f2933',
};

export const AREA_COLORS: Record<AreaKind, string> = {
  site: '#e9e3d6',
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
  other: '#d6d6d1',
};

export const ROAD_COLORS: Record<RoadClass, string> = {
  secondary: '#4c5866',
  tertiary: '#6d7783',
  unclassified: '#959ea8',
  residential: '#959ea8',
};
export const ROAD_CLASSES: Record<RoadClass, string> = {
  secondary: '간선도로',
  tertiary: '보조간선도로',
  unclassified: '작은 도로',
  residential: '동네 길',
};

export const TURN_COLORS: Record<TurnKind, string> = {
  straight: '#e8ecf1',
  left: '#7cc0ff',
  right: '#ffa25e',
  uturn: '#45e0b8',
  merge: '#e8ecf1',
};
export const TURN_NAMES: Record<TurnKind, string> = {
  straight: '직진',
  left: '좌회전',
  right: '우회전',
  uturn: '유턴',
  merge: '합류',
};

const COMPASS = ['동', '북동', '북', '북서', '서', '남서', '남', '남동'];
export const compass = (angle: number): string => `${COMPASS[(Math.round(angle / (Math.PI / 4)) + 8) % 8]}쪽`;

export const SOURCE_NAMES: Record<Source, string> = {
  osm: '지도에 적힌 값',
  name: '같은 이름 도로를 따라 정한 값',
  rule: '추정한 값',
  override: '직접 고친 값',
};

export interface Step {
  color: string;
  label: string;
  has: (value: number) => boolean;
}

export type Mode = 'plain' | 'lanes' | 'speed' | 'guess';

export const MODES: Record<Mode, string> = {
  plain: '기본',
  lanes: '차로 수',
  speed: '제한속도',
  guess: '추정값',
};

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

export const CHECK_GROUPS: Record<CheckKind, { title: string; help: string }> = {
  arms: { title: '이름과 갈래 수가 다른 교차로', help: '이름에 든 숫자와 지도에서 만나는 도로 수가 다릅니다. 실제로 몇 갈래인지 봐 주세요.' },
  turn: {
    title: '못 가는 방향이 있는 교차로',
    help: '지도에 금지 표시가 있거나 길이 이어져 있지 않습니다. 실제로도 그런지 봐 주세요.',
  },
  lone: {
    title: '교차로가 아닌 곳의 신호등',
    help: '지도에 신호등은 있는데 만나는 길이 없어 횡단보도 신호등으로 만들었습니다.',
  },
  close: { title: '아주 가까운 신호 교차로', help: '따로 두었습니다. 실제로는 한 교차로인지 봐 주세요.' },
  signal: {
    title: '신호등을 추정한 교차로',
    help: '큰 도로가 만나는데 지도에 신호등이 없어 넣었습니다. 실제로 신호등이 없는 곳을 알려 주세요.',
  },
  merged: { title: '하나로 묶은 교차로', help: '지도에 교차점이 여러 개로 나뉘어 있어 하나로 묶었습니다.' },
  roundabout: { title: '회전교차로', help: '지도에는 회전교차로로 표시되어 있는데 일반 교차로로 만들었습니다.' },
  overpass: { title: '위아래로 엇갈리는 도로', help: '서로 만나지 않게 만들었습니다.' },
  gap: { title: '끊긴 것 같은 길', help: '다른 도로 바로 앞에서 끝납니다. 실제로 이어져 있는지 봐 주세요.' },
  construction: { title: '공사 중이라 뺀 도로', help: '지도에 공사 중으로 되어 있습니다. 이미 다닐 수 있는 도로를 알려 주세요.' },
};

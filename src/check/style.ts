/** 확인 화면에 쓰는 이름 */
import type { Mode } from '../map/plan-style';
import type { RoadClass, Source, TurnKind } from '../map/types';
import type { CheckKind } from './types';

export const ROAD_CLASSES: Record<RoadClass, string> = {
  secondary: '간선도로',
  tertiary: '보조간선도로',
  unclassified: '작은 도로',
  residential: '동네 길',
};

export const TURN_NAMES: Record<TurnKind, string> = {
  straight: '직진',
  left: '좌회전',
  right: '우회전',
  uturn: '유턴',
  merge: '합류',
};

export const SOURCE_NAMES: Record<Source, string> = {
  osm: '지도에 적힌 값',
  name: '같은 이름 도로를 따라 정한 값',
  rule: '추정한 값',
  override: '직접 고친 값',
};

export const MODES: Record<Mode, string> = {
  plain: '기본',
  lanes: '차로 수',
  speed: '제한속도',
  guess: '추정값',
};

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

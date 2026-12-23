/**
 * map.json의 모양. 게임은 이 파일만 읽는다.
 *
 * 좌표는 지도 가운데를 (0, 0)으로 한 미터 값이다. x는 동쪽, y는 북쪽, z는 위가 +.
 * 실제 위도와 경도는 넣지 않는다.
 */
export type Pt = [x: number, y: number];
export type Pt3 = [x: number, y: number, z: number];

export type RoadClass = 'secondary' | 'tertiary' | 'residential' | 'unclassified';

/** 값의 출처: 지도에 적힌 값, 이름이 같은 도로, 추정 규칙, overrides.json */
export type Source = 'osm' | 'name' | 'rule' | 'override';

export type Structure = 'ground' | 'bridge' | 'tunnel';

/** 한 도로 안에서 구간 번호가 같은 토막. 거리는 도로 시작점에서 잰다. */
export interface Span {
  from: number;
  to: number;
  /** 구간 번호(OSM way 번호). overrides.json에서 이 번호로 고친다. */
  way: string;
  speed: number;
  speedSrc: Source;
  /** 차로 수는 도로 전체가 같지만 값의 출처는 구간마다 다를 수 있다. */
  lanesSrc: Source;
  structure: Structure;
}

/** 교차로와 교차로 사이의 도로 하나 */
export interface Road {
  id: number;
  /** 이름이 없으면 빈 문자열 */
  name: string;
  cls: RoadClass;
  /** 교통섬 옆 우회전 길이나 램프처럼 도로를 이어 주는 연결로 */
  link: boolean;
  oneway: boolean;
  /** 왕복 분리 도로의 한쪽이면 반대쪽 차도 가운데까지의 거리(m), 아니면 0 */
  dual: number;
  from: number;
  to: number;
  /** 도로 가운데 선. from에서 to 방향 */
  pts: Pt3[];
  length: number;
  /** [from→to 방향 차로 수, 반대 방향 차로 수] */
  lanes: [forward: number, backward: number];
  /** 1차로를 양방향이 함께 쓰는 좁은 길 */
  shared: boolean;
  spans: Span[];
  /** 어린이보호구역 범위. 이 안에서는 제한속도가 30이다. */
  zones: [from: number, to: number][];
  /** 양 끝에서 교차로 안쪽에 들어가는 길이 */
  trim: [from: number, to: number];
  /** 코스에 쓸 수 있는지. 지도 밖으로 나가는 도로는 false */
  course: boolean;
}

/**
 * cross: 교차로, merge: 합류나 분기만 있는 곳, split: 왕복 분리가 시작되는 곳,
 * joint: 도로가 그대로 이어지는 곳, end: 막다른 길, edge: 지도 경계에서 잘린 곳
 */
export type JunctionKind = 'cross' | 'merge' | 'split' | 'joint' | 'end' | 'edge';

/** 교차로에 붙은 길 하나. 왕복 분리 도로는 들어오는 차도와 나가는 차도를 한 갈래로 묶는다. */
export interface Arm {
  name: string;
  cls: RoadClass;
  /** 교차로에서 바깥으로 나가는 방향(라디안, 동쪽 0, 반시계 방향 +) */
  angle: number;
  /** 교차로로 들어오는 도로 번호. 없으면 -1 */
  in: number;
  /** 교차로에서 나가는 도로 번호. 없으면 -1 */
  out: number;
}

export interface Junction {
  id: number;
  kind: JunctionKind;
  /** 하나로 묶인 OSM 노드 번호. 첫 번째가 대표 번호이고 overrides.json에서 쓴다. */
  osm: string[];
  name: string;
  /** 이름이 지도에 있던 것인지, 도로 이름으로 만든 것인지 */
  named: boolean;
  p: Pt3;
  /** 교통섬 옆길의 갈림점이면 그 길이 속한 교차로 번호, 아니면 -1 */
  parent: number;
  arms: Arm[];
  signal: Source | null;
  /** 교차로 노면 모양 */
  polygon: Pt[];
}

/** 차로 하나의 가운데 선 */
export interface Lane {
  id: number;
  road: number;
  /** 1이면 도로 pts 순서대로, -1이면 반대로 달린다. */
  dir: 1 | -1;
  /** 중앙선 쪽부터 0(1차로), 1(2차로), ... */
  index: number;
  /** 달리는 방향 순서 */
  pts: Pt3[];
}

export type TurnKind = 'straight' | 'left' | 'right' | 'uturn' | 'merge';

/** 교차로 안에서 차로와 차로를 잇는 길. 두 차로 끝과 조절점 두 개로 된 곡선이다. */
export interface Turn {
  id: number;
  junction: number;
  from: number;
  to: number;
  kind: TurnKind;
  ctrl: [x1: number, y1: number, x2: number, y2: number];
}

export interface StopLine {
  road: number;
  dir: 1 | -1;
  /** 도로 시작점에서 잰 위치 */
  s: number;
  /** 도로 중간의 횡단보도 앞이면 -1 */
  junction: number;
  /** signal: 신호등을 따른다, stop: 일시정지 표지가 있다, yield: 신호 없는 횡단보도라 건너는 사람이 있으면 멈춘다. */
  rule: 'signal' | 'stop' | 'yield';
}

export interface Crosswalk {
  road: number;
  s: number;
  width: number;
  /** 교차로에 딸린 횡단보도면 교차로 번호, 도로 중간이면 -1 */
  junction: number;
  signal: boolean;
  src: Source;
}

export interface BusStop {
  name: string;
  p: Pt;
}

/** frame은 짓고 있어서 뼈대만 선 건물 */
export type BuildingKind =
  | 'apartment'
  | 'shop'
  | 'house'
  | 'factory'
  | 'school'
  | 'public'
  | 'frame'
  | 'other';

export interface Building {
  kind: BuildingKind;
  /** 건물 이름. 아파트는 동 번호일 수 있다. */
  name: string;
  height: number;
  levels: number;
  levelsSrc: Source;
  /** 지어진 해. 지도에 적혀 있을 때만 있다. */
  year?: number;
  pts: Pt[];
  holes?: Pt[][];
}

/** apartment는 아파트 단지, site는 공사장, bare는 아직 아무것도 짓지 않은 흙바닥, paved는 바닥이 포장된 동네 */
export type AreaKind = 'apartment' | 'park' | 'wood' | 'grass' | 'water' | 'school' | 'pitch' | 'site' | 'bare' | 'paved' | 'parking';

export interface Area {
  kind: AreaKind;
  name?: string;
  pts: Pt[];
  holes?: Pt[][];
}

/** 주행하지 않고 배경으로만 그리는 선 */
export interface BackgroundLine {
  /** service: 단지 안 길이나 골목, construction: 만들고 있는 도로, path: 보행자길 */
  kind: 'service' | 'construction' | 'stream' | 'path';
  name: string;
  /** 지도에 적혀 있을 때만 있다(m). */
  width?: number;
  pts: Pt[];
}

export interface Label {
  kind: 'station' | 'school' | 'apartment' | 'public' | 'park' | 'peak';
  name: string;
  p: Pt;
  /** 산꼭대기의 해발 높이(m). 지도에 적혀 있을 때만 있다. */
  ele?: number;
}

export type PlaceKind = 'subway' | 'food' | 'store' | 'medical' | 'office' | 'fuel' | 'public';

/** 간판으로 보여 줄 가게나 지하철 출입구 */
export interface Place {
  kind: PlaceKind;
  name: string;
  p: Pt;
}

export interface MapData {
  version: 1;
  attribution: string;
  laneWidth: number;
  bounds: [minX: number, minY: number, maxX: number, maxY: number];
  junctions: Junction[];
  roads: Road[];
  lanes: Lane[];
  turns: Turn[];
  stopLines: StopLine[];
  crosswalks: Crosswalk[];
  /** 다른 길과 너무 붙어 있어 다른 차가 다니지 않는 차로와 회전 */
  tight: { lanes: number[]; turns: number[] };
  busStops: BusStop[];
  buildings: Building[];
  areas: Area[];
  lines: BackgroundLine[];
  labels: Label[];
  places: Place[];
}

/**
 * 채점 항목. 점수와 번호는 도로교통법 시행규칙 별표 26(2026. 2. 24. 개정)과 같다.
 * 키보드로 하는 게임에서 판정할 수 있는 것만 골랐다.
 */
export interface Fault {
  name: string;
  /** 별표 26에 적힌 번호 */
  law: number;
  points: number;
  /** 게임에서 판정하는 방법 */
  rule: string;
}

export const FAULTS = {
  parking: { name: '주차 브레이크 미해제', law: 3, points: 10, rule: '주차 브레이크가 걸린 채 출발' },
  late: { name: '20초 내 미출발', law: 5, points: 10, rule: '출발할 수 있는데 20초 이상 서 있음' },
  blind: { name: '진로변경 시 안전 미확인', law: 29, points: 10, rule: '차로를 바꾸기 전 5초 안에 그쪽(Q, E)을 보지 않음' },
  rush: { name: '서행 위반', law: 37, points: 10, rule: '좌회전이나 우회전을 하면서 시속 30km를 넘음' },
  roll: { name: '일시정지 위반', law: 38, points: 10, rule: '일시정지 표지가 있는 정지선에서 멈추지 않음' },
  over: { name: '횡단보도 직전 일시정지 위반', law: 43, points: 10, rule: '멈춰야 할 때 정지선을 넘어서 멈춤' },
  unready: { name: '출발 전 안전 미확인', law: 2, points: 7, rule: '출발하기 전에 왼쪽(Q)과 오른쪽(E)을 모두 보지 않음' },
  delay: { name: '주변 교통 방해', law: 7, points: 7, rule: '녹색 신호인데 5초 이상 출발하지 않음' },
  launch: { name: '급조작·급출발', law: 9, points: 7, rule: '가속도가 3.5m/s²를 넘음' },
  jolt: { name: '급브레이크', law: 21, points: 7, rule: '위험하지 않은데 감속도가 6m/s²를 넘음' },
  corner: { name: '우측 안전 미확인', law: 23, points: 7, rule: '우회전하기 전에 오른쪽(E)을 보지 않음' },
  gap: { name: '1미터 간격 미유지', law: 24, points: 7, rule: '옆 차나 장애물에 1m보다 가까이 붙어 지나감' },
  silent: { name: '진로변경 신호 불이행', law: 30, points: 7, rule: '방향지시등을 켜지 않고 차로를 바꾸거나 회전함' },
  tardy: { name: '진로변경 30미터 전 미신호', law: 31, points: 7, rule: '차로를 바꾸거나 회전하기 30m 전보다 늦게 방향지시등을 켬' },
  brief: { name: '진로변경 신호 미유지', law: 32, points: 7, rule: '차로를 다 바꾸기 전에 방향지시등을 끔' },
  stuck: { name: '진로변경 신호 미중지', law: 33, points: 7, rule: '차로를 바꾼 뒤 2초, 10m가 넘도록 방향지시등을 켜 둠' },
  double: { name: '진로변경 과다', law: 34, points: 7, rule: '잇따라 두 개 이상의 차로를 옮겨 감' },
  place: { name: '금지장소에서의 진로변경', law: 35, points: 7, rule: '교차로, 횡단보도, 흰 실선에서 차로를 바꿈' },
  entry: { name: '교차로 진입 통행 위반', law: 39, points: 7, rule: '맞지 않는 차로에서 좌회전이나 우회전을 함' },
  block: { name: '꼬리 물기', law: 41, points: 7, rule: '앞이 막힌 교차로에 들어가 멈춤' },
  neutral: { name: '정지 중 기어 미중립', law: 4, points: 5, rule: '10초 이상 멈춰 있으면서 기어를 N이나 P로 바꾸지 않음' },
  mute: { name: '출발 신호 안 함', law: 11, points: 5, rule: '길가에서 출발할 때 왼쪽 방향지시등을 켜지 않음' },
  slow: { name: '저속', law: 15, points: 5, rule: '앞이 비었는데 제한속도의 절반도 안 되게 10초 동안 달림' },
  drift: { name: '차로유지 미숙', law: 28, points: 5, rule: '차로를 바꾸지 않으면서 차선을 1초 이상 밟음' },
  endBrake: { name: '종료 주차 브레이크 미작동', law: 44, points: 5, rule: '도착한 뒤 주차 브레이크를 걸지 않음' },
  endEngine: { name: '종료 엔진 미정지', law: 45, points: 5, rule: '도착한 뒤 시동을 끄지 않음' },
  endGear: { name: '종료 P 미설정', law: 46, points: 5, rule: '도착한 뒤 기어를 P에 두지 않음' },
} as const satisfies Record<string, Fault>;

/** 하나라도 있으면 점수와 상관없이 실격이다. 번호는 별표 26의 합격기준 나목에 적힌 번호 */
export const FAILS = {
  signal: { name: '신호 위반', law: 4, rule: '적색 신호에 지나가거나, 적색에서 멈추지 않고 우회전함' },
  center: { name: '중앙선 침범', law: 7, rule: '중앙선을 넘거나 반대쪽 차로로 달림' },
  crash: { name: '사고', law: 2, rule: '부딪히거나, 부딪힐 만큼 바짝 다가가거나, 뒤로 1m 이상 밀림' },
  speed: { name: '제한속도 10km/h 초과', law: 8, rule: '제한속도를 시속 10km 넘게 초과' },
  school: { name: '어린이보호구역 속도 위반', law: 6, rule: '어린이보호구역에서 제한속도를 넘음' },
  walker: { name: '보행자 보호 위반', law: 5, rule: '사람이 건너고 있는 횡단보도를 지나감' },
  belt: { name: '안전벨트 미착용', law: 11, rule: '안전벨트를 매지 않고 출발' },
  rough: { name: '급출발·급브레이크 3회', law: 1, rule: '급출발과 급브레이크를 합쳐 세 번 이상 함' },
} as const satisfies Record<string, Omit<Fault, 'points'>>;

export type FaultId = keyof typeof FAULTS;
export type FailId = keyof typeof FAILS;

/** 처음 점수와 합격하는 점수 */
export const FULL = 100;
export const PASS = 70;

export const isFail = (id: FaultId | FailId): id is FailId => id in FAILS;
export const nameOf = (id: FaultId | FailId): string => (isFail(id) ? FAILS[id] : FAULTS[id]).name;

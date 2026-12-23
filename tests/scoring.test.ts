/** 채점: 항목마다 틀리게 하면 그 항목만 걸리고, 바르게 하면 아무것도 걸리지 않는지 작은 시험장에서 확인한다. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BODY, Car, type Pedals } from '../src/car/car';
import { bezier, dist, lengthOf, slice } from '../src/map/geom';
import type { MapData, Pt, Turn, TurnKind } from '../src/map/types';
import { FAILS, FAULTS, type FailId, type FaultId } from '../src/scoring/items';
import { curve, Examinee } from './examinee';
import { buildSmallMap } from './small-map';

/**
 * 시험장. 큰길(왕복 6차로)이 동서로, 작은길과 학교길(왕복 2차로)이 남북으로 지나고 가운데에 신호등이 있다.
 * 작은길에는 일시정지 표지가 있는 골목길과 일방통행 길이 붙고, 큰길 동쪽에는 신호 있는 횡단보도가 있다.
 */
const map = buildSmallMap(
  {
    points: {
      w: [-390, 0], c: [0, 0, { highway: 'traffic_signals' }], m: [250, 0, { highway: 'crossing', crossing: 'traffic_signals' }], e: [390, 0],
      s: [0, -390], o: [0, -300], t: [0, -200], n: [0, 390], x: [300, -200], y: [200, -300],
      sa: [40, 200], sb: [120, 200], sc: [120, 260], sd: [40, 260],
    },
    ways: {
      1: ['w c', { highway: 'secondary', name: '큰길', lanes: '6', maxspeed: '50' }],
      2: ['c m e', { highway: 'secondary', name: '큰길', lanes: '6', maxspeed: '50' }],
      3: ['s o t c', { highway: 'tertiary', name: '작은길', lanes: '2', maxspeed: '50' }],
      4: ['c n', { highway: 'tertiary', name: '학교길', lanes: '2', maxspeed: '50' }],
      5: ['t x', { highway: 'residential', name: '골목길' }],
      6: ['o y', { highway: 'residential', name: '일방길', oneway: 'yes' }],
      7: ['sa sb sc sd sa', { amenity: 'school', name: '시험초등학교' }],
    },
  },
  { 도로: {}, 구간: {}, 교차로: { c: { 이름: '시험사거리', 유턴: true }, t: { 일시정지: true } } },
);
const road = (x: number) => map.roads.find(({ name, pts }) => name === '큰길' && pts.some((p) => Math.abs(p[0] - x) < 1))!.id;
const [west, east] = [road(-390), road(390)];

/** 진짜 동네. 시험장에 없는 모양의 길을 시험할 때 쓴다. */
const town: MapData = JSON.parse(readFileSync(new URL('../map.json', import.meta.url), 'utf8'));

/** 동쪽, 서쪽, 북쪽, 남쪽으로 달리는 차로의 가운데. 1차로가 중앙선 옆이다. */
const E = (x: number, lane = 3): Pt => [x, -(lane - 0.5) * 3.2];
const W = (x: number, lane = 3): Pt => [x, (lane - 0.5) * 3.2];
const N = (y: number): Pt => [1.6, y];
const S = (y: number): Pt => [-1.6, y];
/** 앞 범퍼를 정지선(x = -23) 0.6m 앞에 두고 서는 자리 */
const LINE = -27.2;
/** 가운데 교차로를 도는 길 */
const right = [E(-11.5), ...curve(E(-11.5), 0, S(-18), -90), S(-60)];
const left = [E(-11.5, 1), ...curve(E(-11.5, 1), 0, N(18), 90), N(60)];

const go = (): Examinee => new Examinee(map);
/** 큰길 서쪽에서 동쪽으로 출발해 방향지시등까지 껐다. */
const rolling = (lane = 3): Examinee => go().off(E(-380, lane), 0);
const lamp = (t: Examinee, side: 'left' | 'right' | null) => () => {
  t.car.signal = side;
};
const eye = (t: Examinee, side: 'left' | 'right') => () => {
  t.look = side;
};
const front = (t: Examinee) => () => {
  t.look = null;
};
/** 신호 시계를 맞춘다. */
const clock = (t: Examinee, time: number) => () => {
  t.clock = time;
};

/** 차로를 바꾼다. 방향지시등을 켜는 자리, 끄는 자리, 옆을 보는 자리를 바꿔 볼 수 있다. */
function change(t: Examinee, x: number, [from, to]: [number, number], { on = 40, off = 40, look = true, kmh = 45, span = 34 } = {}): Examinee {
  const side = to < from ? 'left' : 'right';
  const acts: Parameters<Examinee['go']>[2] = [];
  if (Number.isFinite(on)) acts.push([60 - on, lamp(t, side)]);
  if (Number.isFinite(off)) acts.push([60 + off, lamp(t, null)]);
  if (look) acts.push([50, eye(t, side)], [56, front(t)]);
  return t.go([E(x, from), E(x + 60, from), ...curve(E(x + 60, from), 0, E(x + 60 + span, to), 0), E(x + 180, to)], kmh, acts);
}

/** 적힌 까닭까지 함께 보여 주어, 틀렸을 때 무엇이 잘못 걸렸는지 알기 쉽게 한다. */
const said = (t: Examinee) => t.judge.notes.map((n) => `${n.id}: ${n.why}`);
const only = (t: Examinee, ...ids: (FaultId | FailId)[]) => expect(t.marks, said(t).join('\n')).toEqual(ids);

describe('채점표', () => {
  it('감점 27가지와 실격 8가지이고, 점수가 별표 26과 같다', () => {
    const points = Object.values(FAULTS).map((f) => f.points);
    expect(points).toHaveLength(27);
    expect(Object.keys(FAILS)).toHaveLength(8);
    expect([10, 7, 5].map((p) => points.filter((q) => q === p).length)).toEqual([6, 14, 7]);
  });
});

describe('출발', () => {
  it('바르게 출발하면 아무것도 걸리지 않는다', () => only(rolling()));

  it('안전벨트를 매지 않고 출발하면 실격이다', () => {
    const t = go().at(E(-380), 0).ready('belt');
    only(t.go([E(-380), E(-340)], 20, [[15, lamp(t, null)]]), 'belt');
  });

  it('달리다가 안전벨트를 풀어도 실격이다', () => {
    const t = rolling();
    only(t.go([E(-355), E(-250)], 40, [[10, () => (t.car.belt = false)]]), 'belt');
  });

  it('주차 브레이크를 풀지 않고 출발하면 감점한다', () => {
    const t = go().at(E(-380), 0).ready('parking');
    only(t.go([E(-380), E(-340)], 20, [[3, () => (t.car.parking = false)], [15, lamp(t, null)]]), 'parking');
  });

  it.each([
    ['왼쪽을 보지 않으면', ['left'], '왼쪽(Q)을'],
    ['오른쪽을 보지 않으면', ['right'], '오른쪽(E)을'],
    ['둘 다 보지 않으면', ['left', 'right'], '왼쪽(Q)과 오른쪽(E)을'],
  ] as const)('출발하기 전에 %s 감점한다', (_, skip, word) => {
    const t = go().at(E(-380), 0).ready(...skip);
    only(t.go([E(-380), E(-340)], 20, [[15, lamp(t, null)]]), 'unready');
    expect(t.judge.notes[0].why).toContain(word);
  });

  it('왼쪽 방향지시등을 켜지 않고 출발하면 감점한다', () => {
    const t = go().at(E(-380), 0).ready('signal');
    only(t.go([E(-380), E(-340)], 20), 'mute');
  });

  it('떠날 준비를 다 하고 20초 넘게 서 있으면 감점한다', () => {
    only(go().at(E(-380), 0).ready().wait(19));
    only(go().at(E(-380), 0).ready().wait(21), 'late');
    // 시동을 걸기 전에는 얼마든지 천천히 준비해도 된다.
    only(go().at(E(-380), 0).wait(60));
  });
});

describe('차로 바꾸기', () => {
  it('30m 전에 신호하고, 옆을 보고, 다 바꾼 뒤 신호를 끄면 걸리지 않는다', () => {
    only(change(rolling(3), -355, [3, 2]));
    only(change(rolling(1), -355, [1, 2]));
  });

  it('옆을 보지 않으면 감점한다', () => only(change(rolling(), -355, [3, 2], { look: false }), 'blind'));
  it('방향지시등을 켜지 않으면 감점한다', () => only(change(rolling(), -355, [3, 2], { on: Infinity }), 'silent'));
  it('30m보다 늦게 켜면 감점한다', () => only(change(rolling(), -355, [3, 2], { on: 12 }), 'tardy'));
  it('다 바꾸기 전에 끄면 감점한다', () => {
    only(change(rolling(), -355, [3, 2], { off: 4 }), 'brief');
    only(change(rolling(), -355, [3, 2], { off: 19 }), 'brief');
  });

  it('바꾼 뒤 오래 켜 두면 감점한다', () => {
    only(change(rolling(2), -355, [2, 1], { off: 60 }), 'stuck');
    only(change(rolling(), -355, [3, 2], { off: 60 }), 'stuck');
    // 차로를 하나 더 바꾸려고 켜 둔 것일 수 있어, 계속 켜 두면 100m까지 기다려 본 뒤에 감점한다.
    only(change(rolling(), -355, [3, 2], { off: Infinity }));
    only(change(rolling(), -355, [3, 2], { off: Infinity }).go([E(-175, 2), E(-120, 2)], 45), 'stuck');
  });

  it('신호를 켠 채 30m 넘게 똑바로 달린 뒤 또 바꾸는 것은 괜찮다', () => {
    const t = rolling();
    t.go([E(-355), ...curve(E(-300), 0, E(-266, 2), 0), E(-228, 2), ...curve(E(-228, 2), 0, E(-194, 1), 0), E(-150, 1)], 45, [
      [15, lamp(t, 'left')], [45, eye(t, 'left')], [52, front(t)], [115, eye(t, 'left')], [122, front(t)], [166, lamp(t, null)],
    ]);
    only(t);
  });

  it('두 차로를 한꺼번에 옮기거나 쉬지 않고 또 옮기면 감점한다', () => {
    const t = rolling();
    const acts = [[5, lamp(t, 'left')], [45, eye(t, 'left')], [52, front(t)], [125, lamp(t, null)]] as Parameters<Examinee['go']>[2];
    only(t.go([E(-355), E(-295), ...curve(E(-295), 0, E(-240, 1), 0), E(-150, 1)], 45, acts), 'double');
    const u = rolling();
    u.go([E(-355), ...curve(E(-300), 0, E(-266, 2), 0), ...curve(E(-255, 2), 0, E(-221, 1), 0), E(-150, 1)], 45, [[15, lamp(u, 'left')], [45, eye(u, 'left')], [52, front(u)], [138, lamp(u, null)]]);
    only(u, 'double');
  });

  it('흰 실선에서 바꾸면 감점한다', () => {
    const t = rolling().go([E(-355), E(-120)], 45);
    t.clock = t.when(west, 1, 'straight', 'go') + 2;
    only(t.go([E(-120), E(-55), ...curve(E(-55), 0, E(-30, 2), 0), E(20, 2)], 30, [[20, lamp(t, 'left')], [55, eye(t, 'left')], [62, front(t)], [95, lamp(t, null)]]), 'place');
  });

  it('교차로 안에서 바꾸면 감점한다', () => {
    const t = rolling(2).go([E(-355, 2), E(-60, 2)], 45);
    t.clock = t.when(west, 1, 'straight', 'go') + 2;
    only(t.go([E(-60, 2), E(-12, 2), ...curve(E(-12, 2), 0, E(16, 1), 0), E(60, 1)], 30), 'place');
  });

  it('바르게 지나가면 교차로에서 걸리는 것이 없다', () => {
    const t = rolling(2).go([E(-355, 2), E(-60, 2)], 45);
    t.clock = t.when(west, 1, 'straight', 'go') + 2;
    only(t.go([E(-60, 2), E(80, 2)], 45));
  });
});

describe('차로 지키기와 중앙선', () => {
  it('차로를 바꾸지 않으면서 차선을 1초 넘게 밟으면 감점한다', () => {
    const wander = (long: number, y: number) => rolling(2).go([E(-355, 2), ...curve(E(-330, 2), 0, [-310, y], 0), ...curve([-310 + long, y], 0, E(-290 + long, 2), 0), E(-200, 2)], 45);
    only(wander(40, -6.1), 'drift');
    only(wander(1, -5.55));
  });

  it('밟고 있는 동안에는 한 번만, 돌아왔다가 또 밟으면 새로 감점한다', () => {
    const t = rolling(2);
    for (const x of [-350, -250, -150]) t.go([E(x, 2), ...curve(E(x + 5, 2), 0, [x + 25, -6.1], 0), ...curve([x + 55, -6.1], 0, E(x + 80, 2), 0), E(x + 100, 2)], 45);
    only(t, 'drift', 'drift', 'drift');
  });

  it('중앙선을 넘으면 실격이고, 밟기만 하면 감점한다', () => {
    const lean = (y: number) => rolling(1).go([E(-355, 1), ...curve(E(-340, 1), 0, [-315, y], 0), [-270, y], ...curve([-270, y], 0, E(-240, 1), 0), E(-200, 1)], 45);
    only(lean(0.4), 'center');
    only(lean(-0.95), 'drift');
    only(lean(-1.35));
  });

  it('일방통행 길을 거꾸로 달리면 실격이다', () => {
    const t = go().off([190, -300], 180);
    only(t, 'center');
    // 바른 쪽으로 달리면 괜찮다.
    only(go().off([20, -300], 0).go([[45, -300], [150, -300]], 25));
  });

  it('유턴 구역에서 좌회전 신호에 유턴하면 괜찮고, 다른 신호면 실격이다', () => {
    const uturn = (kind: 'left' | 'straight', x = -42) => {
      const t = rolling(1);
      t.go([E(-355, 1), E(x - 40, 1)], 45, [[x + 280, lamp(t, 'left')]]);
      const acts = [[20, clock(t, t.when(west, 1, kind, 'go') + 1)]] as Parameters<Examinee['go']>[2];
      return t.go([E(x - 40, 1), E(x, 1), ...curve(E(x, 1), 0, W(x, 3), 180, 0.9), W(x - 10, 3)], 15, acts).go([W(x - 10, 3), W(x - 60, 3)], 40);
    };
    only(uturn('left'));
    only(uturn('straight'), 'signal');
    // 유턴 구역이 아닌 곳에서는 중앙선 침범이다.
    only(uturn('left', -150), 'center');
  });
});

describe('회전', () => {
  /** 녹색일 때 우회전한다. */
  const turnRight = ({ kmh = 25, on = 50, look = true, lane = 3 } = {}) => {
    const t = rolling(lane).go([E(-355, lane), E(-120, lane)], 45);
    t.clock = t.when(west, 1, 'straight', 'go') + 3;
    const path = lane === 3 ? right : [E(-11.5, lane), ...curve(E(-11.5, lane), 0, S(-18), -90), S(-60)];
    const acts: Parameters<Examinee['go']>[2] = [[122, lamp(t, null)]];
    if (Number.isFinite(on)) acts.push([108.5 - on, lamp(t, 'right')]);
    if (look) acts.push([95, eye(t, 'right')], [100, front(t)]);
    return t.go([E(-120, lane), ...path], kmh, acts);
  };
  /** 화살표에 좌회전한다. */
  const turnLeft = ({ kmh = 25, lane = 1, kind = 'left' as 'left' | 'straight' } = {}) => {
    const t = rolling(lane).go([E(-355, lane), E(-120, lane)], 45);
    t.clock = t.when(west, 1, kind, 'go');
    const path = lane === 1 ? left : [E(-11.5, lane), ...curve(E(-11.5, lane), 0, N(18), 90), N(60)];
    return t.go([E(-120, lane), ...path], kmh, [[50, lamp(t, 'left')], [132, lamp(t, null)]]);
  };

  it('바르게 돌면 걸리지 않는다', () => {
    only(turnRight());
    only(turnLeft());
  });

  it('시속 30km를 넘으면 감점한다', () => {
    only(turnRight({ kmh: 34 }), 'rush');
    only(turnLeft({ kmh: 38 }), 'rush');
    only(turnLeft({ kmh: 30 }));
  });

  it('우회전하면서 오른쪽을 보지 않으면 감점한다', () => only(turnRight({ look: false }), 'corner'));

  it('방향지시등을 켜지 않거나 늦게 켜면 감점한다', () => {
    only(turnRight({ on: Infinity }), 'silent');
    only(turnRight({ on: 15 }), 'tardy');
  });

  it('맞지 않는 차로에서 돌면 감점한다', () => {
    only(turnLeft({ lane: 2 }), 'entry');
    only(turnRight({ lane: 2 }), 'entry');
  });

  it('직진 신호에 좌회전하면 실격이다', () => only(turnLeft({ kind: 'straight' }), 'signal'));
});

describe('신호와 정지선', () => {
  const approach = (lane = 2) => rolling(lane).go([E(-355, lane), E(-120, lane)], 45);

  it('적색에 지나가면 실격이다', () => {
    const t = approach();
    t.clock = t.when(west, 1, 'straight', 'stop') + 5;
    only(t.go([E(-120, 2), E(60, 2)], 45), 'signal');
  });

  it('황색이 켜졌을 때 멈출 수 있었는데 지나가면 실격이고, 너무 가까웠으면 봐준다', () => {
    const pass = (before: number) => {
      const t = approach();
      const yellow = t.when(west, 1, 'straight', 'yellow');
      // 앞 범퍼가 정지선 before미터 앞에 있을 때 황색이 켜진다.
      return t.go([E(-120, 2), E(60, 2)], 45, [[0, clock(t, yellow - 60)], [120 - 23 - 3.6 - before, clock(t, yellow)]]);
    };
    only(pass(12));
    only(pass(30));
    only(pass(55), 'signal');
  });

  it('정지선 앞에 멈췄다가 녹색에 가면 걸리지 않는다', () => {
    const t = approach();
    const green = t.when(west, 1, 'straight', 'go');
    t.clock = green - 30;
    t.stop([E(-120, 2), E(LINE, 2)], 45);
    t.car.gear = 'N';
    t.wait(Math.max(0, green + 1.5 - t.clock));
    t.car.gear = 'D';
    only(t.go([E(LINE, 2), E(60, 2)], 40));
  });

  it('정지선을 넘어서 멈추면 감점한다', () => {
    const t = approach();
    const green = t.when(west, 1, 'straight', 'go');
    t.clock = green - 16;
    t.stop([E(-120, 2), E(-24.5, 2)], 45).wait(Math.max(0, green + 1 - t.clock));
    only(t.go([E(-24.5, 2), E(60, 2)], 40), 'over');
  });

  it('신호가 바뀌기 전에 미리 출발하면 감점한다', () => {
    const t = approach();
    const green = t.when(west, 1, 'straight', 'go');
    t.clock = green - 16;
    t.stop([E(-120, 2), E(LINE, 2)], 45).wait(Math.max(0, green - 2.2 - t.clock));
    only(t.go([E(LINE, 2), E(60, 2)], 40), 'over');
  });

  it('적색에 우회전하려면 정지선 앞에서 멈춰야 한다', () => {
    const acts = (t: Examinee, x: number) => [[60, lamp(t, 'right')], [-11.5 - x - 16, eye(t, 'right')], [-11.5 - x - 11, front(t)], [-11.5 - x + 14, lamp(t, null)]] as Parameters<Examinee['go']>[2];
    const t = approach(3);
    t.clock = t.when(west, 1, 'right', 'afterStop') + 3;
    only(t.go([E(-120), ...right], 25, acts(t, -120)), 'signal');
    expect(t.judge.notes[0].why).toContain('완전히 멈춘 뒤');

    const u = approach(3);
    u.clock = u.when(west, 1, 'right', 'afterStop') + 3;
    u.stop([E(-120), E(LINE)], 40, [[60, lamp(u, 'right')]]).wait(1);
    only(u.go([E(LINE), ...right], 20, [[2, eye(u, 'right')], [6, front(u)], [30, lamp(u, null)]]));
  });

  it('일시정지 표지에서 멈추지 않으면 감점한다', () => {
    const home = () => go().off([200, -198.4], 180).go([[175, -198.4], [80, -198.4]], 28);
    const out = [[8.5, -198.4] as Pt, ...curve([8.5, -198.4], 180, N(-190), 90), N(-150)];
    const acts = (t: Examinee) => [[20, lamp(t, 'right')], [66, eye(t, 'right')], [70, front(t)], [84, lamp(t, null)]] as Parameters<Examinee['go']>[2];
    const t = home();
    only(t.go([[80, -198.4], ...out], 20, acts(t)), 'roll');
    const u = home();
    u.stop([[80, -198.4], [13.8, -198.4]], 25, [[20, lamp(u, 'right')]]).wait(0.5);
    only(u.go([[13.8, -198.4], ...out], 18, [[1, eye(u, 'right')], [4, front(u)], [18, lamp(u, null)]]));
    // 선을 넘어서 멈추면 다른 항목이다.
    const v = home();
    v.stop([[80, -198.4], [12.2, -198.4]], 25, [[20, lamp(v, 'right')]]).wait(0.5);
    only(v.go([[12.2, -198.4], ...out], 18, [[0.5, eye(v, 'right')], [3, front(v)], [17, lamp(v, null)]]), 'over');
  });

  it('길 가운데의 횡단보도 신호도 지켜야 한다', () => {
    const cross = (say: 'go' | 'stop') => {
      const t = go().off(E(30, 2), 0).go([E(55, 2), E(150, 2)], 45);
      t.clock = t.when(east, 1, 'straight', say) + 1;
      return t.go([E(150, 2), E(330, 2)], 45);
    };
    only(cross('go'));
    only(cross('stop'), 'signal');
  });
});

/** 진짜 동네에서 우회전 옆길이 갈라지는 곳. 옆길은 큰길의 정지선 바로 옆을 지나기도 한다. */
describe('정지선 앞에서 갈라지는 옆길', () => {
  const { ways } = new Examinee(town);
  /** 갈라지기 40m 앞에서 시작해 회전들을 차례로 지나는 길. 왼쪽으로 off(m) 치우쳐 달릴 수 있다. */
  const path = (turns: Turn[], off = 0): Pt[] => {
    const { pts } = town.lanes[turns[0].from];
    const far = lengthOf(pts);
    const all = slice(pts, Math.max(0, far - 40), far);
    for (const { ctrl, to } of turns) all.push(...bezier(all[all.length - 1], ctrl, town.lanes[to].pts[0], 16), ...town.lanes[to].pts);
    const apart = all.filter((p, i) => i === 0 || dist(p, all[i - 1]) > 0.3);
    return apart.map((p, i): Pt => {
      const [a, b] = [apart[Math.max(0, i - 1)], apart[Math.min(apart.length - 1, i + 1)]];
      const long = dist(a, b);
      return [p[0] - ((b[1] - a[1]) / long) * off, p[1] + ((b[0] - a[0]) / long) * off];
    });
  };
  const places = town.roads.flatMap(({ id }) => [ways.of(id, 1), ways.of(id, -1)]).flatMap((from) => {
    const outs = from.road.link ? [] : ways.leaving(from.after.id);
    const [link] = outs.filter((to) => to.road.link).flatMap((to) => ways.between(from, to));
    const main = outs.find((to) => !to.road.link && to.stops[0]?.ask && ways.between(from, to).some(({ kind }) => kind === 'straight'));
    if (!link || !main) return [];
    const [on] = ways.between(from, main);
    const next = ways.from(main).find((t) => t.from === on.to && t.kind === 'straight') ?? ways.from(main).find((t) => t.from === on.to)!;
    return [{ name: `${from.road.name} ${from.road.id}`, from, main, stop: main.stops[0], slip: [link], straight: [on, next] }];
  });

  /** 큰길에서 어느 쪽으로도 갈 수 없을 때 지나간다. wait를 주면 앞 범퍼가 큰길의 정지선을 그만큼(m) 넘은 곳에서 줄을 섰다가 간다. */
  const pass = ({ main, stop }: (typeof places)[number], pts: Pt[], wait?: number): Examinee | null => {
    const t = new Examinee(town);
    const kinds = [...new Set(ways.from(main).map(({ kind }) => kind))];
    const red = (time: number) => [0, 2, 4, 6, 8, 10, 12].every((more) => kinds.every((kind) => stop.ask!(kind, time + more) === 'stop'));
    t.at(pts[0], (Math.atan2(pts[1][1] - pts[0][1], pts[1][0] - pts[0][0]) * 180) / Math.PI);
    Object.assign(t.car, { belt: true, engine: true, gear: 'D', parking: false, speed: 7 });
    const begins = ways.roads.at(pts[0][0], pts[0][1], 0, 1)!.road.id === main.road.id ? 0 : Math.min(40, dist(pts[0], town.lanes[main.lanes[0].id].pts[0].slice(0, 2) as Pt));
    t.clock = 200;
    while (!red(t.clock + begins / 7 - 1)) t.clock += 0.5;
    if (wait === undefined) return t.go(pts, 25);
    const k = pts.findIndex(([x, y]) => (main.at(x, y, 0, 3)?.q ?? 0) + BODY.front - 1.3 > stop.q + wait);
    if (k < 2) return null;
    t.stop(pts.slice(0, k + 1), 25);
    const { x, y, heading } = t.car;
    t.others = [{ x: x + Math.cos(heading) * 8, y: y + Math.sin(heading) * 8, heading, speed: 0 }];
    t.wait(4);
    t.others = [];
    return t.go([[x, y], ...pts.slice(k + 1)], 25);
  };
  const about = (t: Examinee | null) => t?.marks.filter((id) => ['signal', 'over', 'entry', 'place', 'center', 'drift', 'delay'].includes(id)) ?? [];

  it('옆길로 빠지면 큰길의 빨간불에 걸리지 않는다', () => {
    expect(places.length).toBeGreaterThan(12);
    for (const place of places) {
      for (const off of [-0.4, 0, 0.4]) expect(about(pass(place, path(place.slip, off))), `${place.name} ${off}`).toEqual([]);
      for (const wait of [0.4, 1]) expect(about(pass(place, path(place.slip), wait)), `${place.name} 줄서기 ${wait}`).toEqual([]);
    }
  });

  it('갈라지는 곳 바로 앞에서 앞차를 기다리는 것은 괜찮다', () => {
    for (const { name, from } of places) {
      // 도로가 끝나는 곳에 서 있어서, 앞차는 다음 도로에 있다.
      const [x, y] = from.lanes[0].pts.at(-1)!;
      const heading = from.heading(from.road.length);
      const more = from.road.length - 2 - from.at(x, y, 0)!.q;
      const t = new Examinee(town);
      t.at([x + Math.cos(heading) * more, y + Math.sin(heading) * more], (heading * 180) / Math.PI);
      Object.assign(t.car, { belt: true, engine: true, gear: 'D', parking: false });
      t.others = [{ x: t.car.x + Math.cos(heading) * 7, y: t.car.y + Math.sin(heading) * 7, heading, speed: 0 }];
      t.wait(25);
      expect(t.marks.filter((id) => id === 'late' || id === 'delay'), name).toEqual([]);
    }
  });

  it('옆길로 빠지지 않고 빨간불에 지나가면 실격이다', () => {
    for (const place of places) expect(about(pass(place, path(place.straight))), place.name).toEqual(['signal']);
  });
});

describe('멈춰 있는 동안', () => {
  /** 적색에 정지선 앞에 선다. 녹색이 되려면 left초 남았다. */
  const waiting = (left: number) => {
    const t = rolling(2).go([E(-355, 2), E(-120, 2)], 45);
    const green = t.when(west, 1, 'straight', 'go');
    t.stop([E(-120, 2), E(LINE, 2)], 45, [[0, clock(t, green - 40)]]);
    t.clock = green - left;
    return t;
  };

  it('10초 넘게 멈춰 있으면서 기어를 바꾸지 않으면 감점한다', () => {
    only(waiting(30).wait(9));
    only(waiting(30).wait(25), 'neutral');
    const t = waiting(30);
    t.car.gear = 'N';
    only(t.wait(25));
    const u = waiting(30);
    u.car.gear = 'P';
    only(u.wait(25));
  });

  it('녹색인데 5초 넘게 출발하지 않으면 감점한다', () => {
    const t = waiting(5);
    t.car.gear = 'N';
    only(t.wait(9));
    only(t.wait(2), 'delay');
    // 앞차가 아직 서 있으면 기다리는 것이 맞다.
    const u = waiting(5);
    u.others = [{ x: -18, y: -4.8, heading: 0, speed: 0 }];
    u.car.gear = 'N';
    only(u.wait(11));
  });

  it('안내와 다른 쪽으로 가려고 신호를 기다리는 것은 괜찮다', () => {
    const wait = (side: 'left' | null, plan: TurnKind) => {
      const t = new Examinee(town);
      const { ways } = t;
      // 직진과 좌회전을 같은 차로에서 하고, 직진 신호가 먼저 켜지는 곳
      const both = town.roads.flatMap(({ id }) => [ways.of(id, 1), ways.of(id, -1)]).flatMap((way) => {
        const [stop] = way.stops;
        const lane = way.lanes.find(({ id }) => ['left', 'straight'].every((kind) => ways.from(way).some((turn) => turn.from === id && turn.kind === kind)) && !ways.from(way).some((turn) => turn.from === id && turn.kind === 'right'));
        if (!lane || !stop?.ask || stop.junction < 0) return [];
        for (let time = 200; time < 400; time++) {
          const during = [0, 2, 4, 6, 8].map((more) => time + more);
          if (during.every((at) => stop.ask!('straight', at) === 'go' && stop.ask!('left', at) === 'stop')) return [{ way, lane, stop, time }];
        }
        return [];
      });
      expect(both.length).toBeGreaterThan(0);
      const [{ way, lane, stop, time }] = both;
      const pts = slice(lane.pts, 0, lengthOf(lane.pts));
      const k = pts.findIndex(([x, y, z]) => way.at(x, y, z, 3)!.q > stop.q - 40);
      const [a, b] = [pts[Math.max(0, k - 1)], pts[Math.max(1, k)]];
      const far = dist(a, b);
      const room = stop.q - way.at(a[0], a[1], a[2], 3)!.q - BODY.front - 1;
      const on = (s: number): Pt => [a[0] + ((b[0] - a[0]) / far) * s, a[1] + ((b[1] - a[1]) / far) * s];
      t.at(on(room - 25), (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI);
      Object.assign(t.car, { belt: true, engine: true, gear: 'D', parking: false, speed: 7, signal: side });
      t.plan.kinds[stop.junction] = plan;
      t.clock = time - 20;
      t.stop([on(room - 25), on(room)], 25);
      t.car.gear = 'N';
      t.clock = time;
      t.wait(7);
      return t.marks.filter((id) => id === 'delay');
    };
    // 직진 신호만 켜져 있다.
    expect(wait(null, 'straight')).toEqual(['delay']);
    expect(wait('left', 'straight')).toEqual([]);
    expect(wait(null, 'left')).toEqual([]);
  });

  it('갈 수 있는데 20초 넘게 서 있으면 감점한다', () => {
    const t = rolling(2).stop([E(-355, 2), E(-250, 2)], 45);
    t.car.gear = 'N';
    only(t.wait(19));
    only(t.wait(2), 'late');
    const u = rolling(2).stop([E(-355, 2), E(-250, 2)], 45);
    u.car.gear = 'N';
    u.others = [{ x: -240, y: -4.8, heading: 0, speed: 0 }];
    only(u.wait(40));
  });

  it('앞이 막힌 교차로에 들어가 멈추면 감점한다', () => {
    const t = rolling(2).go([E(-355, 2), E(-60, 2)], 45);
    t.clock = t.when(west, 1, 'straight', 'go') + 3;
    t.others = [{ x: 9, y: -4.8, heading: 0, speed: 0 }];
    t.stop([E(-60, 2), E(1, 2)], 30);
    only(t.wait(2));
    only(t.wait(2), 'block');
  });
});

describe('빠르기', () => {
  it('제한속도를 시속 10km 넘게 초과하면 실격이다', () => {
    only(rolling(2).go([E(-355, 2), E(-150, 2)], 60));
    only(rolling(2).go([E(-355, 2), E(-120, 2)], 64), 'speed');
  });

  it('어린이보호구역에서는 제한속도를 조금만 넘어도 실격이다', () => {
    const pass = (kmh: number) => {
      const t = go().off(N(40), 90);
      return t.go([N(65), N(300)], kmh);
    };
    only(pass(30));
    only(pass(35), 'school');
  });

  it('앞이 비었는데 제한속도의 절반도 안 되게 10초 넘게 달리면 감점한다', () => {
    const t = rolling(2).go([E(-355, 2), E(-290, 2)], 45);
    only(t.go([E(-290, 2), E(-190, 2)], 20), 'slow');
    // 앞차를 따라가는 것이면 괜찮다.
    const u = rolling(2).go([E(-355, 2), E(-290, 2)], 45);
    u.others = [{ x: -260, y: -4.8, heading: 0, speed: 20 / 3.6 }];
    only(u.go([E(-290, 2), E(-190, 2)], 20));
  });
});

describe('급출발과 급브레이크', () => {
  /** 키보드로 페달을 밟는다. */
  const press = (t: Examinee, pedals: Partial<Pedals>, seconds: number) => {
    const real = new Car({ height: () => 0, blocked: () => null });
    Object.assign(real, { engine: true, belt: true, gear: 'D', parking: false, x: t.car.x, y: t.car.y, speed: t.car.speed, gas: t.car.gas, brake: t.car.brake });
    return t.wait(seconds, () => {
      real.advance(0.05, { gas: false, brake: false, left: false, right: false, ...pedals });
      Object.assign(t.car, { x: real.x, speed: real.speed, gas: real.gas, brake: real.brake });
    });
  };

  it('가속 페달을 끝까지 누르고 있거나 브레이크를 눌러 서는 것은 괜찮다', () => {
    const t = go().at(E(-380, 2), 0).ready();
    press(t, { gas: true }, 3);
    t.car.signal = null;
    press(t, { gas: true }, 3.6);
    expect(t.car.speed * 3.6).toBeGreaterThan(45);
    press(t, { brake: true }, 5);
    expect(t.car.speed).toBe(0);
    only(t);
  });

  it('브레이크와 함께 밟다가 놓으면 급출발이다', () => {
    const t = go().at(E(-380, 2), 0).ready();
    press(t, { gas: true, brake: true }, 2);
    press(t, { gas: true }, 2);
    only(t, 'launch');
  });

  /** 시속 40km로 달리다가 브레이크를 갑자기 끝까지 밟는다. */
  const slam = (t: Examinee, x: number) => {
    t.go([E(x, 2), E(x + 70, 2)], 40);
    Object.assign(t.car, { brake: 1 });
    press(t, { brake: true }, 2);
    Object.assign(t.car, { brake: 0, gas: 0 });
    return t;
  };

  it('위험하지 않은데 세게 밟으면 급브레이크이고, 앞이 위험했으면 봐준다', () => {
    only(slam(rolling(2), -355), 'jolt');
    const t = rolling(2);
    t.others = [{ x: -272, y: -4.8, heading: 0, speed: 0 }];
    only(slam(t, -355));
  });

  it('합쳐서 세 번이면 실격이다', () => {
    const t = rolling(2);
    slam(slam(slam(t, -355), -265), -175);
    only(t, 'jolt', 'jolt', 'jolt', 'rough');
    expect(t.judge.verdict).toBe('fail');
  });
});

describe('둘레와의 거리', () => {
  it('부딪히면 실격이다', () => {
    for (const what of ['car', 'person', 'wall', 'hill'] as const) only(rolling(2).go([E(-355, 2), E(-330, 2)], 30).hit(what), 'crash');
    // 지도가 끝나는 곳에서 막히는 것은 사고가 아니다.
    only(rolling(2).go([E(-355, 2), E(-330, 2)], 30).hit('edge'));
  });

  it('앞차에 바짝 붙어 달리면 사고 위험으로 실격이다', () => {
    const follow = (gap: number) => {
      const t = rolling(2).go([E(-355, 2), E(-330, 2)], 30);
      t.others = [{ x: -330 + 4.6 + gap, y: -4.8, heading: 0, speed: 30 / 3.6 }];
      return t.go([E(-330, 2), E(-280, 2)], 30);
    };
    only(follow(8));
    only(follow(1.8), 'crash');
  });

  it('비탈에서 뒤로 1m 넘게 밀리면 실격이다', () => {
    const t = rolling(2).stop([E(-355, 2), E(-300, 2)], 40);
    t.car.speed = -0.5;
    only(t.wait(1.5));
    only(t.wait(1.5), 'crash');
    // 후진 기어로 가는 것은 밀리는 것이 아니다.
    const u = rolling(2).stop([E(-355, 2), E(-300, 2)], 40);
    Object.assign(u.car, { gear: 'R', speed: -0.5 });
    only(u.wait(4));
  });

  it('옆 차에 1m보다 가까이 붙어 지나가면 감점한다', () => {
    const pass = (y: number, side = -8) => {
      const t = rolling(2);
      t.others = [{ x: -280, y: side, heading: 0, speed: 0 }, { x: -270, y: side, heading: 0, speed: 0 }];
      return t.go([E(-355, 2), ...curve(E(-330, 2), 0, [-305, y], 0), [-250, y], ...curve([-250, y], 0, E(-225, 2), 0), E(-200, 2)], 30);
    };
    only(pass(-5.45), 'gap');
    only(pass(-4.8));
    // 차로 가운데로 가는데 옆 차가 붙어 있는 것은 내 잘못이 아니다.
    only(pass(-4.8, -7.4));
  });

  it('사람이 건너는 횡단보도를 지나가면 실격이다', () => {
    const zebra = map.crosswalks.findIndex((c) => c.junction < 0);
    const pass = (gap: number, since: number) => {
      const t = go().off(E(30, 2), 0).go([E(55, 2), E(150, 2)], 45);
      t.clock = t.when(east, 1, 'straight', 'go') + 1;
      t.walkers = [{ zebra, gap: () => gap, since }];
      return t.go([E(150, 2), E(330, 2)], 45);
    };
    only(pass(3, 5), 'walker');
    only(pass(-1, 5), 'walker');
    only(pass(8, 5));
    only(pass(-3, 5));
    // 멈출 수 없을 만큼 가까울 때 뛰어든 사람은 어쩔 수 없다.
    only(pass(3, 1));
  });

  it('횡단보도 위에서 멈췄다가, 서서 기다려 주는 사람 앞으로 빠져나가는 것은 괜찮다', () => {
    const zebra = map.crosswalks.findIndex((c) => c.junction < 0);
    const { s, width } = map.crosswalks[zebra];
    const line = map.roads[east].pts[0][0] + s;
    // 앞 범퍼가 횡단보도의 edge(m) 지점에 있을 때 멈춘다.
    const leave = (edge: number, still: boolean) => {
      const stop = line - width / 2 + edge - BODY.front;
      const t = go().off(E(30, 2), 0);
      t.clock = t.when(east, 1, 'straight', 'go') + 1;
      t.stop([E(55, 2), E(stop, 2)], 45);
      t.walkers = [{ zebra, gap: () => 2, since: 5, still }];
      t.wait(1).go([E(stop, 2), E(330, 2)], 45);
      return t.marks.filter((id) => id === 'walker');
    };
    expect(leave(1.5, true)).toEqual([]);
    expect(leave(1.5, false)).toEqual(['walker']);
    // 횡단보도에 들어서기 전이면 서 있는 사람 앞으로도 지나갈 수 없다.
    expect(leave(-1, true)).toEqual(['walker']);
  });
});

describe('도착', () => {
  const arrive = (end: (t: Examinee) => void) => {
    const t = rolling().go([E(-355), E(-250)], 40);
    t.plan.arrived = true;
    t.stop([E(-250), E(-200)], 40).wait(0.5);
    end(t);
    return t.wait(25);
  };

  it('주차 브레이크를 걸고, P에 두고, 시동을 끄면 100점이다', () => {
    const t = arrive(({ car }) => Object.assign(car, { parking: true, gear: 'P', engine: false }));
    only(t);
    expect(t.judge).toMatchObject({ done: true, score: 100, verdict: 'pass' });
  });

  it('빠뜨린 것마다 감점한다', () => {
    only(arrive(({ car }) => Object.assign(car, { gear: 'P', engine: false })), 'endBrake');
    only(arrive(({ car }) => Object.assign(car, { parking: true, engine: false })), 'endGear');
    only(arrive(({ car }) => Object.assign(car, { parking: true, gear: 'P' })), 'endEngine');
    const t = arrive(() => {});
    only(t, 'endBrake', 'endGear', 'endEngine');
    expect(t.judge).toMatchObject({ done: true, score: 85, verdict: 'pass' });
  });
});

describe('점수', () => {
  it('때와 자리, 빠르기, 까닭을 함께 적는다', () => {
    const t = change(rolling(), -355, [3, 2], { look: false });
    const [note] = t.judge.notes;
    expect(note).toMatchObject({ id: 'blind', points: 10, place: '큰길', speed: 45 });
    expect(note.time).toBeGreaterThan(5);
    expect(note.p[0]).toBeGreaterThan(-300);
    expect(note.p[0]).toBeLessThan(-261);
    expect(note.why).toContain('왼쪽(Q)');
    expect(t.judge).toMatchObject({ score: 90, verdict: 'pass', failed: false });
    // 달린 길도 남긴다.
    expect(t.judge.trail.length).toBeGreaterThan(30);
  });

  it('70점이 안 되면 불합격이다', () => {
    const t = go().at(E(-380), 0).ready('left', 'signal', 'parking');
    t.go([E(-380), E(-340)], 20, [[3, () => (t.car.parking = false)]]);
    change(t, -340, [3, 2], { look: false });
    only(t, 'unready', 'mute', 'parking', 'blind');
    expect(t.judge).toMatchObject({ score: 68, verdict: 'low' });
  });

  it('그림이 끊겨 다시 열어도 하던 채점을 잇는다', () => {
    const t = change(rolling(), -355, [3, 2], { look: false });
    const sheet = JSON.parse(JSON.stringify(t.judge.sheet)) as typeof t.judge.sheet;
    expect(sheet.notes).toEqual(t.judge.notes);
    expect(sheet.seconds).toBeGreaterThan(10);
  });
});


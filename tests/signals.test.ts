/**
 * 3단계 완료 기준: 한 교차로에서 충돌하는 방향이 동시에 녹색이 되지 않는다.
 * 신호 순서를 만든 코드의 중간 결과를 쓰지 않고, 켜진 불만 보고 처음부터 끝까지 시간을 돌려 확인한다.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { along, bezier, dist, intersect } from '../src/map/geom';
import type { Crosswalk, MapData, Pt3, Turn } from '../src/map/types';
import { lampsAt, permission, planSignals, walkAt, type Approach, type Signal } from '../src/traffic/signals';
import { buildSmallMap, junctionAt } from './small-map';

const map = JSON.parse(readFileSync(new URL('../map.json', import.meta.url), 'utf8')) as MapData;
const signals = planSignals(map);

/** 확인하는 시간 간격(초) */
const TICK = 0.5;
/** 가운데 선끼리 이보다 가까워지는 두 길은 부딪힌다(m). 승용차 폭 1.8m에 여유를 더한 값 */
const TOUCH = 2.3;

/** 교차로 안에서 차가 지나가는 자리 */
function pathOf({ lanes }: MapData, { from, to, ctrl }: Turn): Pt3[] {
  const [a, b] = [lanes[from].pts, lanes[to].pts];
  return bezier(a[a.length - 1], ctrl, b[0], 48);
}

/** 신호 하나를 지나가는 회전마다 들어오는 방향을 짝짓는다. */
function movesOf(m: MapData, signal: Signal): { turn: Turn; approach: Approach; path: Pt3[] }[] {
  return m.turns
    .filter((t) => t.junction === signal.junction)
    .flatMap((turn) => {
      const { road, dir } = m.lanes[turn.from];
      const approach = signal.approaches.find((a) => a.road === road && a.dir === dir);
      return approach ? [{ turn, approach, path: pathOf(m, turn) }] : [];
    });
}

/** 들어오는 방향이 다르면서 서로 부딪히는 회전 짝 */
function clashes(m: MapData, signal: Signal) {
  const moves = movesOf(m, signal);
  return moves.flatMap((a, i) =>
    moves
      .slice(i + 1)
      .filter((b) => a.approach !== b.approach && a.path.some((p) => b.path.some((q) => dist(p, q) < TOUCH)))
      .map((b) => [a, b] as const),
  );
}

const open = (signal: Signal, { approach, turn }: { approach: Approach; turn: Turn }, t: number) => {
  const now = permission(signal, approach, turn.kind, t);
  return now === 'go' || now === 'yellow';
};

function* seconds({ cycle }: Signal) {
  for (let t = 0; t < cycle; t += TICK) yield t;
}

/** 부딪히는 두 방향이 함께 열리는 때를 모두 적는다. */
function together(m: MapData, list: readonly Signal[]): string[] {
  return list.flatMap((signal) => {
    const pairs = clashes(m, signal);
    return [...seconds(signal)].flatMap((t) =>
      pairs.filter(([a, b]) => open(signal, a, t) && open(signal, b, t)).map(([a, b]) => `${signal.junction} ${t}초: ${a.turn.id} ${a.turn.kind}, ${b.turn.id} ${b.turn.kind}`),
    );
  });
}

/** 횡단보도를 가로로 지르는 선 */
function stripe({ roads, laneWidth }: MapData, { road, s }: Crosswalk): [Pt3, Pt3] {
  const { pts, shared, lanes } = roads[road];
  const { p, heading } = along(pts, s);
  const half = ((shared ? 1 : lanes[0] + lanes[1]) * laneWidth) / 2;
  return [-1, 1].map((k): Pt3 => [p[0] + Math.sin(heading) * half * k, p[1] - Math.cos(heading) * half * k, 0]) as [Pt3, Pt3];
}
const cuts = (pts: readonly Pt3[], [a, b]: [Pt3, Pt3]) => pts.some((p, i) => i > 0 && intersect(pts[i - 1], p, a, b) !== null);

const crossings = signals.filter((s) => s.junction >= 0);
const midway = signals.filter((s) => s.junction < 0);

describe('기준: 부딪히는 방향이 동시에 녹색이 되지 않는다', () => {
  it('신호 교차로마다 순서가 하나씩 있고, 교차로가 아닌 보행 신호에도 있다', () => {
    const wanted = map.junctions.filter((j) => j.signal && j.kind === 'cross').map((j) => j.id);
    expect(crossings.map((s) => s.junction).sort((a, b) => a - b)).toEqual(wanted.sort((a, b) => a - b));
    expect(wanted.length).toBeGreaterThan(60);
    expect(midway).toHaveLength(map.crosswalks.filter((c) => c.junction < 0 && c.signal).length);
  });

  it('신호가 한 바퀴 도는 동안 부딪히는 두 방향이 한 번도 함께 열리지 않는다(황색 포함)', () => {
    const count = crossings.reduce((sum, s) => sum + clashes(map, s).length, 0);
    // 견줄 짝을 찾지 못해서 통과하는 일이 없게 한다.
    expect(count).toBeGreaterThan(1500);
    expect(together(map, crossings)).toEqual([]);
  });

  it('신호가 잘못되면 이 시험이 잡아낸다', () => {
    const wrong = crossings.map((signal): Signal => ({ ...signal, approaches: signal.approaches.map((a) => ({ ...a, go: a.go && [0, 10] })) }));
    expect(new Set(together(map, wrong).map((s) => s.split(' ')[0])).size).toBeGreaterThan(30);
  });

  it('한 방향이 끝나고 황색이 지난 뒤에도 잠깐 모두 적색이어야 부딪히는 방향이 열린다', () => {
    const early: string[] = [];
    for (const signal of crossings) {
      const moves = clashes(map, signal);
      for (const [a, b] of moves) {
        for (const [x, y] of [[a, b], [b, a]]) {
          for (const t of seconds(signal)) {
            // 황색이 막 끝난 순간부터 0.9초 동안
            if (!open(signal, x, t) || open(signal, x, t + TICK)) continue;
            if (open(signal, y, t + TICK) || open(signal, y, t + 0.9)) early.push(`${signal.junction} ${t}: ${x.turn.id}, ${y.turn.id}`);
          }
        }
      }
    }
    expect(early).toEqual([]);
  });

  it('사람이 건너는 동안 그 횡단보도로 직진, 좌회전, 유턴하는 차가 없다', () => {
    const danger: string[] = [];
    let checked = 0;
    for (const signal of crossings) {
      const moves = movesOf(map, signal);
      for (const walk of signal.walks) {
        const lines = walk.crosswalks.map((c) => stripe(map, c));
        // 나가면서 지나는 횡단보도는 우회전하는 차도 지나갈 수 있다. 보행자에게 양보하면 된다.
        const across = moves.filter(({ turn }) => {
          const { from, to, kind } = turn;
          const out = lines.some((l) => cuts(map.lanes[to].pts, l));
          return lines.some((l) => cuts(map.lanes[from].pts, l)) || (out && kind !== 'right');
        });
        checked += across.length;
        for (const t of seconds(signal)) {
          if (walkAt(signal, walk, t).lamp === 'stop') continue;
          for (const move of across) if (open(signal, move, t)) danger.push(`${signal.junction} ${t}초 ${move.turn.id} ${move.turn.kind}`);
        }
      }
    }
    expect(checked).toBeGreaterThan(800);
    expect(danger).toEqual([]);
  });

  it('교차로가 아닌 보행 신호에서는 차가 모두 멈춰야 사람이 건넌다', () => {
    expect(midway.length).toBeGreaterThan(5);
    for (const signal of midway) {
      expect(signal.approaches).toHaveLength(2);
      for (const t of seconds(signal)) {
        const cars = signal.approaches.some((a) => !lampsAt(signal, a, t).red);
        expect(cars && walkAt(signal, signal.walks[0], t).lamp !== 'stop').toBe(false);
      }
    }
  });
});

describe('신호 순서', () => {
  it('어느 방향이든 한 바퀴에 한 번은 갈 수 있고, 사람도 건널 수 있다', () => {
    const stuck: string[] = [];
    for (const signal of crossings) {
      for (const { turn, approach } of movesOf(map, signal)) {
        const time = [...seconds(signal)].filter((t) => permission(signal, approach, turn.kind, t) === 'go').length * TICK;
        const free = turn.kind === 'right' && [...seconds(signal)].some((t) => permission(signal, approach, 'right', t) === 'afterStop');
        if (time < 10 && !free) stuck.push(`${signal.junction} ${turn.id} ${turn.kind} ${time}초`);
      }
    }
    expect(stuck).toEqual([]);
    const walked = signals.flatMap((s) => s.walks.flatMap((w) => w.crosswalks));
    expect(new Set(walked).size).toBe(walked.length);
    expect(walked.length).toBe(map.crosswalks.filter((c) => c.signal).length);
  });

  it('정지선이 있는 신호 방향마다 신호등이 하나씩 있다', () => {
    const lines = map.stopLines.filter((l) => l.rule === 'signal').map((l) => `${l.junction} ${l.road} ${l.dir}`).sort();
    const heads = signals.flatMap((s) => s.approaches.map((a) => `${s.junction} ${a.road} ${a.dir}`)).sort();
    expect(heads).toEqual(lines);
    const ids = signals.flatMap((s) => s.approaches.map((a) => a.id)).sort((a, b) => a - b);
    expect(ids).toEqual(ids.map((_, i) => i));
  });

  it('불은 녹색, 황색, 적색과 화살표, 적색과 황색, 적색 순서로 바뀐다', () => {
    const shown = new Set<string>();
    for (const signal of signals) {
      for (const approach of signal.approaches) {
        const steps: string[] = [];
        for (const t of seconds(signal)) {
          const lamps = lampsAt(signal, approach, t - signal.offset);
          const name = (['green', 'arrow', 'yellow', 'red'] as const).filter((k) => lamps[k]).join('+');
          if (steps[steps.length - 1] !== name) steps.push(name);
        }
        // 한 바퀴의 처음은 적색일 수도 있다. 같은 불에서 끝나면 하나로 본다.
        if (steps.length > 1 && steps[0] === steps[steps.length - 1]) steps.shift();
        const k = steps.findIndex((s) => s !== 'red');
        shown.add([...steps.slice(k), ...steps.slice(0, k)].join(' > '));
      }
    }
    expect([...shown].sort()).toEqual(
      [
        'green > yellow > red',
        'green > yellow > red > arrow+red > yellow+red > red',
        'green+arrow > yellow > red',
        'arrow+red > yellow+red > red',
      ].sort(),
    );
  });

  it('건널 시간이 넉넉하다: 깜빡이는 동안 1초에 1.3m씩 걸어도 다 건넌다', () => {
    const short: string[] = [];
    for (const signal of signals) {
      for (const walk of signal.walks) {
        const ends = walk.crosswalks.flatMap((c) => stripe(map, c));
        const across = Math.max(...ends.flatMap((a) => ends.map((b) => dist(a, b))));
        const lamps = [...seconds(signal)].map((t) => walkAt(signal, walk, t).lamp);
        // 한 바퀴에 두 번 건너는 곳은 한 번에 얼마씩인지 본다.
        const [go, blink] = (['go', 'blink'] as const).map((k) => (lamps.filter((l) => l === k).length * TICK) / walk.green.length);
        if (go < 4 || (blink + 0.5) * 1.3 < across) short.push(`${signal.junction} ${across.toFixed(1)}m 녹색 ${go}초, 깜빡임 ${blink}초`);
      }
    }
    expect(short).toEqual([]);
  });

  it('한 바퀴는 30초에서 130초 사이이다', () => {
    const cycles = signals.map((s) => s.cycle);
    expect(Math.min(...cycles)).toBeGreaterThanOrEqual(30);
    expect(Math.max(...cycles)).toBeLessThanOrEqual(130);
  });
});

describe('작은 지도에서', () => {
  const secondary = { highway: 'secondary' };
  const lights = { highway: 'traffic_signals' };
  const cross = (east: Record<string, string>, north: Record<string, string>) =>
    buildSmallMap({
      points: { w: [-300, 0], c: [0, 0, lights], e: [300, 0], s: [0, -300], n: [0, 300] },
      ways: { 1: ['w c', east], 2: ['c e', east], 3: ['s c', north], 4: ['c n', north] },
    });

  it('큰길끼리 만나면 양쪽 직진 다음에 양쪽 좌회전이 켜진다', () => {
    const m = cross({ ...secondary, name: '동서로', lanes: '6' }, { ...secondary, name: '남북로' });
    const [signal] = planSignals(m);
    expect(signal.junction).toBe(junctionAt(m, 'c').id);
    expect(signal.approaches).toHaveLength(4);
    const order = signal.approaches.map(({ road, go, arrow }) => ({ name: m.roads[road].name, go: go![0], arrow: arrow![0] }));
    const starts = [...new Set(order.flatMap((o) => [o.go, o.arrow]))].sort((a, b) => a - b);
    expect(starts).toHaveLength(4);
    for (const o of order) expect([starts.indexOf(o.go), starts.indexOf(o.arrow)]).toEqual(o.name === '동서로' ? [0, 1] : [2, 3]);
  });

  it('한 차로로 들어오는 길은 한 방향씩 직진과 좌회전이 함께 켜진다', () => {
    const m = cross({ highway: 'residential', name: '가' }, { highway: 'residential', name: '나' });
    const [signal] = planSignals(m);
    const starts = signal.approaches.map(({ go, arrow }) => {
      expect(go).toEqual(arrow);
      return go![0];
    });
    expect(new Set(starts).size).toBe(4);
    expect(together(m, [signal])).toEqual([]);
  });

  it('건널 때가 없는 갈래가 있으면 차를 모두 세우고 한꺼번에 건너게 한다', () => {
    const m = buildSmallMap({
      points: { w: [-300, 0], c: [0, 0, lights], e: [300, 0], n: [0, 300] },
      ways: { 1: ['w c', { highway: 'residential', name: '가' }], 2: ['c e', { highway: 'residential', name: '가' }], 3: ['c n', { highway: 'residential', name: '나' }] },
    });
    const [signal] = planSignals(m);
    expect(signal.walks).toHaveLength(3);
    expect(new Set(signal.walks.map((w) => w.green.join('/'))).size).toBe(1);
    for (const t of seconds(signal)) {
      if (walkAt(signal, signal.walks[0], t).lamp !== 'stop') expect(signal.approaches.every((a) => lampsAt(signal, a, t).red)).toBe(true);
    }
  });
});

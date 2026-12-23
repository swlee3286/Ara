/** 코스를 달리는 동안 지켜야 하는 것: 정지선마다 신호와 일시정지, 도로마다 제한속도 */
import { BODY, type Car } from '../src/car/car';
import type { Route } from '../src/course/route';
import { speedParts } from '../src/map/marks';
import type { MapData, StopLine } from '../src/map/types';
import { permission, type Signal } from '../src/traffic/signals';

type Say = ReturnType<typeof permission>;

export interface Line {
  /** 길을 따라 잰 자리 */
  at: number;
  rule: StopLine['rule'];
  name: string;
  /** 그때 이 선을 넘어도 되는지 */
  ask: (time: number) => Say;
  /** 신호가 한 바퀴 도는 시간(초). 신호가 없으면 0 */
  cycle: number;
}

/** 코스가 지나는 정지선을 만나는 차례로 적는다. */
export function linesOn({ stopLines, junctions, roads }: MapData, signals: readonly Signal[], { legs }: Route): Line[] {
  return legs
    .flatMap(({ road, dir, s0, s1, from, to, turn }) =>
      stopLines
        .filter((l) => l.road === road && l.dir === dir && (l.s - s0) * dir > 0 && (s1 - l.s) * dir > 0)
        .map((l): Line => {
          const base = { at: from + ((to - from) * (l.s - s0)) / (s1 - s0), rule: l.rule, name: (l.junction >= 0 && junctions[l.junction].name) || roads[road].name || `도로 ${road}` };
          if (l.rule !== 'signal') return { ...base, cycle: 0, ask: () => (l.rule === 'stop' ? 'afterStop' : 'go') };
          const signal = signals.find((g) => (l.junction >= 0 ? g.junction === l.junction : g.junction < 0 && g.walks[0].crosswalks.some((c) => c.road === road && Math.abs(c.s - l.s) < 10)));
          const approach = signal?.approaches.find((a) => a.road === road && a.dir === dir);
          if (!signal || !approach) throw new Error(`${base.name}: 정지선에 맞는 신호가 없다`);
          const kind = l.junction >= 0 ? turn!.kind : 'straight';
          return { ...base, cycle: signal.cycle, ask: (time) => permission(signal, approach, kind, time) };
        }),
    )
    .sort((a, b) => a.at - b.at);
}

/** 길의 s 지점에서 제한속도(m/s) */
export function limitsOn({ roads }: MapData, { legs }: Route): (s: number) => number {
  const parts = legs.flatMap(({ road, s0, s1, from, to }) =>
    speedParts(roads[road])
      .map((p) => {
        // 도로 위의 자리를 길을 따라 잰 자리로 바꾼다.
        const [a, b] = [p.from, p.to].map((s) => Math.min(to, Math.max(from, from + ((to - from) * (s - s0)) / (s1 - s0))));
        return { from: Math.min(a, b), to: Math.max(a, b), speed: p.speed / 3.6 };
      })
      .filter((p) => p.to > p.from)
      .sort((p, q) => p.from - q.from),
  );
  let i = 0;
  return (s) => {
    while (i > 0 && parts[i].from > s) i--;
    while (i < parts.length - 1 && parts[i + 1].from <= s) i++;
    return parts[i].speed;
  };
}

/** 신호와 일시정지를 지키는 운전자. 어긴 것이 있으면 broken에 적는다. */
export class Lawful {
  readonly broken: string[] = [];
  /** 신호에 걸려 멈춘 횟수 */
  waits = 0;
  private next = 0;
  /** 지금 다가가는 선 앞에서 멈춘 적이 있는지, 황색이 켜져서 마음을 정했는지, 멈추지 못해 그대로 지나가기로 했는지 */
  private stopped = false;
  private settled = false;
  private through = false;

  constructor(
    private readonly lines: readonly Line[],
    /** 출발한 때의 신호 시계(초) */
    private readonly clock: number,
  ) {}

  /** 앞 범퍼에서 멈춰야 하는 선까지 남은 거리. 지나가도 되면 Infinity */
  stop = (s: number, car: Car, seconds: number): number => {
    const line = this.lines[this.next];
    if (!line) return Infinity;
    const room = line.at - s - BODY.front;
    const say = line.ask(this.clock + seconds);
    if (car.speed === 0 && room < 4) this.halt(say);
    if (room < 0) {
      this.pass(line, say);
      return this.stop(s, car, seconds);
    }
    if (say === 'go') this.settled = false;
    if (say === 'go' || this.through || (say === 'afterStop' && this.stopped)) return Infinity;
    // 황색이 켜졌을 때 편하게 멈출 수 없으면 그대로 지나간다. 멈추기로 했으면 마음을 바꾸지 않는다.
    if (say === 'yellow' && !this.settled) {
      this.settled = true;
      this.through = room < (car.speed * car.speed) / 5 + 2;
    }
    return this.through ? Infinity : room;
  };

  private halt(say: Say): void {
    if (!this.stopped && say !== 'go') this.waits++;
    this.stopped = true;
  }

  private pass(line: Line, say: Say): void {
    const fine = say === 'go' || say === 'yellow' || (say === 'afterStop' ? this.stopped || this.through : this.through);
    if (!fine) this.broken.push(`${line.name} (${Math.round(line.at)}m) ${say}`);
    this.next++;
    this.stopped = this.settled = this.through = false;
  }
}

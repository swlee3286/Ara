/**
 * 정지선: 신호 지키기, 일시정지 표지에서 멈추기, 선을 넘지 않고 멈추기.
 *
 * 선을 넘을 때 쪽마다 가도 되었는지를 적어 두고, 교차로를 나갈 때 어디로 갔는지 보고 판정한다.
 * 어느 쪽으로도 갈 수 없었으면 교차로에 들어서는 때 바로 판정한다.
 */
import type { TurnKind } from '../map/types';
import type { Say } from '../traffic/signals';
import type { Mark, Moment, Rule } from './moment';
import type { Passage } from './track';
import { kindOf } from './turns';
import { STOP, type Stop, type Way, type Ways } from './ways';

/** 정지선에서 이만큼(m) 안에 멈춰야 멈춘 것으로 친다. */
const NEAR = 9;
/** 앞 범퍼가 선을 이만큼(m) 넘으면 넘은 것이다. */
const PAST = STOP + 0.1;
/** 일시정지 선을 이만큼(m) 넘도록 멈추지 않거나, 교차로에 이만큼 들어서면 그냥 지나간 것으로 본다. */
const ROLLED = 4;
const INTO = 0.5;
/**
 * 어느 쪽으로도 갈 수 없을 때 교차로에 들어서면, 멈추거나 이만큼(m) 더 간 뒤에 판정한다.
 * 정지선 바로 앞에서 갈라지는 옆길로 빠지는 중일 수도 있다.
 */
const SURE = 6;
/** 황색이 켜졌을 때 멈출 수 있는 거리: 알아채는 시간(초), 편하게 멈추는 세기(m/s²), 봐주는 거리(m) */
const EASY = { react: 1.2, brake: 3, spare: 2 };
/** 차가 이만큼(라디안) 왼쪽으로 틀어지면 유턴을 시작한 것이다. */
const SWING = 0.5;

/** 그쪽으로 가도 되는지. 안 되면 그 까닭 */
type Verdict = 'ok' | 'red' | 'yellow' | 'unhalted';

const WHY: Record<Exclude<Verdict, 'ok'>, string> = {
  red: '적색 신호에 정지선을 넘어 지나갔어요.',
  yellow: '황색 신호에 멈출 수 있었는데 그대로 지나갔어요.',
  unhalted: '적색 신호에서는 정지선 앞에 완전히 멈춘 뒤에 우회전해야 해요.',
};

/** 황색이 켜졌을 때 멈출 수 있었는지와, 멈추지 못한 것을 봐주는 때(초) */
interface Amber {
  could: boolean;
  until: number;
}

/** 넘어간 정지선 */
interface Passed {
  stop: Stop;
  way: Way;
  /** 이 길에서 갈 수 있는 쪽마다 */
  says: Map<TurnKind, Verdict>;
  /** 내 차로에서 갈 수 있는 쪽 */
  own: TurnKind[];
  /** 아직 넘으면 안 되는 때에 넘었는지 */
  early: boolean;
  /** 이 선에 대한 감점을 이미 했는지 */
  told: boolean;
  /** 어느 쪽으로도 갈 수 없을 때 교차로에 들어섰으면, 그때까지 달린 거리(m) */
  into: number | null;
}

/** 이 정지선을 넘어 갈 수 있는 쪽 */
const kindsAt = (ways: Ways, way: Way, stop: Stop): TurnKind[] => (stop.junction < 0 ? ['straight'] : [...new Set(ways.from(way).map((t) => t.kind))]);

export class Lines implements Rule {
  /** 다가가는 정지선과, 그 앞에서 멈췄는지, 황색이 켜졌을 때 */
  private next: Stop | null = null;
  private halted = false;
  private readonly amber = new Map<TurnKind, Amber>();
  private passed: Passed | null = null;
  /** 유턴을 시작할 때의 신호 */
  private swing: Say | null = null;

  watch(now: Moment, mark: Mark): void {
    const { way, passage, nose, askew, clock } = now;
    if (passage) this.leave(now, passage, mark);
    this.decide(now, mark);
    if (!way) return;
    // 뒤로 물러나 선 앞으로 돌아왔다.
    if (this.passed?.way === way && nose < this.passed.stop.q) this.passed = this.next = null;
    const stop = way.stops.find(({ q }) => nose < q + PAST) ?? null;
    if (stop !== this.next) {
      if (this.next && way.stops.includes(this.next) && nose >= this.next.q + PAST) this.cross(now, way, this.next);
      this.next = stop;
      this.halted &&= this.passed?.way === way;
      this.amber.clear();
    }
    if (stop) this.approach(now, way, stop);
    if (this.passed?.way === way) this.enter(now, this.passed, mark);
    if (askew < SWING) this.swing = null;
    else this.swing ??= stop?.ask?.('uturn', clock) ?? null;
  }

  /** 정지선으로 다가간다. */
  private approach({ v, nose, clock, seconds, ahead, ways }: Moment, way: Way, stop: Stop): void {
    const room = stop.q - nose;
    if (v === 0 && room < NEAR && !(ahead?.what === 'car' && ahead.gap < room)) this.halted = true;
    if (!stop.ask) return;
    for (const kind of kindsAt(ways, way, stop)) {
      const say = stop.ask(kind, clock);
      if (say === 'go') this.amber.delete(kind);
      else if (say === 'yellow' && !this.amber.has(kind)) {
        this.amber.set(kind, { could: room > EASY.react * v + v ** 2 / (2 * EASY.brake) + EASY.spare, until: seconds + Math.max(3, room / Math.max(3, v) + 1) });
      }
    }
  }

  private judge({ clock, seconds }: Moment, { ask }: Stop, kind: TurnKind): Verdict {
    const say = ask?.(kind, clock) ?? 'go';
    const amber = this.amber.get(kind);
    if (say === 'go' || (amber && !amber.could && seconds < amber.until)) return 'ok';
    if (say === 'yellow') return amber ? 'yellow' : 'ok';
    return say === 'stop' ? 'red' : this.halted ? 'ok' : 'unhalted';
  }

  /** 앞 범퍼가 선을 넘었다. */
  private cross(now: Moment, way: Way, stop: Stop): void {
    const { ways, u } = now;
    const kinds = kindsAt(ways, way, stop);
    const says = new Map(kinds.map((kind) => [kind, this.judge(now, stop, kind)]));
    const turns = stop.junction < 0 ? [] : ways.from(way).filter((t) => ways.map.lanes[t.from].index === way.laneAt(u));
    const own = turns.length ? [...new Set(turns.map((t) => t.kind))] : kinds;
    const early = stop.rule === 'stop' ? !this.halted : stop.rule === 'signal' && !own.some((kind) => says.get(kind) === 'ok');
    this.passed = { stop, way, says, own, early, told: false, into: null };
  }

  /** 선을 넘은 뒤 교차로에 들어서기 전까지 */
  private enter(now: Moment, passed: Passed, mark: Mark): void {
    const { stop, says, own, early } = passed;
    const { nose, v } = now;
    if (!early || passed.into !== null) return;
    const into = nose > stop.clear + INTO;
    const tell = (id: 'over' | 'roll', why: string) => {
      if (!passed.told && !now.leaving && !now.slipping) mark(id, why);
      passed.told = true;
    };
    if (v === 0 && !into) {
      tell('over', '정지선을 넘어서 멈췄어요. 앞 범퍼가 선에 닿기 전에 멈추세요.');
      this.halted = true;
    }
    if (stop.rule === 'stop') {
      if (into || nose > stop.q + ROLLED) tell('roll', '일시정지 표지가 있는 정지선에서 멈추지 않았어요.');
      return;
    }
    if (!into) {
      // 선을 넘은 채 기다리는 동안 신호가 바뀌면 그때부터는 갈 수 있다.
      for (const [kind, say] of says) if (say !== 'ok' && this.judge(now, stop, kind) === 'ok') says.set(kind, 'ok');
      if (own.some((kind) => says.get(kind) === 'ok')) tell('over', '신호가 바뀌기 전에 정지선을 넘었어요.');
      return;
    }
    // 다른 쪽으로는 갈 수 있었으면 어디로 가는지 보고 판정한다.
    if (![...says.values()].includes('ok')) passed.into = now.run;
  }

  /** 어느 쪽으로도 갈 수 없을 때 교차로에 들어선 것을 판정한다. */
  private decide(now: Moment, mark: Mark): void {
    const { passed } = this;
    if (!passed || passed.into === null) return;
    const { run, v, lamp } = now;
    if (v !== 0 && run - passed.into < SURE) return;
    if (now.slipping) {
      // 옆길로 들어섰는지 알게 될 때까지 더 지켜본다.
      passed.into = run;
      return;
    }
    this.passed = null;
    const { says, own } = passed;
    const kind = lamp?.side === 'right' && own.includes('right') ? 'right' : own.includes('straight') ? 'straight' : own[0];
    this.fail(says.get(kind) ?? 'red', kind, mark);
  }

  private fail(say: Verdict, kind: TurnKind, mark: Mark): void {
    if (say === 'ok') return;
    const turn = kind === 'left' ? '좌회전' : kind === 'uturn' ? '유턴' : '';
    mark('signal', say === 'red' && turn ? `좌회전 신호(화살표)가 아닐 때 ${turn}했어요.` : WHY[say]);
  }

  /** 교차로를 나갔다. 간 쪽으로 가도 되었는지 본다. */
  private leave({ ways }: Moment, { from, to, junction }: Passage, mark: Mark): void {
    const { passed, swing } = this;
    this.passed = this.next = this.swing = null;
    if (!junction && from?.openings.length && swing && swing !== 'go' && swing !== 'yellow') this.fail('red', 'uturn', mark);
    if (!junction || !passed || from !== passed.way || passed.stop.rule !== 'signal' || passed.stop.junction < 0) return;
    const { kind } = kindOf(ways, from, to);
    this.fail(passed.says.get(kind) ?? passed.says.get('straight') ?? 'ok', kind, mark);
  }
}

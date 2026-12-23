/**
 * 소리를 섞는 자리: 엔진, 바퀴와 바람, 지나가는 차, 딸깍거리는 것들, 감점 알림.
 * 줄곧 나는 소리는 처음부터 틀어 두고 크기와 높이만 바꾼다. 무엇이 바뀌었는지는 앞서 본 모습과 견주어 스스로 안다.
 */
import type { Side } from '../car/car';
import { Gearbox, START, type Motion } from './gearbox';
import * as waves from './waves';
import type { Wave } from './waves';

/** 한 번 나는 소리 */
const SHOTS = {
  tick: waves.tick,
  tock: waves.tock,
  shift: waves.shift,
  pull: waves.pull,
  drop: waves.drop,
  buckle: waves.buckle,
  unbuckle: waves.unbuckle,
  chime: waves.chime,
  crash: waves.crash,
  starter: (rate: number) => waves.starter(rate, START.crank + 0.06),
} satisfies Record<string, (rate: number) => Wave>;
type Shot = keyof typeof SHOTS;

/** 채점을 알리는 소리와, 주차 연습에서 할 일이 바뀐 것을 알리는 소리(cue, 멈출 때는 halt), 대결의 순위를 발표하는 소리(fanfare)마다 음의 높이(Hz), 시작하는 때와 길이(초) */
const NOTES = {
  fault: [[659, 0, 0.13], [440, 0.14, 0.26]],
  fail: [[330, 0, 0.2], [262, 0.22, 0.2], [196, 0.44, 0.6]],
  done: [[523, 0, 0.14], [659, 0.15, 0.14], [784, 0.3, 0.4]],
  cue: [[880, 0, 0.09]],
  halt: [[988, 0, 0.08], [988, 0.11, 0.14]],
  fanfare: [[392, 0, 0.1], [523, 0.11, 0.1], [659, 0.22, 0.1], [784, 0.33, 0.2], [659, 0.55, 0.1], [784, 0.66, 0.5]],
} as const satisfies Record<string, readonly (readonly [pitch: number, from: number, length: number])[]>;
export type Notice = keyof typeof NOTES;
/** 감점이 한꺼번에 여럿이거나 잇달아 부딪히면 한 번만 소리 낸다(초). */
const SAME = 0.4;
/** 뒤에 있는 것이 이 거리(m)보다 가까우면 이만큼(초)마다 삐 소리를 낸다. 아주 가까우면 이어서 들린다. */
const SENSOR = { pitch: 1320, length: 0.085, every: [[0.35, 0.1], [0.6, 0.19], [0.9, 0.34], [Infinity, 0.6]] } as const;

/** 줄곧 나는 소리의 크기 */
const LOUD = { engine: 0.68, road: 0.3, wind: 0.3, passing: 0.5, skid: 0.5, shots: 0.4, notes: 0.22, sensor: 0.13 };
/** 이 회전수로 도는 소리를 만들어 두고, 가까운 둘을 섞는다. 하나만 쓰면 빨리 돌 때 장난감처럼 들린다. */
const ENGINES = [850, 1750, 3400];
/** 지나가는 차 가운데 가장 잘 들리는 것만큼만 들려준다. */
const VOICES = 5;
/** 소리의 빠르기(m/s). 다가오는 차는 높게, 멀어지는 차는 낮게 들린다. */
const SOUND = 340;
/** 급브레이크로 바퀴가 끌리기 시작하는 감속도(m/s²) */
const SLIDE = 5.9;
/** 이보다 살살(m/s) 닿으면 소리가 나지 않는다. */
const TOUCH = 0.3;
/** 방향지시등 소리의 크기 */
const TICK = 0.9;
/** 안전벨트를 매지 않고 기어를 넣으면 이만큼(초)마다 알린다. */
const CHIME = 1.05;
/** 안내 음성이 나오는 동안 달리는 소리를 줄이는 정도 */
const DUCK = 0.4;

const clamp = (v: number, low: number, high: number): number => Math.min(high, Math.max(low, v));

/** 소리 나는 내 차 */
export interface Sounding extends Motion {
  x: number;
  y: number;
  heading: number;
  accel: number;
  belt: boolean;
  parking: boolean;
  signal: Side | null;
}

/** 곁을 지나가는 차 */
export interface Passer {
  x: number;
  y: number;
  heading: number;
  speed: number;
  /** 차의 길이(m). 길수록 낮고 크게 들린다. */
  length: number;
}

export interface Heard {
  car: Sounding;
  /** 방향지시등 불이 켜져 있는지 */
  lit: boolean;
  others: readonly Passer[];
  /** 안내 음성이 말하는 중인지 */
  speaking: boolean;
  /** 후진할 때 뒤에 있는 것까지의 거리(m). 멀거나 후진하지 않으면 null */
  behind: number | null;
}

/** 틀어 놓은 소리 하나와 그 크기, 높이 */
interface Player {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

export class Desk {
  /** 달리는 소리와 모든 소리의 크기 */
  private readonly drive: GainNode;
  private readonly all: GainNode;
  private readonly shots: Record<Shot, AudioBuffer>;
  private readonly engines: Player[];
  private readonly muffler: BiquadFilterNode;
  private readonly engine: GainNode;
  private readonly road: Player;
  private readonly tires: BiquadFilterNode;
  private readonly wind: Player;
  private readonly skid: Player;
  private readonly voices: (Player & { pan: StereoPannerNode; who: Passer | null; free: number })[];
  private readonly box = new Gearbox();
  private was: Pick<Sounding, 'engine' | 'gear' | 'belt' | 'parking'> & { lit: boolean } = { engine: false, gear: 'P', belt: false, parking: true, lit: false };
  private nagged = Infinity;
  private noted = -Infinity;
  private bumped = -Infinity;
  private sensed = -Infinity;

  constructor(private readonly context: BaseAudioContext) {
    const { sampleRate: rate } = context;
    const limit = context.createDynamicsCompressor();
    for (const [name, value] of [['threshold', -9], ['knee', 6], ['ratio', 14], ['attack', 0.003], ['release', 0.18]] as const) limit[name].value = value;
    limit.connect(context.destination);
    this.all = this.fader(1, limit);
    this.drive = this.fader(0, this.all);

    this.shots = Object.fromEntries(Object.entries(SHOTS).map(([name, make]) => [name, this.store(make(rate))])) as Record<Shot, AudioBuffer>;
    this.muffler = this.sieve('lowpass', 600, this.drive);
    this.engine = this.fader(0, this.muffler);
    this.engines = ENGINES.map((rpm) => this.loop(waves.engine(rate, rpm), this.engine));
    this.tires = this.sieve('lowpass', 500, this.drive);
    this.road = this.loop(waves.road(rate), this.tires);
    this.wind = this.loop(waves.wind(rate), this.drive);
    this.skid = this.loop(waves.skid(rate), this.drive);
    const tires = waves.passing(rate);
    this.voices = Array.from({ length: VOICES }, () => {
      const pan = context.createStereoPanner();
      pan.connect(this.drive);
      return { ...this.loop(tires, pan), pan, who: null, free: 0 };
    });
  }

  /** 모든 소리의 크기 */
  set volume(volume: number) {
    this.ease(this.all.gain, volume, 0.03);
  }

  /** 달리기 시작하거나(지금 모습에서 소리 없이 이어 간다) 멈춘다. */
  start({ car, lit }: Heard): void {
    const { engine, gear, belt, parking } = car;
    this.was = { engine, gear, belt, parking, lit };
    this.box.settle(car);
    this.ease(this.drive.gain, 1, 0.08);
  }

  stop(): void {
    this.ease(this.drive.gain, 0, 0.04);
  }

  /** dt초가 지난 뒤의 모습에 맞춘다. */
  update(dt: number, heard: Heard): void {
    this.react(heard);
    this.hum(dt, heard.car);
    this.roll(heard.car);
    this.passBy(heard.car, heard.others);
    this.sense(heard.behind);
    this.ease(this.drive.gain, heard.speaking ? DUCK : 1, 0.12);
  }

  /** 부딪힌 소리. speed는 부딪힌 빠르기(m/s), soft이면 사람이나 비탈처럼 무른 것에 닿았다. */
  bump(speed: number, soft: boolean): void {
    // 벽에 대고 가속 페달을 밟고 있으면 닿은 채로 줄곧 조금씩 부딪힌다.
    const { currentTime: now } = this.context;
    if (speed < TOUCH || now - this.bumped < SAME) return;
    this.bumped = now;
    this.shoot('crash', clamp(0.25 + speed / 9, 0.3, 1.6) * (soft ? 0.45 : 1), soft ? 0.7 : 1);
  }

  /** 고른 크기가 어떤지 깜빡이 소리로 들려준다. */
  sample(): void {
    this.shoot('tick', TICK, 1, this.all, 0.05);
    this.shoot('tock', TICK, 1, this.all, 0.41);
  }

  /** 감점과 실격, 시험이 끝난 것, 할 일이 바뀐 것을 알린다. */
  notice(kind: Notice): void {
    const { currentTime: now } = this.context;
    if (kind === 'fault' && now - this.noted < SAME) return;
    this.noted = now;
    for (const [pitch, from, length] of NOTES[kind]) this.tone(pitch, now + from, length, LOUD.notes);
  }

  /** at부터 length초 동안 나는 맑은 소리 */
  private tone(pitch: number, at: number, length: number, loud: number): void {
    const voice = this.context.createOscillator();
    const gain = this.fader(0, this.all);
    voice.type = 'triangle';
    voice.frequency.value = pitch;
    // 툭 끊기는 소리가 나지 않게 부드럽게 커졌다가 작아진다.
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(loud, at + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, at + length);
    voice.connect(gain);
    voice.start(at);
    voice.stop(at + length + 0.02);
  }

  /** 후방 감지기. 가까울수록 빨리 울린다. */
  private sense(behind: number | null): void {
    if (behind === null) return;
    const { currentTime: now } = this.context;
    const [, every] = SENSOR.every.find(([far]) => behind < far)!;
    if (now - this.sensed < every) return;
    this.sensed = now;
    this.tone(SENSOR.pitch, now, SENSOR.length, LOUD.sensor);
  }

  /** 앞서 본 모습과 달라진 것마다 소리를 낸다. */
  private react({ car, lit }: Heard): void {
    const { was } = this;
    const { currentTime: now } = this.context;
    if (car.engine && !was.engine) this.shoot('starter', 0.8);
    if (car.gear !== was.gear) this.shoot('shift', 0.7);
    if (car.parking !== was.parking) this.shoot(car.parking ? 'pull' : 'drop', 0.75);
    if (car.belt !== was.belt) this.shoot(car.belt ? 'buckle' : 'unbuckle', 0.8);
    if (lit !== was.lit) this.shoot(lit ? 'tick' : 'tock', TICK);
    const nag = car.engine && !car.belt && car.gear !== 'P';
    if (!nag) this.nagged = Infinity;
    else if (this.nagged === Infinity || now - this.nagged >= CHIME) {
      this.nagged = now;
      this.shoot('chime', 0.5);
    }
    const { engine, gear, belt, parking } = car;
    this.was = { engine, gear, belt, parking, lit };
  }

  /** 엔진 */
  private hum(dt: number, car: Sounding): void {
    const { box } = this;
    box.advance(dt, car);
    const { rpm, load } = box;
    // 회전수가 사이에 있으면 가까운 둘을 섞는다.
    const at = Math.log(Math.max(1, rpm));
    ENGINES.forEach((base, i) => {
      const { source, gain } = this.engines[i];
      const [low, here, high] = [ENGINES[i - 1], base, ENGINES[i + 1]].map((v) => Math.log(v ?? 0));
      const far = at < here ? (i ? (here - at) / (here - low) : 0) : high > 0 ? (at - here) / (high - here) : 0;
      this.ease(gain.gain, Math.cos((clamp(far, 0, 1) * Math.PI) / 2), 0.03);
      this.ease(source.playbackRate, clamp(rpm / base, 0.2, 3), 0.02);
    });
    const alive = box.crank > 0 ? 0 : clamp((rpm - 120) / 450, 0, 1);
    this.ease(this.engine.gain, LOUD.engine * alive * (0.32 + 0.12 * clamp(rpm / 3000, 0, 1.3) + 0.42 * load), 0.05);
    this.ease(this.muffler.frequency, 420 + rpm * 0.18 + load * 1500, 0.06);
  }

  /** 바퀴와 바람, 끌리는 바퀴 */
  private roll({ speed, accel }: Sounding): void {
    const v = Math.abs(speed);
    this.ease(this.road.gain.gain, LOUD.road * (v / 14) ** 1.25, 0.08);
    this.ease(this.road.source.playbackRate, 0.8 + v / 60, 0.1);
    this.ease(this.tires.frequency, 320 + v * 34, 0.1);
    this.ease(this.wind.gain.gain, LOUD.wind * (v / 25) ** 2.6, 0.12);
    const slide = clamp((-accel * Math.sign(speed) - SLIDE) / 1.6, 0, 1) * clamp((v - 1) / 5, 0, 1);
    this.ease(this.skid.gain.gain, LOUD.skid * slide, slide ? 0.05 : 0.03);
    this.ease(this.skid.source.playbackRate, 0.88 + v / 90, 0.08);
  }

  /** 가까이 지나가는 차 */
  private passBy(car: Sounding, others: readonly Passer[]): void {
    const { voices } = this;
    const { currentTime: now } = this.context;
    const [cos, sin] = [Math.cos(car.heading), Math.sin(car.heading)];
    const near = others
      .map((who) => {
        const [dx, dy] = [who.x - car.x, who.y - car.y];
        const d = Math.hypot(dx, dy);
        const heavy = who.length > 8;
        return { who, dx, dy, d, heavy, loud: ((0.05 + (who.speed / 14) ** 1.3) * (heavy ? 1.7 : 1)) / (1 + (d / 5.5) ** 2) };
      })
      .sort((a, b) => b.loud - a.loud)
      .slice(0, VOICES);
    for (const voice of voices) {
      if (!voice.who || near.some(({ who }) => who === voice.who)) continue;
      // 다른 차에게 넘기기 전에 조용해질 틈을 둔다.
      Object.assign(voice, { who: null, free: now + 0.2 });
      this.ease(voice.gain.gain, 0, 0.05);
    }
    for (const { who, dx, dy, d, heavy, loud } of near) {
      const voice = voices.find((it) => it.who === who) ?? voices.find((it) => !it.who && it.free <= now);
      if (!voice) continue;
      voice.who = who;
      const closing = d > 1 ? ((car.speed * cos - who.speed * Math.cos(who.heading)) * dx + (car.speed * sin - who.speed * Math.sin(who.heading)) * dy) / d : 0;
      this.ease(voice.gain.gain, LOUD.passing * loud, 0.06);
      this.ease(voice.source.playbackRate, (heavy ? 0.62 : 0.85 + who.speed / 90) * (1 + closing / SOUND), 0.08);
      // 오른쪽에 있으면 +
      this.ease(voice.pan.pan, clamp((dx * sin - dy * cos) / Math.max(3, d), -1, 1) * 0.85, 0.06);
    }
  }

  private shoot(shot: Shot, loud: number, pitch = 1, to = this.drive, after = 0): void {
    const source = this.context.createBufferSource();
    source.buffer = this.shots[shot];
    source.playbackRate.value = pitch;
    source.connect(this.fader(LOUD.shots * loud, to));
    source.start(this.context.currentTime + after);
  }

  /** 되풀이해서 틀어 둔다. 처음에는 들리지 않는다. */
  private loop(wave: Wave, to: AudioNode): Player {
    const source = this.context.createBufferSource();
    const gain = this.fader(0, to);
    Object.assign(source, { buffer: this.store(wave), loop: true });
    source.connect(gain);
    source.start();
    return { source, gain };
  }

  private store(wave: Wave): AudioBuffer {
    const buffer = this.context.createBuffer(1, wave.length, this.context.sampleRate);
    buffer.copyToChannel(wave, 0);
    return buffer;
  }

  private fader(value: number, to: AudioNode): GainNode {
    const gain = this.context.createGain();
    gain.gain.value = value;
    gain.connect(to);
    return gain;
  }

  private sieve(type: BiquadFilterType, pitch: number, to: AudioNode): BiquadFilterNode {
    const sieve = this.context.createBiquadFilter();
    sieve.type = type;
    sieve.frequency.value = pitch;
    sieve.connect(to);
    return sieve;
  }

  private readonly goals = new Map<AudioParam, number>();
  /** 값을 부드럽게 옮긴다. 거의 그대로이면 두어 브라우저가 할 일을 줄인다. */
  private ease(param: AudioParam, value: number, time: number): void {
    const was = this.goals.get(param);
    if (was !== undefined && Math.abs(value - was) <= Math.abs(was) * 0.004) return;
    this.goals.set(param, value);
    param.setTargetAtTime(value, this.context.currentTime, time);
  }
}

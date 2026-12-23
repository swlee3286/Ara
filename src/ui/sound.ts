/** 게임의 소리. 브라우저에 소리 낼 자리를 마련하고, 크기를 기억하고, 달리지 않을 때는 쉰다. */
import { Desk, type Heard, type Notice } from '../sound/desk';

export type Loudness = 'off' | 'low' | 'middle' | 'high';

const SAVED = 'ara.sound';
const VOLUME: Record<Loudness, number> = { off: 0, low: 0.4, middle: 1, high: 2 };
/** 달리기를 멈춘 뒤 이만큼(1000분의 1초) 지나면 소리 내는 일을 쉰다. 마지막 알림이 끊기지 않을 만큼 기다린다. */
const REST = 1600;

const known = (text: string | null): text is Loudness => text !== null && text in VOLUME;

export class Sound {
  private context: AudioContext | null = null;
  private desk: Desk | null = null;
  private level: Loudness = 'middle';
  private running = false;
  private resting = 0;

  constructor() {
    try {
      const saved = localStorage.getItem(SAVED);
      if (known(saved)) this.level = saved;
    } catch {
      // 저장이 막힌 브라우저에서는 늘 보통 크기로 시작한다.
    }
  }

  get loudness(): Loudness {
    return this.level;
  }

  set loudness(loudness: Loudness) {
    this.level = loudness;
    try {
      localStorage.setItem(SAVED, loudness);
    } catch {
      // 저장하지 못해도 이번에는 바뀐 대로 쓴다.
    }
    this.wake();
    if (this.desk) this.desk.volume = VOLUME[loudness];
    this.desk?.sample();
  }

  /** 소리 낼 준비를 한다. 브라우저는 버튼이나 키를 누른 뒤에만 소리를 내게 해 준다. */
  wake(): void {
    clearTimeout(this.resting);
    if (this.level !== 'off') {
      try {
        this.context ??= new AudioContext();
        if (!this.desk) {
          this.desk = new Desk(this.context);
          this.desk.volume = VOLUME[this.level];
        }
        void this.context.resume().catch(() => {});
      } catch {
        // 소리를 낼 수 없는 컴퓨터
      }
    }
    if (!this.running) this.rest();
  }

  /** 달리기 시작한다. */
  start(heard: Heard): void {
    this.running = true;
    this.wake();
    this.desk?.start(heard);
  }

  /** 달리기를 멈춘다. */
  stop(): void {
    this.running = false;
    this.desk?.stop();
    this.rest();
  }

  /** dt초가 지난 뒤의 모습에 맞춘다. */
  update(dt: number, heard: Heard): void {
    if (this.able) this.desk?.update(dt, heard);
  }

  bump(speed: number, soft: boolean): void {
    if (this.able) this.desk?.bump(speed, soft);
  }

  /** 감점과 실격, 시험이 끝난 것을 알린다. */
  notice(kind: Notice): void {
    if (this.able) this.desk?.notice(kind);
  }

  /** 대결의 순위를 발표한다. 달리지 않는 동안 쉬고 있던 소리를 깨운다. */
  cheer(): void {
    this.wake();
    if (this.level !== 'off') this.desk?.notice('fanfare');
  }

  /** 소리가 나고 있는지. 막혀 있는 동안 쌓아 두면 풀릴 때 한꺼번에 난다. */
  private get able(): boolean {
    return this.level !== 'off' && this.context?.state === 'running';
  }

  private rest(): void {
    clearTimeout(this.resting);
    this.resting = window.setTimeout(() => void this.context?.suspend().catch(() => {}), REST);
  }
}

/**
 * 소리의 모양을 셈으로 만든다. 소리 파일이 없어 HTML 하나로 어디서나 난다.
 * 되풀이해서 트는 소리(loop)는 끝과 처음이 이어지게 만들어 이음매가 들리지 않는다.
 */
import { random } from '../map/random';

export type Wave = Float32Array<ArrayBuffer>;

/** 퉁기면 울리다 잦아드는 소리: 높이(Hz), 잦아드는 시간(초), 크기 */
type Ring = readonly [pitch: number, fade: number, loud: number];

const TAU = Math.PI * 2;

const blank = (rate: number, seconds: number): Wave => new Float32Array(Math.round(rate * seconds));

/** 고른 크기의 잡음 */
function hiss(rate: number, seconds: number, seed: number): Wave {
  const next = random(seed);
  return blank(rate, seconds).map(() => next() * 2 - 1);
}

/** 소리를 거르는 체. low: 높이 이하만, high: 높이 이상만, band: 그 둘레만 남긴다. sharp가 클수록 좁고 또렷하다. */
function sieve(rate: number, kind: 'low' | 'high' | 'band', pitch: number, sharp = 0.7): (v: number) => number {
  const w = (TAU * Math.min(pitch, rate * 0.45)) / rate;
  const [c, alpha] = [Math.cos(w), Math.sin(w) / (2 * sharp)];
  const [b0, b1, b2] = kind === 'low' ? [(1 - c) / 2, 1 - c, (1 - c) / 2] : kind === 'high' ? [(1 + c) / 2, -1 - c, (1 + c) / 2] : [alpha, 0, -alpha];
  const a0 = 1 + alpha;
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  return (x) => {
    const y = (b0 * x + b1 * x1 + b2 * x2 + 2 * c * y1 - (1 - alpha) * y2) / a0;
    [x2, x1, y2, y1] = [x1, x, y1, y];
    return y;
  };
}

/** 되풀이해도 이어지게 거른다. 한 바퀴를 먼저 흘려보내 체를 데워 두고 다시 거른다. */
function strain(wave: Wave, ...sieves: ((v: number) => number)[]): Wave {
  for (const pass of sieves) {
    for (const v of wave) pass(v);
    for (let i = 0; i < wave.length; i++) wave[i] = pass(wave[i]);
  }
  return wave;
}

/** 여러 소리를 저마다의 크기로 섞는다. */
function mix(...parts: [Wave, number][]): Wave {
  const out = new Float32Array(Math.max(...parts.map(([wave]) => wave.length)));
  for (const [wave, loud] of parts) for (let i = 0; i < wave.length; i++) out[i] += wave[i] * loud;
  return out;
}

/** 고르게 울리는 세기(제곱평균)를 to로 맞춘다. */
function level(wave: Wave, to: number): Wave {
  const power = Math.sqrt(wave.reduce((sum, v) => sum + v * v, 0) / wave.length);
  return wave.map((v) => (v * to) / (power || 1));
}

/** 가장 큰 순간을 to로 맞춘다. */
function peak(wave: Wave, to: number): Wave {
  const most = wave.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  return wave.map((v) => (v * to) / (most || 1));
}

/** at초에 물체를 퉁긴 소리를 더한다. around이면 끝을 넘은 울림이 처음으로 돌아온다. */
function strike(wave: Wave, rate: number, at: number, rings: readonly Ring[], loud = 1, around = false): void {
  // 맨 처음 것은 박자를 조금 흩뜨리느라 0보다 앞설 수 있다.
  const from = Math.round(at * rate) + (around ? wave.length : 0);
  for (const [pitch, fade, size] of rings) {
    const keep = Math.exp(-1 / (fade * rate));
    const [turn, back] = [2 * keep * Math.cos((TAU * pitch) / rate), keep * keep];
    let [now, before] = [size * loud * keep * Math.sin((TAU * pitch) / rate), 0];
    const n = Math.min(Math.round(fade * rate * 7), around ? wave.length : wave.length - from);
    for (let i = 1; i < n; i++) {
      wave[around ? (from + i) % wave.length : from + i] += now;
      [now, before] = [turn * now - back * before, now];
    }
  }
}

/** 실린더에서 한 번 터질 때 차 안에 울리는 소리 */
const BLAST: readonly Ring[] = [[62, 0.026, 1], [118, 0.016, 0.9], [215, 0.011, 0.75], [390, 0.007, 0.6], [760, 0.004, 0.36], [1450, 0.0025, 0.16]];
/** 실린더마다 조금씩 다른 세기와 때(한 번 도는 동안의 몫). 똑같으면 엔진이 아니라 오르간처럼 들린다. */
const CYLINDERS: readonly (readonly [loud: number, late: number])[] = [[1, 0], [0.9, 0.006], [1.06, -0.004], [0.94, 0.003]];

/** rpm으로 고르게 도는 4기통 엔진. 두 바퀴 도는 동안 네 번 터진다. */
export function engine(rate: number, rpm: number): Wave {
  const cycle = 120 / rpm;
  const cycles = Math.max(8, Math.round(1.6 / cycle));
  const next = random(rpm);
  const wave = blank(rate, cycles * cycle);
  for (let c = 0; c < cycles; c++) {
    CYLINDERS.forEach(([loud, late], k) => strike(wave, rate, (c + k / 4 + late + (next() - 0.5) * 0.006) * cycle, BLAST, loud * (0.93 + next() * 0.14), true));
  }
  // 밸브와 벨트가 내는 잔잔한 소리
  const whir = strain(hiss(rate, cycles * cycle, 5), sieve(rate, 'band', 1900, 0.8));
  return level(strain(mix([wave, 1], [whir, 0.12]), sieve(rate, 'high', 28)), 0.2);
}

/** 바퀴가 아스팔트 위를 구르는 소리 */
export const road = (rate: number): Wave =>
  level(mix([strain(hiss(rate, 3.1, 11), sieve(rate, 'band', 120, 0.6)), 1], [strain(hiss(rate, 3.1, 12), sieve(rate, 'band', 260, 1.6)), 0.55], [strain(hiss(rate, 3.1, 13), sieve(rate, 'low', 900), sieve(rate, 'high', 200)), 0.32]), 0.2);

/** 차에 부딪히는 바람. 셌다 약했다 한다. */
export function wind(rate: number): Wave {
  const wave = strain(hiss(rate, 4.3, 21), sieve(rate, 'low', 1500), sieve(rate, 'high', 380));
  return level(wave.map((v, i) => v * (1 + 0.25 * Math.sin((TAU * 3 * i) / wave.length) + 0.15 * Math.sin((TAU * 7 * i) / wave.length))), 0.18);
}

/** 밖에서 지나가는 차의 바퀴 소리 */
export const passing = (rate: number): Wave => level(strain(hiss(rate, 2.7, 31), sieve(rate, 'low', 1700), sieve(rate, 'high', 140)), 0.2);

/** 바퀴가 잠기듯 미끄러지며 끌리는 소리 */
export function skid(rate: number): Wave {
  const [low, high] = [strain(hiss(rate, 1.9, 41), sieve(rate, 'band', 980, 9)), strain(hiss(rate, 1.9, 42), sieve(rate, 'band', 1510, 11))];
  return level(mix([low, 1], [high, 0.6], [strain(hiss(rate, 1.9, 43), sieve(rate, 'band', 700, 0.7)), 0.25]), 0.2);
}

/** 한 번 나는 소리. 때마다 퉁길 것과 잡음을 겹친다. */
function clack(rate: number, seconds: number, hits: readonly (readonly [at: number, loud: number])[], rings: readonly Ring[], grain: readonly [pitch: number, fade: number, loud: number] | null, loud: number): Wave {
  const wave = blank(rate, seconds);
  const noise = grain && strain(hiss(rate, seconds, 51), sieve(rate, 'band', grain[0], 0.8));
  for (const [at, size] of hits) {
    strike(wave, rate, at, rings, size);
    if (!noise) continue;
    const from = Math.round(at * rate);
    for (let i = from; i < wave.length; i++) wave[i] += noise[i] * size * grain[2] * Math.exp(-(i - from) / (grain[1] * rate));
  }
  return peak(wave, loud);
}

/** 방향지시등이 켜질 때와 꺼질 때 */
export const tick = (rate: number): Wave => clack(rate, 0.05, [[0.001, 1]], [[2150, 0.003, 1], [3400, 0.002, 0.5], [520, 0.006, 0.5]], [3000, 0.0015, 1], 0.5);
export const tock = (rate: number): Wave => clack(rate, 0.05, [[0.001, 1]], [[1500, 0.0035, 1], [2500, 0.002, 0.4], [390, 0.007, 0.6]], [2200, 0.0015, 1], 0.45);

/** 기어를 바꿀 때 */
export const shift = (rate: number): Wave => clack(rate, 0.2, [[0.002, 0.5], [0.055, 1]], [[165, 0.022, 1], [410, 0.011, 0.6], [930, 0.005, 0.35]], [1500, 0.004, 0.9], 0.6);

/** 주차 브레이크를 걸 때와 풀 때 */
export const pull = (rate: number): Wave => clack(rate, 0.36, [0, 1, 2, 3, 4, 5].map((i) => [0.002 + i * 0.042 + i * i * 0.0012, 0.55 + i * 0.09] as const), [[1250, 0.004, 1], [2700, 0.0025, 0.6], [330, 0.009, 0.7]], [2600, 0.0022, 1.1], 0.5);
export const drop = (rate: number): Wave => clack(rate, 0.25, [[0.002, 0.6], [0.09, 1]], [[210, 0.018, 1], [640, 0.008, 0.6], [1500, 0.003, 0.4]], [1800, 0.004, 0.9], 0.55);

/** 안전벨트를 끼울 때와 풀 때 */
export const buckle = (rate: number): Wave => clack(rate, 0.16, [[0.002, 0.6], [0.034, 1]], [[2700, 0.003, 1], [4300, 0.002, 0.6], [850, 0.006, 0.6]], [3500, 0.002, 1.2], 0.55);
export const unbuckle = (rate: number): Wave => clack(rate, 0.2, [[0.002, 1]], [[1900, 0.004, 1], [3300, 0.003, 0.5], [600, 0.008, 0.7]], [2400, 0.05, 0.35], 0.5);

/** 안전벨트를 매라고 알리는 종소리 */
export const chime = (rate: number): Wave => clack(rate, 0.95, [[0.002, 1]], [[830, 0.21, 1], [1662, 0.12, 0.35], [2495, 0.06, 0.12]], null, 0.5);

/** 시동 모터가 도는 소리. 엔진을 억지로 돌리느라 웅웅거린다. */
export function starter(rate: number, seconds: number): Wave {
  const next = random(61);
  const whine = [205, 412, 618, 1240].map((pitch, i) => [pitch, 1 / (i + 1), next() * TAU] as const);
  const grind = strain(hiss(rate, seconds, 62), sieve(rate, 'band', 1300, 0.9));
  return peak(
    grind.map((v, i) => {
      const t = i / rate;
      // 피스톤이 눌리는 때마다 느려진다.
      const beat = 0.5 + 0.5 * Math.sin(TAU * 9.5 * t - 1.2);
      const tone = whine.reduce((sum, [pitch, loud, from]) => sum + loud * Math.sin(TAU * (pitch * t - 1.6 * Math.sin(TAU * 9.5 * t) * (pitch / 412)) + from), 0);
      const edge = Math.min(1, t / 0.03, (seconds - t) / 0.05);
      return edge * (0.35 + 0.65 * beat) * (tone * 0.45 + v * 1.6);
    }),
    0.55,
  );
}

/** 부딪힐 때. 둔탁하게 울리고 쇠가 우그러진다. */
export const crash = (rate: number): Wave =>
  clack(rate, 0.8, [[0.002, 1], [0.028, 0.45], [0.075, 0.25]], [[52, 0.1, 1.3], [96, 0.06, 0.9], [310, 0.045, 0.35], [472, 0.05, 0.28], [835, 0.035, 0.2], [1290, 0.028, 0.14]], [900, 0.045, 2.4], 0.95);

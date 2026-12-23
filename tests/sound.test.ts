/** 7단계의 소리. 시험에서는 들어 볼 수 없으므로 엔진 회전수와 소리의 모양을 숫자로 살핀다. */
import { describe, expect, it } from 'vitest';
import { Car, type Pedals } from '../src/car/car';
import { Gearbox, START } from '../src/sound/gearbox';
import * as waves from '../src/sound/waves';
import type { Wave } from '../src/sound/waves';

const KMH = 3.6;
const TICK = 1 / 60;
const FREE: Pedals = { gas: false, brake: false, left: false, right: false };

/** 평평한 땅에서 시동을 걸고 기어를 넣은 차 */
function ready(gear: Car['gear'] = 'D'): { car: Car; box: Gearbox } {
  const car = new Car({ height: () => 0, blocked: () => null });
  car.place({ x: 0, y: 0, z: 0, heading: 0 });
  Object.assign(car, { engine: true, parking: false, gear });
  const box = new Gearbox();
  box.settle(car);
  return { car, box };
}

/** seconds초 동안 페달을 밟으며 자리마다 엔진이 어떤지 적는다. */
function run({ car, box }: ReturnType<typeof ready>, seconds: number, pedals: (time: number) => Partial<Pedals>): { rpm: number; step: number; speed: number }[] {
  return Array.from({ length: Math.round(seconds / TICK) }, (_, i) => {
    car.advance(TICK, { ...FREE, ...pedals(i * TICK) });
    box.advance(TICK, car);
    return { rpm: box.rpm, step: box.step, speed: car.speed * KMH };
  });
}

const changes = (seen: { step: number }[]): number[] => seen.slice(1).flatMap(({ step }, i) => (step === seen[i].step ? [] : [step - seen[i].step]));

describe('엔진 회전수', () => {
  it('시동 모터가 돌다가 걸리면 한 번 치솟고, 곧 고르게 돈다', () => {
    const { car, box } = ready('P');
    car.engine = false;
    box.settle(car);
    expect(run({ car, box }, 0.5, () => ({})).at(-1)!.rpm).toBe(0);
    car.engine = true;
    const seen = run({ car, box }, 3, () => ({}));
    const turning = seen.slice(20, Math.floor(START.crank / TICK) - 1).map(({ rpm }) => rpm);
    expect(Math.min(...turning)).toBeGreaterThan(200);
    expect(Math.max(...turning)).toBeLessThan(260);
    expect(Math.max(...seen.map(({ rpm }) => rpm))).toBeGreaterThan(1100);
    expect(seen.at(-1)!.rpm).toBeGreaterThan(720);
    expect(seen.at(-1)!.rpm).toBeLessThan(800);
  });

  it('줄곧 밟으면 한 단씩 올라가고, 너무 낮거나 높게 돌지 않는다', () => {
    const seen = run(ready(), 14, () => ({ gas: true }));
    expect(seen.at(-1)!.speed).toBeGreaterThan(60);
    expect(changes(seen).every((by) => by === 1)).toBe(true);
    expect(seen.at(-1)!.step).toBeGreaterThanOrEqual(2);
    expect(Math.min(...seen.map(({ rpm }) => rpm))).toBeGreaterThan(700);
    expect(Math.max(...seen.map(({ rpm }) => rpm))).toBeLessThan(3400);
  });

  it('빠르기를 지키려고 페달을 톡톡 쳐도 단이 오르내리지 않는다', () => {
    const drive = ready();
    run(drive, 9, () => ({ gas: true }));
    // 50km/h 둘레에서 잠깐 밟고 떼기를 되풀이한다.
    const seen = run(drive, 40, (time) => ({ gas: drive.car.speed * KMH < 49 || (time % 1.1 < 0.35 && drive.car.speed * KMH < 52) }));
    expect(changes(seen.slice(600)).length).toBeLessThanOrEqual(1);
  });

  it('멈추면 1단으로 돌아와 천천히 돌고, 후진할 때도 회전수가 오른다', () => {
    const drive = ready();
    run(drive, 8, () => ({ gas: true }));
    const last = run(drive, 9, () => ({ brake: true })).at(-1)!;
    expect(last).toMatchObject({ step: 0, speed: 0 });
    expect(last.rpm).toBeLessThan(800);
    expect(run(ready('R'), 3, () => ({ gas: true })).at(-1)!.rpm).toBeGreaterThan(1300);
  });
});

describe('셈으로 만든 소리', () => {
  const RATE = 24000;
  const loops: [string, Wave][] = [
    ...[850, 1750, 3400].map((rpm): [string, Wave] => [`${rpm}rpm으로 도는 엔진`, waves.engine(RATE, rpm)]),
    ['구르는 바퀴', waves.road(RATE)],
    ['바람', waves.wind(RATE)],
    ['지나가는 차', waves.passing(RATE)],
    ['끌리는 바퀴', waves.skid(RATE)],
  ];
  const shots: [string, Wave][] = (['tick', 'tock', 'shift', 'pull', 'drop', 'buckle', 'unbuckle', 'chime', 'crash'] as const).map((name) => [name, waves[name](RATE)]);
  shots.push(['starter', waves.starter(RATE, 0.68)]);
  const loudest = (wave: Wave) => wave.reduce((most, v) => Math.max(most, Math.abs(v)), 0);
  /** 바로 다음 값과의 차이 가운데 가장 큰 것 */
  const steepest = (wave: Wave) => wave.reduce((most, v, i) => (i ? Math.max(most, Math.abs(v - wave[i - 1])) : 0), 0);

  it.each([...loops, ...shots])('%s: 찌그러지지 않고 한쪽으로 치우치지 않는다', (_, wave) => {
    expect(wave.every(Number.isFinite)).toBe(true);
    expect(loudest(wave)).toBeGreaterThan(0.1);
    expect(loudest(wave)).toBeLessThanOrEqual(1);
    expect(Math.abs(wave.reduce((sum, v) => sum + v, 0) / wave.length)).toBeLessThan(0.01);
  });

  it.each(loops)('%s: 끝과 처음이 이어져 되풀이해도 딱딱거리지 않는다', (_, wave) => {
    expect(Math.abs(wave[0] - wave[wave.length - 1])).toBeLessThanOrEqual(steepest(wave));
    // 이음매 둘레의 크기도 다른 곳과 비슷하다.
    const power = (list: Wave) => Math.sqrt(list.reduce((sum, v) => sum + v * v, 0) / list.length);
    const near = Math.round(RATE * 0.12);
    const seam = power(Float32Array.from([...wave.slice(-near), ...wave.slice(0, near)]));
    expect(seam / power(wave)).toBeGreaterThan(0.6);
    expect(seam / power(wave)).toBeLessThan(1.6);
  });

  it.each(shots)('%s: 소리 없이 시작해 잦아들며 끝난다', (_, wave) => {
    expect(Math.abs(wave[0])).toBeLessThan(0.01);
    expect(Math.abs(wave[wave.length - 1])).toBeLessThan(0.02);
  });

  it('엔진은 도는 빠르기에 맞는 높이로 울린다', () => {
    for (const rpm of [850, 1750, 3400]) {
      const wave = waves.engine(RATE, rpm);
      /** 그 높이의 소리가 얼마나 들어 있는지 */
      const strength = (pitch: number) => {
        let [re, im] = [0, 0];
        wave.forEach((v, i) => {
          re += v * Math.cos((2 * Math.PI * pitch * i) / RATE);
          im += v * Math.sin((2 * Math.PI * pitch * i) / RATE);
        });
        return Math.hypot(re, im) / wave.length;
      };
      // 4기통 엔진은 한 바퀴에 두 번 터진다.
      const beat = rpm / 30;
      expect(strength(beat * 2) + strength(beat * 3)).toBeGreaterThan(4 * (strength(beat * 1.5) + strength(beat * 2.5)));
    }
  });
});

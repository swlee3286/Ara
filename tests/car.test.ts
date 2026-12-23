/** 차의 움직임과 키보드. 평평한 땅에서 혼자 움직여 본다. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BODY, Car, type Ground, type Pedals } from '../src/car/car';
import { Keys, type Press } from '../src/car/keys';
import { Walls } from '../src/map/walls';
import { faceOf } from '../src/ui/cluster';
import { Quality } from '../src/ui/quality';

const FLAT: Ground = { height: () => 0, blocked: () => null };
const NONE: Pedals = { gas: false, brake: false, left: false, right: false };
const GAS = { ...NONE, gas: true };
const BRAKE = { ...NONE, brake: true };
const kmh = (car: Car) => car.speed * 3.6;

/** 시동을 걸고 D에 넣어 둔 차 */
function ready(ground = FLAT): Car {
  const car = new Car(ground);
  car.toggleEngine();
  car.advance(0.5, BRAKE);
  car.shift('D');
  car.parking = false;
  return car;
}

/** 조건이 될 때까지 달리며 걸린 시간과 가장 센 가속, 감속을 잰다. */
function until(car: Car, pedals: Pedals, done: () => boolean, limit = 60) {
  const from = car.distance;
  let [time, most, least] = [0, 0, 0];
  while (!done() && time < limit) {
    car.advance(1 / 60, pedals);
    time += 1 / 60;
    most = Math.max(most, car.accel);
    least = Math.min(least, car.accel);
  }
  return { time, most, least, far: car.distance - from };
}

describe('차', () => {
  it('시동을 걸고 브레이크를 밟은 채 D에 넣고 주차 브레이크를 풀어야 움직인다', () => {
    const car = new Car(FLAT);
    car.advance(2, GAS);
    expect(car.speed).toBe(0);
    expect(car.shift('D')).toBe('engine');
    expect(car.toggleEngine()).toBeNull();
    expect(car.shift('D')).toBe('brake');
    car.advance(0.5, BRAKE);
    expect(car.shift('D')).toBeNull();
    car.advance(3, NONE);
    expect(car.speed).toBe(0);
    car.parking = false;
    car.advance(6, NONE);
    // 브레이크만 떼면 사람이 뛰는 빠르기보다 느리게 스르르 나간다.
    expect(kmh(car)).toBeGreaterThan(4);
    expect(kmh(car)).toBeLessThan(7);
  });

  it('브레이크를 밟자마자 기어를 눌러도 들어간다', () => {
    const car = new Car(FLAT);
    // 시동을 걸지 않았으면 브레이크를 밟고 있어도 안 된다.
    expect(car.shift('D', true)).toBe('engine');
    car.toggleEngine();
    expect(car.shift('D', true)).toBeNull();
    expect(car.gear).toBe('D');
  });

  it('가속 페달을 계속 밟아도 급출발(3.5m/s²)이 되지 않고 시속 50km까지 5~9초 걸린다', () => {
    const car = ready();
    const { time, most } = until(car, GAS, () => kmh(car) >= 50);
    expect(most).toBeLessThan(3.5);
    expect(time).toBeGreaterThan(5);
    expect(time).toBeLessThan(9);
  });

  it('시속 50km에서 브레이크를 계속 밟아도 급브레이크(6m/s²)가 되지 않고 40m 안에 선다', () => {
    const car = ready();
    until(car, GAS, () => kmh(car) >= 50);
    const { least, far } = until(car, BRAKE, () => car.speed === 0);
    expect(-least).toBeLessThan(6);
    expect(far).toBeGreaterThan(15);
    expect(far).toBeLessThan(40);
  });

  it('달리는 중에는 P나 R로 바꾸거나 시동을 끌 수 없다', () => {
    const car = ready();
    until(car, GAS, () => kmh(car) >= 20);
    car.advance(0.1, BRAKE);
    expect(car.shift('P')).toBe('moving');
    expect(car.shift('R')).toBe('moving');
    expect(car.toggleEngine()).toBe('moving');
    expect(car.gear).toBe('D');
  });

  it('D에 둔 채 시동을 껐으면 기어를 P로 옮기고 다시 걸 수 있다', () => {
    const car = ready();
    car.advance(0.5, BRAKE);
    expect(car.toggleEngine()).toBeNull();
    expect(car.toggleEngine()).toBe('gear');
    expect(car.shift('R')).toBe('engine');
    expect(car.shift('P')).toBeNull();
    expect(car.toggleEngine()).toBeNull();
    expect(car.engine).toBe(true);
  });

  it('R에 넣으면 뒤로 가고, 핸들을 왼쪽으로 돌리면 차 뒤쪽이 왼쪽으로 간다', () => {
    const car = ready();
    car.advance(0.5, BRAKE);
    expect(car.shift('R')).toBeNull();
    car.advance(3, { ...NONE, left: true });
    expect(car.speed).toBeLessThan(0);
    expect(car.x).toBeLessThan(0);
    expect(car.y).toBeGreaterThan(0);
  });

  it('어떤 빠르기에서 핸들을 끝까지 돌려도 옆으로 미끄러질 만큼 쏠리지 않는다', () => {
    for (const speed of [5, 20, 50, 80, 110]) {
      const car = ready();
      car.speed = speed / 3.6;
      car.advance(2, { ...NONE, left: true });
      const turn = car.heading;
      const before = car.speed;
      car.advance(0.1, { ...NONE, left: true });
      expect(((car.heading - turn) / 0.1) * before, `시속 ${speed}km`).toBeLessThan(4.5);
    }
  });

  it('방향지시등은 크게 돌고 나서 핸들을 풀면 저절로 꺼지고, 차로를 바꿀 때는 켜져 있다', () => {
    const LEFT = { ...NONE, left: true };
    const RIGHT = { ...NONE, right: true };
    const turn = (signal: 'left' | 'right', degrees: number) => {
      const car = ready();
      car.speed = 5;
      car.toggleSignal(signal);
      const pedals = degrees > 0 ? LEFT : RIGHT;
      for (let i = 0; i < 600 && Math.abs(car.heading) < (Math.abs(degrees) * Math.PI) / 180; i++) {
        car.advance(1 / 60, { ...pedals, gas: car.speed < 5 });
        expect(car.signal, '도는 동안').toBe(signal);
      }
      car.advance(1.5, NONE);
      return car.signal;
    };
    expect(turn('left', 80)).toBeNull();
    expect(turn('right', -80)).toBeNull();
    expect(turn('left', 160)).toBeNull();
    // 조금만 돌았거나 반대쪽으로 돌았으면 그대로 켜져 있다.
    expect(turn('left', 25)).toBe('left');
    expect(turn('right', 80)).toBe('right');
    // 차로를 바꾸는 동안
    const car = ready();
    car.speed = 12;
    car.toggleSignal('left');
    for (const [pedals, seconds] of [[LEFT, 0.6], [NONE, 0.8], [RIGHT, 0.6], [NONE, 3]] as const) car.advance(seconds, pedals);
    expect(car.signal).toBe('left');
    // 켜 둔 채 서 있어도 꺼지지 않는다.
    car.speed = 0;
    car.advance(5, BRAKE);
    expect(car.signal).toBe('left');
  });

  it('벽에 부딪히면 그 자리에 서고, 뒤로 빠져나올 수 있다', () => {
    const walls = new Walls();
    walls.add([20, -5], [20, 5], 0, 3);
    const car = ready({ height: () => 0, blocked: (box) => (walls.hit(box) ? 'wall' : null) });
    let bump = null;
    for (let i = 0; i < 600 && !bump; i++) bump = car.advance(1 / 60, GAS);
    expect(bump?.what).toBe('wall');
    expect(bump!.speed).toBeGreaterThan(3);
    expect(car.speed).toBeLessThan(0.1);
    expect(car.x + BODY.front).toBeLessThanOrEqual(20);
    car.advance(0.5, BRAKE);
    car.shift('R');
    car.advance(3, NONE);
    expect(car.x).toBeLessThan(20 - BODY.front - 1);
  });
});

describe('키보드', () => {
  afterEach(() => void vi.unstubAllGlobals());

  function keyboard() {
    const page = new EventTarget();
    vi.stubGlobal('window', page);
    const pressed: Press[] = [];
    const keys = new Keys((press) => pressed.push(press));
    const send = (type: string, code = '', more = {}) => page.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { code, repeat: false, ...more }));
    return { keys, pressed, send };
  }

  it('기획서에 적은 키가 모두 제 일을 한다', () => {
    const { keys, pressed, send } = keyboard();
    keys.active = true;
    for (const [code, pedal] of [['ArrowUp', 'gas'], ['ArrowDown', 'brake'], ['ArrowLeft', 'left'], ['ArrowRight', 'right']] as const) {
      send('keydown', code);
      expect(keys.pedals).toEqual({ ...NONE, [pedal]: true });
      send('keyup', code);
      expect(keys.pedals).toEqual(NONE);
    }
    send('keydown', 'KeyQ');
    expect(keys.look).toBe('left');
    send('keydown', 'KeyE');
    expect(keys.look).toBeNull();
    send('keyup', 'KeyQ');
    expect(keys.look).toBe('right');
    // 화면이 바뀌기 전에 눌렀다 뗀 것도 본 것으로 친다.
    expect(keys.glances()).toEqual(['left', 'right']);
    expect(keys.glances()).toEqual(['right']);
    send('keyup', 'KeyE');
    expect(keys.glances()).toEqual([]);
    send('keydown', 'KeyE');
    for (const code of ['KeyZ', 'KeyC', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Space', 'KeyB', 'Enter', 'Escape']) send('keydown', code);
    expect(pressed).toEqual([
      { do: 'signal', side: 'left' },
      { do: 'signal', side: 'right' },
      ...['P', 'R', 'N', 'D'].map((gear) => ({ do: 'shift', gear })),
      { do: 'parking' },
      { do: 'belt' },
      { do: 'engine' },
      { do: 'pause' },
    ]);
  });

  it('누르고 있어도 한 번만 바뀌고, 다른 창으로 가면 페달을 뗀다', () => {
    const { keys, pressed, send } = keyboard();
    keys.active = true;
    send('keydown', 'Space');
    send('keydown', 'Space', { repeat: true });
    expect(pressed).toHaveLength(1);
    send('keydown', 'ArrowUp');
    send('blur');
    expect(keys.pedals.gas).toBe(false);
  });

  it('지도나 멈춘 화면에서는 Esc만 받고, 브라우저의 단축키는 건드리지 않는다', () => {
    const { keys, pressed, send } = keyboard();
    send('keydown', 'ArrowUp');
    send('keydown', 'Enter');
    send('keydown', 'Escape');
    expect(keys.pedals.gas).toBe(false);
    expect(pressed).toEqual([{ do: 'pause' }]);
    keys.active = true;
    // 단축키를 가로채지 않았으면 dispatchEvent가 true를 돌려준다.
    expect(send('keydown', 'KeyC', { ctrlKey: true })).toBe(true);
    expect(pressed).toHaveLength(1);
    expect(send('keydown', 'KeyC')).toBe(false);
  });
});

describe('계기판', () => {
  it('차에 딸린 동네 지도까지 훑지 않고 보이는 것만 견준다', () => {
    const car = ready();
    const face = faceOf({ ...car, speed: -36.4, lit: 'left' }, 1234);
    expect(face).toEqual({ speed: 36, gear: 'D', engine: true, belt: false, parking: false, lit: 'left', rpm: 1250 });
  });
});

describe('그림 단계', () => {
  afterEach(() => void vi.unstubAllGlobals());

  /** cost는 지금 단계로 한 장 그리는 데 걸리는 시간 */
  const fresh = (saved?: object, cost?: () => number) => {
    let kept = saved ? JSON.stringify(saved) : null;
    vi.stubGlobal('localStorage', { getItem: () => kept, setItem: (_: string, v: string) => void (kept = v) });
    return { quality: new Quality(cost), kept: () => JSON.parse(kept ?? '{}') as { picture?: string; fit?: number } };
  };
  const run = (quality: Quality, ms: number, frames: number) => {
    for (let i = 0; i < frames; i++) quality.measure(ms);
  };

  it('빠른 컴퓨터는 가장 고운 단계에서, 느린 컴퓨터는 낮은 단계에서 시작하고 다음에도 기억한다', () => {
    const { quality, kept } = fresh();
    expect(quality.curious).toBe(true);
    quality.guess(12);
    expect(quality.now.scale).toBe(1);
    quality.guess(30);
    expect(quality.now.scale).toBeLessThan(0.8);
    const { fit } = kept();
    expect(fresh({ picture: 'auto', fit }).quality.now).toEqual(quality.now);
  });

  it('자동이면 끊길 때 낮추고 여유가 있으면 다시 높인다', () => {
    const { quality } = fresh();
    quality.guess(12);
    run(quality, 34, 60);
    const lower = quality.now.scale;
    expect(lower).toBeLessThan(1);
    run(quality, 16.7, 40 * 20);
    expect(quality.now.scale).toBeGreaterThan(lower);
  });

  it('직접 고르면 느려도 그대로 둔다', () => {
    const { quality } = fresh({ picture: 'high' });
    run(quality, 60, 400);
    expect(quality.now.scale).toBe(1);
    expect(quality.curious).toBe(false);
  });

  it('최하를 고르면 셈을 덜어 낸 그림이 되고 빨라져도 그대로 둔다', () => {
    const { quality, kept } = fresh();
    quality.picture = 'least';
    run(quality, 16.7, 40 * 40);
    expect(quality.now.plain).toBe(true);
    expect(kept().picture).toBe('least');
    expect(fresh({ picture: 'least' }).quality.now).toEqual(quality.now);
  });

  it('자동은 아주 느린 컴퓨터에서만 최하까지 내려간다', () => {
    const { quality } = fresh();
    // 1초에 다섯 장
    quality.guess(200 / 0.3);
    expect(quality.now.plain).toBe(true);
    // 바로 앞 단계로 1초에 서른 장을 그릴 수 있으면 그대로 둔다.
    quality.guess(29 / 0.3);
    expect(quality.now.plain).toBe(false);
    run(quality, 33, 400);
    expect(quality.now.plain).toBe(false);
    run(quality, 50, 60);
    expect(quality.now.plain).toBe(true);
  });

  it('최하와 그 앞 단계 사이를 자꾸 오가지 않는다', () => {
    // 최하에서는 빠른데 한 단계만 올려도 느린 컴퓨터
    const { quality }: { quality: Quality } = fresh({ picture: 'auto', fit: 5 }, () => (quality.now.plain ? 7 : 40));
    let changes = 0;
    for (let frames = 0, plain = true, ms = 0; ms < 120_000; frames++) {
      const pace = plain ? 16.7 : 40;
      ms += pace;
      quality.measure(pace);
      if (quality.now.plain !== plain) changes++;
      plain = quality.now.plain;
    }
    expect(changes).toBeLessThanOrEqual(6);
  });
});

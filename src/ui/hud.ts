/** 운전하는 동안 화면에 겹쳐 보이는 글자: 도로 이름, 출발 준비 순서, 짧은 알림 */
import type { Bump, Car, Refusal } from '../car/car';
import { el, find } from './dom';

/** 출발하기까지 할 일. 위에서부터 하나씩 끝낸다. */
const READY: { keys: string[]; text: string; done: (car: Car) => boolean }[] = [
  { keys: ['B'], text: '안전벨트 매기', done: (car) => car.belt },
  { keys: ['Enter'], text: '시동 걸기', done: (car) => car.engine },
  { keys: ['↓', '4'], text: '브레이크를 밟은 채 기어를 D로', done: (car) => car.gear === 'D' || car.gear === 'R' },
  { keys: ['Space'], text: '주차 브레이크 풀기', done: (car) => !car.parking },
  { keys: ['↑'], text: '출발!', done: (car) => car.distance > 6 },
];

const REFUSALS: Record<Refusal, string> = {
  engine: '시동이 꺼져 있어요. Enter로 시동을 거세요.',
  brake: '브레이크(↓)를 밟은 채로 기어를 바꾸세요.',
  moving: '차를 완전히 멈춘 다음에 할 수 있어요.',
  gear: '기어가 P나 N에 있어야 시동이 걸려요.',
};

export class Hud {
  private readonly root = find('#hud');
  private readonly road = find('#road');
  private readonly ready = find('#ready');
  private readonly toast = find('#toast');
  private until = 0;
  private shown = '';

  show(on: boolean): void {
    this.root.hidden = !on;
  }

  say(text: string, seconds = 3): void {
    this.toast.textContent = text;
    this.toast.classList.add('on');
    this.until = performance.now() + seconds * 1000;
  }

  refuse(why: Refusal): void {
    this.say(REFUSALS[why]);
  }

  bump({ what, speed }: Bump, gear: Car['gear']): void {
    const back = gear === 'R' ? '기어를 D로 바꿔 앞으로 나오세요.' : '브레이크를 밟고 2번(R)으로 뒤로 물러나세요.';
    if (what === 'edge') this.say(`여기서 지도가 끝나요. ${back}`, 4);
    else if (what === 'hill') this.say(`산이라 더 갈 수 없어요. ${back}`, 4);
    else this.say(speed > 2 ? `쿵! 부딪혔어요. ${back}` : `앞이 막혔어요. ${back}`, 4);
  }

  /** 가속 페달을 밟는데 차가 움직이지 않는 까닭 */
  explain(car: Car): void {
    if (!car.engine) this.refuse('engine');
    else if (car.gear === 'P' || car.gear === 'N') this.say(`기어가 ${car.gear}에 있어요. 브레이크(↓)를 밟고 4번(D)을 누르세요.`);
    else if (car.parking) this.say('주차 브레이크가 걸려 있어요. Space로 푸세요.');
  }

  update(car: Car, road: string): void {
    if (this.until && performance.now() > this.until) {
      this.until = 0;
      this.toast.classList.remove('on');
    }
    // 이름 없는 길로 들어서면 앞의 이름이 그대로 옅어지며 사라진다.
    if (road && this.road.textContent !== road) this.road.textContent = road;
    this.road.classList.toggle('on', road !== '');

    const done = READY.map((step) => step.done(car));
    const leaving = done[READY.length - 1];
    const key = `${leaving}${done}`;
    if (key === this.shown) return;
    this.shown = key;
    this.ready.classList.toggle('on', !leaving);
    if (leaving) return;
    const now = done.indexOf(false);
    this.ready.replaceChildren(
      ...READY.map(({ keys, text }, i) =>
        el(
          'li',
          { className: done[i] ? 'done' : i === now ? 'now' : '' },
          el('span', { className: 'keys' }, ...keys.map((k) => el('kbd', {}, k))),
          text,
        ),
      ),
    );
  }
}

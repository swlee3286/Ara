/** 키보드. 누르고 있는 키와 한 번 누른 키를 나눠 알려 준다. */
import type { Gear, Pedals, Side } from './car';

/** 한 번 눌러서 바꾸는 것 */
export type Press =
  | { do: 'signal'; side: Side }
  | { do: 'shift'; gear: Gear }
  | { do: 'parking' }
  | { do: 'belt' }
  | { do: 'engine' }
  | { do: 'goal' }
  | { do: 'voice' }
  | { do: 'pause' };

type Hold = keyof Pedals | 'lookLeft' | 'lookRight';

// 글자가 아니라 자리로 구분한다. 한글을 치는 상태에서도 그대로 움직인다.
const HOLD: Record<string, Hold> = {
  ArrowUp: 'gas',
  ArrowDown: 'brake',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  KeyQ: 'lookLeft',
  KeyE: 'lookRight',
};
const GEARS: Gear[] = ['P', 'R', 'N', 'D'];
const PRESS: Record<string, Press> = {
  KeyZ: { do: 'signal', side: 'left' },
  KeyC: { do: 'signal', side: 'right' },
  Space: { do: 'parking' },
  KeyB: { do: 'belt' },
  Enter: { do: 'engine' },
  NumpadEnter: { do: 'engine' },
  Escape: { do: 'pause' },
  KeyN: { do: 'goal' },
  KeyM: { do: 'voice' },
  ...Object.fromEntries(
    GEARS.flatMap((gear, i) => [`Digit${i + 1}`, `Numpad${i + 1}`].map((code) => [code, { do: 'shift', gear } as Press])),
  ),
};

export class Keys {
  private readonly held = new Set<Hold>();
  /** 앞서 물어본 뒤로 보려고 누른 쪽 */
  private readonly tapped = new Set<Side>();
  /** 운전 화면이 아닐 때는 키를 받지 않는다. */
  active = false;

  constructor(private readonly onPress: (press: Press) => void) {
    window.addEventListener('keydown', (e) => {
      const hold = HOLD[e.code];
      const press = PRESS[e.code];
      if ((!hold && !press) || e.ctrlKey || e.metaKey || e.altKey) return;
      // Esc는 멈춘 화면에서 다시 돌아갈 때도 쓴다.
      if (!this.active && press?.do !== 'pause') return;
      e.preventDefault();
      if (hold) {
        this.held.add(hold);
        if (hold === 'lookLeft' || hold === 'lookRight') this.tapped.add(hold === 'lookLeft' ? 'left' : 'right');
      } else if (!e.repeat) this.onPress(press);
    });
    window.addEventListener('keyup', (e) => {
      const hold = HOLD[e.code];
      if (hold) this.held.delete(hold);
    });
    // 다른 창으로 옮겨 가면 키를 뗀 것을 알 수 없어 모두 뗀 것으로 친다.
    window.addEventListener('blur', () => this.held.clear());
  }

  release(): void {
    this.held.clear();
    this.tapped.clear();
  }

  get pedals(): Pedals {
    const has = (key: Hold) => this.held.has(key);
    return { gas: has('gas'), brake: has('brake'), left: has('left'), right: has('right') };
  }

  /** 고개를 돌린 쪽 */
  get look(): Side | null {
    const [left, right] = [this.held.has('lookLeft'), this.held.has('lookRight')];
    return left === right ? null : left ? 'left' : 'right';
  }

  /** 앞서 물어본 뒤로 본 쪽들. 화면이 느려 그사이에 눌렀다 뗀 것도 빠뜨리지 않는다. */
  glances(): Side[] {
    const { look } = this;
    const seen = new Set(this.tapped);
    if (look) seen.add(look);
    this.tapped.clear();
    return [...seen];
  }
}

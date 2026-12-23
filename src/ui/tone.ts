/** 감점과 실격, 시험이 끝난 것을 알리는 짧은 소리. 소리 파일 없이 그 자리에서 만든다. */
type Sound = 'fault' | 'fail' | 'done';

/** 소리마다 음의 높이(Hz), 시작하는 때와 길이(초) */
const NOTES: Record<Sound, [pitch: number, from: number, length: number][]> = {
  fault: [[659, 0, 0.13], [440, 0.14, 0.26]],
  fail: [[330, 0, 0.2], [262, 0.22, 0.2], [196, 0.44, 0.6]],
  done: [[523, 0, 0.14], [659, 0.15, 0.14], [784, 0.3, 0.4]],
};
const LOUD = 0.22;
/** 감점이 한꺼번에 여럿이면 한 번만 소리 낸다(초). */
const SAME = 0.4;

export class Tone {
  private context: AudioContext | null = null;
  private last = -Infinity;

  /** 소리 낼 준비를 한다. 브라우저는 버튼이나 키를 누른 뒤에만 소리를 내게 해 준다. */
  wake(): void {
    try {
      this.context ??= new AudioContext();
      void this.context.resume().catch(() => {});
    } catch {
      // 소리를 낼 수 없는 컴퓨터
    }
  }

  play(sound: Sound): void {
    const { context } = this;
    if (!context) return;
    const now = context.currentTime;
    if (sound === 'fault' && now - this.last < SAME) return;
    this.last = now;
    for (const [pitch, from, length] of NOTES[sound]) {
      const voice = context.createOscillator();
      const gain = context.createGain();
      voice.type = 'triangle';
      voice.frequency.value = pitch;
      // 툭 끊기는 소리가 나지 않게 부드럽게 커졌다가 작아진다.
      gain.gain.setValueAtTime(0, now + from);
      gain.gain.linearRampToValueAtTime(LOUD, now + from + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, now + from + length);
      voice.connect(gain).connect(context.destination);
      voice.start(now + from);
      voice.stop(now + from + length + 0.02);
    }
  }
}

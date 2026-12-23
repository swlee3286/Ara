/**
 * 안내 음성. 브라우저의 한국어 목소리로 읽는다.
 * 인터넷을 거치는 목소리는 지나는 길 이름이 밖으로 나가므로, 이 컴퓨터에 깔린 목소리만 쓴다.
 */
const SAVED = 'ara.voice';

export class Voice {
  private voice: SpeechSynthesisVoice | null = null;
  private muted = false;
  private waiting = 0;

  constructor() {
    try {
      this.muted = localStorage.getItem(SAVED) === 'off';
    } catch {
      // 저장이 막힌 브라우저에서는 늘 켠 채로 시작한다.
    }
    const synth = window.speechSynthesis as SpeechSynthesis | undefined;
    if (!synth) return;
    const choose = () => {
      this.voice = synth.getVoices().find((v) => v.localService && /^ko\b/i.test(v.lang.replace('_', '-'))) ?? null;
    };
    choose();
    // 목소리 목록은 늦게 채워질 수 있다.
    synth.addEventListener?.('voiceschanged', choose);
  }

  /** 이 컴퓨터에서 소리를 낼 수 있는지 */
  get able(): boolean {
    return this.voice !== null;
  }

  get on(): boolean {
    return !this.muted;
  }

  set on(on: boolean) {
    this.muted = !on;
    if (!on) this.hush();
    try {
      localStorage.setItem(SAVED, on ? 'on' : 'off');
    } catch {
      // 저장하지 못해도 이번에는 바뀐 대로 쓴다.
    }
  }

  /** 지금 말하는 중인지 */
  get speaking(): boolean {
    return this.voice !== null && speechSynthesis.speaking;
  }

  say(text: string): void {
    if (this.muted || !this.voice) return;
    this.hush();
    const line = new SpeechSynthesisUtterance(text);
    Object.assign(line, { voice: this.voice, lang: this.voice.lang, rate: 1.05 });
    // 앞의 말을 끊자마자 말하면 새 말까지 사라지는 브라우저가 있어 잠깐 쉰다.
    this.waiting = window.setTimeout(() => speechSynthesis.speak(line), 40);
  }

  hush(): void {
    clearTimeout(this.waiting);
    if (this.voice) speechSynthesis.cancel();
  }
}

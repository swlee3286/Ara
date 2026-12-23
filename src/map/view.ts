/** 지도 위 시점과 손가락, 마우스 조작 */
import type { Pt } from './types';

export interface Camera {
  /** 화면 가운데에 있는 지도 좌표 */
  x: number;
  y: number;
  /** 1m를 몇 픽셀로 그리는지 */
  k: number;
}

const MAX_ZOOM = 16;

export class View {
  readonly camera: Camera = { x: 0, y: 0, k: 1 };
  width = 1;
  height = 1;
  private minZoom = 0.05;
  private readonly pointers = new Map<number, Pt>();
  private moved = 0;
  private flight = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly half: Pt,
    private readonly onChange: () => void,
    private readonly onTap: (screen: Pt) => void,
  ) {
    canvas.addEventListener('pointerdown', (e) => this.down(e));
    canvas.addEventListener('pointermove', (e) => this.move(e));
    canvas.addEventListener('pointerup', (e) => this.up(e, true));
    canvas.addEventListener('pointercancel', (e) => this.up(e, false));
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.stop();
        const step = e.deltaMode === 1 ? e.deltaY * 24 : e.deltaY;
        this.zoomAt([e.offsetX, e.offsetY], Math.exp(-step * (e.ctrlKey ? 0.01 : 0.0016)));
      },
      { passive: false },
    );
  }

  resize(width: number, height: number): void {
    const first = this.width === 1;
    this.width = width;
    this.height = height;
    this.minZoom = Math.min(width / (this.half[0] * 2), height / (this.half[1] * 2)) * 0.95;
    if (first) this.showAll();
    this.clamp();
  }

  toScreen(p: readonly number[]): Pt {
    const { x, y, k } = this.camera;
    return [this.width / 2 + (p[0] - x) * k, this.height / 2 - (p[1] - y) * k];
  }

  toMap(s: Pt): Pt {
    const { x, y, k } = this.camera;
    return [x + (s[0] - this.width / 2) / k, y - (s[1] - this.height / 2) / k];
  }

  showAll(): void {
    this.stop();
    Object.assign(this.camera, { x: 0, y: 0, k: this.minZoom });
    this.onChange();
  }

  zoomAt(screen: Pt, factor: number): void {
    const before = this.toMap(screen);
    this.camera.k = Math.min(MAX_ZOOM, Math.max(this.minZoom, this.camera.k * factor));
    const after = this.toMap(screen);
    this.camera.x += before[0] - after[0];
    this.camera.y += before[1] - after[1];
    this.clamp();
    this.onChange();
  }

  jump(camera: Camera): void {
    this.stop();
    Object.assign(this.camera, camera);
    this.clamp();
    this.onChange();
  }

  /** 점들이 모두 보이게 옮긴다. 위, 오른쪽, 아래, 왼쪽에 margin만큼(픽셀) 남긴다. */
  fit(pts: readonly (readonly number[])[], [top, right, bottom, left]: readonly [number, number, number, number]): void {
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const [x0, y0, x1, y1] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    const k = Math.min((this.width - left - right) / Math.max(1, x1 - x0), (this.height - top - bottom) / Math.max(1, y1 - y0), 2);
    const zoom = Math.max(this.minZoom, k);
    this.flyTo([(x0 + x1) / 2 + (right - left) / 2 / zoom, (y0 + y1) / 2 + (top - bottom) / 2 / zoom], zoom);
  }

  flyTo(p: Pt, k: number): void {
    this.stop();
    const from = { ...this.camera };
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 450);
      const e = 1 - (1 - t) ** 3;
      this.camera.k = from.k * (k / from.k) ** e;
      this.camera.x = from.x + (p[0] - from.x) * e;
      this.camera.y = from.y + (p[1] - from.y) * e;
      this.clamp();
      this.onChange();
      this.flight = t < 1 ? requestAnimationFrame(step) : 0;
    };
    this.flight = requestAnimationFrame(step);
  }

  private stop(): void {
    cancelAnimationFrame(this.flight);
    this.flight = 0;
  }

  private clamp(): void {
    const { camera, half } = this;
    camera.k = Math.min(MAX_ZOOM, Math.max(this.minZoom, camera.k));
    // 지도 끝에 있는 것도 화면 한쪽의 글상자를 비켜 보일 수 있게 조금 더 옮겨 간다.
    const [w, h] = [half[0] + this.width / 4 / camera.k, half[1] + this.height / 4 / camera.k];
    camera.x = Math.min(w, Math.max(-w, camera.x));
    camera.y = Math.min(h, Math.max(-h, camera.y));
  }

  private down(e: PointerEvent): void {
    this.stop();
    this.canvas.setPointerCapture(e.pointerId);
    if (this.pointers.size === 0) this.moved = 0;
    this.pointers.set(e.pointerId, [e.offsetX, e.offsetY]);
    // 두 손가락으로 만지면 누른 것으로 치지 않는다.
    if (this.pointers.size > 1) this.moved = Infinity;
  }

  private move(e: PointerEvent): void {
    const old = this.pointers.get(e.pointerId);
    if (!old) return;
    const now: Pt = [e.offsetX, e.offsetY];
    const other = [...this.pointers].find(([id]) => id !== e.pointerId)?.[1];
    this.pointers.set(e.pointerId, now);
    if (other) {
      const spread = (p: Pt) => Math.max(10, Math.hypot(p[0] - other[0], p[1] - other[1]));
      const middle: Pt = [(now[0] + other[0]) / 2, (now[1] + other[1]) / 2];
      this.pan((now[0] - old[0]) / 2, (now[1] - old[1]) / 2);
      this.zoomAt(middle, spread(now) / spread(old));
      return;
    }
    this.moved += Math.hypot(now[0] - old[0], now[1] - old[1]);
    if (this.moved > 6) this.pan(now[0] - old[0], now[1] - old[1]);
  }

  private pan(dx: number, dy: number): void {
    this.camera.x -= dx / this.camera.k;
    this.camera.y += dy / this.camera.k;
    this.clamp();
    this.onChange();
  }

  private up(e: PointerEvent, tap: boolean): void {
    if (!this.pointers.delete(e.pointerId)) return;
    if (tap && this.pointers.size === 0 && this.moved <= 6) this.onTap([e.offsetX, e.offsetY]);
  }
}

/** 후방 카메라 그림에 겹치는 안내선: 지금 핸들대로 물러나면 차의 양옆이 지나갈 자리와, 범퍼에서 떨어진 거리 */
import { BufferAttribute, BufferGeometry, Mesh, ShaderMaterial } from 'three';
import { BODY, WHEELBASE } from '../car/car';
import { EYE } from './shell';

/** 이만큼(m) 물러날 자리까지 몇 토막으로 나눠 그리는지 */
const REACH = 2.6;
const STEPS = 18;
/** 범퍼에서 이만큼 떨어진 곳에 긋는 가로줄과 색 */
const MARKS: readonly (readonly [at: number, color: readonly number[]])[] = [
  [0.45, [1, 0.2, 0.16]],
  [1.2, [1, 0.8, 0.12]],
  [REACH, [0.2, 0.86, 0.42]],
];
const YELLOW = [1, 0.8, 0.12];
/** 차의 가장자리보다 조금 바깥에 긋는다. */
const WIDE = BODY.side + 0.06;

const skin = (): ShaderMaterial =>
  new ShaderMaterial({
    vertexColors: true,
    vertexShader: 'varying vec3 vInk;\nvoid main() {\n  vInk = color;\n  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);\n}',
    fragmentShader: 'varying vec3 vInk;\nvoid main() {\n  gl_FragColor = vec4(vInk, 1.0);\n}',
  });

export class Guides extends Mesh<BufferGeometry, ShaderMaterial> {
  private readonly at: Float32Array;
  private steer = NaN;

  constructor() {
    const quads = 2 * STEPS + MARKS.length;
    const [at, ink] = [new Float32Array(quads * 12), new Float32Array(quads * 12)];
    const index = new Uint16Array(quads * 6);
    for (let i = 0; i < quads; i++) {
      const color = i < 2 * STEPS ? YELLOW : MARKS[i - 2 * STEPS][1];
      for (let k = 0; k < 4; k++) ink.set(color, i * 12 + k * 3);
      index.set([0, 1, 2, 0, 2, 3].map((k) => i * 4 + k), i * 6);
    }
    const shape = new BufferGeometry();
    shape.setAttribute('position', new BufferAttribute(at, 3));
    shape.setAttribute('color', new BufferAttribute(ink, 3));
    shape.setIndex(new BufferAttribute(index, 1));
    super(shape, Object.assign(skin(), { side: 2 }));
    this.at = at;
    this.frustumCulled = false;
  }

  /** 앞바퀴가 steer만큼 꺾인 채 물러날 길로 바꾼다. */
  bend(steer: number): void {
    if (Math.abs(steer - this.steer) < 0.002) return;
    this.steer = steer;
    const bend = Math.tan(steer) / WHEELBASE;
    /** 범퍼에서 back만큼 물러난 곳에서 왼쪽으로 left만큼 떨어진 자리. 운전자의 눈에서 잰다. */
    const spot = (back: number, left: number): number[] => {
      const turn = -bend * back;
      const [x, y] = Math.abs(bend) < 1e-4 ? [-back, 0] : [Math.sin(turn) / bend, (1 - Math.cos(turn)) / bend];
      const [c, s] = [Math.cos(turn), Math.sin(turn)];
      return [x - c * BODY.back - s * left - EYE.x, y - s * BODY.back + c * left - EYE.y, 0.02 - EYE.z];
    };
    let i = 0;
    const quad = (...corners: number[][]) => {
      this.at.set(corners.flat(), i);
      i += 12;
    };
    for (const hand of [1, -1]) {
      for (let k = 0; k < STEPS; k++) {
        const [a, b] = [(REACH * k) / STEPS, (REACH * (k + 1)) / STEPS];
        // 멀수록 가늘어 보이지 않게 조금씩 넓힌다.
        const [p, q] = [0.025 + a * 0.014, 0.025 + b * 0.014];
        quad(spot(a, hand * WIDE - p), spot(a, hand * WIDE + p), spot(b, hand * WIDE + q), spot(b, hand * WIDE - q));
      }
    }
    for (const [at] of MARKS) {
      const half = 0.03 + at * 0.022;
      quad(spot(at - half, -WIDE), spot(at - half, WIDE), spot(at + half, WIDE), spot(at + half, -WIDE));
    }
    this.geometry.attributes.position.needsUpdate = true;
  }
}

/**
 * 신호등에서 켜진 불. 등마다 네모 한 장을 두고, 켜졌는지는 작은 표(그림 한 줄)에 적어 그래픽 장치가 직접 읽게 한다.
 * 신호가 바뀔 때 표만 고치면 되므로 동네의 모든 신호등을 한 번에 그린다.
 */
import {
  CanvasTexture,
  CustomBlending,
  DataTexture,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PlaneGeometry,
  ShaderMaterial,
  type Texture,
} from 'three';
import { lampsAt, walkAt, type Signal } from '../traffic/signals';
import { DAYLIGHT, type Light } from './light';
import { LENS, lensAt, onFace } from './poles';
import type { Head, LampKind, WalkHead } from './posts';
import { walker } from './sign-paint';

/** 이보다 멀리 있는 불은 그리지 않는다(m). */
const REACH = 900;
/** 등 둘레로 번지는 빛까지 그리는 넓이(등 반지름의 배) */
const SPREAD = 2.8;
/** 표 한 줄에 적는 칸 수 */
const WIDE = 64;

/** 불의 종류. 셰이더와 번호를 맞춘다. */
const KINDS = { red: 0, yellow: 1, arrow: 2, green: 3, stop: 4, go: 5, tens: 6, ones: 7 } as const;

/** 화살표, 사람, 숫자 그림. 가로 4칸, 세로 4칸이고 아래 줄부터 센다. */
function icons(): Texture {
  const [cell, n] = [128, 4];
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = cell * n;
  const ctx = canvas.getContext('2d')!;
  const draw = (i: number, use: () => void) => {
    ctx.save();
    // 칸의 가운데가 (0, 0)이고 위가 +, 반쪽 크기가 1이 되게 한다.
    ctx.translate(((i % n) + 0.5) * cell, (n - Math.floor(i / n) - 0.5) * cell);
    ctx.scale(cell / 2, -cell / 2);
    ctx.strokeStyle = ctx.fillStyle = '#ffffff';
    use();
    ctx.restore();
  };
  draw(0, () => {
    ctx.beginPath();
    for (const [x, y] of [[-0.78, 0], [-0.12, 0.62], [0.12, 0.42], [-0.12, 0.17], [0.72, 0.17], [0.72, -0.17], [-0.12, -0.17], [0.12, -0.42], [-0.12, -0.62]]) ctx.lineTo(x, y);
    ctx.fill();
  });
  draw(1, () => walker(ctx, 0, -0.88, 1.76, '#ffffff', false));
  draw(2, () => walker(ctx, 0, -0.88, 1.76, '#ffffff'));
  for (let d = 0; d < 10; d++) {
    draw(4 + d, () => {
      ctx.scale(1, -1);
      ctx.font = '700 1.75px "DejaVu Sans Mono", Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(d), 0, 0.06);
    });
  }
  const texture = new CanvasTexture(canvas);
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  return texture;
}

export class SignalLamps {
  readonly mesh: Mesh;
  private readonly table: DataTexture;
  private readonly state: Uint8Array;
  private readonly walkBase: number;

  constructor(
    private readonly signals: readonly Signal[],
    heads: readonly Head[],
    walkHeads: readonly WalkHead[],
    light: Light,
  ) {
    const approaches = signals.reduce((sum, s) => sum + s.approaches.length, 0);
    const walks = signals.reduce((sum, s) => sum + s.walks.length, 0);
    this.walkBase = approaches;
    const rows = Math.ceil((approaches + walks) / WIDE);
    this.state = new Uint8Array(WIDE * rows * 4);
    this.table = new DataTexture(this.state, WIDE, rows);
    this.table.needsUpdate = true;

    const spots: number[] = [];
    const looks: number[] = [];
    const put = (p: readonly number[], unit: number, facing: number, kind: number, size: number) => {
      spots.push(p[0], p[1], p[2], unit);
      looks.push(Math.cos(facing), Math.sin(facing), kind, size);
    };
    for (const head of heads) {
      const at = onFace(head.p, head.facing);
      head.lamps.forEach((kind: LampKind, i) => put(at(...lensAt(head, i), 0.01), head.approach, head.facing, KINDS[kind], LENS.radius * head.size));
    }
    for (const { p, facing, walk } of walkHeads) {
      const at = onFace(p, facing);
      const unit = this.walkBase + walk;
      put(at(0, LENS.walkStep, 0.01), unit, facing, KINDS.stop, LENS.walkHalf);
      put(at(0, 0, 0.01), unit, facing, KINDS.go, LENS.walkHalf);
      put(at(-0.055, -LENS.walkStep, 0.01), unit, facing, KINDS.tens, LENS.walkHalf * 0.8);
      put(at(0.055, -LENS.walkStep, 0.01), unit, facing, KINDS.ones, LENS.walkHalf * 0.8);
    }
    const quad = new PlaneGeometry(2, 2);
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', quad.getAttribute('position'));
    geometry.setIndex(quad.getIndex());
    geometry.setAttribute('spot', new InstancedBufferAttribute(new Float32Array(spots), 4));
    geometry.setAttribute('look', new InstancedBufferAttribute(new Float32Array(looks), 4));
    geometry.instanceCount = spots.length / 4;
    this.mesh = new Mesh(geometry, lampSkin(light, this.table, icons()));
    this.mesh.frustumCulled = false;
  }

  /** time은 신호가 돌기 시작한 뒤 지난 시간(초) */
  update(time: number): void {
    const { state } = this;
    let changed = false;
    const set = (i: number, value: number) => {
      if (state[i] === value) return;
      state[i] = value;
      changed = true;
    };
    for (const signal of this.signals) {
      for (const approach of signal.approaches) {
        const { red, yellow, arrow, green } = lampsAt(signal, approach, time);
        [red, yellow, arrow, green].forEach((on, k) => set(approach.id * 4 + k, on ? 255 : 0));
      }
      for (const walk of signal.walks) {
        const { lamp, left } = walkAt(signal, walk, time);
        const at = (this.walkBase + walk.id) * 4;
        // 1초에 한 번씩 깜빡인다.
        set(at, lamp === 'stop' ? 255 : 0);
        set(at + 1, lamp === 'go' || (lamp === 'blink' && left % 1 > 0.45) ? 255 : 0);
        set(at + 2, lamp === 'stop' ? 0 : Math.min(99, Math.ceil(left)));
      }
    }
    if (changed) this.table.needsUpdate = true;
  }
}

function lampSkin(light: Light, table: Texture, iconMap: Texture): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
    uniforms: { ...light, table: { value: table }, iconMap: { value: iconMap } },
    vertexShader: `
      attribute vec4 spot;
      attribute vec4 look;
      uniform sampler2D table;
      varying vec2 vAt;
      varying vec3 vSpot;
      varying float vPower;
      flat varying float vKind;
      flat varying float vIcon;
      void main() {
        int unit = int(spot.w + 0.5);
        vec4 state = texelFetch(table, ivec2(unit % ${WIDE}, unit / ${WIDE}), 0);
        int kind = int(look.z + 0.5);
        float left = floor(state.b * 255.0 + 0.5);
        float on = kind == ${KINDS.red} ? state.r : kind == ${KINDS.yellow} ? state.g : kind == ${KINDS.arrow} ? state.b : kind == ${KINDS.green} ? state.a
          : kind == ${KINDS.stop} ? state.r : kind == ${KINDS.go} ? state.g : kind == ${KINDS.tens} ? step(9.5, left) : step(0.5, left);
        vec3 eye = cameraPosition - spot.xyz;
        float d = length(eye);
        // 챙이 가리므로 비스듬히 보면 어둡다.
        float facing = dot(eye.xy, look.xy) / d;
        vPower = on * smoothstep(0.12, 0.42, facing);
        vKind = look.z;
        vIcon = kind == ${KINDS.arrow} ? 0.0 : kind == ${KINDS.stop} ? 1.0 : kind == ${KINDS.go} ? 2.0 : 4.0 + (kind == ${KINDS.tens} ? floor(left / 10.0) : mod(left, 10.0));
        vAt = position.xy * ${SPREAD.toFixed(1)};
        vSpot = spot.xyz;
        if (vPower < 0.01 || d > ${REACH.toFixed(1)}) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }
        // 멀어도 점 하나보다는 크게 보이게 한다. 숫자는 키우지 않는다.
        float size = kind >= ${KINDS.tens} ? look.w : max(look.w, d * (kind >= ${KINDS.stop} ? 0.0021 : 0.003));
        vec3 p = spot.xyz + (vec3(-look.y, look.x, 0.0) * vAt.x + vec3(0.0, 0.0, 1.0) * vAt.y) * size;
        // 챙보다 앞에 그려서 번지는 빛이 잘리지 않게 한다.
        p += eye / d * min(0.3, d * 0.2);
        gl_Position = projectionMatrix * (viewMatrix * vec4(p, 1.0));
      }`,
    fragmentShader: `
      uniform sampler2D iconMap;
      varying vec2 vAt;
      varying vec3 vSpot;
      varying float vPower;
      flat varying float vKind;
      flat varying float vIcon;
      ${DAYLIGHT}
      void main() {
        int kind = int(vKind + 0.5);
        bool round = kind == ${KINDS.red} || kind == ${KINDS.yellow} || kind == ${KINDS.green};
        vec3 tint = kind == ${KINDS.red} || kind == ${KINDS.stop} ? vec3(3.2, 0.10, 0.05) : kind == ${KINDS.yellow} ? vec3(3.0, 1.25, 0.05) : vec3(0.08, 2.3, 1.05);
        float r = length(vAt);
        float ink;
        if (round) {
          ink = 1.0 - smoothstep(1.0 - fwidth(r), 1.0 + fwidth(r) * 0.3, r);
        } else {
          vec2 cell = vec2(mod(vIcon, 4.0), floor(vIcon / 4.0));
          vec2 uv = (cell + clamp(vAt * 0.5 + 0.5, 0.004, 0.996)) * 0.25;
          ink = max(abs(vAt.x), abs(vAt.y)) < 1.0 ? textureGrad(iconMap, uv, dFdx(vAt) * 0.125, dFdy(vAt) * 0.125).a : 0.0;
        }
        // 등 가운데가 더 밝고, 둘레로 옅게 번진다.
        float glow = kind >= ${KINDS.tens} ? 0.0 : exp(-max(r - (round ? 1.0 : 0.5), 0.0) * 2.4) * (1.0 - smoothstep(1.6, ${SPREAD.toFixed(1)}, r)) * (round ? 0.34 : 0.16);
        vec3 core = shown(air(tint * (round ? 1.25 - 0.4 * r * r : 1.0) + 0.06, vSpot));
        gl_FragColor = vec4(core * ink + shown(tint * 0.6) * glow * (1.0 - ink), ink) * vPower;
      }`,
  });
}

/** 차의 유리. 풍경을 다 그린 뒤에 그 위에 덧그린다: 앞유리 가장자리의 검은 띠와 점무늬, 위쪽의 푸른 띠, 옆 창의 옅은 색 */
import { BufferAttribute, BufferGeometry, DoubleSide, ShaderMaterial, Vector3 } from 'three';
import { GLASS, LEFT, MIDDLE, MIRRORS, RIGHT } from './shell';

/** 앞유리의 위아래 길이(m)와, 아래와 위에서 가운데부터 옆 끝까지의 길이. 옆 끝은 기둥 뒤에 숨는다. */
const LONG = 1.13;
const WIDE = [0.87, 0.79] as const;
/** 기둥의 검은 띠가 시작하는 자리까지의 길이(아래와 위) */
const EDGE = [0.787, 0.712] as const;
/** 기둥이 휜 만큼 가운데 높이에서 더 벌어지는 정도 */
const BOW = 0.08;

/** 앞유리에서 가로 u(-1~1), 아래에서 위로 v(0~1)만큼 간 자리. 가운데가 바깥으로 조금 부풀어 있다. */
function onGlass(u: number, v: number): Vector3 {
  const x = 1.238 + (0.372 - 1.238) * v - (0.06 - 0.045 * v) * Math.abs(u) ** 2.2;
  const z = -0.404 + (0.312 + 0.404) * v - 0.008 * u * u;
  const out = 0.06 * v * (1 - v);
  return new Vector3(x + GLASS.x * out, MIDDLE + (WIDE[0] + (WIDE[1] - WIDE[0]) * v + BOW * v * (1 - v)) * u, z + GLASS.z * out);
}
/** 옆 창의 앞쪽 끝. 기둥을 따라 비스듬하다. */
const frontOf = (z: number): number => (z < -0.055 ? 0.742 + ((-0.055 - z) / 0.36) * 0.388 : 0.742 - ((z + 0.055) / 0.347) * 0.42);

export function buildGlass(): BufferGeometry {
  const [spots, uvs, index]: [number[], number[], number[]] = [[], [], []];
  const sheet = (wide: number, tall: number, at: (u: number, v: number) => Vector3, more: number) => {
    const from = spots.length / 3;
    for (let i = 0; i <= wide; i++) {
      for (let k = 0; k <= tall; k++) {
        const [u, v] = [(2 * i) / wide - 1, k / tall];
        spots.push(...at(u, v).toArray());
        uvs.push(u + more, v);
      }
    }
    for (let i = 0; i < wide; i++) {
      for (let k = 0; k < tall; k++) {
        const a = from + i * (tall + 1) + k;
        index.push(a, a + tall + 1, a + tall + 2, a, a + tall + 2, a + 1);
      }
    }
  };
  sheet(20, 12, onGlass, 0);
  // 옆 창은 색만 옅게 넣는다. 가로 값을 10 넘게 적어 앞유리와 가린다.
  for (const [y, way] of [[LEFT, 1], [RIGHT, -1]]) sheet(4, 6, (u, v) => {
    const z = -0.36 + 0.66 * v;
    return new Vector3(-1.3 + (frontOf(z) + 1.3) * (u * 0.5 + 0.5), y + (0.024 - 0.076 * v) * way, z);
  }, 20);
  const shape = new BufferGeometry();
  shape.setAttribute('position', new BufferAttribute(new Float32Array(spots), 3));
  shape.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  shape.setIndex(index);
  return shape;
}

/** 룸미러 뒤의 카메라 덮개가 붙은 자리(앞유리의 가로 위치, m) */
const MOUNT = (MIDDLE - MIRRORS.room.at[1]).toFixed(3);

export function glassSkin(): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    vertexShader: 'varying vec2 vUv;\nvoid main() {\n  vUv = uv;\n  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);\n}',
    fragmentShader: `
      varying vec2 vUv;
      void main() {
        if (vUv.x > 10.0) {
          gl_FragColor = vec4(0.03, 0.05, 0.05, 0.11);
          return;
        }
        // 가장자리에서 떨어진 거리(m)
        float bow = ${BOW} * vUv.y * (1.0 - vUv.y);
        vec2 p = vec2(vUv.x * (mix(${WIDE[0]}, ${WIDE[1]}, vUv.y) + bow), vUv.y * ${LONG.toFixed(2)});
        float bottom = p.y - 0.118;
        float side = mix(${EDGE[0]}, ${EDGE[1]}, vUv.y) + bow - abs(p.x);
        float top = ${LONG.toFixed(2)} - p.y;
        // 띠의 안쪽 끝에서 잰 거리. 띠 안이면 0보다 작다.
        float edge = min(min(bottom, side), min(top - 0.025, max(abs(p.x + ${MOUNT}) - 0.044, top - 0.145)));
        // 띠가 끝나는 곳에는 점점 작아지는 점이 이어진다.
        vec2 cell = p / 0.0034;
        cell.x += 0.5 * mod(floor(cell.y), 2.0);
        float d = length(fract(cell) - 0.5);
        float r = 0.56 * (1.0 - edge / 0.021);
        float blur = max(fwidth(cell.y), 0.05);
        float dots = r > 0.0 ? 1.0 - smoothstep(r - blur, r + blur, d) : 0.0;
        float black = edge < 0.0 ? 1.0 : dots;
        // 햇빛을 덜어 주는 위쪽의 푸른 띠
        float shade = smoothstep(0.24, 0.02, top) * 0.3;
        vec3 tint = mix(vec3(0.62, 0.70, 0.74), vec3(0.05, 0.17, 0.25), clamp(shade * 4.0, 0.0, 1.0));
        float veil = 0.016 + shade;
        gl_FragColor = vec4(mix(tint, vec3(0.012), black), max(veil, black * 0.985));
      }`,
  });
}

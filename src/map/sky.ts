/** 하늘, 구름, 멀리 보이는 산 */
import { BackSide, BufferAttribute, BufferGeometry, Color, Mesh, MeshBasicMaterial, ShaderMaterial, SphereGeometry, Vector3 } from 'three';
import { SUN } from './ground';

export const HORIZON = new Color('#c9dcea');
const ZENITH = new Color('#4f8fd0');

/** 해가 있는 쪽을 가리키는 방향 */
export const sunDirection = (): Vector3 => new Vector3(-SUN[0], -SUN[1], 1).normalize();

export function makeSky(): Mesh {
  const material = new ShaderMaterial({
    side: BackSide,
    depthTest: false,
    depthWrite: false,
    fog: false,
    uniforms: { horizon: { value: HORIZON }, zenith: { value: ZENITH }, sun: { value: sunDirection() } },
    vertexShader: `
      varying vec3 vWay;
      void main() {
        vWay = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 horizon;
      uniform vec3 zenith;
      uniform vec3 sun;
      varying vec3 vWay;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
      }
      void main() {
        vec3 way = normalize(vWay);
        float up = max(way.z, 0.0);
        vec3 color = mix(horizon, zenith, pow(up, 0.52));
        float glow = max(dot(way, sun), 0.0);
        color += vec3(1.0, 0.93, 0.78) * (pow(glow, 420.0) * 1.4 + pow(glow, 14.0) * 0.12);
        vec2 p = way.xy / (up + 0.16) * 2.1;
        float cloud = noise(p) * 0.55 + noise(p * 2.3 + 7.0) * 0.3 + noise(p * 5.1 + 3.0) * 0.15;
        float cover = smoothstep(0.54, 0.86, cloud) * smoothstep(0.03, 0.22, up);
        color = mix(color, vec3(0.98), cover * 0.7);
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const sky = new Mesh(new SphereGeometry(100, 32, 16), material);
  sky.renderOrder = -100;
  sky.frustumCulled = false;
  return sky;
}

/**
 * 지도 밖의 산줄기. 남쪽의 높은 산은 이 동네 어디서나 보이는 계양산(395m)이고,
 * 나머지는 지평선이 허전하지 않게 두른 낮은 산이다.
 */
export function makeFarHills(): Mesh {
  const position: number[] = [];
  const color: number[] = [];
  const index: number[] = [];
  const near = new Color('#8fa9a4');
  const far = new Color('#a9c1cf');
  const ridge = (radius: number, height: (a: number) => number, tint: Color, steps = 180) => {
    const base = position.length / 3;
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const [x, y] = [Math.cos(a) * radius, Math.sin(a) * radius];
      position.push(x, y, -30, x, y, height(a));
      const low = tint.clone().lerp(HORIZON, 0.6);
      color.push(low.r, low.g, low.b, tint.r, tint.g, tint.b);
      if (i === 0) continue;
      const k = base + i * 2;
      index.push(k - 2, k - 1, k, k, k - 1, k + 1);
    }
  };
  const wave = (a: number, n: number, s: number) => Math.sin(a * n + s) * 0.5 + 0.5;
  ridge(7600, (a) => 90 + 130 * wave(a, 3, 1) * wave(a, 7, 2.2) + 30 * wave(a, 23, 0.4), far);
  ridge(5900, (a) => 25 + 80 * wave(a, 4, 4) * wave(a, 9, 0.7) + 18 * wave(a, 31, 1.4), near);
  // 계양산: 봉우리 하나와 옆으로 뻗은 능선
  const at = Math.atan2(-5340, 1250);
  const turn = (a: number) => Math.atan2(Math.sin(a - at), Math.cos(a - at));
  ridge(
    5480,
    (a) => {
      const t = turn(a);
      return -20 + 400 * Math.exp(-((t / 0.075) ** 2)) + 170 * Math.exp(-(((t - 0.14) / 0.09) ** 2)) + 150 * Math.exp(-(((t + 0.15) / 0.1) ** 2)) + 9 * wave(a, 90, 1);
    },
    new Color('#7f9d98'),
    720,
  );
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(color), 3));
  geometry.setIndex(index);
  const hills = new Mesh(geometry, new MeshBasicMaterial({ vertexColors: true, fog: false, side: 2, depthTest: false, depthWrite: false }));
  hills.renderOrder = -99;
  hills.frustumCulled = false;
  return hills;
}

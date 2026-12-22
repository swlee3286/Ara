/** 하늘과 구름, 멀리 보이는 산, 유리에 비칠 풍경 */
import {
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  NoBlending,
  OrthographicCamera,
  PlaneGeometry,
  RepeatWrapping,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  WebGLRenderTarget,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { DAYLIGHT, daylit, glsl, sunDirection, type Light } from './light';

export const HORIZON = new Color('#c9dcea');

/** 하늘 그림이 담는 가장 낮은 높이(라디안) */
const LOWEST = -0.1;

const HEAVEN = /* glsl */ `
const vec3 SUN_WAY = ${glsl(sunDirection().toArray())};
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + 1.0), f.x), f.y);
}
float fbm(vec2 p, int octaves) {
  float sum = 0.0;
  float a = 0.5;
  for (int i = 0; i < octaves; i++) {
    sum += a * noise2(p);
    p = mat2(1.6, 1.2, -1.2, 1.6) * p;
    a *= 0.5;
  }
  return sum;
}
vec3 clearSky(vec3 d) {
  float h = max(d.z, 0.0);
  float s = max(dot(d, SUN_WAY), 0.0);
  vec3 c = mix(vec3(0.085, 0.235, 0.62), vec3(0.36, 0.58, 0.86), pow(1.0 - h, 2.6));
  c = mix(c, vec3(0.70, 0.80, 0.88), pow(1.0 - h, 11.0) * 0.85);
  c += vec3(1.0, 0.84, 0.6) * (0.08 * pow(s, 6.0) + 0.26 * pow(s, 48.0));
  return c;
}
float cloud(vec2 p, int fine) {
  vec2 warp = vec2(fbm(p * 0.8 + 3.1, 3), fbm(p * 0.8 + 9.7, 3));
  float body = fbm(p * 0.42 + warp * 0.55, 3);
  float lumps = fbm(p * 1.5 + warp * 1.3 + 5.0, fine);
  return smoothstep(0.515, 0.80, body * 0.62 + lumps * 0.44);
}
/** 구름까지 그린 하늘 */
vec3 heaven(vec3 d, int fine) {
  vec3 c = clearSky(d);
  if (d.z < 0.005) return c;
  vec2 p = d.xy / (d.z + 0.10) * 1.15 + vec2(2.3, 0.7);
  float far = smoothstep(0.02, 0.20, d.z);
  // 높은 곳의 엷은 새털구름
  vec2 q = mat2(0.86, 0.5, -0.5, 0.86) * p * vec2(0.35, 1.3);
  float thin = smoothstep(0.48, 0.95, fbm(q + fbm(p * 0.6, 3) * 1.4, 5)) * 0.42 * far;
  c = mix(c, vec3(0.95, 0.98, 1.0), thin);
  float dense = cloud(p, fine);
  if (dense > 0.002) {
    float shade = 0.0;
    vec2 to = normalize(SUN_WAY.xy) * 0.075;
    for (int i = 1; i <= 5; i++) shade += cloud(p + to * float(i), 4);
    float s = max(dot(d, SUN_WAY), 0.0);
    float lit = exp(-shade * 0.42) * (0.75 + 0.25 * (1.0 - dense));
    vec3 white = mix(vec3(0.50, 0.58, 0.69), vec3(1.42, 1.36, 1.27), lit);
    white += vec3(1.0, 0.9, 0.7) * pow(s, 10.0) * (1.0 - dense) * 0.6;
    float cover = pow(dense, 0.7) * mix(0.55, 0.98, far);
    c = mix(c, mix(clearSky(vec3(normalize(d.xy), 0.0)), white, 0.35 + 0.65 * far), cover);
  }
  return c;
}`;

/** 켤 때 한 번만 그려 두고 달리는 동안에는 붙이기만 하는 그림 */
function bake(renderer: WebGLRenderer, w: number, h: number, mips: boolean, main: string): Texture {
  const target = new WebGLRenderTarget(w, h, { type: HalfFloatType, depthBuffer: false, generateMipmaps: mips });
  const { texture } = target;
  texture.wrapS = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = mips ? LinearMipmapLinearFilter : LinearFilter;
  const material = new ShaderMaterial({
    blending: NoBlending,
    depthTest: false,
    depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `varying vec2 vUv;\n${HEAVEN}\n${main}`,
  });
  const scene = new Scene();
  scene.add(new Mesh(new PlaneGeometry(2, 2), material));
  renderer.setRenderTarget(target);
  renderer.render(scene, new OrthographicCamera(-1, 1, 1, -1, 0, 1));
  renderer.setRenderTarget(null);
  material.dispose();
  return texture;
}

export const bakeSky = (renderer: WebGLRenderer): Texture =>
  bake(
    renderer,
    4096,
    1024,
    false,
    `void main() {
      float az = (vUv.x - 0.5) * 6.2831853;
      float el = mix(${LOWEST}, 1.5707963, vUv.y);
      gl_FragColor = vec4(heaven(vec3(cos(az) * cos(el), sin(az) * cos(el), sin(el)), 6), 1.0);
    }`,
  );

/** 유리에 비칠 풍경. 하늘과 땅, 둘레에 늘어선 건물을 온 방향으로 펼친 그림이다. */
export const bakeScenery = (renderer: WebGLRenderer): Texture =>
  bake(
    renderer,
    1024,
    512,
    true,
    `void main() {
      float az = (vUv.x - 0.5) * 6.2831853;
      float el = (vUv.y - 0.5) * 3.1415926;
      vec3 d = vec3(cos(az) * cos(el), sin(az) * cos(el), sin(el));
      vec3 c = heaven(d, 4);
      float column = (az + 3.1415927) * 6.4;
      float id = floor(column);
      float tall = hash21(vec2(id, 3.0)) < 0.3 ? 0.05 : 0.09 + 0.26 * hash21(vec2(id, 8.0));
      float lit = 0.5 + 0.5 * dot(normalize(d.xy), -normalize(SUN_WAY.xy));
      if (d.z < tall) {
        vec2 cell = vec2(fract(column) * 7.0, d.z * 74.0);
        float wall = step(0.34, fract(cell.x)) * step(0.4, fract(cell.y));
        vec3 tower = mix(vec3(0.62, 0.59, 0.55), vec3(0.16, 0.20, 0.25), wall * 0.8) * mix(0.42, 1.25, lit);
        c = mix(tower, clearSky(vec3(d.xy, 0.02)), 0.18);
      }
      c = mix(c, vec3(0.13, 0.17, 0.09), smoothstep(0.035, 0.0, d.z));
      c = mix(c, vec3(0.22, 0.225, 0.23), smoothstep(-0.02, -0.12, d.z));
      gl_FragColor = vec4(c, 1.0);
    }`,
  );

/** 가장 먼 깊이에 놓아, 다른 것이 가리지 않은 자리에만 그려지는 하늘 */
export function makeSky(light: Light, picture: Texture): Mesh {
  const sky = new Mesh(
    new SphereGeometry(100, 48, 24),
    new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      uniforms: { ...light, skyMap: { value: picture } },
      vertexShader: `
        varying vec3 vWay;
        void main() {
          vWay = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_Position.z = gl_Position.w;
        }`,
      fragmentShader: `
        uniform sampler2D skyMap;
        varying vec3 vWay;
        ${DAYLIGHT}
        void main() {
          vec3 way = normalize(vWay);
          float el = asin(clamp(way.z, -1.0, 1.0));
          vec2 at = vec2(atan(way.y, way.x) * 0.15915494 + 0.5, (el - ${LOWEST}) / (1.5707963 - ${LOWEST}));
          vec3 c = textureLod(skyMap, at, 0.0).rgb;
          float s = max(dot(way, SUN_WAY), 0.0);
          c += vec3(1.0, 0.93, 0.8) * (smoothstep(0.99985, 0.99996, s) * 30.0 + pow(s, 900.0) * 3.0);
          gl_FragColor = vec4(tone(c), 1.0);
          #include <colorspace_fragment>
        }`,
    }),
  );
  sky.frustumCulled = false;
  return sky;
}

/**
 * 지도 밖의 산줄기. 남쪽의 높은 산은 이 동네 어디서나 보이는 계양산(395m)이고,
 * 나머지는 지평선이 허전하지 않게 두른 낮은 산이다.
 */
export function makeFarHills(light: Light): Mesh {
  const position: number[] = [];
  const color: number[] = [];
  const index: number[] = [];
  const ridge = (radius: number, height: (a: number) => number, tint: Color, steps = 180) => {
    const base = position.length / 3;
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const [x, y] = [Math.cos(a) * radius, Math.sin(a) * radius];
      position.push(x, y, -30, x, y, height(a));
      const low = tint.clone().lerp(HORIZON, 0.55);
      color.push(low.r, low.g, low.b, tint.r, tint.g, tint.b);
      if (i === 0) continue;
      const k = base + i * 2;
      index.push(k - 2, k - 1, k, k, k - 1, k + 1);
    }
  };
  const wave = (a: number, n: number, s: number) => Math.sin(a * n + s) * 0.5 + 0.5;
  // 계양산: 봉우리 하나와 옆으로 뻗은 능선
  const at = Math.atan2(-5340, 1250);
  const turn = (a: number) => Math.atan2(Math.sin(a - at), Math.cos(a - at));
  ridge(
    5480,
    (a) => {
      const t = turn(a);
      return -20 + 400 * Math.exp(-((t / 0.075) ** 2)) + 170 * Math.exp(-(((t - 0.14) / 0.09) ** 2)) + 150 * Math.exp(-(((t + 0.15) / 0.1) ** 2)) + 9 * wave(a, 90, 1);
    },
    new Color('#6f8f96'),
    720,
  );
  ridge(5900, (a) => 25 + 80 * wave(a, 4, 4) * wave(a, 9, 0.7) + 18 * wave(a, 31, 1.4), new Color('#83a0a6'));
  ridge(7600, (a) => 90 + 130 * wave(a, 3, 1) * wave(a, 7, 2.2) + 30 * wave(a, 23, 0.4), new Color('#9fb8c8'));
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(position.length), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(color), 3));
  geometry.setIndex(index);
  const hills = new Mesh(geometry, daylit(light, { side: DoubleSide, hazy: false, body: 'c = vPaint * 1.05;' }));
  hills.frustumCulled = false;
  return hills;
}

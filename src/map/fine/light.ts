/** 고운 화면의 빛: 하늘과 구름, 창에 비치는 풍경, 먼 곳의 뿌연 공기, 색 다듬기 */
import {
  BackSide,
  Color,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  NoBlending,
  OrthographicCamera,
  PlaneGeometry,
  RepeatWrapping,
  ClampToEdgeWrapping,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  WebGLRenderTarget,
  type IUniform,
  type Texture,
  type WebGLProgramParametersWithUniforms,
  type WebGLRenderer,
} from 'three';
import { sunDirection } from '../sky';

/** 햇빛, 하늘빛, 땅에서 되비치는 빛 */
export const SUNLIGHT = new Color(1, 0.9, 0.74);
export const SUN_POWER = 4.3;
export const SKYLIGHT = new Color(0.62, 0.78, 1);
export const BOUNCE = new Color(0.62, 0.56, 0.47);
export const SKY_POWER = 1.35;

/** 평평한 땅이 받는 빛을 물감 색에 곱하는 값 */
const up = sunDirection().z;
const onGround = new Vector3(
  (SUNLIGHT.r * SUN_POWER * up + SKYLIGHT.r * SKY_POWER) / Math.PI,
  (SUNLIGHT.g * SUN_POWER * up + SKYLIGHT.g * SKY_POWER) / Math.PI,
  (SUNLIGHT.b * SUN_POWER * up + SKYLIGHT.b * SKY_POWER) / Math.PI,
);

/** 하늘 그림이 담는 가장 낮은 높이(사인 값이 아니라 라디안) */
const LOWEST = -0.1;

const NOISE = /* glsl */ `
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
}`;

const HEAVEN = /* glsl */ `
uniform vec3 sunWay;
${NOISE}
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
  float s = max(dot(d, sunWay), 0.0);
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
    vec2 to = normalize(sunWay.xy) * 0.075;
    for (int i = 1; i <= 5; i++) shade += cloud(p + to * float(i), 4);
    float s = max(dot(d, sunWay), 0.0);
    float lit = exp(-shade * 0.42) * (0.75 + 0.25 * (1.0 - dense));
    vec3 white = mix(vec3(0.50, 0.58, 0.69), vec3(1.42, 1.36, 1.27), lit);
    white += vec3(1.0, 0.9, 0.7) * pow(s, 10.0) * (1.0 - dense) * 0.6;
    float cover = pow(dense, 0.7) * mix(0.55, 0.98, far);
    c = mix(c, mix(clearSky(vec3(normalize(d.xy), 0.0)), white, 0.35 + 0.65 * far), cover);
  }
  return c;
}`;

/** 여러 재질이 함께 쓰는 셰이더 조각 */
const SHARED = /* glsl */ `
uniform sampler2D skyMap;
uniform sampler2D sceneryMap;
uniform vec3 sunWay;
varying vec3 vSpot;
${NOISE}
const vec3 HAZE = vec3(0.60, 0.73, 0.86);
/** 필름처럼 밝은 곳은 부드럽게 눌러 주고 어두운 곳은 조금 더 깊게 한다. */
vec3 tone(vec3 c) {
  c *= 0.86;
  c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
  return clamp(c, 0.0, 1.0);
}
/** 멀수록 하늘빛이 섞인다. */
vec3 air(vec3 c, vec3 spot) {
  vec3 way = spot - cameraPosition;
  float d = length(way);
  float f = 1.0 - exp(-pow(d * 0.00046, 1.18));
  float s = max(dot(way / d, sunWay), 0.0);
  return mix(c, HAZE + vec3(0.42, 0.30, 0.14) * pow(s, 7.0), f);
}
/** 유리에 비치는 하늘과 건너편 건물 */
vec3 mirrored(vec3 way, float blur) {
  vec2 at = vec2(atan(way.y, way.x) * 0.15915494 + 0.5, asin(clamp(way.z, -1.0, 1.0)) * 0.31830989 + 0.5);
  return textureLod(sceneryMap, at, blur).rgb;
}`;

export interface Light {
  uniforms: Record<string, IUniform>;
  sky: Texture;
  /** 하늘과 땅과 둘레 건물을 온 방향으로 펼친 그림 */
  scenery: Texture;
}

/** 하늘은 켤 때 한 번만 그려 두고 달리는 동안에는 붙이기만 한다. */
export function bakeLight(renderer: WebGLRenderer): Light {
  const quad = new Mesh(new PlaneGeometry(2, 2));
  const scene = new Scene();
  scene.add(quad);
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const bake = (w: number, h: number, mips: boolean, main: string): Texture => {
    const target = new WebGLRenderTarget(w, h, { type: HalfFloatType, depthBuffer: false, generateMipmaps: mips });
    const { texture } = target;
    texture.wrapS = RepeatWrapping;
    texture.wrapT = ClampToEdgeWrapping;
    texture.magFilter = LinearFilter;
    texture.minFilter = mips ? LinearMipmapLinearFilter : LinearFilter;
    quad.material = new ShaderMaterial({
      blending: NoBlending,
      depthTest: false,
      depthWrite: false,
      uniforms: { sunWay: { value: sunDirection() } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `varying vec2 vUv;\n${HEAVEN}\n${main}`,
    });
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    (quad.material as ShaderMaterial).dispose();
    return texture;
  };
  const sky = bake(
    4096,
    1024,
    false,
    `void main() {
      float az = (vUv.x - 0.5) * 6.2831853;
      float el = mix(${LOWEST}, 1.5707963, vUv.y);
      gl_FragColor = vec4(heaven(vec3(cos(az) * cos(el), sin(az) * cos(el), sin(el)), 6), 1.0);
    }`,
  );
  const scenery = bake(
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
      float lit = 0.5 + 0.5 * dot(normalize(d.xy), -normalize(sunWay.xy));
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
  return { sky, scenery, uniforms: { skyMap: { value: sky }, sceneryMap: { value: scenery }, sunWay: { value: sunDirection() } } };
}

/** 준비된 재질에 먼 공기와 색 다듬기를 더한다. */
export function finish(shader: WebGLProgramParametersWithUniforms, { uniforms }: Light): void {
  Object.assign(shader.uniforms, uniforms);
  shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSpot;').replace(
    '#include <project_vertex>',
    `#include <project_vertex>
    vec4 spotAt = vec4(transformed, 1.0);
    #ifdef USE_INSTANCING
      spotAt = instanceMatrix * spotAt;
    #endif
    vSpot = (modelMatrix * spotAt).xyz;`,
  );
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${SHARED}`)
    .replace('#include <tonemapping_fragment>', 'gl_FragColor.rgb = tone(air(gl_FragColor.rgb, vSpot));')
    .replace('#include <fog_fragment>', '');
}

export const GROUND_LIGHT = `vec3(${onGround.toArray().map((v) => v.toFixed(4)).join(', ')})`;

export function fineSky({ uniforms }: Light): Mesh {
  const sky = new Mesh(
    new SphereGeometry(100, 48, 24),
    new ShaderMaterial({
      side: BackSide,
      depthTest: false,
      depthWrite: false,
      uniforms,
      vertexShader: `
        varying vec3 vWay;
        varying vec3 vSpot;
        void main() {
          vWay = position;
          vSpot = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        varying vec3 vWay;
        ${SHARED}
        void main() {
          vec3 way = normalize(vWay);
          float el = asin(clamp(way.z, -1.0, 1.0));
          vec2 at = vec2(atan(way.y, way.x) * 0.15915494 + 0.5, (el - ${LOWEST}) / (1.5707963 - ${LOWEST}));
          vec3 c = textureLod(skyMap, at, 0.0).rgb;
          float s = max(dot(way, sunWay), 0.0);
          c += vec3(1.0, 0.93, 0.8) * (smoothstep(0.99985, 0.99996, s) * 30.0 + pow(s, 900.0) * 3.0);
          gl_FragColor = vec4(tone(c), 1.0);
          #include <colorspace_fragment>
        }`,
    }),
  );
  sky.renderOrder = -100;
  sky.frustumCulled = false;
  return sky;
}

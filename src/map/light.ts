/**
 * 동네의 빛: 햇빛과 하늘빛, 그림자, 유리에 비치는 풍경, 먼 곳의 뿌연 공기, 색 다듬기.
 * 바깥에 있는 모든 것이 여기의 빛을 함께 쓴다.
 */
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, Mesh, RedFormat, RepeatWrapping, ShaderMaterial, Vector3, type IUniform, type Object3D, type ShaderMaterialParameters } from 'three';
import { PAINT } from './mesh';
import { random } from './random';
import type { Pt } from './types';

/** 햇빛이 오는 방향(위쪽 1m마다 옆으로 가는 거리). 남서쪽 하늘의 해 */
export const SUN: Pt = [0.42, 0.62];
/** 해가 있는 쪽을 가리키는 방향 */
export const sunDirection = (): Vector3 => new Vector3(-SUN[0], -SUN[1], 1).normalize();

/** 셰이더에 적어 넣는 상수 */
export const glsl = (v: readonly number[]): string => `vec3(${v.map((n) => n.toFixed(5)).join(', ')})`;

/** 차 둘레에서 그림자를 만드는 넓이(가운데에서 끝까지, m) */
export const REACH = 105;

type Rgb = readonly [number, number, number];
/** 햇빛을 똑바로 받는 면, 하늘을 보는 면, 땅을 보는 면이 받는 빛 */
export const BRIGHT: Record<'sun' | 'sky' | 'bounce', Rgb> = {
  sun: [1.36, 1.22, 1.0],
  sky: [0.3, 0.375, 0.48],
  bounce: [0.29, 0.262, 0.22],
};

/** 그늘진 땅이 햇빛 받는 땅보다 얼마나 어두운지(빛의 세기) */
const up = sunDirection().z;
export const SHADED = BRIGHT.sky.map((v, i) => v / (v + BRIGHT.sun[i] * up)) as unknown as Rgb;

/**
 * 그림자 지도를 보는 셰이더 조각.
 * 윈도우의 브라우저는 셰이더를 Direct3D의 말로 바꿔 쓰는데, 꼭짓점 셰이더에서 그림자 지도를 textureLod로 읽으면 바꾸지 못하고 3D 그림 전체를 꺼 버린다.
 * 그래서 그림자 지도는 언제나 여기의 closer로만 읽는다. 기운 정도를 0으로 주는 textureGrad는 어디서나 되고, 가장 고운 그림을 읽는다.
 */
export const COMPARE = /* glsl */ `
/** 그림자 지도의 q.xy에 적힌 것이 q.z보다 해에 가깝지 않은 정도 */
float closer(sampler2DShadow map, vec3 q) {
  return textureGrad(map, q, vec2(0.0), vec2(0.0));
}`;
export const SHADOWS = /* glsl */ `
${COMPARE}
uniform sampler2DShadow shadowMap;
uniform mat4 shadowFrom;
/** 그림자 지도의 가운데(x, y)와 한 칸의 크기 */
uniform vec3 shadowSpot;
const float REACH = ${REACH.toFixed(1)};
/** 그림자 지도에서 q보다 해에 가까운 것이 없는 정도. 둘레 네 곳을 살펴 가장자리를 부드럽게 한다. */
float uncovered(sampler2DShadow map, vec3 q, float grain) {
  vec2 t = vec2(0.94, 0.34) * grain;
  q.z -= 0.0002;
  return 0.25 * (closer(map, vec3(q.xy - t, q.z)) + closer(map, vec3(q.xy + t, q.z))
    + closer(map, vec3(q.x + t.y, q.y - t.x, q.z)) + closer(map, vec3(q.x - t.y, q.y + t.x, q.z)));
}
/** 햇빛이 드는 정도. 그늘이면 0 */
float sunlit(vec3 spot, vec3 n) {
  float d = distance(spot.xy, shadowSpot.xy);
  if (d >= REACH) return 1.0;
  vec3 q = (shadowFrom * vec4(spot + n * 0.07, 1.0)).xyz;
  return mix(uncovered(shadowMap, q, shadowSpot.z), 1.0, smoothstep(REACH * 0.84, REACH * 0.98, d));
}`;

/** 셈을 덜어 낸 그림(PLAIN)에서 이만큼 떨어진 것은 안개에 다 묻힌다(m). 그보다 먼 것은 그리지 않아도 된다. */
export const FOG = 620;

/** 해와 하늘의 밝기 */
const LIGHTS = /* glsl */ `
const vec3 SUN_WAY = ${glsl(sunDirection().toArray())};
const vec3 SUN = ${glsl(BRIGHT.sun)};
vec3 skylight(vec3 n) {
  return mix(${glsl(BRIGHT.bounce)}, ${glsl(BRIGHT.sky)}, n.z * 0.5 + 0.5);
}`;

/**
 * 햇빛을 받는 것들이 함께 쓰는 셰이더 조각.
 * 느린 컴퓨터에서는 PLAIN을 켜서 그림자와 얼룩, 비친 풍경을 셈하지 않고, 먼 곳은 안개로 가린다.
 */
export const DAYLIGHT = /* glsl */ `
${LIGHTS}
const vec3 HAZE = vec3(0.60, 0.73, 0.86);
#ifdef PLAIN
float sunlit(vec3 spot, vec3 n) {
  return 1.0;
}
float noise2(vec2 p) {
  return 0.5;
}
#else
${SHADOWS}
uniform sampler2D noiseMap;
uniform sampler2D sceneryMap;

/** 부드러운 얼룩. 1마다 한 번씩 바뀐다. */
float noise2(vec2 p) {
  return texture2D(noiseMap, p * 0.015625).r;
}
/** 유리에 비치는 하늘과 건너편 건물 */
vec3 mirrored(vec3 way, float blur) {
  vec2 at = vec2(atan(way.y, way.x) * 0.15915494 + 0.5, asin(clamp(way.z, -1.0, 1.0)) * 0.31830989 + 0.5);
  return textureLod(sceneryMap, at, blur).rgb;
}
#endif
/**
 * 필름처럼 밝은 곳은 부드럽게 눌러 주고 어두운 곳은 조금 더 깊게 해서 화면에 넣을 값(sRGB)으로 바꾼다.
 * 필름 곡선과 sRGB 변환을 따로 하면 느린 거듭제곱이 세 번 들어서, 둘을 합친 곡선을 1/255 안에서 어림했다.
 */
vec3 shown(vec3 c) {
  c = abs(c);
  vec3 s = sqrt(c);
  return (5.0328 * c - 0.0910 * s) / (5.0836 * c - 0.5334 * s + 1.0);
}
/** 멀수록 하늘빛이 섞인다. */
vec3 air(vec3 c, vec3 spot) {
  vec3 way = spot - cameraPosition;
#ifdef PLAIN
  return mix(c, HAZE, min(1.0, dot(way, way) * ${(1 / FOG ** 2).toExponential(4)}));
#else
  float d = length(way);
  float s = max(dot(way, SUN_WAY) / d, 0.0);
  s *= s * s;
  // exp(-pow(km * 0.46, 1.18))을 어림한 식
  float km = d * 0.001;
  float clear = (1.0 - 0.0996 * km) / (1.0 + km * (0.2004 + km * (0.1183 + km * 0.0154)));
  return mix(HAZE + vec3(0.42, 0.30, 0.14) * s * s, c, clear);
#endif
}`;

/** 장면에 있는 모든 겉면을 셈이 적은 것(plain)이나 고운 것으로 바꾼다. 처음 바꿀 때는 셰이더를 새로 만드느라 잠깐 멈칫한다. */
export function simplify(scene: Object3D, plain: boolean): void {
  scene.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    const skin = object.material as ShaderMaterial;
    if (!skin.isShaderMaterial || 'PLAIN' in skin.defines === plain) return;
    if (plain) skin.defines.PLAIN = '';
    else delete skin.defines.PLAIN;
    skin.needsUpdate = true;
  });
}

/** 빛에 딸린 그림과 값. 모든 재질이 같은 것을 가리킨다. */
export type Light = Record<'noiseMap' | 'sceneryMap' | 'shadowMap' | 'shadowFrom', IUniform> & { shadowSpot: IUniform<Vector3> };

interface Daylit extends ShaderMaterialParameters {
  /** 점마다: 선언과 계산. spot(자리), facing(면이 보는 쪽), paint(색)를 고칠 수 있다. */
  vertexHead?: string;
  vertexBody?: string;
  /** 화면 점마다: 선언과 계산. c(빛깔)를 정해야 하고 alpha(진하기)를 고칠 수 있다. */
  head?: string;
  body: string;
  /** 먼 곳의 공기를 섞을지 */
  hazy?: boolean;
}

/** 햇빛을 받는 재질 */
export function daylit(light: Light, { vertexHead = '', vertexBody = '', head = '', body, hazy = true, uniforms, ...rest }: Daylit): ShaderMaterial {
  return new ShaderMaterial({
    vertexColors: true,
    ...rest,
    uniforms: { ...light, ...uniforms },
    vertexShader: `
      varying vec3 vSpot;
      varying vec3 vFacing;
      varying vec3 vPaint;
      ${vertexHead}
      void main() {
        vec3 spot = position;
        vec3 facing = normal;
        #ifdef USE_COLOR
          vec3 paint = ${PAINT};
        #else
          vec3 paint = vec3(1.0);
        #endif
        ${vertexBody}
        vSpot = spot;
        vFacing = facing;
        vPaint = paint;
        gl_Position = projectionMatrix * (viewMatrix * vec4(spot, 1.0));
      }`,
    fragmentShader: `
      varying vec3 vSpot;
      varying vec3 vFacing;
      varying vec3 vPaint;
      ${DAYLIGHT}
      ${head}
      void main() {
        vec3 c;
        float alpha = 1.0;
        ${body}
        gl_FragColor = vec4(shown(${hazy ? 'air(c, vSpot)' : 'c'}), alpha);
      }`,
  });
}

/** 이음매 없이 되풀이되는 부드러운 얼룩 그림. 얼룩 하나가 점 네 개 크기이다. */
export function noiseTexture(): DataTexture {
  const [size, cells] = [256, 64];
  const next = random(4041);
  const grid = Float32Array.from({ length: cells * cells }, next);
  const data = new Uint8Array(size * size);
  const smooth = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [fx, fy] = [(x + 0.5) / 4, (y + 0.5) / 4];
      const [i, j] = [Math.floor(fx), Math.floor(fy)];
      const [u, v] = [smooth(fx - i), smooth(fy - j)];
      const at = (a: number, b: number) => grid[((j + b) % cells) * cells + ((i + a) % cells)];
      data[y * size + x] = 255 * ((at(0, 0) * (1 - u) + at(1, 0) * u) * (1 - v) + (at(0, 1) * (1 - u) + at(1, 1) * u) * v);
    }
  }
  const texture = new DataTexture(data, size, size, RedFormat);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

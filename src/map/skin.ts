/** 벽, 땅, 글자의 겉면 */
import { BackSide, Color, CustomBlending, DoubleSide, OneMinusSrcAlphaFactor, ShaderMaterial, SrcAlphaFactor, SrcColorFactor, ZeroFactor, type IUniform, type Material, type ShaderMaterialParameters, type Texture } from 'three';
import { layerIndex } from './layers';
import { BRIGHT, daylit, glsl, REACH, sunDirection, type Light } from './light';
import { LAYER, PAINT } from './mesh';
import type { Textures } from './textures';

/** 땅 위에 덧그리는 것. 땅에서 이미 가려진 곳을 표시해 두었으므로 깊이를 견주지 않는다. 투명한 것으로 치면 맨 나중에 그려져 그늘이 지지 않는다. */
export const OVERLAY = { transparent: false, depthTest: false, depthWrite: false, blending: CustomBlending, blendSrc: SrcAlphaFactor, blendDst: OneMinusSrcAlphaFactor } as const;

/** 이미 칠한 색에 곱해서 어둡게 한다. */
export const MULTIPLY = { depthTest: false, depthWrite: false, blending: CustomBlending, blendSrc: ZeroFactor, blendDst: SrcColorFactor } as const;

/** 무늬 자리와 무늬 번호. 번호는 세 점이 모두 같으므로 사이를 메우지 않고 그대로 넘긴다. */
const TILED = {
  vertexHead: 'varying vec2 vTile;\nflat varying float vLayer;',
  vertexBody: `vTile = uv;\nvLayer = ${LAYER};`,
};
const TILE_HEAD = 'varying vec2 vTile;\nflat varying float vLayer;';

/** 벽과 지붕, 다리, 산. 튀어나온 곳에 햇빛이 다르게 들고 유리에는 하늘과 건너편이 비친다. */
export const wallSkin = (light: Light, { wall, relief }: Textures): Material =>
  daylit(light, {
    ...TILED,
    uniforms: { layers: { value: wall }, reliefs: { value: relief } },
    head: `uniform mediump sampler2DArray layers;\nuniform mediump sampler2DArray reliefs;\n${TILE_HEAD}`,
    body: `
      vec3 n = normalize(vFacing);
      #ifdef PLAIN
      c = vPaint * texture(layers, vec3(vTile, vLayer)).rgb * (SUN * max(dot(n, SUN_WAY), 0.0) + skylight(n));
      #else
      vec4 relief = texture(reliefs, vec3(vTile, vLayer));
      // 같은 무늬가 되풀이되어 보이지 않게 넓은 얼룩을 더한다.
      vec3 paint = vPaint * texture(layers, vec3(vTile, vLayer)).rgb * (0.93 + 0.12 * noise2(vec2(vSpot.x + vSpot.y, vSpot.z) * 0.11));
      vec3 across = abs(n.z) > 0.7 ? vec3(1.0, 0.0, 0.0) : normalize(vec3(-n.y, n.x, 0.0));
      vec3 upward = cross(n, across);
      vec2 tilt = (relief.xy * 2.0 - 1.004) * (1.0 - smoothstep(30.0, 140.0, distance(vSpot, cameraPosition)));
      vec3 bumped = normalize(n + (across * tilt.x + upward * tilt.y) * 0.9);
      // 해를 등진 벽은 그림자를 볼 필요가 없다.
      float lit = dot(n, SUN_WAY) > 0.0 ? sunlit(vSpot, n) : 0.0;
      // 땅과 만나는 곳은 하늘빛이 덜 들어 어둡다.
      float foot = exp(-max(vSpot.z, 0.0) * 0.75) * (1.0 - abs(n.z));
      c = paint * (SUN * max(dot(bumped, SUN_WAY), 0.0) * lit * (1.0 - 0.12 * foot) + skylight(bumped) * (1.0 - 0.42 * foot));
      if (relief.b > 0.02) {
        vec3 view = normalize(vSpot - cameraPosition);
        float id = fract(relief.a * 7.13 + dot(floor(vTile + 0.001), vec2(0.371, 0.617)) + vLayer * 0.23);
        vec3 pane = normalize(n + across * (id - 0.5) * 0.05 + upward * (fract(id * 7.31) - 0.5) * 0.035);
        vec3 way = reflect(view, pane);
        float grazing = 1.0 - clamp(-dot(view, pane), 0.0, 1.0);
        float strength = mix(vLayer == ${layerIndex('glass')}.0 ? 0.52 : 0.24, 0.95, grazing * grazing * grazing * grazing * grazing) * relief.b;
        c = mix(c, mirrored(way, 0.6), strength);
        c += vec3(1.0, 0.9, 0.72) * pow(max(dot(way, SUN_WAY), 0.0), 700.0) * 14.0 * relief.b;
      }
      #endif`,
  });

const up = sunDirection().z;

/** 평평한 땅 */
export function groundSkin(light: Light, { ground }: Textures, rest: ShaderMaterialParameters): Material {
  const [asphalt, grass, paving, plain] = (['asphalt', 'grass', 'paving', 'plain'] as const).map((name) => `${layerIndex(name)}.0`);
  return daylit(light, {
    ...rest,
    ...TILED,
    uniforms: { layers: { value: ground } },
    head: `uniform mediump sampler2DArray layers;\n${TILE_HEAD}`,
    body: `
      vec3 paint = vPaint * texture(layers, vec3(vTile, vLayer)).rgb;
      float wide = noise2(vSpot.xy * 0.043) * 0.6 + noise2(vSpot.xy * 0.21) * 0.4;
      if (vLayer == ${grass}) paint *= mix(vec3(0.66, 0.74, 0.52), vec3(1.06, 1.0, 0.86), wide);
      else if (vLayer == ${asphalt}) paint *= 0.62 + 0.24 * wide;
      else if (vLayer == ${paving}) paint *= 0.78 + 0.24 * wide;
      // 닳은 차선
      else if (vLayer == ${plain}) paint *= 0.70 + 0.24 * smoothstep(0.18, 0.5, noise2(vSpot.xy * 7.0) * 0.6 + noise2(vSpot.xy * 23.0) * 0.4);
      float lit = sunlit(vSpot, vec3(0.0, 0.0, 1.0));
      c = paint * (${glsl(BRIGHT.sun.map((v) => v * up))} * lit + ${glsl(BRIGHT.sky)});
      #ifndef PLAIN
      if (vLayer == ${asphalt} || vLayer == ${plain}) {
        // 낮게 비껴 보는 아스팔트에는 하늘빛이 옅게 비친다.
        vec3 view = normalize(vSpot - cameraPosition);
        float grazing = 1.0 - abs(view.z);
        grazing *= grazing * grazing;
        float glare = max(dot(vec3(view.xy, -view.z), SUN_WAY), 0.0);
        glare *= glare * glare;
        glare *= glare;
        c = mix(c, vec3(0.50, 0.60, 0.72) + vec3(1.0, 0.86, 0.66) * glare * glare * lit * 1.2, grazing * grazing * 0.26);
      }
      #endif`,
  });
}

/** 무늬 없이 칠한 것: 가로등 */
export const plainSkin = (light: Light, vertex: { vertexHead: string; vertexBody: string }): Material =>
  daylit(light, {
    ...vertex,
    body: `
      vec3 n = normalize(vFacing);
      c = vPaint * (SUN * max(dot(n, SUN_WAY), 0.0) * sunlit(vSpot, n) + skylight(n));`,
  });

/** 벽이나 판에 쓴 글자. 크게 볼 때는 가장자리를 또렷하게, 작게 볼 때는 부드럽게 한다. */
export const letterSkin = (light: Light, map: Texture, { width, height }: { width: number; height: number }, rest: ShaderMaterialParameters = {}): Material =>
  daylit(light, {
    transparent: true,
    depthWrite: false,
    ...rest,
    uniforms: { map: { value: map } },
    vertexHead: 'varying vec2 vUv;',
    vertexBody: 'vUv = uv;',
    head: 'uniform sampler2D map;\nvarying vec2 vUv;',
    body: `
      float ink = texture2D(map, vUv).a;
      vec2 grain = fwidth(vUv * vec2(${width}.0, ${height}.0));
      float sharp = clamp((ink - 0.5) / max(fwidth(ink), 0.004) + 0.5, 0.0, 1.0);
      alpha = mix(sharp, ink, clamp(max(grain.x, grain.y) * 1.4 - 0.4, 0.0, 1.0));
      if (alpha < 0.02) discard;
      vec3 n = normalize(vFacing);
      c = vPaint * (SUN * max(dot(n, SUN_WAY), 0.0) * sunlit(vSpot, n) + skylight(n));`,
  });

/** 그림자 지도가 닿지 않는 먼 땅의 그늘. 땅 색에 곱해 어둡게 한다. */
export const farShadeSkin = (
  { shadowSpot }: Light,
  tint: IUniform,
  rest: ShaderMaterialParameters,
  { vertexHead = '', vertexBody = '' }: { vertexHead?: string; vertexBody?: string } = {},
): Material =>
  new ShaderMaterial({
    side: DoubleSide,
    ...MULTIPLY,
    ...rest,
    uniforms: { tint, shadowSpot },
    vertexShader: `
      varying vec3 vSpot;
      ${vertexHead}
      void main() {
        vec3 spot = position;
        ${vertexBody}
        vSpot = spot;
        gl_Position = projectionMatrix * (viewMatrix * vec4(spot, 1.0));
      }`,
    fragmentShader: `
      uniform vec3 tint;
      uniform vec3 shadowSpot;
      varying vec3 vSpot;
      void main() {
        float far = smoothstep(260.0, 1900.0, distance(vSpot, cameraPosition));
        float near = 1.0 - smoothstep(${(REACH * 0.84).toFixed(1)}, ${(REACH * 0.98).toFixed(1)}, distance(vSpot.xy, shadowSpot.xy));
        gl_FragColor = vec4(mix(tint, vec3(1.0), max(far, near)), 1.0);
      }`,
  });

/** 땅에 묻은 때. 점 색을 그대로 땅 색에 곱한다. */
export const stainSkin = (rest: ShaderMaterialParameters): Material =>
  new ShaderMaterial({
    ...MULTIPLY,
    ...rest,
    vertexColors: true,
    vertexShader: `varying vec3 vPaint;\nvoid main() {\n  vPaint = ${PAINT};\n  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);\n}`,
    fragmentShader: 'varying vec3 vPaint;\nvoid main() {\n  gl_FragColor = vec4(vPaint, 1.0);\n}',
  });

/** 땅에 칠한, 그늘에서도 밝은 표시. 진하기는 무늬 자리의 가로값이다. */
export const glowSkin = (hex: string, rest: ShaderMaterialParameters): Material => {
  const { r, g, b } = new Color(hex).convertLinearToSRGB();
  return new ShaderMaterial({
    ...OVERLAY,
    ...rest,
    vertexShader: 'varying float vInk;\nvoid main() {\n  vInk = uv.x;\n  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);\n}',
    fragmentShader: `varying float vInk;\nvoid main() {\n  gl_FragColor = vec4(${glsl([r, g, b])}, vInk);\n}`,
  });
};

/** 색은 칠하지 않고 깊이와 표시(스텐실)만 남기는 겉면 */
export const maskSkin = (rest: ShaderMaterialParameters): Material =>
  new ShaderMaterial({
    colorWrite: false,
    ...rest,
    vertexShader: 'void main() {\n  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);\n}',
    fragmentShader: 'void main() {\n  gl_FragColor = vec4(0.0);\n}',
  });

/** 그림자 지도에 깊이만 남기는 겉면. 뒷면을 그려야 햇빛 받는 면에 얼룩이 생기지 않는다. */
export const casterSkin = (): Material => maskSkin({ side: BackSide });

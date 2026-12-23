/**
 * 움직이는 것이 땅에 드리우는 그늘.
 *
 * 동네의 그림자 지도는 차가 멀리 갔을 때만 새로 만들므로 움직이는 것은 담지 못한다. 땅은 거의 평평하니
 * 모양을 햇빛이 가는 쪽으로 땅에 눕혀서 그린다. 건물 그늘 안에서는 더 어두워지지 않는다.
 */
import { EqualStencilFunc, IncrementStencilOp, ShaderMaterial, type IUniform, type Material } from 'three';
import { DAYLIGHT, type Light } from '../map/light';
import { MULTIPLY } from '../map/skin';

/** 겹친 그늘은 한 번만 칠한다. mark는 그늘을 칠한 점에 남기는 표시 */
const once = (mark: number) => ({ stencilWrite: true, stencilRef: 0, stencilWriteMask: mark, stencilFuncMask: mark, stencilFunc: EqualStencilFunc, stencilZPass: IncrementStencilOp });

/** 땅에 눕히는 셰이더 조각. up은 땅이 보는 쪽 */
const LAID = /* glsl */ `
vec3 laid(vec3 spot, vec3 foot, vec3 up) {
  float high = max(dot(spot - foot, up), 0.0);
  return spot - SUN_WAY * (high / dot(SUN_WAY, up)) + up * 0.02;
}`;

interface Vertex {
  /** 선언과, spot(그늘을 드리우는 점)과 foot(땅의 한 점), up(땅이 보는 쪽)을 셈하는 말 */
  head: string;
  body: string;
  uniforms?: Record<string, IUniform>;
}

/** 해를 가려 생긴 그늘. 땅 색에 곱해 어둡게 한다. */
export const sunShadeSkin = (light: Light, tint: IUniform, mark: number, { head, body, uniforms }: Vertex): Material =>
  new ShaderMaterial({
    ...MULTIPLY,
    vertexColors: true,
    depthTest: true,
    ...once(mark),
    uniforms: { ...light, ...uniforms, tint },
    vertexShader: `
      varying vec3 vSpot;
      ${DAYLIGHT}
      ${LAID}
      ${head}
      void main() {
        vec3 spot = position;
        vec3 foot = vec3(0.0);
        vec3 up = vec3(0.0, 0.0, 1.0);
        ${body}
        vSpot = laid(spot, foot, up);
        gl_Position = projectionMatrix * (viewMatrix * vec4(vSpot, 1.0));
      }`,
    fragmentShader: `
      uniform vec3 tint;
      varying vec3 vSpot;
      ${DAYLIGHT}
      void main() {
        gl_FragColor = vec4(mix(vec3(1.0), tint, sunlit(vSpot, vec3(0.0, 0.0, 1.0))), 1.0);
      }`,
  });

/** 몸으로 하늘을 가려 바로 아래가 어두워지는 것. deep은 한가운데의 밝기. body는 spot과 vAt(가운데에서 잰 자리), size를 정한다. */
export const underShadeSkin = ({ head, body, uniforms = {} }: Vertex, deep: number): Material =>
  new ShaderMaterial({
    ...MULTIPLY,
    depthTest: true,
    uniforms,
    vertexShader: `
      varying vec2 vAt;
      flat varying vec3 vHalf;
      ${head}
      void main() {
        vec3 spot = position;
        /** 반쪽 크기와 가장자리가 흐려지는 폭 */
        vec3 size = vec3(1.0);
        ${body}
        vHalf = size;
        gl_Position = projectionMatrix * (viewMatrix * vec4(spot, 1.0));
      }`,
    fragmentShader: `
      varying vec2 vAt;
      flat varying vec3 vHalf;
      void main() {
        float r = min(vHalf.x, vHalf.y) * 0.5;
        vec2 q = abs(vAt) - vHalf.xy + r;
        float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
        gl_FragColor = vec4(vec3(mix(${deep.toFixed(3)}, 1.0, smoothstep(-vHalf.z, vHalf.z, d))), 1.0);
      }`,
  });

/** 다른 차의 겉면: 차마다 다른 색, 유리와 광택에 비치는 풍경, 켜고 끄는 등, 도는 바퀴, 번호판 */
import { type IUniform, type Material, type Texture, type Vector4 } from 'three';
import { daylit, glsl, type Light } from '../map/light';
import { LAYER } from '../map/mesh';
import { COAT, EXTRA } from './car-shape';
import { PLATE_GRID, SIGN_CELL } from './plates';

/** 등의 상태. 켜진 것의 값을 더하고, 번호판의 번호에 SIGNS를 곱해 함께 적는다. */
export const LAMPS = { brake: 1, left: 2, right: 4, reverse: 8, extra: 16 } as const;
export const SIGNS = 32;

/** 차마다의 자리와 자세. place는 뒷바퀴 축 바닥의 자리와 방향, pose는 (길의 기울기, 앞으로 쏠린 각도, 앞바퀴를 꺾은 각도, 바퀴가 돈 각도) */
export const POSED = /* glsl */ `
attribute vec4 place;
attribute vec4 pose;
/** 앞뒤 바퀴 사이, 바퀴 반지름, 바퀴 덮개의 반지름, 반쪽 폭 */
uniform vec4 form;
vec2 turned(vec2 v, float a) {
  float c = cos(a);
  float s = sin(a);
  return vec2(c * v.x - s * v.y, s * v.x + c * v.y);
}
/** 바퀴는 굴리고 꺾고, 차체는 앞뒤로 쏠리게 한다. v가 방향이면 at은 0 */
vec3 rolled(vec3 v, float at, vec3 axle, float pivot) {
  v.xz = turned(v.xz - axle.xz * at, -pose.w) + axle.xz * at;
  if (axle.x > 0.0) v.xy = turned(v.xy - vec2(axle.x, pivot) * at, pose.z) + vec2(axle.x, pivot) * at;
  return v;
}
vec3 leaned(vec3 v, float at) {
  vec2 middle = vec2(form.x * 0.5, form.y) * at;
  v.xz = turned(v.xz - middle, -pose.y) + middle;
  return v;
}
/** 길의 기울기와 차의 방향대로 돌린다. */
vec3 headed(vec3 v) {
  v.xz = turned(v.xz, pose.x);
  v.xy = turned(v.xy, place.w);
  return v;
}`;

const coat = (name: keyof typeof COAT): string => `${COAT[name]}.0`;

export const carSkin = (light: Light, form: IUniform<Vector4>, doors: IUniform<Vector4>, plates: IUniform<Texture>): Material =>
  daylit(light, {
    uniforms: { form, doors, plateMap: plates },
    vertexHead: `
      ${POSED}
      attribute vec4 coat;
      varying vec3 vAt;
      varying vec2 vUv;
      flat varying float vCoat;
      flat varying float vState;`,
    vertexBody: `
      vAt = position;
      vUv = uv;
      vCoat = ${LAYER};
      vState = coat.w;
      if (vCoat == ${coat('tyre')} || vCoat == ${coat('rim')}) {
        vec3 axle = vec3(position.x > form.x * 0.5 ? form.x : 0.0, 0.0, form.y);
        spot = rolled(position, 1.0, axle, uv.x);
        facing = rolled(normal, 0.0, axle, uv.x);
      } else {
        spot = leaned(position, 1.0);
        facing = leaned(normal, 0.0);
      }
      spot = headed(spot) + place.xyz;
      facing = headed(facing);
      if (vCoat == ${coat('paint')}) paint *= coat.rgb;
      // 딸린 것이 없는 차에서는 한 점으로 모아 없앤다.
      if (uv.y > ${EXTRA}.0 - 0.5 && mod(floor(coat.w / ${LAMPS.extra}.0), 2.0) < 0.5) spot = place.xyz;`,
    head: `
      uniform vec4 form;
      uniform vec4 doors;
      uniform sampler2D plateMap;
      varying vec3 vAt;
      varying vec2 vUv;
      flat varying float vCoat;
      flat varying float vState;
      bool on(float lamp) {
        return mod(floor(vState / lamp), 2.0) > 0.5;
      }
      /** 가는 줄. d는 줄까지의 거리, w는 반쪽 폭 */
      float thread(float d, float w) {
        float blur = max(fwidth(d), 0.0001);
        return (1.0 - smoothstep(w, w + blur * 1.5, abs(d))) * min(1.0, w * 2.5 / blur);
      }
      const vec2 GRID = vec2(${PLATE_GRID.map((v) => `${v}.0`).join(', ')});
      /** 번호판 그림의 한 칸 */
      vec3 written(float cell) {
        vec2 at = vec2(vUv.x, vUv.y > ${EXTRA}.0 - 0.5 ? vUv.y - ${EXTRA}.0 : vUv.y);
        return textureGrad(plateMap, (vec2(mod(cell, GRID.x), floor(cell / GRID.x)) + at) / GRID, dFdx(vUv) / GRID, dFdy(vUv) / GRID).rgb;
      }
      float within(float v, float a, float b, float blur) {
        return smoothstep(a - blur, a + blur, v) * (1.0 - smoothstep(b - blur, b + blur, v));
      }`,
    body: `
      vec3 n = normalize(vFacing);
      vec3 view = normalize(vSpot - cameraPosition);
      vec3 p = abs(vAt);
      float axle = vAt.x > form.x * 0.5 ? form.x : 0.0;
      vec2 hub = vec2(vAt.x - axle, vAt.z - form.y);
      vec3 paint = vPaint;
      vec3 glow = vec3(0.0);
      // 비치는 정도: 마주 볼 때, 비스듬히 볼 때, 흐린 정도, 햇빛이 반짝이는 세기
      vec4 gloss = vec4(0.05, 0.75, 1.4, 3.0);
      if (vCoat == ${coat('paint')} || vCoat == ${coat('plastic')}) {
        float arch = length(hub);
        bool flank = p.y > form.w - 0.3;
        if (flank && arch < form.z) discard;
        if (vCoat == ${coat('plastic')}) gloss = vec4(0.015, 0.2, 6.0, 0.05);
        else {
          if (doors.w > 1.0 && flank && arch < form.z + 0.055) {
            paint = ${glsl([0.018, 0.02, 0.022])};
            gloss = vec4(0.015, 0.2, 6.0, 0.05);
          }
          #ifndef PLAIN
          if (flank && doors.w > 0.0 && abs(n.y) > 0.5) {
            // 문과 문 사이의 틈
            float gap = max(max(thread(vAt.x - doors.x, 0.004), thread(vAt.x - doors.y, 0.004)), thread(vAt.x - doors.z, 0.004));
            paint *= 1.0 - 0.85 * gap * step(0.3, vAt.z) * step(form.z, arch);
          }
          #endif
        }
      } else if (vCoat == ${coat('glass')}) {
        gloss = vec4(0.07, 0.9, 0.8, 6.0);
      } else if (vCoat == ${coat('chrome')}) {
        gloss = vec4(0.5, 0.4, 2.0, 1.5);
        paint *= 0.4;
      } else if (vCoat == ${coat('tyre')}) {
        gloss = vec4(0.0, 0.08, 7.0, 0.0);
      } else if (vCoat == ${coat('rim')}) {
        vec2 q = hub / (form.y * 0.69);
        float r = length(q);
        float a = abs(fract(atan(q.y, q.x) * 0.795775) - 0.5) * 2.0;
        float blur = fwidth(r) * 1.2;
        float spoke = smoothstep(0.42 - blur * 2.0, 0.42 + blur * 2.0, a - 0.16 * r) * (1.0 - 0.75 * within(a, 0.9, 1.1, blur * 2.0) * within(r, 0.36, 0.86, blur));
        float metal = max(max(spoke, 1.0 - smoothstep(0.25, 0.25 + blur, r)), smoothstep(0.9 - blur, 0.9 + blur, r));
        paint = mix(vec3(0.02), paint * (0.75 + 0.25 * r), metal);
        gloss = vec4(0.18, 0.4, 3.0, 0.8) * metal;
      } else if (vCoat == ${coat('grille')}) {
        // 밝은 색으로 적은 것은 둘레에 은빛 테가 있다. uv는 가운데에서 바깥으로, 아래에서 위로
        bool framed = paint.r > 0.2 && (vUv.x > 0.965 || vUv.y < 0.05 || vUv.y > 0.95);
        paint = framed ? paint * 0.4 : vec3(0.012);
        gloss = framed ? vec4(0.5, 0.4, 2.0, 1.5) : vec4(0.02, 0.3, 5.0, 0.1);
        #ifndef PLAIN
        if (!framed) paint *= 0.4 + 2.6 * (1.0 - smoothstep(0.25, 0.45, abs(fract(vAt.z * 24.0) - 0.5))) * min(1.0, 0.012 / fwidth(vAt.z));
        #endif
      } else if (vCoat == ${coat('head')}) {
        // 검은 바탕에 둥근 렌즈 둘과, 낮에도 켜 두는 흰 줄
        vec2 lens = vec2(abs(vUv.x - 0.52) - 0.17, (vUv.y - 0.42) * 0.42);
        float eye = 1.0 - smoothstep(0.075, 0.095, length(lens));
        paint = mix(vec3(0.03), vec3(0.55, 0.58, 0.62), eye * (0.4 + 0.6 * smoothstep(0.09, 0.0, length(lens - vec2(0.01, 0.03)))));
        float strip = within(vUv.y, 0.8, 0.97, 0.03) * within(vUv.x, 0.03, 0.97, 0.01);
        bool amber = vAt.y > 0.0 ? on(${LAMPS.left}.0) : on(${LAMPS.right}.0);
        glow = strip * (amber ? vec3(3.0, 1.05, 0.04) : vec3(1.35, 1.42, 1.5));
        paint *= 1.0 - strip;
        gloss = vec4(0.08, 0.9, 1.0, 5.0);
      } else if (vCoat == ${coat('tail')}) {
        bool amber = vAt.y > 0.0 ? on(${LAMPS.left}.0) : on(${LAMPS.right}.0);
        float strip = within(vUv.y, 0.3, 0.72, 0.05);
        paint = vec3(0.14, 0.003, 0.005) * (0.6 + 0.4 * strip);
        glow = vec3(0.10, 0.001, 0.002) * strip;
        if (on(${LAMPS.brake}.0)) glow = vec3(3.0, 0.035, 0.03) * (0.3 + 0.7 * strip);
        if (amber && vUv.x < 0.6 && p.y > form.w * 0.68) glow = vec3(3.0, 1.05, 0.04) * (0.3 + 0.7 * strip);
        else if (on(${LAMPS.reverse}.0) && vUv.x > 0.7 && p.y > form.w * 0.4) glow = vec3(1.7, 1.75, 1.8) * strip;
        gloss = vec4(0.06, 0.8, 1.2, 3.0);
      } else if (vCoat == ${coat('turn')}) {
        bool amber = vAt.y > 0.0 ? on(${LAMPS.left}.0) : on(${LAMPS.right}.0);
        paint = vec3(0.5, 0.28, 0.1);
        if (amber) glow = vec3(3.0, 1.05, 0.04);
      } else if (vCoat == ${coat('brake')}) {
        paint = vec3(0.1, 0.004, 0.005);
        if (on(${LAMPS.brake}.0)) glow = vec3(3.0, 0.035, 0.03);
      } else if (vCoat == ${coat('plate')}) {
        paint = written(floor(vState / ${SIGNS}.0));
        gloss = vec4(0.02, 0.2, 5.0, 0.2);
      } else if (vCoat == ${coat('sign')}) {
        paint = written(form.x > 5.0 ? ${SIGN_CELL.bus}.0 : ${SIGN_CELL.taxi}.0);
        glow = paint * (form.x > 5.0 ? 1.4 : 0.35);
        paint *= 0.7;
      } else {
        gloss = vec4(0.0);
      }
      float facing = max(dot(n, SUN_WAY), 0.0);
      float lit = facing > 0.0 ? sunlit(vSpot, n) : 0.0;
      // 땅에 가까울수록 하늘빛이 덜 든다.
      float open = mix(0.38, 1.0, smoothstep(0.0, 0.75, vAt.z));
      c = paint * (SUN * facing * lit + skylight(n) * open) + glow;
      float graze = 1.0 - clamp(-dot(view, n), 0.0, 1.0);
      graze *= graze * graze * graze * graze;
      #ifdef PLAIN
      // 하늘을 비추는 곳만 밝고, 길을 비추는 옆면 아래는 어둡다.
      c += HAZE * (gloss.x + gloss.y * graze) * clamp(reflect(view, n).z * 2.5 + 0.35, 0.12, 0.8);
      #else
      vec3 way = reflect(view, n);
      c += mirrored(way, gloss.z) * (gloss.x + gloss.y * graze) * mix(open, 1.0, 0.4);
      c += SUN * pow(max(dot(way, SUN_WAY), 0.0), 340.0) * gloss.w * lit;
      #endif`,
  });

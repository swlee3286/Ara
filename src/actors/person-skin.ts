/** 걷는 사람의 겉면. 팔다리를 관절에서 돌리고, 사람마다 옷과 머리 색을 다르게 칠한다. */
import type { Material } from 'three';
import { daylit, type Light } from '../map/light';
import { LAYER } from '../map/mesh';
import { COATS } from './outfit';
import { DYE, DYES, JOINT, PART } from './person-shape';

/**
 * 사람마다의 자리와 자세.
 * place: (x, y, 몸을 올린 높이, 방향), legs: (왼쪽 엉덩이와 무릎, 오른쪽 엉덩이와 무릎), arms: (왼쪽 어깨와 팔꿈치, 오른쪽 어깨와 팔꿈치),
 * tips: (왼쪽과 오른쪽 발목, 고개를 돌린 각도와 든 각도), build: (크기, 머리의 크기, 숙인 각도, 있는 것)
 */
export const BODILY = ['place', 'legs', 'arms', 'tips', 'build'] as const;

const at = (name: keyof typeof JOINT): string => JOINT[name].toFixed(3);

/** 팔다리를 돌리는 셰이더 조각. moved의 at은 점이면 1, 방향이면 0 */
export const MOVED = /* glsl */ `
attribute vec4 place;
attribute vec4 legs;
attribute vec4 arms;
attribute vec4 tips;
attribute vec4 build;
vec2 turned(vec2 v, float a) {
  float c = cos(a);
  float s = sin(a);
  return vec2(c * v.x - s * v.y, s * v.x + c * v.y);
}
vec2 around(vec2 v, vec2 pivot, float a) {
  return turned(v - pivot, a) + pivot;
}
vec3 moved(vec3 v, float at) {
  int part = int(uv.x + 0.5);
  float w = uv.y;
  if (part == ${PART.leftLeg} || part == ${PART.rightLeg}) {
    vec2 bend = part == ${PART.leftLeg} ? legs.xy : legs.zw;
    if (w > 1.0) v.xz = around(v.xz, vec2(0.0, ${at('ankle')}) * at, (part == ${PART.leftLeg} ? tips.x : tips.y) * (w - 1.0));
    v.xz = around(v.xz, vec2(0.0, ${at('knee')}) * at, -bend.y * min(w, 1.0));
    v.xz = around(v.xz, vec2(0.0, ${at('hip')}) * at, bend.x);
  } else if (part == ${PART.cloth}) {
    float swing = position.x > 0.0 ? max(legs.x, legs.z) : min(legs.x, legs.z);
    v.xz = around(v.xz, vec2(0.0, ${at('waist')}) * at, swing * w * 0.85);
  } else {
    if (part == ${PART.leftArm} || part == ${PART.rightArm}) {
      vec2 bend = part == ${PART.leftArm} ? arms.xy : arms.zw;
      v.xz = around(v.xz, vec2(0.0, ${at('elbow')}) * at, bend.y * w);
      v.xz = around(v.xz, vec2(0.0, ${at('shoulder')}) * at, bend.x);
    } else if (part == ${PART.head}) {
      vec3 neck = vec3(0.0, 0.0, ${at('neck')}) * at;
      v -= neck;
      v *= build.y;
      v.xz = turned(v.xz, tips.w);
      v.xy = turned(v.xy, tips.z);
      v += neck;
    }
    v.xz = around(v.xz, vec2(0.0, ${at('hip')}) * at, -build.z);
  }
  return v;
}
/** 이 사람에게 있는 것인지 */
bool worn(float layer) {
  int kind = int(layer + 0.5) / ${DYES};
  return ((int(build.w + 0.5) >> kind) & 1) == 1;
}
/** 땅 위의 자리로 옮긴다. */
vec3 standing(vec3 v) {
  v *= build.x;
  v.z += place.z;
  return vec3(turned(v.xy, place.w) + place.xy, v.z);
}`;

export const personSkin = (light: Light): Material =>
  daylit(light, {
    vertexHead: `
      ${MOVED}
      /** 살, 머리카락, 윗옷, 아래옷의 색 */
      attribute vec4 dress;
      /** 신발과 가방의 색, 옷의 모양(cut), 어깨의 폭 */
      attribute vec4 extra;
      varying vec3 vAt;
      flat varying float vDye;
      flat varying float vCoat;
      vec3 unpacked(float v) {
        vec3 c = vec3(floor(v / 65536.0), mod(floor(v / 256.0), 256.0), mod(v, 256.0)) / 255.0;
        return c * c;
      }`,
    vertexBody: `
      float layer = ${LAYER};
      int dye = int(layer + 0.5) % ${DYES};
      int cut = int(extra.z + 0.5);
      bool bareLegs = (cut & 2) == 2;
      if (dye == ${DYE.sleeve}) dye = (cut & 1) == 1 ? ${DYE.skin} : ${DYE.top};
      if (dye == ${DYE.shin}) dye = bareLegs ? ${DYE.skin} : ${DYE.bottom};
      vCoat = float(cut / 4);
      int part = int(uv.x + 0.5);
      vec3 p = position;
      float way = p.y < 0.0 ? -1.0 : 1.0;
      if (part == ${PART.body}) p.y *= 1.0 + (extra.w - 1.0) * smoothstep(0.95, 1.3, p.z);
      else if (part == ${PART.leftArm} || part == ${PART.rightArm}) p.y += way * (extra.w - 1.0) * ${at('armSide')};
      // 맨다리는 바지보다 가늘다.
      else if (bareLegs && part != ${PART.head} && part != ${PART.cloth} && uv.y < 1.5) p.xy = vec2(p.x * 0.76, way * ${at('legSide')} + (p.y - way * ${at('legSide')}) * 0.76);
      vAt = position;
      vDye = float(dye);
      spot = standing(moved(p, 1.0));
      facing = moved(normal, 0.0);
      facing.xy = turned(facing.xy, place.w);
      vec3 cloth = dye == ${DYE.skin} || dye == ${DYE.face} ? unpacked(dress.x) : dye == ${DYE.hair} ? unpacked(dress.y) : dye == ${DYE.top} ? unpacked(dress.z) : dye == ${DYE.bottom} ? unpacked(dress.w)
        : dye == ${DYE.shoes} ? unpacked(extra.x) : dye == ${DYE.bag} ? unpacked(extra.y) : vec3(1.0);
      paint *= cloth;
      if (!worn(layer)) spot = vec3(place.xy, -9.0);`,
    head: `
      varying vec3 vAt;
      flat varying float vDye;
      flat varying float vCoat;
      /** 타원 안이면 1. 크기가 화면의 점보다 작으면 옅어진다. */
      float spotted(vec2 p, vec2 half_, float blur) {
        float soft = blur / half_.y;
        return (1.0 - smoothstep(1.0 - soft, 1.0 + soft, length(p / half_))) * min(1.0, half_.y * 1.6 / blur);
      }`,
    body: `
      vec3 n = normalize(vFacing);
      vec3 paint = vPaint;
      bool skin = vDye == ${DYE.skin}.0 || vDye == ${DYE.face}.0;
      float blur = max(fwidth(vAt.z), 0.0006);
      if (vDye == ${DYE.face}.0 && vAt.x > 0.03) {
        // 눈과 눈썹, 입
        float side = abs(vAt.y);
        vec2 eye = vec2(side - 0.031, vAt.z - 1.605);
        paint = mix(paint, vec3(0.62, 0.58, 0.55), spotted(eye, vec2(0.0125, 0.0055), blur));
        paint = mix(paint, vec3(0.025, 0.018, 0.015), spotted(eye, vec2(0.0062, 0.0056), blur));
        paint = mix(paint, vec3(0.06, 0.04, 0.035), 0.8 * spotted(eye - vec2(0.001, 0.0056), vec2(0.0145, 0.0021), blur));
        paint = mix(paint, vec3(0.10, 0.07, 0.055), 0.6 * spotted(vec2(side - 0.032, vAt.z - 1.6285 + (side - 0.032) * 0.14), vec2(0.0175, 0.0032), blur));
        paint = mix(paint, vec3(0.45, 0.17, 0.15), 0.65 * spotted(vec2(side, vAt.z - 1.537 - side * side * 6.0), vec2(0.020, 0.0042), blur));
      } else if (vDye == ${DYE.top}.0 && vCoat > 0.5) {
        bool front = vAt.x > 0.0 && abs(vAt.y) < 0.15 && vAt.z > 0.9;
        if (vCoat == ${COATS.open}.0) {
          // 앞이 트인 겉옷 안으로 흰 옷이 보인다.
          float gap = 0.022 + 0.05 * smoothstep(1.15, 1.45, vAt.z) + 0.02 * smoothstep(1.1, 0.9, vAt.z);
          if (front) paint = mix(paint * (1.0 - 0.45 * smoothstep(0.014, 0.0, abs(abs(vAt.y) - gap))), vec3(0.72, 0.71, 0.69), smoothstep(blur, -blur, abs(vAt.y) - gap));
        } else if (vCoat == ${COATS.striped}.0) {
          float band = abs(fract(vAt.z * 17.0) - 0.5) * 2.0;
          paint = mix(paint, vec3(0.75) - paint * 0.7, smoothstep(0.62 - blur * 34.0, 0.62 + blur * 34.0, band) * min(1.0, 0.03 / blur));
        } else if (vCoat == ${COATS.print}.0) {
          if (front) paint = mix(paint, vec3(0.78) - paint * 0.75, spotted(vec2(vAt.y, vAt.z - 1.27), vec2(0.062, 0.042), blur));
        } else if (front) {
          paint *= 1.0 - 0.35 * smoothstep(0.004 + blur, 0.004, abs(vAt.y - 0.012));
          paint = mix(paint, vec3(0.8) - paint * 0.7, spotted(vec2(vAt.y, (fract(vAt.z * 11.0) - 0.5) / 11.0), vec2(0.006), blur));
        }
      }
      #ifndef PLAIN
      // 옷의 주름
      if (vDye == ${DYE.top}.0 || vDye == ${DYE.bottom}.0) paint *= 0.84 + 0.32 * noise2(vec2(vAt.y + vAt.x, vAt.z * 0.7) * 21.0);
      #endif
      float facing = dot(n, SUN_WAY);
      // 살갗은 해를 비스듬히 받아도 조금 밝다.
      facing = skin ? clamp(facing * 0.85 + 0.15, 0.0, 1.0) : max(facing, 0.0);
      float lit = facing > 0.0 ? sunlit(vSpot, n) : 0.0;
      c = paint * (SUN * facing * lit + skylight(n) * (0.7 + 0.3 * smoothstep(0.0, 0.9, vAt.z)));
      #ifndef PLAIN
      if (vDye == ${DYE.hair}.0) {
        vec3 way = reflect(normalize(vSpot - cameraPosition), n);
        c += SUN * pow(max(dot(way, SUN_WAY), 0.0), 18.0) * 0.12 * lit + skylight(way) * 0.03;
      }
      #endif`,
  });

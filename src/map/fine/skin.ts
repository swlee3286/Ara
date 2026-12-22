/** 고운 화면의 겉면: 벽, 땅, 그림자, 간판 글자 */
import {
  CustomBlending,
  DoubleSide,
  MeshBasicMaterial,
  MeshLambertMaterial,
  ShaderChunk,
  ShaderMaterial,
  SrcColorFactor,
  UniformsLib,
  UniformsUtils,
  Vector2,
  ZeroFactor,
  type Color,
  type Texture,
} from 'three';
import { layerIndex } from '../layers';
import { finish, GROUND_LIGHT, type Light } from './light';
import type { FineTextures } from './paint';

/** 해 그림자를 지도로 만들어 두는 넓이(가운데에서 끝까지, m)와 촘촘함 */
export const REACH = 105;
export const DENSITY = 4096;

const TILE_VERTEX = '#include <common>\nattribute float layer;\nvarying vec3 vTile;\nvarying vec3 vOut;';

/** 벽과 지붕, 다리, 산. 튀어나온 곳에 햇빛이 다르게 들고 유리에는 하늘과 건너편이 비친다. */
export function wallSkin({ color, relief }: FineTextures, light: Light): MeshLambertMaterial {
  const material = new MeshLambertMaterial({ vertexColors: true, fog: false });
  material.onBeforeCompile = (shader) => {
    finish(shader, light);
    shader.uniforms.layers = { value: color };
    shader.uniforms.reliefs = { value: relief };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', TILE_VERTEX)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTile = vec3(uv, layer);\nvOut = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        `uniform mediump sampler2DArray layers;
        uniform mediump sampler2DArray reliefs;
        varying vec3 vTile;
        varying vec3 vOut;
        void main() {`,
      )
      .replace(
        '#include <map_fragment>',
        `vec4 relief = texture(reliefs, vTile);
        diffuseColor.rgb *= texture(layers, vTile).rgb;
        // 같은 무늬가 되풀이되어 보이지 않게 넓은 얼룩을 더한다.
        diffuseColor.rgb *= 0.93 + 0.12 * noise2(vec2(vSpot.x + vSpot.y, vSpot.z) * 0.11);`,
      )
      .replace(
        '#include <normal_fragment_begin>',
        `vec3 flatWay = normalize(vOut);
        vec3 across = abs(flatWay.z) > 0.7 ? vec3(1.0, 0.0, 0.0) : normalize(vec3(-flatWay.y, flatWay.x, 0.0));
        vec3 upward = cross(flatWay, across);
        float away = distance(vSpot, cameraPosition);
        vec2 tilt = (relief.xy * 2.0 - 1.004) * (1.0 - smoothstep(30.0, 140.0, away));
        vec3 bumped = normalize(flatWay + (across * tilt.x + upward * tilt.y) * 0.9);
        vec3 normal = normalize((viewMatrix * vec4(bumped, 0.0)).xyz);
        vec3 nonPerturbedNormal = normal;`,
      )
      .replace(
        '#include <aomap_fragment>',
        `// 땅과 만나는 곳은 하늘빛이 덜 들어 어둡다.
        float foot = exp(-max(vSpot.z, 0.0) * 0.75) * (1.0 - abs(flatWay.z));
        reflectedLight.indirectDiffuse *= 1.0 - 0.42 * foot;
        reflectedLight.directDiffuse *= 1.0 - 0.12 * foot;`,
      )
      .replace(
        '#include <opaque_fragment>',
        `if (relief.b > 0.02) {
          vec3 view = normalize(vSpot - cameraPosition);
          float id = hash21(floor(vTile.xy + 0.001) * 0.37 + vec2(relief.a * 91.7, vTile.z * 0.61));
          vec3 pane = normalize(flatWay + across * (id - 0.5) * 0.05 + upward * (fract(id * 7.31) - 0.5) * 0.035);
          vec3 way = reflect(view, pane);
          float grazing = pow(1.0 - clamp(-dot(view, pane), 0.0, 1.0), 5.0);
          float strength = mix(vTile.z == ${layerIndex('glass')}.0 ? 0.52 : 0.24, 0.95, grazing) * relief.b;
          vec3 seen = mirrored(way, 0.6);
          outgoingLight = mix(outgoingLight, seen, strength);
          outgoingLight += vec3(1.0, 0.9, 0.72) * pow(max(dot(way, sunWay), 0.0), 700.0) * 14.0 * relief.b;
        }
        #include <opaque_fragment>`,
      );
  };
  return material;
}

/** 평평한 땅. 그늘은 나중에 그 위에 덧칠한다. */
export function groundSkin({ color }: FineTextures, light: Light): MeshBasicMaterial {
  const material = new MeshBasicMaterial({ vertexColors: true, depthTest: false, depthWrite: false, fog: false });
  const [asphalt, grass, paving] = [layerIndex('asphalt'), layerIndex('grass'), layerIndex('paving')];
  material.onBeforeCompile = (shader) => {
    finish(shader, light);
    shader.uniforms.layers = { value: color };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float layer;\nvarying vec3 vTile;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTile = vec3(uv, layer);');
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform mediump sampler2DArray layers;\nvarying vec3 vTile;\nvoid main() {')
      .replace(
        '#include <map_fragment>',
        `diffuseColor.rgb *= texture(layers, vTile).rgb;
        float wide = noise2(vSpot.xy * 0.043) * 0.6 + noise2(vSpot.xy * 0.21) * 0.4;
        float kind = floor(vTile.z + 0.5);
        if (kind == ${grass}.0) {
          diffuseColor.rgb *= mix(vec3(0.66, 0.74, 0.52), vec3(1.06, 1.0, 0.86), wide);
        } else if (kind == ${asphalt}.0) {
          diffuseColor.rgb *= 0.62 + 0.24 * wide;
        } else if (kind == ${paving}.0) {
          diffuseColor.rgb *= 0.78 + 0.24 * wide;
        } else if (kind == 0.0) {
          // 닳은 차선
          float worn = noise2(vSpot.xy * 7.0) * 0.6 + noise2(vSpot.xy * 23.0) * 0.4;
          diffuseColor.rgb *= 0.70 + 0.24 * smoothstep(0.18, 0.5, worn);
        }
        diffuseColor.rgb *= ${GROUND_LIGHT};`,
      )
      .replace(
        '#include <opaque_fragment>',
        `if (kind == ${asphalt}.0 || kind == 0.0) {
          // 낮게 비껴 보는 아스팔트에는 하늘빛이 옅게 비친다.
          vec3 view = normalize(vSpot - cameraPosition);
          float grazing = pow(1.0 - abs(view.z), 6.0);
          float glare = pow(max(dot(reflect(view, vec3(0.0, 0.0, 1.0)), sunWay), 0.0), 12.0);
          outgoingLight = mix(outgoingLight, vec3(0.50, 0.60, 0.72) + vec3(1.0, 0.86, 0.66) * glare * 1.2, grazing * 0.26);
        }
        #include <opaque_fragment>`,
      );
  };
  return material;
}

/** 나무와 건물이 땅에 드리운 그림자. 땅 전체에 한 번만 덧칠한다. */
export function shadeSkin(tint: { value: Color }, center: { value: Vector2 }): ShaderMaterial {
  return new ShaderMaterial({
    lights: true,
    depthTest: false,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: ZeroFactor,
    blendDst: SrcColorFactor,
    uniforms: Object.assign(UniformsUtils.clone(UniformsLib.lights), { tint, center }),
    vertexShader: `
      #include <common>
      #include <shadowmap_pars_vertex>
      varying vec3 vSpot;
      void main() {
        #include <beginnormal_vertex>
        #include <defaultnormal_vertex>
        #include <begin_vertex>
        #include <project_vertex>
        #include <worldpos_vertex>
        #include <shadowmap_vertex>
        vSpot = worldPosition.xyz;
      }`,
    fragmentShader: `
      #include <common>
      #include <packing>
      #include <bsdfs>
      #include <lights_pars_begin>
      #include <shadowmap_pars_fragment>
      #include <shadowmask_pars_fragment>
      uniform vec3 tint;
      uniform vec2 center;
      varying vec3 vSpot;
      void main() {
        float d = distance(vSpot.xy, center);
        if (d > ${REACH.toFixed(1)}) discard;
        float dark = (1.0 - getShadowMask()) * (1.0 - smoothstep(${(REACH * 0.8).toFixed(1)}, ${(REACH * 0.97).toFixed(1)}, d));
        gl_FragColor = vec4(mix(vec3(1.0), tint, dark), 1.0);
      }`,
  });
}

/** 벽에 붙은 글자도 그늘에서는 어두워진다. */
export function letterSkin(source: MeshBasicMaterial, light: Light): MeshLambertMaterial {
  const material = new MeshLambertMaterial({
    map: source.map as Texture,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    flatShading: true,
    side: DoubleSide,
    fog: false,
  });
  const ink = source.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    ink(shader, renderer);
    finish(shader, light);
  };
  return material;
}

/** 잎은 뒤에서 드는 햇빛도 조금 비친다. */
export const LEAF_LIGHT = ShaderChunk.lights_lambert_pars_fragment.replace(
  'float dotNL = saturate( dot( geometryNormal, directLight.direction ) );',
  `float facing = dot( geometryNormal, directLight.direction );
  float through = pow( saturate( - dot( geometryViewDir, directLight.direction ) ), 3.0 );
  float dotNL = saturate( facing * 0.62 + 0.38 ) + through * 0.35;`,
);

/**
 * 차의 겉면과 차 안에 드는 빛.
 *
 * 햇빛은 동네의 그림자와 차체(지붕, 기둥, 문)가 만드는 그림자를 모두 지나서 들어온다.
 * 창으로 들어오는 하늘빛은 켤 때 한 번 여러 방향에서 살펴 점마다 담아 둔다.
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DataTexture,
  DoubleSide,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix3,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  NearestFilter,
  PerspectiveCamera,
  Points,
  Quaternion,
  RepeatWrapping,
  Scene,
  ShaderMaterial,
  Vector3,
  WebGLRenderTarget,
  type IUniform,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { BRIGHT, COMPARE, DAYLIGHT, glsl, sunDirection, type Light } from '../map/light';
import { LAYER, PAINT } from '../map/mesh';
import { random } from '../map/random';
import { SunShadow } from '../map/shadow';

/** 차 안의 밝기를 이만큼 높인다. 사람 눈은 어두운 차 안에 익숙해지지만 화면은 그러지 못한다. */
const ADAPT = 1.9;
/** 차 안에서 이리저리 튀어 어디나 조금씩 닿는 빛 */
const AMBIENT = [0.05, 0.05, 0.052];
/** 차 안 그림자 지도가 담는 자리(운전자 눈에서)와 넓이 */
const MIDDLE = new Vector3(0.62, -0.36, -0.12);
const REACH = 1.15;
const DENSITY = 1024;

/** 감촉마다(FINISHES 순서): 결 무늬가 1m에 되풀이되는 횟수, 결의 깊이, 비치는 것의 흐림, 마주 볼 때 비치는 정도 */
const TOUCH = `const vec4 TOUCH[6] = vec4[6](
  vec4(15.0, 0.34, 9.0, 0.012), vec4(19.0, 0.55, 9.0, 0.02), vec4(41.0, 0.5, 9.0, 0.0),
  vec4(0.0, 0.0, 4.0, 0.55), vec4(0.0, 0.0, 1.2, 0.040), vec4(0.0, 0.0, 1.4, 0.05));
/** 비스듬히 볼 때 더 비치는 정도, 햇빛이 반짝이는 좁기와 세기 */
const vec3 SHINE[6] = vec3[6](
  vec3(0.16, 12.0, 0.035), vec3(0.2, 20.0, 0.07), vec3(0.02, 1.0, 0.0),
  vec3(0.30, 60.0, 0.9), vec3(0.75, 500.0, 5.0), vec3(0.75, 260.0, 3.0));`;

/** 가죽과 플라스틱의 오돌토돌한 결. 빨강과 초록에 면이 기운 정도를 담는다. */
function grainTexture(): DataTexture {
  const [size, cells] = [256, 28];
  const next = random(77);
  const seeds = Array.from({ length: cells * cells }, () => [next(), next()]);
  const high = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [u, v] = [(x / size) * cells, (y / size) * cells];
      const [i, j] = [Math.floor(u), Math.floor(v)];
      let [near, next2] = [9, 9];
      for (let b = -1; b <= 1; b++) {
        for (let a = -1; a <= 1; a++) {
          const [sx, sy] = seeds[((j + b + cells) % cells) * cells + ((i + a + cells) % cells)];
          const d = Math.hypot(i + a + sx - u, j + b + sy - v);
          if (d < near) [near, next2] = [d, near];
          else if (d < next2) next2 = d;
        }
      }
      // 알갱이 사이는 파이고 가운데는 둥글게 솟는다.
      high[y * size + x] = Math.min(1, (next2 - near) * 2.4) ** 0.6;
    }
  }
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const at = (a: number, b: number) => high[((y + b + size) % size) * size + ((x + a + size) % size)];
      const k = (y * size + x) * 4;
      data[k] = 128 - (at(1, 0) - at(-1, 0)) * 150;
      data[k + 1] = 128 - (at(0, 1) - at(0, -1)) * 150;
      data[k + 3] = 255;
    }
  }
  const texture = new DataTexture(data, size, size);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 2;
  texture.needsUpdate = true;
  return texture;
}

/** 차의 자세와 차 안의 그림자. 차에 속한 모든 재질이 함께 쓴다. */
export interface Ride {
  carWay: IUniform<Matrix3>;
  carSpot: IUniform<Vector3>;
  /** 차를 기준으로 본 해의 방향 */
  carSun: IUniform<Vector3>;
  cabinMap: IUniform;
  cabinFrom: IUniform<Matrix4>;
  grainMap: IUniform<Texture>;
}

/** 차 안에 드는 햇빛. 차가 돌거나 핸들이 돌면 그림자를 새로 만든다. */
export class CabinLight {
  readonly ride: Ride;
  readonly shadow: SunShadow;
  private readonly blank = new MeshBasicMaterial({ colorWrite: false, side: DoubleSide });
  private drawn = '';
  /** 차 안에 햇빛을 들이지 않으면 그림자도 만들지 않는다. */
  dark = false;

  constructor(private readonly renderer: WebGLRenderer) {
    this.shadow = new SunShadow(renderer, REACH, 2.4, DENSITY);
    this.ride = { carWay: { value: new Matrix3() }, carSpot: { value: new Vector3() }, carSun: { value: new Vector3() }, cabinMap: this.shadow.map, cabinFrom: this.shadow.from, grainMap: { value: grainTexture() } };
  }

  /** 빛을 막는 것. 움직이는 것은 돌려받은 것의 matrix를 함께 바꿔 준다. */
  block(geometry: BufferGeometry): Mesh {
    const mesh = new Mesh(geometry, this.blank);
    mesh.matrixAutoUpdate = false;
    this.shadow.add(mesh);
    return mesh;
  }

  /** eye는 눈의 자리, body는 차체의 자세, moved는 핸들처럼 움직이는 것의 각도 */
  update(eye: Vector3, body: Quaternion, heading: number, moved: number): void {
    this.ride.carSpot.value.copy(eye);
    this.ride.carWay.value.setFromMatrix4(new Matrix4().makeRotationFromQuaternion(body));
    this.ride.carSun.value.copy(sunDirection()).applyQuaternion(body.clone().invert());
    const key = `${heading.toFixed(2)},${moved.toFixed(2)}`;
    if (this.dark || key === this.drawn) return;
    this.drawn = key;
    this.shadow.scene.updateMatrixWorld(true);
    this.shadow.draw(sunDirection().applyAxisAngle(new Vector3(0, 0, 1), -heading), MIDDLE);
  }

  /** 창으로 들어오는 하늘빛과 땅에서 되비친 빛을 점마다 재어 그림 한 장에 담는다. 점의 순서가 그림 칸의 순서이다. */
  bake(shape: BufferGeometry): Texture {
    const count = shape.getAttribute('position').count;
    const [w, h] = [256, Math.ceil(count / 256)];
    const cells = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) cells.set([(((i % w) + 0.5) / w) * 2 - 1, ((Math.floor(i / w) + 0.5) / h) * 2 - 1], i * 2);
    const dots = new BufferGeometry();
    dots.setAttribute('position', shape.getAttribute('position'));
    dots.setAttribute('normal', shape.getAttribute('normal'));
    dots.setAttribute('cell', new BufferAttribute(cells, 2));
    dots.boundingSphere = shape.boundingSphere;

    const probe = new SunShadow(this.renderer, 1.7, 3, 384);
    for (const mesh of this.shadow.scene.children) {
      const copy = mesh.clone();
      probe.add(copy);
    }
    const glow = { value: new Vector3() };
    const way = { value: new Vector3() };
    const material = new ShaderMaterial({
      blending: AdditiveBlending,
      depthTest: false,
      depthWrite: false,
      uniforms: { probeMap: probe.map, probeFrom: probe.from, way, glow },
      vertexShader: `
        attribute vec2 cell;
        ${COMPARE}
        uniform highp sampler2DShadow probeMap;
        uniform mat4 probeFrom;
        uniform vec3 way;
        varying float vOpen;
        void main() {
          float facing = max(dot(normal, way), 0.0);
          vec3 q = (probeFrom * vec4(position + normal * 0.012, 1.0)).xyz;
          vOpen = facing > 0.0 ? facing * closer(probeMap, vec3(q.xy, q.z - 0.0005)) : 0.0;
          gl_PointSize = 1.0;
          gl_Position = vec4(cell, 0.0, 1.0);
        }`,
      fragmentShader: `
        uniform vec3 glow;
        varying float vOpen;
        void main() {
          gl_FragColor = vec4(glow * vOpen, 1.0);
        }`,
    });
    const target = new WebGLRenderTarget(w, h, { type: HalfFloatType, magFilter: NearestFilter, minFilter: NearestFilter, depthBuffer: false });
    const scene = new Scene();
    const points = new Points(dots, material);
    points.frustumCulled = false;
    scene.add(points);
    const camera = new PerspectiveCamera();
    const { renderer } = this;
    renderer.setRenderTarget(target);
    renderer.state.buffers.color.setClear(AMBIENT[0], AMBIENT[1], AMBIENT[2], 1, false);
    renderer.clear();
    const total = 80;
    for (let i = 0; i < total; i++) {
      // 온 방향을 고르게 훑는 나선
      const z = 1 - (2 * i + 1) / total;
      const a = i * 2.39996;
      const r = Math.sqrt(1 - z * z);
      way.value.set(Math.cos(a) * r, Math.sin(a) * r, z);
      const { sky, bounce } = BRIGHT;
      const t = Math.min(1, Math.max(0, z * 4 + 0.5));
      glow.value.set(bounce[0] + (sky[0] - bounce[0]) * t, bounce[1] + (sky[1] - bounce[1]) * t, bounce[2] + (sky[2] - bounce[2]) * t).multiplyScalar((4 / total) * ADAPT);
      probe.draw(way.value, new Vector3(0, -0.37, -0.2));
      renderer.render(scene, camera);
    }
    renderer.setRenderTarget(null);
    probe.dispose();
    material.dispose();
    return target.texture;
  }
}

/** 앞유리와 옆 창을 거쳐 밖이 보이는 쪽인지 알아보는 셰이더 조각 */
const OUTSIDE = /* glsl */ `
/** way 쪽으로 창밖이 보이면 1, 차 안쪽이 보이면 0 */
float outside(vec3 p, vec3 way) {
  const vec3 GLASS = vec3(0.694, 0.0, 0.72);
  float front = way.x * GLASS.x + way.z * GLASS.z;
  float screen = front > 0.0 ? (0.56 - dot(GLASS, p)) / front : 9.0;
  float side = ((way.y > 0.0 ? 0.5 : -1.24) - p.y) / (abs(way.y) < 0.001 ? 0.001 : way.y);
  float t = min(screen, side);
  float z = p.z + way.z * t;
  return t > 6.0 ? 0.0 : smoothstep(-0.42, -0.30, z) * (screen < side ? 1.0 : 1.0 - smoothstep(0.30, 0.40, z));
}`;

/**
 * 차의 겉면. 자리와 방향은 차를 기준으로 하고(운전자 눈이 원점), 빛을 셈할 때만 동네의 방향으로 돌린다.
 * open은 점마다 담아 둔 하늘빛이거나 어디나 같은 하늘빛의 세기.
 * 차 안(indoors)에서는 지붕과 기둥이 햇빛을 가리고, 비치는 것도 창 쪽만 밝다. sunny가 아니면 햇빛이 들지 않는다.
 */
export function carSkin(light: Light, ride: Ride, { open, indoors, sunny = true }: { open: Texture | number; indoors: boolean; sunny?: boolean }): ShaderMaterial {
  const baked = typeof open !== 'number';
  return new ShaderMaterial({
    vertexColors: true,
    side: DoubleSide,
    uniforms: { ...light, ...ride, openMap: { value: baked ? open : null } },
    vertexShader: `
      ${baked ? 'uniform sampler2D openMap;' : ''}
      ${DAYLIGHT}
      uniform mat3 carWay;
      uniform vec3 carSpot;
      varying vec3 vSpot;
      varying vec3 vFacing;
      varying vec3 vPaint;
      varying vec3 vOpen;
      varying float vLit;
      varying vec3 vSheen;
      flat varying vec4 vTouch;
      flat varying vec3 vShine;
      uniform vec3 carSun;
      ${TOUCH}
      ${indoors ? OUTSIDE : ''}
      void main() {
        vec4 spot = modelMatrix * vec4(position, 1.0);
        vSpot = spot.xyz;
        vFacing = mat3(modelMatrix) * normal;
        vPaint = ${PAINT};
        int kind = int(${LAYER});
        vTouch = TOUCH[kind];
        vShine = SHINE[kind];
        vOpen = ${baked ? 'texelFetch(openMap, ivec2(gl_VertexID % 256, gl_VertexID / 256), 0).rgb' : 'vec3(0.0)'};
        // 건물과 나무의 그림자는 크기가 커서 꼭짓점마다 살펴도 충분하다.
        vLit = ${sunny ? 'sunlit(carSpot + carWay * vSpot, vec3(0.0))' : '0.0'};
        // 거친 겉면에 되비치는 하늘빛은 뿌예서 꼭짓점마다 셈해도 충분하다.
        vec3 view = normalize(vSpot - cameraPosition);
        vec3 n = normalize(vFacing);
        if (dot(n, view) > 0.0) n = -n;
        vec3 way = reflect(view, n);
        float graze = 1.0 - max(-dot(view, n), 0.0);
        graze *= graze * graze * graze * graze;
        vSheen = (vTouch.w + vShine.x * graze) * ${indoors ? 'mix(vOpen * 0.5, skylight(carWay * way) * 1.3, outside(vSpot, way))' : 'skylight(carWay * way) * 1.3'};
        #ifdef PLAIN
        // 햇빛은 창밖의 차체에만 든다. 빛을 여기서 다 셈해 두고 화면 점에서는 색만 칠한다.
        vec3 sky = ${baked ? 'vOpen' : `skylight(carWay * n) * ${(open as number).toFixed(3)}${indoors ? ' * smoothstep(-0.95, -0.15, vSpot.z)' : ''}`};
        vPaint = shown(vPaint * (sky${sunny && !indoors ? ' + SUN * max(dot(n, carSun), 0.0)' : ''}) * (vTouch.w > 0.3 ? 0.25 : 1.0) + vSheen);
        #endif
        gl_Position = projectionMatrix * (viewMatrix * spot);
      }`,
    fragmentShader: `
      varying vec3 vPaint;
      #ifdef PLAIN
      void main() {
        gl_FragColor = vec4(vPaint, 1.0);
      }
      #else
      varying vec3 vSpot;
      varying vec3 vFacing;
      varying vec3 vOpen;
      varying float vLit;
      varying vec3 vSheen;
      flat varying vec4 vTouch;
      flat varying vec3 vShine;
      uniform mat3 carWay;
      uniform vec3 carSun;
      uniform sampler2D grainMap;
      uniform sampler2DShadow cabinMap;
      uniform mat4 cabinFrom;
      ${DAYLIGHT}

      /** 차체가 햇빛을 가리지 않는 정도 */
      float indoors(vec3 p, vec3 n) {
        vec3 q = (cabinFrom * vec4(p + n * 0.005, 1.0)).xyz;
        if (q.x <= 0.0 || q.x >= 1.0 || q.y <= 0.0 || q.y >= 1.0) return 1.0;
        const vec2 t = vec2(0.7, 0.3) / ${DENSITY}.0;
        return 0.5 * (closer(cabinMap, vec3(q.xy + t, q.z - 0.0002)) + closer(cabinMap, vec3(q.xy - t, q.z - 0.0002)));
      }

      ${indoors ? OUTSIDE : ''}

      void main() {
        vec3 n = normalize(vFacing);
        vec3 view = normalize(vSpot - cameraPosition);
        if (dot(n, view) > 0.0) n = -n;
        vec3 even = n;
        bool rough = vTouch.x > 0.0;
        bool metal = vTouch.w > 0.3;
        if (rough) {
          // 플라스틱, 가죽, 천의 잔 결
          vec3 a = abs(n);
          bool ahead = a.x > a.y && a.x > a.z;
          bool above = !ahead && a.z >= a.y;
          vec2 g = texture2D(grainMap, (ahead ? vSpot.yz : above ? vSpot.xy : vSpot.xz) * vTouch.x).rg * 2.0 - 1.004;
          g *= vTouch.y;
          n = normalize(n + (ahead ? vec3(0.0, g) : above ? vec3(g, 0.0) : vec3(g.x, 0.0, g.y)));
        }
        float facing = max(dot(n, carSun), 0.0);
        float lit = ${!sunny ? '0.0' : indoors ? 'facing > 0.0 && vLit > 0.0 ? vLit * indoors(vSpot, even) : 0.0' : 'vLit'};
        vec3 sky = ${baked ? 'vOpen' : `skylight(carWay * n) * ${(open as number).toFixed(3)}${indoors ? ' * smoothstep(-0.95, -0.15, vSpot.z)' : ''}`};
        vec3 c = vPaint * (SUN * facing * lit + sky) * (metal ? 0.25 : 1.0);

        vec3 way = reflect(view, n);
        vec3 glint = vec3(0.0);
        if (lit > 0.0) glint = SUN * (pow(max(dot(way, carSun), 0.0), vShine.y) * vShine.z * lit);
        if (rough) {
          c += vSheen + glint;
        } else {
          float graze = 1.0 - max(-dot(view, n), 0.0);
          graze *= graze * graze * graze * graze;
          vec3 image = mirrored(carWay * way, vTouch.z);
          ${indoors ? 'image = mix(sky * 0.5, image, outside(vSpot, way));' : ''}
          c += (image * (vTouch.w + vShine.x * graze) + glint) * (metal ? vPaint : vec3(1.0));
        }
        gl_FragColor = vec4(shown(c), 1.0);
      }
      #endif`,
  });
}

/** 빛을 셈하지 않고 한 가지 색(#rrggbb)으로 칠한다: 켜진 방향지시등 */
export function flatSkin(hex: string): ShaderMaterial {
  const { r, g, b } = new Color(hex).convertLinearToSRGB();
  return new ShaderMaterial({
    vertexShader: 'void main() {\n  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);\n}',
    fragmentShader: `void main() {\n  gl_FragColor = vec4(${glsl([r, g, b])}, 1.0);\n}`,
  });
}

/** 화면에 넣을 값으로 이미 그려 둔 그림을 그대로 붙인다: 거울에 비친 모습, 계기판과 가운데 화면 */
export const pictureSkin = (map: Texture, tint: readonly number[] = [1, 1, 1]): ShaderMaterial =>
  new ShaderMaterial({
    uniforms: { map: { value: map } },
    vertexShader: 'varying vec2 vUv;\nvoid main() {\n  vUv = uv;\n  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);\n}',
    fragmentShader: `uniform sampler2D map;\nvarying vec2 vUv;\nvoid main() {\n  gl_FragColor = vec4(texture2D(map, vUv).rgb * ${glsl(tint)}, 1.0);\n}`,
  });

/**
 * 나무와 가로등. 가까운 나무는 잎 조각을 겹친 모양으로, 먼 나무는 그 모양을 미리 찍어 둔 그림 한 장으로 그린다.
 * 차가 움직이면 어느 쪽으로 그릴지 다시 나눈다.
 */
import {
  CircleGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  Mesh,
  NoColorSpace,
  OrthographicCamera,
  PlaneGeometry,
  SRGBColorSpace,
  Scene,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
  type BufferGeometry,
  type Material,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { CELL, type Cells } from './cells';
import { daylit, glsl, REACH, SHADOWS, SUN, sunDirection, type Light } from './light';
import { PAINT } from './mesh';
import { lampShape } from './models';
import type { Plant, PlantKind, Plants } from './plants';
import { plainSkin } from './skin';
import { leafTexture, SIZE, treeShape, TREES, type TreeKind } from './trees';

/** 잎까지 그리는 거리와 그림으로라도 그리는 거리(m) */
const NEAR: Record<TreeKind, number> = { street: 64, broad: 64, pine: 64, bush: 40 };
const FAR: Record<PlantKind, number> = { street: 700, broad: 620, pine: 620, bush: 220, lamp: 480 };

/** 나무 하나를 둘러 가며 찍는 그림의 수와 크기 */
const VIEWS = 8;
const FRAME = 256;
/** 그림 가장자리에 남기는 빈자리 */
const MARGIN = 0.03;

/** 심은 자리로 옮기는 셰이더 조각. place는 자리와 크기, trait는 돌린 각도와 잎 색과 종류 */
const PLANTED = /* glsl */ `
attribute vec4 place;
attribute vec3 trait;
vec3 turned(vec3 v) {
  float c = cos(trait.x);
  float s = sin(trait.x);
  return vec3(c * v.x - s * v.y, s * v.x + c * v.y, v.z);
}`;
const TINT = 'vec3(0.82 + trait.y * 0.4, 0.88 + trait.y * 0.2, 0.8 + trait.y * 0.12)';

/** 잎은 해를 등져도 어느 정도 밝고, 해를 마주 보면 빛이 비쳐 보인다. */
const LEAFY = /* glsl */ `
vec3 leafLight(vec3 n, float lit) {
  vec3 view = normalize(vSpot - cameraPosition);
  float through = max(dot(view, SUN_WAY), 0.0);
  return SUN * (clamp(dot(n, SUN_WAY) * 0.62 + 0.38, 0.0, 1.0) + through * through * through * 0.35) * lit + skylight(n);
}`;

/** 같은 모양을 여러 자리에 찍는 것. 자리는 그때그때 다시 담는다. */
class Stand {
  readonly mesh: Mesh<InstancedBufferGeometry>;
  private readonly place: InstancedBufferAttribute;
  private readonly trait: InstancedBufferAttribute;

  /** room은 가장 많을 때의 개수이거나, 자리를 함께 쓸 다른 것 */
  constructor(shape: BufferGeometry, material: Material, room: number | Stand, order = 0) {
    const geometry = new InstancedBufferGeometry();
    for (const [name, attribute] of Object.entries(shape.attributes)) geometry.setAttribute(name, attribute);
    geometry.setIndex(shape.getIndex());
    geometry.boundingSphere = shape.boundingSphere;
    const list = (size: number) => new InstancedBufferAttribute(new Float32Array((room as number) * size), size).setUsage(DynamicDrawUsage);
    [this.place, this.trait] = room instanceof Stand ? [room.place, room.trait] : [list(4), list(3)];
    geometry.setAttribute('place', this.place);
    geometry.setAttribute('trait', this.trait);
    this.mesh = new Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    this.count = 0;
  }

  get count(): number {
    return this.mesh.geometry.instanceCount;
  }

  set count(n: number) {
    this.mesh.geometry.instanceCount = n;
    this.mesh.visible = n > 0;
  }

  put({ x, y, z, size, turn, tone }: Plant, kind = 0): void {
    const i = this.mesh.geometry.instanceCount++;
    this.place.setXYZW(i, x, y, z, size);
    this.trait.setXYZ(i, turn, tone, kind);
  }

  /** 새로 담은 자리를 그래픽 장치에 보낸다. */
  done(): void {
    for (const attribute of [this.place, this.trait]) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, this.count * attribute.itemSize);
      attribute.needsUpdate = true;
    }
    this.mesh.visible = this.count > 0;
  }
}

export class Forest {
  /** 화면에 그릴 것과 그림자를 드리울 것 */
  readonly meshes: Mesh[];
  readonly casters: Mesh[];
  private readonly near = new Map<TreeKind, Stand>();
  private readonly cast = new Map<PlantKind, Stand>();
  private readonly lamps: Stand;
  private readonly far: Stand;
  private readonly shade: Stand;

  constructor(
    renderer: WebGLRenderer,
    light: Light,
    private readonly cells: Cells<Plants>,
    anisotropy: number,
    order: Record<'near' | 'far' | 'shade', number>,
    /** 땅에 드리운 그늘의 겉면 */
    shadeSkin: (vertex: { vertexHead: string; vertexBody: string }) => Material,
  ) {
    const total: Record<PlantKind, number> = { street: 0, broad: 0, pine: 0, bush: 0, lamp: 0 };
    for (const { value } of cells.map.values()) for (const kind of [...TREES, 'lamp'] as const) total[kind] += value[kind].length;

    const leaves = leafTexture(anisotropy);
    const shapes = TREES.map((kind) => treeShape(kind, true));
    const leafy = leafSkin(light, leaves);
    const leafShadow = casterSkin(leaves);
    TREES.forEach((kind, i) => {
      this.near.set(kind, new Stand(shapes[i], leafy, total[kind], order.near));
      this.cast.set(kind, new Stand(treeShape(kind, false), leafShadow, total[kind]));
    });
    const lamp = lampShape();
    this.lamps = new Stand(lamp, plainSkin(light, { vertexHead: PLANTED, vertexBody: 'spot = place.xyz + turned(position);\nfacing = turned(normal);' }), total.lamp, order.near);
    this.cast.set('lamp', new Stand(lamp, casterSkin(null), total.lamp));
    const trees = TREES.reduce((sum, kind) => sum + total[kind], 0);
    this.far = new Stand(new PlaneGeometry(1, 1).translate(0, 0.5, 0), pictureSkin(light, pictures(renderer, shapes, leaves)), trees, order.far);
    this.shade = new Stand(new CircleGeometry(0.5, 8), shadeSkin({ vertexHead: PLANTED, vertexBody: SHADE }), this.far, order.shade);
    this.meshes = [...this.near.values(), this.lamps, this.far, this.shade].map((s) => s.mesh);
    this.casters = [...this.cast.values()].map((s) => s.mesh);
  }

  /** (x, y)에서 reach 안에 있는 나무마다 */
  private each(x: number, y: number, reach: number, use: (plant: Plant, kind: PlantKind, d: number) => void): void {
    for (const cell of this.cells.map.values()) {
      if (Math.hypot(cell.x - x, cell.y - y) > reach + CELL * 0.71) continue;
      for (const kind of [...TREES, 'lamp'] as const) {
        for (const plant of cell.value[kind]) use(plant, kind, Math.hypot(plant.x - x, plant.y - y));
      }
    }
  }

  /** 차 둘레의 나무를 가까운 것과 먼 것으로 나눈다. reach는 그리는 거리의 배, detail은 잎까지 그리는 거리의 배 */
  arrange(x: number, y: number, reach: number, detail: number): void {
    const { near, far, lamps } = this;
    for (const stand of [...near.values(), far, lamps]) stand.count = 0;
    this.each(x, y, Math.max(...Object.values(FAR)) * reach, (plant, kind, d) => {
      if (d > FAR[kind] * reach) return;
      if (kind === 'lamp') lamps.put(plant);
      else if (d < NEAR[kind] * detail) near.get(kind)!.put(plant);
      else far.put(plant, TREES.indexOf(kind));
    });
    for (const stand of [...near.values(), far, lamps]) stand.done();
    this.shade.count = far.count;
  }

  /** (x, y) 둘레에서 그림자를 드리울 나무를 고른다. */
  arrangeCasters(x: number, y: number): void {
    for (const stand of this.cast.values()) stand.count = 0;
    this.each(x, y, REACH + 12, (plant, kind, d) => {
      if (d < REACH + 12) this.cast.get(kind)!.put(plant);
    });
    for (const stand of this.cast.values()) stand.done();
  }
}

function leafSkin(light: Light, leaves: Texture): Material {
  return daylit(light, {
    side: DoubleSide,
    alphaToCoverage: true,
    uniforms: { leafMap: { value: leaves } },
    vertexHead: `${PLANTED}\nvarying vec2 vUv;`,
    vertexBody: `
      vUv = uv;
      spot = place.xyz + turned(position) * place.w;
      facing = turned(normal);
      paint *= ${TINT};`,
    head: `uniform sampler2D leafMap;\nvarying vec2 vUv;\n${LEAFY}`,
    body: `
      vec4 leaf = texture2D(leafMap, vUv);
      // 멀리서 잎이 듬성듬성해 보이지 않게 한다.
      vec2 dx = dFdx(vUv) * ${SIZE}.0;
      vec2 dy = dFdy(vUv) * ${SIZE}.0;
      leaf.a *= 1.0 + max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy)))) * 0.3;
      alpha = clamp((leaf.a - 0.42) / max(fwidth(leaf.a), 0.001) + 0.5, 0.0, 1.0);
      if (alpha < 0.1) discard;
      vec3 n = normalize(vFacing);
      c = leaf.rgb * vPaint * leafLight(n, sunlit(vSpot, n));`,
  });
}

/** 미리 찍어 둔 나무 그림. 보는 사람 쪽으로 세우고, 보는 방향에 맞는 그림을 고른다. */
function pictureSkin(light: Light, { color, bend, extent }: Pictures): Material {
  return daylit(light, {
    side: DoubleSide,
    alphaToCoverage: true,
    vertexColors: false,
    uniforms: { colorMap: { value: color }, bendMap: { value: bend }, extent: { value: extent } },
    vertexHead: `
      ${PLANTED}
      #ifdef PLAIN
      float sunlit(vec3 spot, vec3 n) {
        return 1.0;
      }
      #else
      ${SHADOWS}
      #endif
      uniform vec2 extent[${TREES.length}];
      varying vec2 vUv;
      varying vec2 vTurn;
      varying float vLit;`,
    vertexBody: `
      vec2 way = normalize(cameraPosition.xy - place.xy);
      float view = mod(floor((atan(way.y, way.x) - trait.x) * ${(VIEWS / Math.PI / 2).toFixed(5)} + 0.5), ${VIEWS}.0);
      vec2 size = extent[int(trait.z + 0.5)] * place.w;
      spot = place.xyz + vec3(vec2(-way.y, way.x) * position.x * 2.0 * size.x, position.y * size.y);
      vUv = (vec2(view, trait.z) + ${MARGIN} + vec2(position.x + 0.5, position.y) * ${(1 - MARGIN * 2).toFixed(3)}) / vec2(${VIEWS}.0, ${TREES.length}.0);
      vTurn = vec2(cos(trait.x), sin(trait.x));
      // 제 그림자에 묻히지 않게 해가 있는 쪽으로 비켜서 살핀다.
      vLit = sunlit(place.xyz + vec3(0.0, 0.0, size.y * 0.6) + ${glsl(sunDirection().toArray())} * size.x * 1.7, vec3(0.0));
      paint = ${TINT};`,
    head: `uniform sampler2D colorMap;\nuniform sampler2D bendMap;\nvarying vec2 vUv;\nvarying vec2 vTurn;\nvarying float vLit;\n${LEAFY}`,
    body: `
      vec4 leaf = texture2D(colorMap, vUv);
      #ifdef PLAIN
      if (leaf.a < 0.5) discard;
      #else
      alpha = clamp((leaf.a - 0.5) / max(fwidth(leaf.a), 0.001) + 0.5, 0.0, 1.0);
      if (alpha < 0.1) discard;
      #endif
      vec3 n = texture2D(bendMap, vUv).xyz * 2.0 - 1.0;
      n = normalize(vec3(vTurn.x * n.x - vTurn.y * n.y, vTurn.y * n.x + vTurn.x * n.y, n.z));
      c = leaf.rgb * vPaint * leafLight(n, vLit);`,
  });
}

/** 먼 나무 하나가 땅에 드리운 그늘의 자리. 언덕 위 나무는 그리지 않는다. */
const SHADE = `
  float wide = trait.z > ${TREES.indexOf('bush')}.0 - 0.5 ? 0.5 : 1.0;
  spot = vec3(place.xy + (vec2(${SUN[0]}, ${SUN[1]}) * 3.6 + position.xy * vec2(3.8, 4.4)) * wide * place.w, abs(place.z) < 0.1 ? 0.0 : 1e6);`;

/** 그림자 지도에 깊이만 남기는 나무와 가로등 */
const casterSkin = (leaves: Texture | null): Material =>
  new ShaderMaterial({
    side: DoubleSide,
    colorWrite: false,
    uniforms: { leafMap: { value: leaves } },
    vertexShader: `
      ${PLANTED}
      varying vec2 vUv;
      void main() {
        vUv = ${leaves ? 'uv' : 'vec2(0.0)'};
        gl_Position = projectionMatrix * (viewMatrix * vec4(place.xyz + turned(position) * place.w, 1.0));
      }`,
    fragmentShader: `
      uniform sampler2D leafMap;
      varying vec2 vUv;
      void main() {
        ${leaves ? 'if (texture2D(leafMap, vUv).a < 0.42) discard;' : ''}
        gl_FragColor = vec4(1.0);
      }`,
  });

interface Pictures {
  /** 잎 색과 있는 정도 */
  color: Texture;
  /** 면이 보는 쪽 */
  bend: Texture;
  /** 종류마다 반쪽 폭과 높이(m) */
  extent: Vector2[];
}

/** 나무를 여덟 방향에서 찍어 한 장에 늘어놓는다. 가로가 방향, 세로가 종류이다. */
function pictures(renderer: WebGLRenderer, shapes: BufferGeometry[], leaves: Texture): Pictures {
  const extent = shapes.map((shape) => {
    const p = shape.getAttribute('position');
    const size = new Vector2();
    for (let i = 0; i < p.count; i++) size.set(Math.max(size.x, Math.hypot(p.getX(i), p.getY(i))), Math.max(size.y, p.getZ(i)));
    return size;
  });
  const shot = (paint: string) =>
    new ShaderMaterial({
      side: DoubleSide,
      vertexColors: true,
      uniforms: { leafMap: { value: leaves } },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vFacing;
        varying vec3 vPaint;
        void main() {
          vUv = uv;
          vFacing = normal;
          vPaint = ${PAINT};
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform sampler2D leafMap;
        varying vec2 vUv;
        varying vec3 vFacing;
        varying vec3 vPaint;
        void main() {
          vec4 leaf = texture2D(leafMap, vUv);
          if (leaf.a < 0.42) discard;
          gl_FragColor = vec4(${paint}, 1.0);
        }`,
    });
  const scene = new Scene();
  const meshes = shapes.flatMap((shape, kind) =>
    Array.from({ length: VIEWS }, (_, view) => {
      const mesh = new Mesh(shape);
      mesh.matrixAutoUpdate = false;
      mesh.matrix
        .makeTranslation(0, view + 0.5, kind + MARGIN)
        .multiply(new Matrix4().makeScale(1, (0.5 - MARGIN) / extent[kind].x, (1 - MARGIN * 2) / extent[kind].y))
        .multiply(new Matrix4().makeRotationZ((-view * Math.PI * 2) / VIEWS));
      scene.add(mesh);
      return mesh;
    }),
  );
  const camera = new OrthographicCamera(0, VIEWS, TREES.length, 0, 1, 100);
  camera.position.set(50, 0, 0);
  camera.up.set(0, 0, 1);
  camera.lookAt(0, 0, 0);

  const before = renderer.getClearColor(new Color());
  const shoot = (paint: string, back: [number, number, number], colorSpace: string): Texture => {
    const target = new WebGLRenderTarget(VIEWS * FRAME, TREES.length * FRAME, {
      samples: 4,
      generateMipmaps: true,
      magFilter: LinearFilter,
      minFilter: LinearMipmapLinearFilter,
    });
    target.texture.colorSpace = colorSpace;
    const material = shot(paint);
    for (const mesh of meshes) mesh.material = material;
    renderer.setRenderTarget(target);
    // 비어 있는 곳에도 잎과 비슷한 색을 깔아 둬야 줄여 볼 때 가장자리가 검게 물들지 않는다.
    renderer.state.buffers.color.setClear(...back, 0, false);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    material.dispose();
    return target.texture;
  };
  const result = {
    extent,
    color: shoot('leaf.rgb * vPaint', [0.07, 0.12, 0.03], SRGBColorSpace),
    bend: shoot('normalize(vFacing) * 0.5 + 0.5', [0.5, 0.5, 0.8], NoColorSpace),
  };
  renderer.setClearColor(before);
  return result;
}

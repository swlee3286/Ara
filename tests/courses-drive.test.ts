/**
 * 4단계 완료 기준: 코스 100개를 자동 생성해 모두 끝까지 갈 수 있음.
 * 키보드만 누르는 로봇이 안내를 들으며 신호와 일시정지, 제한속도를 지켜 달리고, 도착 지점에 차를 세워 시동까지 끈다.
 */
import { readFileSync } from 'node:fs';
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { Starts } from '../src/car/start';
import { Surface } from '../src/car/surface';
import { Courses, spaced } from '../src/course/course';
import { Guide } from '../src/course/guide';
import { Router } from '../src/course/route';
import { standOf } from '../src/map/goalpost';
import { beside } from '../src/map/posts';
import { buildShapes } from '../src/map/shapes';
import { treeShape } from '../src/map/trees';
import type { MapData } from '../src/map/types';
import { planSignals } from '../src/traffic/signals';
import { HUNDRED, hundred } from './hundred';
import { Lawful, limitsOn, linesOn } from './lawful';
import { drive } from './robot';

const map: MapData = JSON.parse(readFileSync(new URL('../map.json', import.meta.url), 'utf8'));
const router = new Router(map);
const starts = new Starts(map);
const signals = planSignals(map);
const shapes = buildShapes(map);
const ground = new Surface(shapes.roads, shapes.terrain, shapes.walls);
const { list } = hundred(new Courses(router, starts), starts);

/** 안내를 새로 고치는 간격(초) */
const EVERY = 0.2;

/** 코스 하나를 달리고, 잘못된 것을 모두 적는다. */
function run({ number, start, goal, route }: (typeof list)[number], clock: number): { wrong: string[]; distance: number } {
  const wrong: string[] = [];
  const said: string[] = [];
  let arrived = 0;
  const guide = new Guide(router, shapes.roads, (text) => said.push(text), () => arrived++);
  guide.follow(goal, route, start);
  const law = new Lawful(linesOn(map, signals, route), clock);
  const top = limitsOn(map, route);
  let [wait, fast] = [0, 0];
  const trip = drive(ground, start, route.path, {
    top,
    stop: law.stop,
    limit: 2400,
    park: true,
    watch: (car, dt, s) => {
      fast = Math.max(fast, (car.speed - top(s)) * 3.6);
      wait += dt;
      if (wait < EVERY - 0.01) return;
      guide.update(car, wait);
      wait = 0;
    },
  });
  if (trip.bump) wrong.push(`부딪힘: ${trip.bump}`);
  if (!trip.parked) wrong.push(`도착 지점에 세우지 못함: ${Math.round(trip.distance)}m, ${Math.round(trip.seconds)}초`);
  if (trip.off > 1.2) wrong.push(`차로에서 ${trip.off.toFixed(1)}m 벗어남: ${trip.worst}`);
  if (fast > 3) wrong.push(`제한속도보다 ${fast.toFixed(0)}km/h 빠름`);
  wrong.push(...law.broken.map((what) => `신호 어김: ${what}`));
  // 길을 따라갔으므로 돌아가는 길을 찾을 까닭이 없다.
  wrong.push(...said.filter((text) => /돌아가/.test(text)));
  if (arrived !== 1 || !said.at(-1)?.startsWith('도착 지점입니다.')) wrong.push(`도착했다고 ${arrived}번 알림, 마지막 말: ${said.at(-1)}`);
  return { wrong: wrong.map((what) => `${spaced(number)} ${what}`), distance: trip.distance };
}

it('코스 100개를 모두 신호와 제한속도를 지키며 끝까지 달리고, 도착 지점에 차를 세운다', () => {
  expect(new Set(list.map((c) => c.number)).size).toBe(HUNDRED);
  const trips = list.map((course, i) => run(course, i * 17));
  expect(trips.flatMap((t) => t.wrong)).toEqual([]);
  expect(trips.reduce((sum, t) => sum + t.distance, 0)).toBeGreaterThan(350_000);
}, 90_000);

it('도착 표지가 가로수와 겹치지 않고, 다가가는 운전석에서 나뭇잎이나 기둥에 가리지 않는다', () => {
  const [shape, skin] = [treeShape('street', true), new MeshBasicMaterial({ side: DoubleSide })];
  const plants = [...shapes.plants.map.values()].flatMap(({ value }) => value.street);
  const hidden = list.filter(({ route, goal }) => {
    const { road, dir, s1 } = route.legs.at(-1)!;
    const { p, way } = standOf(map, shapes.walls, shapes.plants, { road, dir, s: s1 });
    if (shapes.walls.hit({ x: p[0], y: p[1], z: 0, heading: way, front: 0.2, back: 0.2, side: 0.8 })) return true;
    const trees = plants
      .filter(({ x, y }) => Math.hypot(x - goal.p[0], y - goal.p[1]) < 30)
      .map(({ x, y, z, size, turn }) => {
        const tree = new Mesh(shape, skin);
        tree.position.set(x, y, z);
        tree.rotation.z = turn;
        tree.scale.setScalar(size);
        tree.updateMatrixWorld();
        return tree;
      });
    // 도착 지점 12m 앞 운전석에서 판의 왼쪽, 가운데, 오른쪽을 본다.
    const eye = new Vector3(...beside(map.roads[road], dir, s1 - dir * 12, -1.95, map.laneWidth).p, 1.25);
    const seen = [-0.6, 0, 0.6].filter((u) => {
      const to = new Vector3(p[0] + Math.sin(way) * u, p[1] - Math.cos(way) * u, 1.65).sub(eye);
      return !new Raycaster(eye, to.clone().normalize(), 0, to.length() - 0.1).intersectObjects(trees).length;
    });
    return seen.length < 2;
  });
  expect(hidden.map((c) => spaced(c.number))).toEqual([]);
});

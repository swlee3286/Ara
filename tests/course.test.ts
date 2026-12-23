/** 네비게이션: 찾은 길이 지도의 규칙을 지키는지, 제때 제대로 말하는지, 길을 벗어나면 다시 찾는지 확인한다. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Starts, type Start } from '../src/car/start';
import { Guide, type Goal } from '../src/course/guide';
import { Router, type Route } from '../src/course/route';
import { along, bezier, dist, nearest, wrapAngle } from '../src/map/geom';
import { random } from '../src/map/random';
import { speedParts } from '../src/map/marks';
import { buildShapes } from '../src/map/shapes';
import { Surface } from '../src/car/surface';
import type { MapData, Pt, Pt3 } from '../src/map/types';
import { drive } from './robot';

const map: MapData = JSON.parse(readFileSync(new URL('../map.json', import.meta.url), 'utf8'));
const { roads, lanes, junctions } = map;
const router = new Router(map);
const shapes = buildShapes(map);
const index = shapes.roads;
const starts = new Starts(map);

const spotOf = (s: Start) => router.spotAt(roads[s.road], nearest(roads[s.road].pts, [s.x, s.y]).s, [s.x, s.y], s.heading);
const goalOf = (s: Start): Goal => ({ road: s.road, s: nearest(roads[s.road].pts, [s.x, s.y]).s, p: [s.x, s.y], name: '' });
const label = (s: Start) => `${roads[s.road].name || s.road} (${Math.round(s.x)}, ${Math.round(s.y)})`;

/** 서로 오갈 수 있는 두 곳을 고르게 고른다. */
const pairs = (() => {
  const r = random(41);
  const list: { a: Start; b: Start; route: Route }[] = [];
  const spot = () => starts.near([(r() * 2 - 1) * 1900, (r() * 2 - 1) * 2000] as Pt)!;
  while (list.length < 150) {
    const [a, b] = [spot(), spot()];
    if (dist([a.x, a.y], [b.x, b.y]) < 250) continue;
    const route = router.find(spotOf(a), goalOf(b), '도착할 곳');
    // 지도에서 다른 길과 이어지지 않은 토막은 뺀다.
    if (route) list.push({ a, b, route });
    else expect(router.reach(spotOf(a)).has(`${b.road}:1`) || router.reach(spotOf(a)).has(`${b.road}:-1`), `${label(a)} → ${label(b)}`).toBe(false);
  }
  return list;
})();

/** 길을 따라 달리며 들은 말을 모은다. */
function ride(guide: Guide, path: readonly Pt3[], from: number, to: number, speed: number, said: { text: string; at: number }[], heard: string[]): void {
  const dt = 0.2;
  for (let d = from; d < to; d += speed * dt) {
    const { p, heading } = along(path, d);
    guide.update({ x: p[0], y: p[1], z: p[2], heading }, dt);
    for (const text of heard.splice(0)) said.push({ text, at: d });
  }
}

describe('길 찾기', () => {
  it('차로와 차로를 잇는 길로만 이어지고 목적지에서 끝난다', () => {
    for (const { a, b, route } of pairs) {
      const name = `${label(a)} → ${label(b)}`;
      const { legs, path, length } = route;
      legs.forEach((leg, i) => {
        const next = legs[i + 1];
        if (!next) return;
        if (!leg.turn) {
          // 길 끝에서 돌아 나온다.
          expect([next.road, next.dir], name).toEqual([leg.road, -leg.dir]);
          const road = roads[leg.road];
          expect(['end', 'edge'], name).toContain(junctions[leg.dir === 1 ? road.to : road.from].kind);
          return;
        }
        const [from, to] = [lanes[leg.turn.from], lanes[leg.turn.to]];
        expect([from.road, from.dir, from.index], name).toEqual([leg.road, leg.dir, leg.leave]);
        expect([to.road, to.dir, to.index], name).toEqual([next.road, next.dir, next.enter]);
      });
      expect(dist(path[0], [a.x, a.y]), name).toBeLessThan(2);
      expect(nearest(roads[b.road].pts, path[path.length - 1]).d, name).toBeLessThan(20);
      expect(dist(path[path.length - 1], [b.x, b.y]), name).toBeLessThan(25);
      expect(legs[legs.length - 1].to, name).toBeCloseTo(length, 3);
      for (const [i, leg] of legs.entries()) if (i) expect(leg.from, name).toBeGreaterThanOrEqual(legs[i - 1].to);
    }
  });

  it('도로 사이가 끊기지 않고, 턱없이 돌아가지 않는다', () => {
    let far = 0;
    for (const { a, b, route } of pairs) {
      route.legs.slice(1).forEach((leg, i) => expect(leg.from - route.legs[i].to, `${label(a)} → ${label(b)}`).toBeLessThan(75));
      if (route.length > 6 * dist([a.x, a.y], [b.x, b.y]) + 1500) far++;
    }
    expect(far).toBeLessThan(4);
  });

  it('좌회전, 우회전이라고 알리는 곳에서 길이 정말 그쪽으로 꺾인다', () => {
    const count = { left: 0, right: 0 };
    for (const { route } of pairs) {
      for (const step of route.steps) {
        if (step.kind !== 'left' && step.kind !== 'right') continue;
        const next = route.legs[step.leg + 1];
        const bend = wrapAngle(along(route.path, next.from + 4).heading - along(route.path, Math.max(0, step.at - 4)).heading);
        expect(Math.sign(bend), `${junctions[step.junction].name} ${step.kind}`).toBe(step.kind === 'left' ? 1 : -1);
        expect(step.lanes.length).toBeGreaterThan(0);
        expect(step.lanes.every((l) => step.ways[l].length > 0)).toBe(true);
        count[step.kind]++;
      }
    }
    expect(Math.min(count.left, count.right)).toBeGreaterThan(80);
  });
});

describe('안내', () => {
  it('달리던 길에서 옆길로 빠지는 곳은 조금만 꺾여도 알려 준다', () => {
    let count = 0;
    for (const { a, b, route } of pairs) {
      route.legs.forEach(({ road, dir, turn }, i) => {
        const next = route.legs[i + 1];
        if (!turn || !next || !roads[next.road].link || roads[road].link) return;
        const stays = map.turns.some((t) => lanes[t.from].road === road && lanes[t.from].dir === dir && lanes[t.to].road !== next.road);
        if (!stays) return;
        expect(route.steps.find((s) => s.leg === i)?.kind, `${label(a)} → ${label(b)} ${road}→${next.road}`).toMatch(/left|right|exit/i);
        count++;
      });
    }
    expect(count).toBeGreaterThan(10);
  });

  it('꺾기 300m 전과 100m 전에 미리 말하고, 도착하면 마친다', () => {
    let [far, near] = [0, 0];
    for (const { a, b, route } of pairs.slice(0, 70)) {
      const name = `${label(a)} → ${label(b)}`;
      const heard: string[] = [];
      const said: { text: string; at: number }[] = [];
      let arrived = 0;
      const guide = new Guide(router, index, (t) => heard.push(t), () => arrived++);
      expect(guide.begin({ ...goalOf(b), name: '도착할 곳' }, a), name).toBe(true);
      ride(guide, route.path, 0, route.length, 11, said, heard);
      expect(said.some(({ text }) => /다시 찾/.test(text)), `${name} 길을 따라갔는데 다시 찾았다`).toBe(false);
      expect(arrived, name).toBe(1);
      expect(said.at(-1)!.text, name).toBe('목적지에 도착했습니다. 안내를 마칩니다.');
      expect(said[0].text, name).toMatch(/^안내를 시작합니다\. /);
      route.steps.forEach((step, i) => {
        if (step.kind !== 'left' && step.kind !== 'right') return;
        const begin = i ? route.steps[i - 1].at + 40 : 0;
        const word = step.kind === 'left' ? '좌회전입니다' : '우회전입니다';
        // 교차로를 지나는 동안 잰 거리는 굽은 만큼 조금 어긋난다.
        const first = said.find(({ text, at }) => text.includes(word) && step.at - at < 303 && step.at - at > 275);
        if (step.at - begin > 330) {
          expect(first?.text, `${name} ${Math.round(step.at)}m`).toMatch(/^(안내를 시작합니다\. )?300미터 앞 .+에서 (좌|우)회전입니다\./);
          far++;
        }
        if (step.at - begin > 330 || (step.at - begin > 160 && step.at - begin < 290)) {
          const call = said.find(({ text, at }) => text.includes(word) && step.at - at <= 103 && step.at - at > 30);
          expect(call?.text, `${name} ${Math.round(step.at)}m`).toMatch(/(\d+0미터 앞) .+에서 (좌|우)회전입니다\./);
          near++;
        }
      });
    }
    expect(Math.min(far, near)).toBeGreaterThan(60);
  });

  it('키보드로 몰아도 길을 놓치지 않고 도착까지 안내한다', () => {
    const ground = new Surface(shapes.roads, shapes.terrain, shapes.walls);
    let tried = 0;
    for (const { a, b, route } of pairs) {
      if (tried >= 25) break;
      // 로봇은 한 번에 돌 수 없는 좁은 곳에서 앞뒤로 움직여 돌리지 못한다.
      if (route.length > 5000 || route.steps.some((s) => s.kind === 'back' || s.kind === 'uturn')) continue;
      const name = `${label(a)} → ${label(b)}`;
      const said: string[] = [];
      let arrived = 0;
      const guide = new Guide(router, index, (t) => said.push(t), () => arrived++);
      guide.begin(goalOf(b), a);
      let wait = 0;
      const trip = drive(ground, a, route.path, { top: 13, limit: 1200, watch: (car, dt) => {
        wait += dt;
        if (wait < 0.2) return;
        guide.update(car, wait);
        wait = 0;
      } });
      expect(trip.bump, name).toBeNull();
      expect(said.filter((t) => /다시 찾|가는 길이 없/.test(t)), name).toEqual([]);
      expect(arrived, name).toBe(1);
      tried++;
    }
    expect(tried).toBe(25);
  });

  it('다른 길로 벗어나면 30m 안에 새 길을 찾아 다시 안내한다', () => {
    let tried = 0;
    for (const { a, b, route } of pairs) {
      if (tried >= 40) break;
      const step = route.steps.find((s) => s.kind === 'left' || s.kind === 'right');
      const leg = step && route.legs[step.leg];
      if (!leg?.turn || roads[leg.road].link) continue;
      // 돌아야 할 곳에서 곧장 간다.
      const lane = lanes.find((l) => l.road === leg.road && l.dir === leg.dir && map.turns.some((t) => t.from === l.id && t.kind === 'straight' && t.junction === leg.turn!.junction));
      const turn = lane && map.turns.find((t) => t.from === lane.id && t.kind === 'straight');
      const on = turn && lanes[turn.to];
      if (!lane || !turn || !on || roads[on.road].length < 90 || route.legs.some((l) => l.road === on.road && l.dir === on.dir)) continue;
      const heard: string[] = [];
      const said: { text: string; at: number }[] = [];
      const guide = new Guide(router, index, (t) => heard.push(t));
      guide.begin({ ...goalOf(b), name: '' }, a);
      ride(guide, route.path, 0, leg.to, 10, said, heard);
      const astray = [...bezier(lane.pts[lane.pts.length - 1], turn.ctrl, on.pts[0], 10), ...on.pts.slice(1)];
      const inside = dist(lane.pts[lane.pts.length - 1], on.pts[0]);
      said.length = 0;
      ride(guide, astray, 0, inside + 60, 8, said, heard);
      const name = `${label(a)} → ${label(b)}`;
      const again = said.find(({ text }) => /다시 찾|가는 길이 없/.test(text));
      expect(again, name).toBeDefined();
      expect(again!.at, name).toBeLessThan(inside + 32);
      if (/다시 찾/.test(again!.text)) {
        expect(guide.route!.legs[0].road, name).toBe(on.road);
        // 새 길을 따라가면 도착한다.
        const rest = guide.route!;
        ride(guide, rest.path, guide.progress, rest.length, 11, said, heard);
        expect(said.at(-1)!.text, name).toMatch(/도착했습니다/);
      }
      tried++;
    }
    expect(tried).toBeGreaterThan(20);
  });

  it('똑바로 가는 동안 제한속도가 낮아지는 곳은 미리 말한다', () => {
    let count = 0;
    for (const { a, b, route } of pairs.slice(0, 70)) {
      const name = `${label(a)} → ${label(b)}`;
      const heard: string[] = [];
      const said: { text: string; at: number }[] = [];
      const guide = new Guide(router, index, (t) => heard.push(t));
      guide.begin({ ...goalOf(b), name: '도착할 곳' }, a);
      ride(guide, route.path, 0, route.length, 11, said, heard);
      const calls = said.filter(({ text }) => /앞부터 (어린이보호구역입니다|제한속도가)/.test(text));
      let last = { speed: 0, school: false };
      /** 돌고 나온 자리와 앞에서 낮아진 자리. 이만큼은 지나야 다시 미리 말할 틈이 있다. */
      let busy = 0;
      for (const { from, to, s0, s1, road, turn } of route.legs) {
        for (let d = from; d < to; d += 2) {
          const s = s0 + ((s1 - s0) * (d - from)) / (to - from);
          const part = speedParts(roads[road]).find((p) => s >= p.from && s <= p.to)!;
          const now = { speed: part.speed, school: roads[road].zones.some(([x, y]) => s >= x && s <= y) };
          if (last.speed && (now.speed <= last.speed - 10 || (now.school && !last.school))) {
            if (d - busy > 150 && route.length - d > 60) {
              const call = calls.find(({ at }) => d - at < 158 && d - at > 30);
              expect(call?.text, `${name} ${Math.round(d)}m`).toContain(now.school ? '어린이보호구역' : `시속 ${now.speed}킬로미터입니다`);
              count++;
            }
            busy = d;
          }
          last = now;
        }
        if (turn && turn.kind !== 'straight' && turn.kind !== 'merge') busy = to + 20;
      }
    }
    expect(count).toBeGreaterThan(40);
  });

  it('도로의 제한속도를 알려 주고, 어린이보호구역에 들어서면 말한다', () => {
    const heard: string[] = [];
    const guide = new Guide(router, index, (t) => heard.push(t));
    const road = roads.find((r) => !r.link && r.zones.length === 1 && r.zones[0][0] > 60 && r.zones[0][1] - r.zones[0][0] > 40 && r.lanes[0] > 0 && r.spans.every((p) => p.speed > 30))!;
    const lane = lanes.find((l) => l.road === road.id && l.dir === 1)!;
    const limits: number[] = [];
    for (let s = 2; s < road.zones[0][0] + 20; s += 2) {
      const { p, heading } = along(lane.pts, s);
      guide.update({ x: p[0], y: p[1], z: p[2], heading }, 0.2);
      limits.push(guide.limit);
    }
    expect(limits[0]).toBeGreaterThan(30);
    expect(limits.at(-1)).toBe(30);
    expect(guide.school).toBe(true);
    const school = '어린이보호구역입니다. 시속 30킬로미터 이하로 달리세요.';
    // 들어서기 전에 한 번만 미리 말한다.
    expect(heard).toEqual([expect.stringMatching(/^(\d+미터|바로) 앞부터 어린이보호구역입니다\. 시속 30킬로미터 이하로 달리세요\.$/)]);
    // 보호구역 안에서 안내를 시작하면 길을 먼저 말하고 조금 있다가 말한다.
    const [at, end] = [along(lane.pts, road.zones[0][0] + 10), along(lane.pts, Infinity)];
    const inside = { x: at.p[0], y: at.p[1], z: at.p[2], heading: at.heading };
    const goal = [...router.reach(router.spotAt(road, road.zones[0][0] + 10, [inside.x, inside.y], inside.heading))].map((k) => Number(k.split(':')[0])).find((id) => dist(roads[id].pts[0], end.p) > 900)!;
    const again = new Guide(router, index, (t) => heard.push(t));
    expect(again.begin({ road: goal, s: roads[goal].length / 2, p: [0, 0], name: '' }, inside)).toBe(true);
    heard.length = 0;
    for (let i = 0; i < 40; i++) again.update(inside, 0.2);
    expect(heard).toEqual([expect.stringMatching(/^안내를 시작합니다/), school]);
  });
});

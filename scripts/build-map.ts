/** map.osm, overrides.json, extras.json을 읽어 map.json(게임용)과 map-review.json(확인 화면용)을 만든다. */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { convert } from './map/convert';
import { parseExtras } from './map/extras';
import { parseOverrides } from './map/overrides';

const path = (name: string) => fileURLToPath(new URL(`../${name}`, import.meta.url));

const { map, review } = convert(
  readFileSync(path('map.osm'), 'utf8'),
  parseOverrides(readFileSync(path('overrides.json'), 'utf8')),
  parseExtras(readFileSync(path('extras.json'), 'utf8')),
);
writeFileSync(path('map.json'), JSON.stringify(map));
writeFileSync(path('map-review.json'), JSON.stringify(review));

const count = (kind: string) => map.junctions.filter((j) => j.kind === kind).length;
console.log(`도로 ${map.roads.length}개, 교차로 ${count('cross')}개, 신호 교차로 ${map.junctions.filter((j) => j.signal).length}개`);
console.log(`건물 ${map.buildings.length}개, 버스정류장 ${map.busStops.length}개, 확인할 곳 ${review.checks.length}곳`);

/**
 * 셰이더가 윈도우에서도 그려지는 말로만 적혀 있는지 확인한다.
 *
 * 윈도우의 크롬과 엣지는 셰이더를 Direct3D의 말로 옮겨서 쓴다. 옮길 수 없는 말이 하나라도 있으면
 * 그 부분만 빠지는 것이 아니라 3D 화면이 통째로 하얗게 꺼진다. 리눅스와 맥에서는 멀쩡해서 알아채기 어렵다.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COMPARE } from '../src/map/light';

const folder = new URL('../src/', import.meta.url);
const sources = readdirSync(folder, { recursive: true, encoding: 'utf8' })
  .filter((name) => name.endsWith('.ts'))
  .map((name) => ({ name, text: readFileSync(new URL(name, folder), 'utf8').replace(COMPARE, '') }));

describe('윈도우에서도 그려지는 셰이더', () => {
  it('그림자 지도는 어디서나 closer()로만 읽는다', () => {
    const maps = new Set(sources.flatMap(({ text }) => [...text.matchAll(/sampler2DShadow\s+(\w+)/g)].map((m) => m[1])));
    expect(maps.size).toBeGreaterThan(1);
    const direct = sources.flatMap(({ name, text }) =>
      [...text.matchAll(/\b(texture\w*)\(\s*(\w+)/g)].filter((m) => maps.has(m[2]) && text.includes(`sampler2DShadow ${m[2]}`)).map((m) => `${name}: ${m[0]}`),
    );
    expect(direct).toEqual([]);
  });

  it('closer()는 꼭짓점 셰이더에서도 쓸 수 있는 말로 읽는다', () => {
    expect(COMPARE).toContain('textureGrad(map, q, vec2(0.0), vec2(0.0))');
    expect(COMPARE).not.toMatch(/textureLod\(/);
  });
});

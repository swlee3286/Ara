/** overrides.json: 추정값이 실제와 다를 때 손으로 고치는 파일 */
export interface RoadOverride {
  왕복차로?: number;
  한방향차로?: number;
  제한속도?: number;
}

export interface JunctionOverride {
  이름?: string;
  신호등?: boolean;
  유턴?: boolean;
  /** 신호등이 없는 교차로에서 작은 길에 일시정지 표지를 세울지 */
  일시정지?: boolean;
  /** 한 교차로로 묶을 다른 교차로 번호 */
  묶기?: string[];
}

export interface Overrides {
  도로: Record<string, RoadOverride>;
  구간: Record<string, RoadOverride>;
  교차로: Record<string, JunctionOverride>;
}

export const NO_OVERRIDES: Overrides = { 도로: {}, 구간: {}, 교차로: {} };

const count = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 12;
const flag = (v: unknown) => typeof v === 'boolean';
const ROAD_KEYS: Record<string, (v: unknown) => boolean> = {
  왕복차로: count,
  한방향차로: count,
  제한속도: (v) => typeof v === 'number' && v >= 10 && v <= 120,
};
const JUNCTION_KEYS: Record<string, (v: unknown) => boolean> = {
  이름: (v) => typeof v === 'string' && v !== '',
  신호등: flag,
  유턴: flag,
  일시정지: flag,
  묶기: (v) => Array.isArray(v) && v.every((id) => typeof id === 'string'),
};

/** 오타를 조용히 넘기지 않도록 모르는 항목이나 잘못된 값이 있으면 멈춘다. */
export function parseOverrides(text: string): Overrides {
  const raw = JSON.parse(text) as Record<string, unknown>;
  const out: Overrides = { 도로: {}, 구간: {}, 교차로: {} };
  for (const [section, entries] of Object.entries(raw)) {
    if (section === '설명') continue;
    if (!(section in out)) throw new Error(`overrides.json: "${section}"은(는) 모르는 항목입니다.`);
    const keys = section === '교차로' ? JUNCTION_KEYS : ROAD_KEYS;
    for (const [target, values] of Object.entries(entries as Record<string, Record<string, unknown>>)) {
      for (const [key, value] of Object.entries(values)) {
        if (!keys[key]?.(value)) {
          throw new Error(`overrides.json: ${section} "${target}"의 "${key}": ${JSON.stringify(value)}을(를) 쓸 수 없습니다.`);
        }
      }
      if ('왕복차로' in values && '한방향차로' in values) {
        throw new Error(`overrides.json: ${section} "${target}"에는 왕복차로와 한방향차로 중 하나만 적습니다.`);
      }
      (out[section as keyof Overrides] as Record<string, unknown>)[target] = values;
    }
  }
  return out;
}

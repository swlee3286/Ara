/** 벽과 땅에 붙이는 무늬 목록. 값은 무늬 하나가 덮는 크기(가로 m, 세로 m)이다. */
export const LAYERS = {
  plain: [1, 1],
  grass: [14, 14],
  soil: [12, 12],
  paving: [3, 3],
  asphalt: [7, 7],
  water: [18, 18],
  canopy: [26, 26],
  concrete: [6, 6],
  stone: [5, 5],
  blank: [6, 6],
  newFront: [9, 6],
  newBack: [9, 6],
  newBase: [9, 3],
  oldFront: [9, 6],
  oldBack: [9, 6],
  oldBase: [9, 3],
  shopBase1: [12, 3],
  shopBase2: [12, 3],
  shopBase3: [12, 3],
  shopFront1: [12, 6],
  shopFront2: [12, 6],
  shopFront3: [12, 6],
  board: [1, 1],
  shopBack: [9, 6],
  glass: [9, 6],
  brick: [7, 3],
  granite: [7, 3],
  villa: [7, 3],
  villaBase: [14, 3],
  metal: [12, 6],
  metalBase: [12, 6],
  school: [9, 3],
  public: [9, 6],
  other: [8, 3],
  raw: [9, 3],
  roof: [9, 9],
  sheet: [4, 4],
  signs: [4, 4],
} as const satisfies Record<string, readonly [number, number]>;

export type Layer = keyof typeof LAYERS;
export const LAYER_NAMES = Object.keys(LAYERS) as Layer[];

/** 땅에 까는 무늬. 목록의 맨 앞에 모여 있어 번호가 같다. */
export const GROUND_LAYERS = LAYER_NAMES.slice(0, LAYER_NAMES.indexOf('water') + 1);

const INDEX = new Map(LAYER_NAMES.map((name, i) => [name, i]));
export const layerIndex = (layer: Layer): number => INDEX.get(layer)!;

/** 1층 가게의 유리창 안 모습. shopBase 무늬 한 장에 세 칸씩 이 순서로 그려 둔다. */
export const ROOMS = ['eat', 'cafe', 'mart', 'clinic', 'office', 'beauty', 'wash', 'goods', 'empty'] as const;
export type Room = (typeof ROOMS)[number];

/** 가게의 업종과 이름, 간판 색. 지도에 이름이 없는 가게는 여기 있는 낱말로 이름을 짓는다. 실제 상표는 쓰지 않는다. */
import type { Room } from './layers';
import { rgb, type Rgb } from './mesh';
import type { Place, PlaceKind } from './types';
import type { Face } from './writing';

/** 이름에 붙이는 낱말: 음식점, 카페나 미용실, 학원이나 병원 */
const NAMES = {
  food: '원조 할매 시골 옛날 고향 큰집 장수 황금 명가 풍년 엄마손 이모네 전주 남도 속초 춘천 통영 종로 마포 동네 우리 장터 소문난 진미 삼대 한옥 일품 바다 참 별난',
  soft: '온 볕 담 오후 여유 모모 루나 소소 다온 하루 봄날 달빛 숲 라라 비비 온유 도담 나무 구름 마음 새벽 정원 소풍 노을 이음 아늑 단미',
  firm: '하나 우리 행복 미소 푸른 새봄 가온 한빛 소망 바른 희망 햇살 하늘 열린 튼튼 중앙 제일 대성 명문 으뜸 누리 이룸 밝은 늘푸른 참 큰나무 해냄 라온 마루 보람 다정 청솔 새롬',
} as const;
const LISTS = Object.fromEntries(Object.entries(NAMES).map(([key, words]) => [key, words.split(' ')])) as Record<keyof typeof NAMES, string[]>;

type Tint = 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'violet' | 'pink' | 'brown' | 'dark' | 'white';

const pairs = (...list: [board: string, ink: string][]): [Rgb, Rgb][] => list.map(([a, b]) => [rgb(a), rgb(b)]);
/** 색마다: 밝은 벽에 쓰는 글자색, 어두운 벽에 쓰는 글자색, 간판과 글자 색의 짝 */
const TINTS: Record<Tint, { light: Rgb; dark: Rgb; boards: [Rgb, Rgb][] }> = {
  red: { light: rgb('#bb2a22'), dark: rgb('#ff9c86'), boards: pairs(['#c8322b', '#ffffff'], ['#a8221f', '#ffe7a6'], ['#fbfaf6', '#c02a2a']) },
  orange: { light: rgb('#d4601a'), dark: rgb('#ffbe7a'), boards: pairs(['#ec7f22', '#ffffff'], ['#fff6e4', '#d2561a']) },
  yellow: { light: rgb('#a8730c'), dark: rgb('#ffe27a'), boards: pairs(['#f2c230', '#2a2320'], ['#fcd94a', '#a8221f'], ['#f6c728', '#1c4186']) },
  green: { light: rgb('#1f7a44'), dark: rgb('#b9ecb4'), boards: pairs(['#2c8a4b', '#ffffff'], ['#fbfaf6', '#1f7a44'], ['#2b5a41', '#f3ead2']) },
  blue: { light: rgb('#1c4f9c'), dark: rgb('#bcdcff'), boards: pairs(['#1f5fae', '#ffffff'], ['#fbfaf6', '#1c4f9c'], ['#17406f', '#ffffff'], ['#3d93cf', '#ffffff']) },
  violet: { light: rgb('#5f3a86'), dark: rgb('#dcc8ff'), boards: pairs(['#6a3f8f', '#ffffff'], ['#fbfaf6', '#6a3f8f']) },
  pink: { light: rgb('#b8406a'), dark: rgb('#ffc6d6'), boards: pairs(['#e0708f', '#ffffff'], ['#fbe8ee', '#b23a62']) },
  brown: { light: rgb('#6a452c'), dark: rgb('#f0dcb8'), boards: pairs(['#5a3d2b', '#f3e3c3'], ['#efe6d6', '#5a3d2b'], ['#7d5233', '#ffffff']) },
  dark: { light: rgb('#26292d'), dark: rgb('#ffffff'), boards: pairs(['#2b2d31', '#ffffff'], ['#33302e', '#f2d27a'], ['#23282c', '#f59a3c']) },
  white: { light: rgb('#30363c'), dark: rgb('#ffffff'), boards: pairs(['#fbfaf6', '#2a3037'], ['#f1efe8', '#24476f']) },
};

interface Trade {
  /** 이름 모양. % 자리에 지은 이름이 들어간다. */
  forms: string[];
  names: string[];
  /** 간판 아래의 작은 글씨 */
  small: string;
  /** 벽에서 튀어나온 작은 간판에 쓰는 두세 글자 */
  word: string;
  room: Room;
  tints: Tint[];
  face?: Face;
  /** 흔한 정도 */
  often: number;
}

/** 한 줄에 업종 하나: 흔한 정도 | 이름 모양 | 이름 낱말 | 작은 글씨 | 짧은 말 | 유리창 안 | 간판 색 | 글씨체 */
const read = (table: string): Trade[] =>
  table
    .trim()
    .split('\n')
    .map((line) => {
      const [often, forms, names, small, word, room, tints, face] = line.split('|').map((part) => part.trim());
      return {
        often: Number(often),
        forms: forms.split(', '),
        names: LISTS[names as keyof typeof LISTS],
        small,
        word,
        room: room as Room,
        tints: tints.split(' ') as Tint[],
        ...(face ? { face: face as Face } : {}),
      };
    });

const GROUND = read(`
  4 | %약국                     | firm | 처방 조제      | 약국   | clinic | green blue white
  4 | %편의점, 24시 편의점      | firm | 24시간         | 편의점 | mart   | blue green violet orange
  7 | 카페 %, % 커피, 커피 %    | soft | COFFEE         | 카페   | cafe   | brown dark white green
  3 | % 베이커리, %빵집         | soft | 매일 굽는 빵   | 빵     | cafe   | brown yellow orange
  9 | %부동산, %공인중개사      | firm | 매매 전세 월세 | 부동산 | office | blue yellow white red
  4 | %치킨, %통닭              | food | 포장 배달      | 치킨   | eat    | red yellow orange | heavy
  2 | %피자                     | soft | 방문 포장 할인 | 피자   | eat    | red green orange | heavy
  4 | %분식, % 떡볶이           | food | 떡볶이 순대 튀김 | 분식 | eat    | red yellow orange
  3 | %김밥                     | food | 포장 환영      | 김밥   | eat    | orange yellow green
  5 | %국밥, % 순대국, % 감자탕 | food | 24시 영업      | 국밥   | eat    | red dark brown yellow | brush
  4 | %칼국수, % 손만두, %냉면  | food | 직접 뽑은 면   | 국수   | eat    | brown white blue | brush
  5 | % 숯불갈비, %삼겹살, % 정육식당 | food | 생고기 전문 | 고기 | eat   | red dark brown | brush
  3 | %족발, % 보쌈             | food | 포장 배달      | 족발   | eat    | red yellow dark | brush
  2 | %횟집, % 수산             | food | 자연산 활어    | 회     | eat    | blue white | brush
  2 | %초밥                     | soft | 점심 특선      | 초밥   | eat    | dark red
  3 | %반점, %짜장              | food | 중화요리       | 중식   | eat    | red yellow | brush
  2 | %돈까스                   | soft | 수제 돈까스    | 돈까스 | eat    | yellow brown dark
  2 | % 쌀국수                  | soft | 베트남 음식    | 쌀국수 | eat    | green red
  2 | %마라탕                   | food | 마라샹궈 꿔바로우 | 마라 | eat   | red dark | heavy
  3 | %호프, % 포차, % 맥주     | food | 생맥주 안주    | 호프   | eat    | yellow dark red | heavy
  3 | %반찬                     | food | 매일 새로      | 반찬   | mart   | green yellow orange
  3 | %정육점, % 축산           | food | 한우 한돈      | 정육   | mart   | red white | heavy
  2 | %과일, %청과              | food | 당일 입고      | 과일   | mart   | green yellow orange | heavy
  2 | %떡집, %떡방앗간          | food | 주문 떡 답례 떡 | 떡    | mart   | brown violet white | brush
  3 | %마트, %슈퍼              | firm | 생필품 할인    | 마트   | mart   | red yellow blue green | heavy
  4 | %세탁소, % 세탁           | firm | 운동화 이불    | 세탁   | wash   | blue white
  2 | % 빨래방, 셀프 빨래방     | soft | 24시간 셀프    | 빨래방 | wash   | blue yellow green
  6 | % 헤어, %미용실, 헤어 %   | soft | HAIR           | 미용실 | beauty | dark pink violet white
  3 | % 네일, 네일 %            | soft | NAIL           | 네일   | beauty | pink violet white
  2 | %안경                     | firm | 시력 검사 렌즈 | 안경   | goods  | blue white red
  2 | %꽃집, % 플라워           | soft | FLOWER         | 꽃     | goods  | green pink white
  2 | %문구, %문방구            | firm | 복사 팩스      | 문구   | goods  | blue yellow green
  4 | 휴대폰 %, %통신           | firm | 번호이동 기기변경 | 휴대폰 | goods | violet red blue orange | heavy
  2 | %철물, %설비              | firm | 공구 전기 수도 | 철물   | goods  | blue yellow white
  2 | % 인테리어                | soft | 도배 장판 샷시 | 도배   | office | green dark blue
  2 | %동물병원                 | firm | 예방접종 수술  | 동물   | clinic | green blue
  2 | % 애견미용, 멍냥 %        | soft | 용품 호텔      | 애견   | beauty | yellow pink orange
  2 | % 아이스크림              | soft | 무인 할인점    | 할인   | mart   | blue pink yellow
  1 | %사진관                   | soft | 증명사진 여권사진 | 사진 | office | dark white
  1 | %옷수선                   | firm | 리폼 수선      | 수선   | wash   | white violet
  2 | % 의류, 옷가게 %          | soft | 신상 입고      | 옷     | goods  | pink dark white
  4 | 임대                      | firm | 상가 문의      | 임대   | empty  | white yellow | heavy
`);

const UPPER = read(`
  8 | % 영어학원, %어학원, % 영어 | firm | 초등 중등 고등 | 영어   | office | blue white yellow red
  8 | % 수학학원, % 수학        | firm | 내신 수능      | 수학   | office | blue green dark white
  3 | %국어논술, % 독서논술     | firm | 독서 글쓰기    | 논술   | office | green brown white
  2 | % 과학학원, % 코딩학원    | firm | 실험 교실      | 과학   | office | violet blue orange
  5 | %태권도, % 합기도         | firm | 어린이 성인    | 태권도 | office | red yellow blue white | heavy
  5 | %피아노, % 음악학원       | soft | 개인 지도      | 피아노 | office | violet pink dark white
  5 | % 미술학원, 아트 %        | soft | 유아 초등 입시 | 미술   | office | orange yellow green
  2 | % 발레                    | soft | 키즈 성인      | 발레   | office | pink violet white
  7 | %치과의원, %치과          | firm | 임플란트 교정  | 치과   | clinic | blue white green
  4 | %한의원                   | firm | 추나 침 한약   | 한의원 | clinic | green brown white | brush
  4 | %내과의원                 | firm | 건강검진 내시경 | 내과  | clinic | blue green white
  2 | %소아청소년과             | firm | 영유아 검진    | 소아과 | clinic | yellow green blue
  3 | %정형외과                 | firm | 물리치료 도수치료 | 정형외과 | clinic | blue green red
  2 | %피부과                   | firm | 레이저         | 피부과 | clinic | pink violet white
  2 | %안과                     | firm | 시력 교정      | 안과   | clinic | blue white
  2 | %이비인후과               | firm | 귀 코 목       | 이비인후과 | clinic | green blue white
  4 | % 스터디카페, %독서실     | firm | 24시간         | 독서실 | office | dark brown green white
  4 | % 필라테스, % 요가        | soft | 1대1 지도      | 요가   | office | violet dark pink white
  4 | % 헬스, % 휘트니스        | firm | PT GX          | 헬스   | office | dark red yellow | heavy
  3 | %PC방                     | soft | 24시간         | PC방   | office | blue dark red violet | heavy
  2 | %당구장                   | firm | 국제식 대대    | 당구   | office | green red dark | heavy
  3 | % 노래연습장, 코인노래 %  | soft | 최신곡         | 노래   | office | red violet pink | heavy
  4 | % 스크린골프, % 골프연습장 | firm | GOLF          | 골프   | office | green dark white
  2 | %법무사, %세무회계        | firm | 등기 상담      | 법무사 | office | white blue dark
  1 | %건축사사무소             | firm | 설계 감리      | 설계   | office | white dark
  2 | % 키즈카페                | soft | 생일 파티      | 키즈   | office | yellow orange pink
  2 | %교회                     | firm | 주일 예배      | 교회   | office | white blue
  2 | % 주간보호센터            | firm | 장기요양       | 요양   | office | green white
  3 | % 숯불갈비, % 샤브샤브    | food | 단체석 완비    | 고기   | eat    | red dark brown | brush
  3 | % 맥주, % 포차            | food | 단체석 완비    | 호프   | eat    | yellow dark red | heavy
`);

/** 가게 하나의 간판 */
export interface Shop {
  name: string;
  small: string;
  word: string;
  room: Room;
  board: Rgb;
  ink: Rgb;
  /** 띠 간판이나 벽에 바로 쓸 때의 글자색: 밝은 바탕, 어두운 바탕 */
  light: Rgb;
  dark: Rgb;
  face?: Face;
}

const pick = <T>(list: readonly T[], r: () => number): T => list[Math.floor(r() * list.length)];

function choose(list: readonly Trade[], r: () => number): Trade {
  let left = r() * list.reduce((sum, t) => sum + t.often, 0);
  return list.find((t) => (left -= t.often) < 0) ?? list[0];
}

/** 이름을 지어 가게 하나를 연다. */
export function inventShop(upstairs: boolean, r: () => number): Shop {
  const { forms, names, small, word, room, tints, face } = choose(upstairs ? UPPER : GROUND, r);
  const { light, dark, boards } = TINTS[pick(tints, r)];
  const [board, ink] = pick(boards, r);
  return { name: pick(forms, r).replace('%', pick(names, r)), small, word, room, board, ink, light, dark, face };
}

const KINDS: Record<PlaceKind, { room: Room; tints: Tint[] }> = {
  food: { room: 'eat', tints: ['red', 'green', 'yellow', 'dark', 'brown'] },
  store: { room: 'goods', tints: ['blue', 'violet', 'red', 'green', 'orange'] },
  medical: { room: 'clinic', tints: ['white', 'green', 'blue'] },
  office: { room: 'office', tints: ['white', 'blue'] },
  fuel: { room: 'office', tints: ['blue'] },
  public: { room: 'office', tints: ['white', 'blue'] },
  subway: { room: 'office', tints: ['blue'] },
};
const CAFE = /커피|카페|스타벅스|투썸|다방|베이커리|파리바게뜨|뚜레쥬르|도넛|밀크|빙수|디저트|케이크/;
const MART = /마트|슈퍼|편의점|프레시|^(CU|GS|세븐|이마트)/;

/** 지도에 이름이 있는 가게 */
export function namedShop({ name, kind }: Place, r: () => number): Shop {
  const { room, tints } = KINDS[kind];
  const { light, dark, boards } = TINTS[pick(tints, r)];
  const [board, ink] = pick(boards, r);
  return { name, small: '', word: name.slice(0, 4), room: CAFE.test(name) ? 'cafe' : MART.test(name) ? 'mart' : room, board, ink, light, dark };
}

/** 병원과 학원처럼 보통 위층에 드는 곳 */
export const livesUpstairs = ({ name, kind }: Place): boolean => (kind === 'medical' && !/약국|동물/.test(name)) || /학원|교습|독서실|스터디|교회|헬스|당구|PC|노래|골프/.test(name);

const HALLS = ['프라자', '프라자', '타워', '빌딩', '스퀘어', '상가', '메디컬'];
/** 상가 건물 이름 */
export const inventHall = (r: () => number): string => `${pick(LISTS.firm, r)}${pick(HALLS, r)}`;

/** 갈 방향 그림. 가로세로 24칸 안에 선으로 그린다. 화면 글자(SVG)와 차 안 화면(그림판)이 함께 쓴다. */
import type { StepKind } from '../course/route';
import type { TurnKind } from '../map/types';

const SVG = 'http://www.w3.org/2000/svg';

export const ICONS: Record<StepKind | 'straight', string> = {
  straight: 'M12 21V4.5M6 10.5l6-6 6 6',
  left: 'M17.5 21v-8a4 4 0 0 0-4-4H4.5M10 3.5L4.5 9l5.5 5.5',
  right: 'M6.5 21v-8a4 4 0 0 1 4-4h9M14 3.5L19.5 9l-5.5 5.5',
  uturn: 'M17.5 21V9.5a5 5 0 0 0-10 0V17M3 12.5L7.5 17l4.5-4.5',
  exitLeft: 'M17 21v-6.5a3 3 0 0 0-.9-2.1L7.5 4M14 4H7.5v6.5',
  exitRight: 'M7 21v-6.5a3 3 0 0 1 .9-2.1L16.5 4M10 4h6.5v6.5',
  back: 'M17.5 21V9.5a5 5 0 0 0-10 0V17M3 12.5L7.5 17l4.5-4.5',
  arrive: 'M6.5 21.5V3.5M6.5 4.5h12l-3.5 4 3.5 4h-12',
};

/** 차로 화살표. 여러 쪽으로 갈 수 있는 차로는 겹쳐 그린다. */
export const LANE_ICONS: Record<TurnKind, string> = {
  straight: 'M12 21.5V3.5M7.5 8L12 3.5 16.5 8',
  merge: 'M12 21.5V3.5M7.5 8L12 3.5 16.5 8',
  left: 'M12 21.5v-5a4 4 0 0 0-4-4H4M7.5 8.5l-4 4 4 4',
  right: 'M12 21.5v-5a4 4 0 0 1 4-4h4M16.5 8.5l4 4-4 4',
  uturn: 'M12 21.5V8.5a3.5 3.5 0 0 0-7 0V13M2 10.5L5 13.5l3-3',
};

/** 선으로 그린 그림. 앞의 것부터 겹쳐 그린다. */
export function icon(paths: readonly { d: string; dim?: boolean }[], width = 3): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  for (const { d, dim } of paths) {
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', d);
    path.setAttribute('stroke-width', String(width));
    if (dim) path.setAttribute('class', 'dim');
    svg.append(path);
  }
  return svg;
}

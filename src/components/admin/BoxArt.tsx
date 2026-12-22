import type { RefObject } from 'react';
import { outline, pane, folds, inks } from '../../lib/production/box';

export const boxViews = [
  ['Frente', '1041 1265 1347 1867'],
  ['Lateral', '4 1265 1037 1867'],
  ['Reverso', '3427 1265 1346 1867'],
  ['Desplegado', '0 0 4954 4401'],
] as const;
interface Props {
  svg: RefObject<SVGSVGElement | null>;
  view: number;
  ink: number;
  name: string;
  note: string;
  edition: string;
  image: string;
  scale: number;
  offset: number;
  vertical: number;
  number: string;
}
export default function BoxArt({
  svg,
  view,
  ink,
  name,
  note,
  edition,
  image,
  scale,
  offset,
  vertical,
  number,
}: Props) {
  const [x, y, width, height] = boxViews[view]![1].split(' ');
  const { main, text, accent } = inks[ink]!;
  const cream = '#fff4e1',
    plum = '#471332';
  const label = name.toUpperCase().trim() || 'TU NOMBRE';
  const fontSize = (s: string, w: number, max: number) =>
    Math.min(max, w / (Math.max(1, s.length) * 0.82));
  function logo(x: number, y: number, k: number, colour = text) {
    return (
      <g transform={`translate(${x} ${y}) scale(${k})`} fill={colour}>
        <text
          fontSize="182"
          stroke={colour}
          strokeWidth="10"
          strokeLinejoin="round"
          letterSpacing="-6"
        >
          MINIYO
        </text>
        <text y="76" fontSize="56" letterSpacing="2">
          by ImprimeArte
        </text>
      </g>
    );
  }
  function stars(x: number, y: number, k: number, color = cream) {
    return (
      <path
        transform={`translate(${x} ${y}) scale(${k})`}
        fill={color}
        d="M0 -46 Q6 -8 42 0 Q7 7 0 46 Q-6 7 -42 0 Q-6 -7 0 -46"
      />
    );
  }
  function scene(x: number, w: number) {
    return (
      <g transform={'translate(' + x + ' 1265)'}>
        <path fill={accent} d={`M0 1280 Q${w * 0.27} 1040 ${w * 0.54} 1280 T${w} 1170 V1867 H0Z`} />
        <path fill={cream} d={`M0 1470 C${w * 0.29} 1330 ${w * 0.64} 1630 ${w} 1415 V1867 H0Z`} />
        <path
          fill="#ba98ef"
          d={`M0 1825 Q${w * 0.26} 1670 ${w * 0.56} 1790 T${w} 1730 V1867 H0Z`}
        />
        <path fill="#ff7047" d={`M0 1775 Q${w * 0.24} 1890 ${w * 0.5} 1815 T${w} 1835 V1867 H0Z`} />
      </g>
    );
  }
  function character(x: number, y: number, w: number, h: number) {
    return <use href="#my-character" x={x} y={y} width={w} height={h} />;
  }
  return (
    <svg
      ref={svg}
      viewBox={boxViews[view]![1]}
      fontFamily="Arial, sans-serif"
      fontWeight="900"
      textAnchor="middle"
      aria-label="Plantilla de caja MINIYO"
      role="img"
    >
      <clipPath id="my-view">
        <rect x={x} y={y} width={width} height={height} />
      </clipPath>
      <g data-preview="" clipPath="url(#my-view)">
        <g data-art="">
          <defs>
            <clipPath id="my-sheet">
              <path clipRule="evenodd" d={outline + ' ' + pane} />
            </clipPath>
            <clipPath id="my-left">
              <rect x="1041" y="1610" width="650" height="1172" />
            </clipPath>
            <symbol id="my-character" viewBox="0 0 600 1000" preserveAspectRatio="xMidYMid meet">
              {image ? (
                <image href={image} width="600" height="1000" preserveAspectRatio="xMidYMid meet" />
              ) : (
                <g>
                  <rect x="116" y="124" width="418" height="566" rx="200" fill="#632e32" />
                  <path
                    stroke="#512046"
                    strokeWidth="97"
                    strokeLinecap="round"
                    d="M225 710V922 M375 710V922"
                  />
                  <path
                    stroke="#ffac7b"
                    strokeWidth="69"
                    strokeLinecap="round"
                    d="M220 538L105 693 M380 538L500 693"
                  />
                  <path fill="#ff7346" d="M202 442H398L465 787Q300 840 135 787Z" />
                  {stars(300, 630, 1.3)}
                  <rect x="24" y="52" width="552" height="458" rx="191" fill="#ffbc91" />
                  <path
                    d="M20 318 Q-4 0 320 12Q620 12 578 330Q482 254 400 139Q290 274 20 318"
                    fill="#582134"
                  />
                  <circle cx="181" cy="339" r="44" fill="#2c1425" />
                  <circle cx="419" cy="339" r="44" fill="#2c1425" />
                  <path d="M255 409 Q300 464 345 409Z" fill="white" />
                </g>
              )}
            </symbol>
          </defs>
          <g clipPath="url(#my-sheet)">
            <path d={outline} fill={main} />
            <rect x="4773" width="181" height="4401" fill="#fff" />
            <rect width="4954" height="1265" fill={cream} />
            <rect y="3132" width="4954" height="1269" fill={cream} />
            <rect x="1041" y="240" width="1347" height="1025" fill={main} />
            <g transform="rotate(180 1714 752)">
              {logo(1714, 740, 1.5)}
              {stars(1155, 521, 1.1)}
              {stars(2265, 917, 0.8)}
            </g>
            {scene(4, 1037)}
            {scene(1041, 1347)}
            {scene(2388, 1039)}
            {scene(3427, 1346)}
            {logo(524, 1505, 0.88)}
            {stars(160, 1725, 0.76)}
            {stars(874, 2389, 1.25)}
            {character(176, 1641, 700, 1100)}
            <text x="524" y="2945" fill={plum} fontSize={fontSize(label, 900, 103)}>
              {label}
            </text>
            {logo(1510, 1476, 1.04)}
            <rect x="1920" y="1350" width="411" height="135" rx="68" fill={text} />
            <text x="2126" y="1441" fontSize="65" fill={main}>
              {edition.toUpperCase()}
            </text>
            {stars(1192, 1662, 0.75)}
            <g clipPath="url(#my-left)">
              {character(
                1265 + offset - 215 * scale,
                2414 + vertical - 350 * scale,
                430 * scale,
                700 * scale
              )}
            </g>
            <text x="1714" y="2953" fill={plum} fontSize={fontSize(label, 1240, 126)}>
              {label}
            </text>
            {logo(2905, 1480, 0.9)}
            <text
              x="3271"
              y="2206"
              transform="rotate(90 3271 2206)"
              fill={text}
              fontSize={fontSize(label, 1080, 99)}
            >
              {label}
            </text>
            <text x="2905" y="2950" fill={plum} fontSize="91">
              Nº {number || '01'}
            </text>
            {logo(4099, 1490, 1.03)}
            {stars(3693, 1745, 1.5)}
            {stars(4500, 2444, 1.15)}
            {stars(4480, 1850, 0.75)}
            {stars(3640, 2440, 0.74)}
            {character(3749, 1650, 700, 1100)}
            <text
              x="4099"
              y="2923"
              fontSize={fontSize(note || 'Tu historia en miniatura', 1180, 78)}
              fill={plum}
            >
              {note || 'Tu historia en miniatura'}
            </text>
            <text x="4099" y="3006" fontSize="37" fill={plum} letterSpacing="3">
              PINTADA A MANO EN LA PALMA
            </text>
            {logo(1714, 3568, 1.14, plum)}
            <text x="1714" y="3857" fontSize="63" fill={plum}>
              imprimearte.es
            </text>
            <text x="1714" y="3970" fontSize="43" fill={plum}>
              Figura de colección · Resina pintada a mano
            </text>
            {stars(1250, 3780, 1, '#ff7047')}
            {stars(2174, 3780, 1, '#ff7047')}
          </g>
        </g>
        <g data-guides="" fill="none" strokeWidth="3" strokeLinejoin="round">
          <path id="corte" stroke="#d41469" d={outline + ' ' + pane} />
          <path id="pliegues" stroke="#1c63cb" strokeDasharray="22 14" d={folds} />
          <path
            id="ranuras"
            stroke="#d41469"
            d="M1041 240h120 M2388 240h-120 M1041 4164h120 M2388 4164h-120"
          />
        </g>
      </g>
    </svg>
  );
}

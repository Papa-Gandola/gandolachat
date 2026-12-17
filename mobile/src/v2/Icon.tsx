import { Circle, Ellipse, G, Path, Rect, Svg } from "react-native-svg";

import { ICON_PATHS, IconName } from "./iconPaths";

// Линейная иконка нового интерфейса: тот же набор, что на десктопе
// (ICON_PATHS — SVG-разметка строкой), разбирается в примитивы
// react-native-svg. Сетка 24×24, обводка 1.75, скруглённые концы.
export type { IconName };

interface Props {
  name: IconName;
  size?: number;
  color: string;
  strokeWidth?: number;
}

type El = { tag: string; attrs: Record<string, string> };

const cache = new Map<string, El[]>();

function parse(markup: string): El[] {
  const hit = cache.get(markup);
  if (hit) return hit;
  const out: El[] = [];
  const re = /<(path|circle|rect|ellipse)\b([^>]*)\/>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(markup))) {
    const attrs: Record<string, string> = {};
    const ar = /([a-zA-Z-]+)="([^"]*)"/g;
    let a: RegExpExecArray | null;
    while ((a = ar.exec(m[2]))) attrs[a[1]] = a[2];
    out.push({ tag: m[1], attrs });
  }
  cache.set(markup, out);
  return out;
}

export function Icon({ name, size = 18, color, strokeWidth = 1.75 }: Props) {
  const els = parse(ICON_PATHS[name] ?? "");
  const common = {
    stroke: color,
    strokeWidth,
    fill: "none" as const,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <G>
        {els.map((e, i) => {
          const a = e.attrs;
          // rotate(a cx cy) у карт покера — react-native-svg понимает строку transform
          const tr = a.transform ? { transform: a.transform } : {};
          if (e.tag === "path") return <Path key={i} d={a.d} {...common} {...tr} />;
          if (e.tag === "circle") return <Circle key={i} cx={a.cx} cy={a.cy} r={a.r} {...common} {...tr} />;
          if (e.tag === "ellipse") return <Ellipse key={i} cx={a.cx} cy={a.cy} rx={a.rx} ry={a.ry} {...common} {...tr} />;
          return (
            <Rect key={i} x={a.x} y={a.y} width={a.width} height={a.height} rx={a.rx} {...common} {...tr} />
          );
        })}
      </G>
    </Svg>
  );
}

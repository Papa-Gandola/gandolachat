// Детализированные ёлки для «Ёлки» Гандолиума — чистая геометрия без React.
//
// Генератор детерминирован (свой LCG на тип), выдаёт список примитивов
// (path/line/rect/circle/ellipse) и градиенты; рисуют их обёртки: десктоп
// `XmasTree.tsx` (SVG в React), мобилка `screens/compendium/XmasTreeTab.tsx`
// (react-native-svg). Файл — КОПИЯ в обоих клиентах (как pokerAssist.ts):
// правишь один — правь второй. Система координат 300×400, ствол по
// центру x=150, земля y≈392. Хвойные — ярусы «лап» с зубчатым нижним краем
// и провисом к кончикам, тень под каждым ярусом, градиент, иголочная
// штриховка (одним path на ярус — на телефоне сотни элементов дорого) и
// снег «подушками» по кромке. `burned` переводит все цвета в пепельно-серые
// (1 января) — без CSS-фильтров, которых на нативе нет.

export type Prim =
  | { k: "path"; d: string; fill?: string; stroke?: string; sw?: number; op?: number; cap?: "round" | "butt"; ty?: number }
  | { k: "line"; x1: number; y1: number; x2: number; y2: number; stroke: string; sw: number; op?: number }
  | { k: "rect"; x: number; y: number; w: number; h: number; rx?: number; fill: string; stroke?: string; sw?: number }
  | { k: "circle"; cx: number; cy: number; r: number; fill: string; stroke?: string; sw?: number; op?: number }
  | { k: "ellipse"; cx: number; cy: number; rx: number; ry: number; fill: string; op?: number };

export type Grad = { id: string; x1: number; y1: number; x2: number; y2: number; stops: [number, string][] };

export type TreeArt = { grads: Grad[]; prims: Prim[] };

export const ART_W = 300;
export const ART_H = 400;
const CX = 150;
const GROUND = 392;

function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
const f1 = (n: number) => (Math.round(n * 10) / 10).toString();

// ---------- пепел ----------
function ash(hex: string): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const v = parseInt(m[1], 16);
  const r = (v >> 16) & 255, g = (v >> 8) & 255, b = v & 255;
  const l = Math.round((0.3 * r + 0.59 * g + 0.11 * b) * 0.55);
  const h = (x: number) => Math.max(0, Math.min(255, x)).toString(16).padStart(2, "0");
  return `#${h(l + 4)}${h(l)}${h(l - 2)}`;
}
function ashArt(a: TreeArt): TreeArt {
  const grads = a.grads.map((g) => ({ ...g, stops: g.stops.map(([o, c]) => [o, ash(c)] as [number, string]) }));
  const prims = a.prims.map((p) => {
    const q: any = { ...p };
    if (typeof q.fill === "string") q.fill = ash(q.fill);
    if (typeof q.stroke === "string") q.stroke = ash(q.stroke);
    return q as Prim;
  });
  return { grads, prims };
}

// ---------- хвойные ----------
type TierCfg = { y0: number; y1: number; W: number; sag: number; jag: number; step: number; fill: string; dark: string; snow: boolean };

function tier(r: () => number, out: Prim[], c: TierCfg) {
  const { y0, y1, W, sag, jag, step, fill, dark, snow } = c;
  const bottomY = (x: number) => y1 - sag * (1 - Math.pow(Math.abs(x) / W, 2));
  const pts: [number, number][] = [];
  for (let x = -W; x <= W; x += step) {
    const j = (Math.round((x + W) / step) % 2 ? 1 : -1) * jag * (0.6 + 0.8 * r());
    pts.push([CX + x, bottomY(x) + j]);
  }
  const edge = pts.map(([x, y], i) => `${i ? "L" : "M"}${f1(x)} ${f1(y)}`).join(" ");
  const shape = `${edge} L${CX} ${f1(y0)} Z`;
  out.push({ k: "path", d: shape, fill: dark, op: 0.55, ty: 4 });
  out.push({ k: "path", d: shape, fill });
  // иголочная штриховка — одним path
  const n = Math.round(W / 3) * 2;
  let hatch = "";
  for (let i = 0; i < n; i++) {
    const x = -W + 2 * W * r();
    const yb = bottomY(x) - 2;
    const yt = y0 + (yb - y0) * (Math.abs(x) / W);
    if (yb - yt < 6) continue;
    const y = yt + (yb - yt) * r();
    const len = 5 + 7 * r();
    hatch += `M${f1(CX + x)} ${f1(y)} L${f1(CX + x + Math.sign(x || 1) * len * 0.45)} ${f1(y + len)} `;
  }
  if (hatch) out.push({ k: "path", d: hatch, stroke: dark, sw: 1, op: 0.42 });
  if (snow) {
    let s = "";
    for (let i = 1; i < pts.length - 1; i += 2) {
      if (r() < 0.45) continue;
      const [x, y] = pts[i];
      s += `M${f1(x - step * 0.9)} ${f1(y - 2)} q ${f1(step * 0.9)} -6 ${f1(step * 1.8)} 0 `;
    }
    if (s) out.push({ k: "path", d: s, fill: "#f6f9ff", op: 0.92 });
  }
}

type ConiferCfg = {
  seed: number; tiers: number; topY: number; bottomY: number; maxHalf: number; sag: number; jag: number; step: number;
  fills: string[]; darks: string[]; trunkW: number; widthPow: number;
};

function conifer(out: Prim[], c: ConiferCfg) {
  const r = rng(c.seed);
  const { tiers, topY, bottomY, maxHalf, sag, jag, step, fills, darks, trunkW, widthPow } = c;
  out.push({ k: "rect", x: CX - trunkW / 2, y: bottomY - 14, w: trunkW, h: GROUND - bottomY + 14, rx: 4, fill: "url(#wood)" });
  let bark = "";
  for (let k = 0; k < 6; k++) {
    const x = CX - trunkW / 2 + 3 + (k * (trunkW - 6)) / 5;
    bark += `M${f1(x)} ${f1(bottomY - 8)} L${f1(x - 1)} ${GROUND - 2} `;
  }
  out.push({ k: "path", d: bark, stroke: "#2d1a09", sw: 1, op: 0.5 });
  for (let t = 0; t < tiers; t++) {
    const f0 = t / tiers, fr = (t + 1) / tiers;
    const y0 = topY + (bottomY - topY) * f0 - (t ? 18 : 0);
    const y1 = topY + (bottomY - topY) * fr;
    const W = 10 + (maxHalf - 10) * Math.pow(fr, widthPow);
    const ci = t % fills.length;
    tier(r, out, { y0, y1, W, sag: sag * (0.4 + fr), jag, step, fill: fills[ci], dark: darks[ci], snow: true });
  }
}

// ---------- пальма ----------
function palm(out: Prim[]) {
  const r = rng(7);
  const segs = 14;
  for (let i = 0; i < segs; i++) {
    const u = i / segs, u2 = (i + 1) / segs;
    const x0 = CX + 8 * Math.sin(u * 2.2), x1 = CX + 8 * Math.sin(u2 * 2.2);
    const yb = GROUND - 282 * u, yt = GROUND - 282 * u2;
    out.push({
      k: "path", d: `M${f1(x0 - 11)} ${f1(yb)} L${f1(x1 - 10)} ${f1(yt)} L${f1(x1 + 10)} ${f1(yt)} L${f1(x0 + 11)} ${f1(yb)} Z`,
      fill: i % 2 ? "#8a5a2b" : "#7a4b22", stroke: "#4a2e14", sw: 1,
    });
  }
  const tx = CX + 8 * Math.sin(2.2), ty = 110;
  for (const a of [-95, -62, -30, 0, 30, 62, 95]) {
    const rad = (a * Math.PI) / 180;
    const L = 125 + 20 * r();
    const ex = tx + Math.sin(rad) * L, ey = ty - Math.cos(rad) * L * 0.35 + 55;
    const cx = tx + Math.sin(rad) * L * 0.5, cy = ty - Math.cos(rad) * L * 0.5 - 30;
    out.push({ k: "path", d: `M${f1(tx)} ${f1(ty)} Q ${f1(cx)} ${f1(cy)} ${f1(ex)} ${f1(ey)}`, stroke: "#1f6b31", sw: 3 });
    let left = "", right = "";
    const N = 16;
    for (let j = 1; j < N; j++) {
      const u = j / N;
      const px = (1 - u) * (1 - u) * tx + 2 * (1 - u) * u * cx + u * u * ex;
      const py = (1 - u) * (1 - u) * ty + 2 * (1 - u) * u * cy + u * u * ey;
      const dx = 2 * (1 - u) * (cx - tx) + 2 * u * (ex - cx), dy = 2 * (1 - u) * (cy - ty) + 2 * u * (ey - cy);
      const n = Math.hypot(dx, dy) || 1; const nx = -dy / n, ny = dx / n;
      const ll = 22 * (1 - u * 0.5);
      const tdx = (dx / n) * 6, tdy = (dy / n) * 6, edx = (dx / n) * 10, edy = (dy / n) * 14;
      const seg = (sx: number, sy: number) =>
        `M${f1(px)} ${f1(py)} q ${f1(sx * ll * 0.5 + tdx)} ${f1(sy * ll * 0.5 + tdy)} ${f1(sx * ll + edx)} ${f1(sy * ll + edy)} `;
      if (j % 2) left += seg(nx, ny) + seg(-nx, -ny); else right += seg(nx, ny) + seg(-nx, -ny);
    }
    out.push({ k: "path", d: left, stroke: "#2faa58", sw: 2.6, cap: "round" });
    out.push({ k: "path", d: right, stroke: "#27934a", sw: 2.6, cap: "round" });
  }
  for (const [dx, dy] of [[-12, 8], [4, 14], [14, 4]]) out.push({ k: "circle", cx: tx + dx, cy: ty + dy, r: 8, fill: "#6b4423", stroke: "#3f2610", sw: 1 });
}

// ---------- кактус ----------
function cactus(out: Prim[]) {
  const body = (x: number, y: number, w: number, h: number) => {
    out.push({ k: "rect", x, y, w, h, rx: w / 2, fill: "url(#cact)", stroke: "#1f6b35", sw: 1.5 });
    const ribs = Math.max(2, Math.round(w / 14));
    let ribPath = "", spines = "";
    for (let i = 1; i < ribs; i++) {
      const rx = x + (w * i) / ribs;
      ribPath += `M${f1(rx)} ${f1(y + w / 2)} L${f1(rx)} ${f1(y + h - w / 2)} `;
      for (let k = y + w / 2 + 6; k < y + h - w / 2; k += 16) {
        spines += `M${f1(rx - 5)} ${f1(k)} L${f1(rx + 5)} ${f1(k)} M${f1(rx)} ${f1(k - 5)} L${f1(rx)} ${f1(k + 5)} `
          + `M${f1(rx - 3.5)} ${f1(k - 3.5)} L${f1(rx + 3.5)} ${f1(k + 3.5)} M${f1(rx + 3.5)} ${f1(k - 3.5)} L${f1(rx - 3.5)} ${f1(k + 3.5)} `;
      }
    }
    if (ribPath) out.push({ k: "path", d: ribPath, stroke: "#2a7f45", sw: 2, op: 0.8 });
    if (spines) out.push({ k: "path", d: spines, stroke: "#eaffee", sw: 1, op: 0.9 });
  };
  out.push({ k: "rect", x: 95, y: 368, w: 110, h: 26, rx: 6, fill: "#a0522d", stroke: "#6b3a1c", sw: 1 });
  out.push({ k: "rect", x: 100, y: 360, w: 100, h: 12, rx: 3, fill: "#b5602f" });
  body(40, 150, 40, 120); body(40, 236, 90, 34); body(220, 100, 40, 150); body(170, 212, 90, 34); body(112, 40, 76, 330);
  out.push({ k: "circle", cx: 150, cy: 44, r: 9, fill: "#ff5fa2" });
  out.push({ k: "circle", cx: 150, cy: 44, r: 4, fill: "#ffd1e8" });
  out.push({ k: "circle", cx: 60, cy: 152, r: 7, fill: "#ffd34d" });
  out.push({ k: "circle", cx: 240, cy: 102, r: 7, fill: "#ff8a5c" });
}

// ---------- градиенты ----------
const diag = (id: string, a: string, b: string, c: string): Grad => ({ id, x1: 0, y1: 0, x2: 1, y2: 1, stops: [[0, a], [0.55, b], [1, c]] });
const GRADS: Grad[] = [
  { id: "wood", x1: 0, y1: 0, x2: 1, y2: 0, stops: [[0, "#4a2e14"], [0.5, "#7a4b24"], [1, "#3f2610"]] },
  { id: "cact", x1: 0, y1: 0, x2: 1, y2: 0, stops: [[0, "#4bb36b"], [0.6, "#3a9d5a"], [1, "#2a7f45"]] },
  diag("g1", "#2f9b55", "#1e7a3e", "#0f4a25"), diag("g2", "#3aa862", "#23864a", "#12522a"),
  diag("p1", "#5cc27a", "#3a9d52", "#236a36"), diag("p2", "#6ccd86", "#45ab5e", "#2a7a40"),
  diag("f1", "#4aa39b", "#2e807a", "#174a46"), diag("f2", "#56b2a9", "#378c85", "#1c5652"),
  diag("t1", "#78c25e", "#4c9a4e", "#2f6b32"), diag("t2", "#8ad06c", "#5aa85c", "#37783a"),
];

const CONIFERS: Record<string, Omit<ConiferCfg, "fills" | "darks"> & { g: [string, string]; darks: [string, string] }> = {
  spruce: { seed: 11, tiers: 8, topY: 28, bottomY: 352, maxHalf: 120, sag: 26, jag: 5, step: 6, g: ["g1", "g2"], darks: ["#0c3d1e", "#0f4a25"], trunkW: 22, widthPow: 1.1 },
  pine: { seed: 23, tiers: 6, topY: 40, bottomY: 345, maxHalf: 104, sag: 10, jag: 12, step: 5, g: ["p1", "p2"], darks: ["#1a5c2c", "#1f6b31"], trunkW: 20, widthPow: 0.95 },
  fir: { seed: 37, tiers: 9, topY: 24, bottomY: 352, maxHalf: 132, sag: 18, jag: 4, step: 5, g: ["f1", "f2"], darks: ["#12403c", "#174a46"], trunkW: 24, widthPow: 1.2 },
  thuja: { seed: 51, tiers: 13, topY: 18, bottomY: 350, maxHalf: 64, sag: 14, jag: 3, step: 4, g: ["t1", "t2"], darks: ["#25552a", "#2f6b32"], trunkW: 16, widthPow: 0.8 },
};

// ---------- сборка ----------
// Градиенты получают префикс по типу и состоянию: на десктопе несколько
// ёлок на одной странице (галерея) делят DOM, и горелая ёлка с теми же id,
// что живая, перекрасила бы соседей.
function buildArt(type: string): TreeArt {
  const prims: Prim[] = [];
  // тень на земле: без blur (на нативе фильтров нет) — два эллипса
  prims.push({ k: "ellipse", cx: CX, cy: 382, rx: 118, ry: 15, fill: "#000000", op: 0.18 });
  prims.push({ k: "ellipse", cx: CX, cy: 382, rx: 100, ry: 11, fill: "#000000", op: 0.25 });
  if (type === "palm") palm(prims);
  else if (type === "cactus") cactus(prims);
  else {
    const c = CONIFERS[type] ?? CONIFERS.spruce;
    conifer(prims, { ...c, fills: [`url(#${c.g[0]})`, `url(#${c.g[1]})`] });
  }
  // сугробы
  prims.push({ k: "path", d: "M -5 380 C 60 360, 120 382, 160 374 C 210 366, 260 384, 305 376 L 305 400 L -5 400 Z", fill: "#eef3ff", op: 0.95 });
  prims.push({ k: "path", d: "M -5 388 C 70 376, 130 392, 200 386 C 250 382, 280 390, 305 386 L 305 400 L -5 400 Z", fill: "#dbe6fb", op: 0.9 });
  return { grads: GRADS, prims };
}

const cache = new Map<string, TreeArt>();

export function treeArt(type: string, burned?: boolean): TreeArt {
  const key = `${type}:${burned ? "b" : "n"}`;
  const hit = cache.get(key);
  if (hit) return hit;
  let art = buildArt(type);
  if (burned) art = ashArt(art);
  const pre = `ta-${type}-${burned ? "b" : "n"}-`;
  art = {
    grads: art.grads.map((g) => ({ ...g, id: pre + g.id })),
    prims: art.prims.map((p) => {
      const q: any = { ...p };
      if (typeof q.fill === "string" && q.fill.startsWith("url(#")) q.fill = `url(#${pre}${q.fill.slice(5)}`;
      return q as Prim;
    }),
  };
  cache.set(key, art);
  return art;
}

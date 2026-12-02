import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Emoji } from "./Emoji";
import { Gas } from "./Icon";
import { ART_H, ART_W, treeArt } from "./treeArt";
import {
  treeApi, TreeState, TreeData, TreeLayoutItem, TreeCollectionItem, TreeGallery, TreeOrnamentInfo,
} from "../services/api";

// «Ёлка» Гандолиума (декабрь, хозяин 01.12): своя ёлка у каждого, свободная
// развеска игрушек (таскаем мышью), игрушки — за задания/уровень/титулы
// (считает сервер), за газ в магазине и подарки друзьям (их снять нельзя),
// голосование «Ёлка года» 30–31 декабря, 1 января ёлки сгорают — анимация
// пожара, ёлка победителя в архиве. Сервер: app/compendium/tree.py,
// API: services/api.ts treeApi. Тот же экран на мобилке —
// screens/compendium/XmasTreeTab.tsx.

const W = 320;
const H = 420;

// ---------- ёлка (SVG по типу) ----------
// Геометрия — treeArt.ts (детерминированный генератор: ярусы лап с тенями,
// градиенты, иголки, снег; пальма, кактус). Тут только рендер примитивов.
function TreeShape({ type, burned }: { type: string; burned?: boolean }) {
  const art = useMemo(() => treeArt(type, burned), [type, burned]);
  return (
    <>
      <defs>
        {art.grads.map((g) => (
          <linearGradient key={g.id} id={g.id} x1={g.x1} y1={g.y1} x2={g.x2} y2={g.y2}>
            {g.stops.map(([o, c], i) => <stop key={i} offset={o} stopColor={c} />)}
          </linearGradient>
        ))}
      </defs>
      {art.prims.map((p, i) => {
        switch (p.k) {
          case "path":
            return (
              <path key={i} d={p.d} fill={p.fill ?? "none"} stroke={p.stroke} strokeWidth={p.sw} opacity={p.op}
                strokeLinecap={p.cap} transform={p.ty ? `translate(0 ${p.ty})` : undefined} />
            );
          case "line":
            return <line key={i} x1={p.x1} y1={p.y1} x2={p.x2} y2={p.y2} stroke={p.stroke} strokeWidth={p.sw} opacity={p.op} />;
          case "rect":
            return <rect key={i} x={p.x} y={p.y} width={p.w} height={p.h} rx={p.rx} fill={p.fill} stroke={p.stroke} strokeWidth={p.sw} />;
          case "circle":
            return <circle key={i} cx={p.cx} cy={p.cy} r={p.r} fill={p.fill} stroke={p.stroke} strokeWidth={p.sw} opacity={p.op} />;
          case "ellipse":
            return <ellipse key={i} cx={p.cx} cy={p.cy} rx={p.rx} ry={p.ry} fill={p.fill} opacity={p.op} />;
          default:
            return null;
        }
      })}
    </>
  );
}

// ---------- огонь (1 января) ----------
const FLAMES = Array.from({ length: 9 }, (_, i) => ({ left: 18 + i * 10, delay: (i * 0.23) % 1.1, size: 26 + ((i * 7) % 18) }));

function Fire() {
  return (
    <>
      <style>{`
        @keyframes gandola-flame { 0% { transform: translateY(0) scale(1); opacity: .95 } 50% { transform: translateY(-14px) scale(1.15); opacity: .8 } 100% { transform: translateY(-30px) scale(.9); opacity: 0 } }
        @keyframes gandola-smoke { 0% { transform: translateY(0); opacity: .5 } 100% { transform: translateY(-120px) translateX(20px); opacity: 0 } }
        @media (prefers-reduced-motion: reduce) { .gandola-flame, .gandola-smoke { animation: none !important; } }
      `}</style>
      {FLAMES.map((f, i) => (
        <span key={i} className="gandola-flame" aria-hidden style={{
          position: "absolute", left: `${f.left}%`, bottom: 8 + (i % 3) * 30, fontSize: f.size, lineHeight: 1, pointerEvents: "none",
          animation: `gandola-flame 1.1s ease-in ${f.delay}s infinite`, zIndex: 5,
        }}>🔥</span>
      ))}
      {[0, 1, 2].map((i) => (
        <span key={`s${i}`} className="gandola-smoke" aria-hidden style={{
          position: "absolute", left: `${30 + i * 20}%`, top: 40 + i * 30, fontSize: 30, pointerEvents: "none", zIndex: 4,
          animation: `gandola-smoke 3s ease-out ${i * 0.9}s infinite`,
        }}>💨</span>
      ))}
    </>
  );
}

// ---------- холст с игрушками ----------
export function TreeCanvas({
  tree, editable, onLayout, scale = 1, isNeo,
}: {
  tree: TreeData;
  editable?: boolean;
  onLayout?: (layout: TreeLayoutItem[]) => void;  // после перетаскивания/удаления
  scale?: number;
  isNeo?: boolean;
}) {
  const w = W * scale, h = H * scale;
  const [items, setItems] = useState<TreeLayoutItem[]>(tree.layout);
  // Актуальный список для обработчиков (onLayout зовём ВНЕ апдейтера
  // setItems: setState родителя внутри апдейтера — побочный эффект в рендере)
  const itemsRef = useRef(items);
  itemsRef.current = items;
  useEffect(() => { setItems(tree.layout); }, [tree.layout]);
  const drag = useRef<{ uid: string; dx: number; dy: number } | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  const onPointerDown = (e: React.PointerEvent, it: TreeLayoutItem) => {
    if (!editable) return;
    const box = boxRef.current!.getBoundingClientRect();
    drag.current = { uid: it.uid, dx: e.clientX - (box.left + it.x * w), dy: e.clientY - (box.top + it.y * h) };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag.current || !boxRef.current) return;
    const box = boxRef.current.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - box.left - drag.current.dx) / w));
    const y = Math.min(1, Math.max(0, (e.clientY - box.top - drag.current.dy) / h));
    const uid = drag.current.uid;
    const next = itemsRef.current.map((p) => (p.uid === uid ? { ...p, x, y } : p));
    itemsRef.current = next;
    setItems(next);
  };
  const onPointerUp = () => {
    if (!drag.current) return;
    drag.current = null;
    onLayout?.(itemsRef.current);
  };
  const remove = (it: TreeLayoutItem) => {
    if (!editable || it.from_id) return;
    const next = itemsRef.current.filter((p) => p.uid !== it.uid);
    itemsRef.current = next;
    setItems(next);
    onLayout?.(next);
  };

  return (
    <div
      ref={boxRef}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      style={{
        position: "relative", width: w, height: h, flexShrink: 0, userSelect: "none",
        borderRadius: isNeo ? 0 : 10, overflow: "hidden",
        background: tree.burned ? "radial-gradient(ellipse at 50% 100%, #3a2a1a 0%, #141414 70%)" : "radial-gradient(ellipse at 50% 90%, rgba(255,255,255,0.08) 0%, transparent 60%)",
      }}
    >
      {/* холст 320×420, арт в 300×400 — slice: заполняет целиком, по краям режется ~3px */}
      <svg width={w} height={h} viewBox={`0 0 ${ART_W} ${ART_H}`} preserveAspectRatio="xMidYMid slice" style={{ position: "absolute", inset: 0 }}>
        <TreeShape type={tree.type} burned={tree.burned} />
      </svg>
      {items.map((it) => (
        <div
          key={it.uid}
          onPointerDown={(e) => onPointerDown(e, it)}
          onDoubleClick={() => remove(it)}
          title={it.from_name ? `${it.name ?? it.key} — подарок от ${it.from_name} (снять нельзя)` : editable ? `${it.name ?? it.key} · двойной клик — снять` : it.name ?? it.key}
          style={{
            position: "absolute", left: it.x * w, top: it.y * h, transform: "translate(-50%, -50%)",
            fontSize: 26 * scale, lineHeight: 1, cursor: editable ? "grab" : "default", touchAction: "none",
            filter: tree.burned ? "grayscale(1) brightness(0.5)" : "drop-shadow(0 1px 2px rgba(0,0,0,0.5))",
            zIndex: 2,
          }}
        >
          <Emoji e={it.emoji ?? "❔"} />
          {it.from_name && !tree.burned && (
            <span style={{ position: "absolute", left: "50%", top: "100%", transform: "translateX(-50%)", fontSize: 8 * scale, color: "#f5c242", whiteSpace: "nowrap", fontFamily: "var(--font-mono)" }}>
              от {it.from_name}
            </span>
          )}
        </div>
      ))}
      {tree.burned && <Fire />}
    </div>
  );
}

// ---------- вкладка ----------
function plural(n: number, one: string, few: string, many: string): string {
  const a = Math.abs(n) % 100; const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}

const SOURCE_LABEL: Record<string, string> = {
  shop: "магазин", quest: "задание", cat: "категория", level: "уровень", title: "титул", contest: "ёлка года", gift: "подарок",
};

export default function XmasTreeTab({
  isNeo, mono, panelStyle, myId,
}: {
  isNeo: boolean;
  mono: React.CSSProperties;
  panelStyle: React.CSSProperties;
  myId: number;
}) {
  const [st, setSt] = useState<TreeState | null>(null);
  const [gallery, setGallery] = useState<TreeGallery | null>(null);
  const [archive, setArchive] = useState<TreeData[] | null>(null);
  const [viewing, setViewing] = useState<(TreeData & { user_id: number }) | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [giftTo, setGiftTo] = useState<number | "">("");
  const [section, setSection] = useState<"mine" | "shop" | "gallery" | "archive">("mine");
  const saveTimer = useRef<number | null>(null);
  const saveSeq = useRef(0);   // ответ устаревшего PUT не должен откатывать свежее перетаскивание

  const load = useCallback(async () => {
    try {
      const [s, g] = await Promise.all([treeApi.get(), treeApi.gallery()]);
      setSt(s.data); setGallery(g.data); setErr(null);
    } catch (e: any) {
      setErr(e?.response?.status === 404 ? "Сервер ещё не обновлён до ёлки" : (e?.response?.data?.detail || "Не загрузилось"));
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (section === "archive" && !archive) treeApi.archive().then((r) => setArchive(r.data)).catch(() => setArchive([])); }, [section, archive]);

  const accent = "var(--accent)";
  const btn = (primary?: boolean): React.CSSProperties => ({
    ...mono, fontSize: 11.5, fontWeight: 700, padding: "6px 10px", cursor: "pointer",
    border: `1px solid ${primary ? accent : "var(--border)"}`, borderRadius: isNeo ? 0 : 6,
    background: primary ? accent : "transparent", color: primary ? "var(--accent-text)" : "var(--text-primary)",
  });
  const label: React.CSSProperties = { ...mono, fontSize: 11, color: "var(--text-muted)", letterSpacing: "0.08em" };

  const editable = !!st && (st.phase === "decorate" || st.phase === "voting") && !st.tree.burned;

  const queueSave = (layout: TreeLayoutItem[]) => {
    if (!st) return;
    setSt({ ...st, tree: { ...st.tree, layout }, collection: st.collection.map((c) => ({ ...c, placed: layout.some((l) => l.uid === c.uid) })) });
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    const seq = ++saveSeq.current;
    saveTimer.current = window.setTimeout(async () => {
      try {
        const r = await treeApi.save({ layout: layout.map(({ uid, x, y }) => ({ uid, x, y })) });
        if (seq === saveSeq.current) setSt((prev) => (prev ? { ...prev, tree: r.data } : prev));
      } catch (e: any) { setErr(e?.response?.data?.detail || "Не сохранилось"); }
    }, 500);
  };

  const addToTree = (c: TreeCollectionItem) => {
    if (!st || !editable) return;
    // лимит — на СВОИ игрушки, подарки друзей сверх него (как на сервере)
    if (st.tree.layout.filter((l) => !l.from_id).length >= st.max_placed) { setErr(`Больше ${st.max_placed} своих игрушек не повесить`); return; }
    const y = 0.25 + Math.random() * 0.55;
    const half = 0.08 + 0.3 * (y - 0.2);
    const item: TreeLayoutItem = { uid: c.uid, key: c.key, x: 0.5 + (Math.random() * 2 - 1) * half, y, emoji: c.emoji, name: c.name,
      ...(c.gift ? { from_id: c.from_id, from_name: c.from_name } : {}) };
    queueSave([...st.tree.layout, item]);
  };

  const chooseTree = async (key: string, owned: boolean, price: number) => {
    if (!st) return;
    setBusy(true);
    try {
      if (!owned) {
        if (!window.confirm(`Купить «${st.trees.find((t) => t.key === key)?.name}» за ${price}⛽?`)) return;
        await treeApi.buy(`tree:${key}`);
      }
      await treeApi.save({ tree_type: key });
      await load();
    } catch (e: any) { setErr(e?.response?.data?.detail || "Не вышло"); } finally { setBusy(false); }
  };

  const buy = async (o: TreeOrnamentInfo) => {
    setBusy(true);
    try { await treeApi.buy(`orn:${o.key}`); await load(); } catch (e: any) { setErr(e?.response?.data?.detail || "Не вышло"); } finally { setBusy(false); }
  };
  const gift = async (o: TreeOrnamentInfo) => {
    if (!st || giftTo === "") { setErr("Выбери, кому дарить"); return; }
    const who = [...(gallery?.trees ?? []), ...(gallery?.without_tree ?? [])].find((u) => u.user_id === giftTo)?.username ?? "?";
    if (!window.confirm(`Подарить ${o.emoji} «${o.name}» для ${who} за ${(o.price ?? 0) + st.gift_fee}⛽? Снять подарок с ёлки нельзя.`)) return;
    setBusy(true);
    try { await treeApi.gift(giftTo as number, o.key); await load(); } catch (e: any) { setErr(e?.response?.data?.detail || "Не вышло"); } finally { setBusy(false); }
  };
  const vote = async (userId: number) => {
    setBusy(true);
    try { await treeApi.vote(userId); await load(); } catch (e: any) { setErr(e?.response?.data?.detail || "Не вышло"); } finally { setBusy(false); }
  };
  const view = async (userId: number) => {
    try { const r = await treeApi.user(userId); setViewing(r.data); } catch { /* ignore */ }
  };

  if (err && !st) return <p style={{ ...mono, color: "var(--text-muted)" }}>{err}</p>;
  if (!st) return <p style={{ ...mono, color: "var(--text-muted)" }}>Загрузка…</p>;

  const unplaced = st.collection.filter((c) => !c.placed);
  const grouped = Object.values(unplaced.reduce<Record<string, { item: TreeCollectionItem; n: number }>>((acc, c) => {
    const k = c.gift ? c.uid : c.key;
    if (!acc[k]) acc[k] = { item: c, n: 0 };
    acc[k].n += 1;
    return acc;
  }, {}));
  const shop = st.catalog.filter((o) => o.source === "shop");
  const unlockable = st.catalog.filter((o) => o.source !== "shop");
  const others = gallery?.trees.filter((t) => t.user_id !== myId) ?? [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {/* шапка */}
      <div style={{ ...panelStyle, display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
        <span style={{ ...mono, fontWeight: 800, color: accent, letterSpacing: "0.08em" }}>{isNeo ? "// " : ""}ЁЛКА {st.year} <Emoji e="🎄" /></span>
        <span style={{ ...mono, fontSize: 12, color: "var(--text-muted)" }}>
          {st.phase === "decorate" && `наряжаем до ${st.vote.from_day - 1} декабря, потом голосование`}
          {st.phase === "voting" && "голосование за ёлку года — до Нового года"}
          {st.phase === "burned" && (st.contest ? `ёлки сгорели · ёлка года — ${st.contest.winner_username}` : "ёлки сгорели")}
          {st.phase === "off" && "ёлки будут в декабре"}
        </span>
        <span style={{ ...mono, fontSize: 12, marginLeft: "auto" }}><Gas size={13} /> {st.gas} газа</span>
        {(["mine", "shop", "gallery", "archive"] as const).map((k) => (
          <button key={k} style={btn(section === k)} onClick={() => setSection(k)}>
            {k === "mine" ? "МОЯ ЁЛКА" : k === "shop" ? "МАГАЗИН" : k === "gallery" ? `ЁЛКИ ДРУЗЕЙ${others.length ? ` · ${others.length}` : ""}` : "АРХИВ"}
          </button>
        ))}
      </div>
      {err && <p style={{ ...mono, color: "#ff4d4d", margin: 0 }}>{err} <button style={btn()} onClick={() => setErr(null)}>ок</button></p>}

      {section === "mine" && (
        <div style={{ display: "flex", gap: 16, alignItems: "flex-start", flexWrap: "wrap" }}>
          <div style={{ ...panelStyle, padding: 8 }}>
            <TreeCanvas tree={st.tree} editable={editable} onLayout={queueSave} isNeo={isNeo} />
            {st.tree.burned && (
              <p style={{ ...mono, fontSize: 12, color: "var(--text-muted)", margin: "8px 4px 0", textAlign: "center" }}>
                {st.tree.archived ? "🏅 Ёлка года — осталась в архиве" : "Сгорела в новогоднюю ночь. Игрушки целы, увидимся в декабре"}
              </p>
            )}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 12, flex: 1, minWidth: 280 }}>
            <div style={panelStyle}>
              <div style={label}>ЁЛКА</div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
                {st.trees.map((t) => (
                  <button key={t.key} disabled={busy || !editable} title={t.desc} style={btn(st.tree.type === t.key)} onClick={() => chooseTree(t.key, t.owned, t.price)}>
                    {t.name}{t.owned ? "" : ` · ${t.price}⛽`}
                  </button>
                ))}
              </div>
            </div>
            <div style={panelStyle}>
              <div style={label}>КОЛЛЕКЦИЯ · {unplaced.length} {plural(unplaced.length, "игрушка", "игрушки", "игрушек")} не на ёлке</div>
              <p style={{ ...mono, fontSize: 11, color: "var(--text-muted)", margin: "4px 0 8px" }}>
                клик — повесить, потом таскай мышью; двойной клик по игрушке на ёлке — снять. Подарки друзей снять нельзя
              </p>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {grouped.length === 0 && <span style={{ ...mono, fontSize: 12, color: "var(--text-muted)" }}>всё висит — заходи в магазин или закрывай задания</span>}
                {grouped.map(({ item, n }) => (
                  <button key={item.uid} disabled={!editable} style={{ ...btn(), display: "flex", alignItems: "center", gap: 6 }}
                    title={`${item.name} · ${item.gift ? `подарок от ${item.from_name}` : SOURCE_LABEL[item.source] ?? item.source}${item.desc ? ` · ${item.desc}` : ""}`}
                    onClick={() => addToTree(item)}>
                    <span style={{ fontSize: 18, lineHeight: 1 }}><Emoji e={item.emoji} /></span>
                    <span>{item.name}{n > 1 ? ` ×${n}` : ""}{item.gift ? ` · от ${item.from_name}` : ""}</span>
                  </button>
                ))}
              </div>
            </div>
            <div style={panelStyle}>
              <div style={label}>ЧТО ЕЩЁ МОЖНО ОТКРЫТЬ</div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
                {unlockable.map((o) => (
                  <span key={o.key} title={o.desc} style={{
                    ...mono, fontSize: 11, padding: "4px 8px", borderRadius: isNeo ? 0 : 6, border: "1px solid var(--border)",
                    opacity: o.unlocked ? 1 : 0.45, color: o.unlocked ? accent : "var(--text-secondary)",
                  }}>
                    <Emoji e={o.emoji} /> {o.name} {o.unlocked ? "✓" : `· ${o.desc}`}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {section === "shop" && (
        <div style={panelStyle}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <div style={label}>МАГАЗИН · газ текущего сезона</div>
            <span style={{ ...mono, fontSize: 11, color: "var(--text-muted)", marginLeft: "auto" }}>подарок другу: цена + {st.gift_fee}⛽, с ёлки не снимается</span>
            <select value={giftTo} onChange={(e) => setGiftTo(e.target.value ? Number(e.target.value) : "")} style={{ ...mono, fontSize: 11.5, padding: 5, background: "var(--bg-primary)", color: "var(--text-primary)", border: "1px solid var(--border)", borderRadius: isNeo ? 0 : 6 }}>
              <option value="">кому дарить…</option>
              {[...others, ...(gallery?.without_tree ?? [])].map((u) => <option key={u.user_id} value={u.user_id}>{u.username}</option>)}
            </select>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(190px, 1fr))", gap: 8, marginTop: 10 }}>
            {shop.map((o) => (
              <div key={o.key} style={{ border: "1px solid var(--border)", borderRadius: isNeo ? 0 : 8, padding: 10, display: "flex", alignItems: "center", gap: 10 }}>
                <span style={{ fontSize: 26, lineHeight: 1 }}><Emoji e={o.emoji} /></span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ ...mono, fontSize: 12.5, fontWeight: 700 }}>{o.name}</div>
                  <div style={{ ...mono, fontSize: 11, color: "var(--text-muted)" }}>{o.price}⛽</div>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <button disabled={busy || !editable} style={btn(true)} onClick={() => buy(o)}>купить</button>
                  <button disabled={busy || !editable} style={btn()} onClick={() => gift(o)}>подарить</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {section === "gallery" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {st.phase === "voting" && (
            <div style={{ ...panelStyle, borderColor: "#f5c242", color: "#f5c242", ...mono, fontSize: 12.5 }}>
              🗳 Голосование за ёлку года открыто до Нового года. Один голос, за свою нельзя, переголосовать можно.
              {st.vote.voted_for ? ` Твой голос — за ${others.find((t) => t.user_id === st.vote.voted_for)?.username ?? "…"}.` : ""}
            </div>
          )}
          {st.contest && (
            <div style={{ ...panelStyle, borderColor: "#f5c242", ...mono, fontSize: 12.5 }}>
              🏅 Ёлка года {st.year} — <b>{st.contest.winner_username}</b> ({st.contest.votes} {plural(st.contest.votes, "голос", "голоса", "голосов")})
            </div>
          )}
          {others.length === 0 && <p style={{ ...mono, color: "var(--text-muted)" }}>Пока ни у кого нет ёлки. Подари кому-нибудь игрушку — ёлка появится сама.</p>}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 10 }}>
            {others.map((t) => (
              <div key={t.user_id} style={{ ...panelStyle, display: "flex", flexDirection: "column", alignItems: "center", gap: 6, padding: 10 }}>
                <div style={{ ...mono, fontWeight: 700 }}>
                  {t.username} {st.contest?.winner_user_id === t.user_id ? "🏅" : ""}
                </div>
                <div style={{ ...mono, fontSize: 11, color: "var(--text-muted)" }}>
                  {st.trees.find((x) => x.key === t.type)?.name ?? t.type} · {t.ornaments} {plural(t.ornaments, "игрушка", "игрушки", "игрушек")}{t.votes !== undefined ? ` · ${t.votes} 🗳` : ""}
                </div>
                <div style={{ display: "flex", gap: 6 }}>
                  <button style={btn()} onClick={() => view(t.user_id)}>смотреть</button>
                  {st.phase === "voting" && (
                    <button disabled={busy} style={btn(st.vote.voted_for === t.user_id)} onClick={() => vote(t.user_id)}>
                      {st.vote.voted_for === t.user_id ? "мой голос ✓" : "голосовать"}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
          {viewing && (
            <div style={{ ...panelStyle, display: "flex", gap: 14, alignItems: "flex-start", flexWrap: "wrap" }}>
              <TreeCanvas tree={viewing} isNeo={isNeo} />
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ ...mono, fontWeight: 700 }}>Ёлка {viewing.username}</div>
                <div style={{ ...mono, fontSize: 11, color: "var(--text-muted)" }}>{viewing.layout.length} {plural(viewing.layout.length, "игрушка", "игрушки", "игрушек")}</div>
                {editable && <button style={btn(true)} onClick={() => { setGiftTo(viewing.user_id); setSection("shop"); }}>подарить игрушку</button>}
                <button style={btn()} onClick={() => setViewing(null)}>закрыть</button>
              </div>
            </div>
          )}
        </div>
      )}

      {section === "archive" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {!archive && <p style={{ ...mono, color: "var(--text-muted)" }}>Загрузка…</p>}
          {archive && archive.length === 0 && <p style={{ ...mono, color: "var(--text-muted)" }}>Архив пуст — первая ёлка года появится 1 января.</p>}
          {archive?.map((t) => (
            <div key={`${t.year}-${t.username}`} style={{ ...panelStyle, display: "flex", gap: 14, alignItems: "flex-start", flexWrap: "wrap" }}>
              <TreeCanvas tree={{ ...t, burned: false }} scale={0.6} isNeo={isNeo} />
              <div style={{ ...mono }}>
                <div style={{ fontWeight: 800, color: "#f5c242" }}>🏅 Ёлка года {t.year}</div>
                <div>{t.username}</div>
                <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{t.votes ?? 0} {plural(t.votes ?? 0, "голос", "голоса", "голосов")} · {t.layout.length} {plural(t.layout.length, "игрушка", "игрушки", "игрушек")}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

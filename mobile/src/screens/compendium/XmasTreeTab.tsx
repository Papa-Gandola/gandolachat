import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Modal, PanResponder, Platform, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import Svg, { Circle, Defs, Ellipse, Line, LinearGradient, Path, Rect, Stop } from "react-native-svg";

import { useTheme, type Theme as ThemeT } from "../../theme";
import { ART_H, ART_W, treeArt } from "../../components/treeArt";
import {
  apiErrorMessage, treeApi, type TreeState, type TreeData, type TreeLayoutItem, type TreeCollectionItem, type TreeGallery, type TreeOrnamentInfo,
} from "../../services/api";

// «Ёлка» Гандолиума на телефоне (декабрь, хозяин 01.12): тот же экран, что
// на десктопе (components/XmasTree.tsx): своя ёлка со свободной развеской
// (игрушки таскаются PanResponder'ом), коллекция, магазин за газ, подарки
// друзьям (не снимаются), ёлки друзей и голосование, архив, пожар 1
// января. Едет по OTA. Сервер: app/compendium/tree.py.

const VW = ART_W;
const VH = ART_H;

function confirmAsk(title: string, msg: string, onOk: () => void) {
  if (Platform.OS === "web") {
    if (window.confirm(`${title}\n${msg}`)) onOk();
    return;
  }
  Alert.alert(title, msg, [{ text: "Отмена", style: "cancel" }, { text: "Да", onPress: onOk }]);
}

function plural(n: number, one: string, few: string, many: string): string {
  const a = Math.abs(n) % 100; const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}

// ---------- ёлка ----------
// Геометрия — components/treeArt.ts (копия десктопного; детерминированный
// генератор ярусов/пальмы/кактуса). Тут только рендер примитивов через
// react-native-svg; blur-фильтров нет, тень — эллипсами из генератора.
function TreeShape({ type, burned }: { type: string; burned?: boolean }) {
  const art = useMemo(() => treeArt(type, burned), [type, burned]);
  return (
    <>
      <Defs>
        {art.grads.map((g) => (
          <LinearGradient key={g.id} id={g.id} x1={g.x1} y1={g.y1} x2={g.x2} y2={g.y2}>
            {g.stops.map(([o, c], i) => <Stop key={i} offset={o} stopColor={c} />)}
          </LinearGradient>
        ))}
      </Defs>
      {art.prims.map((p, i) => {
        switch (p.k) {
          case "path":
            return (
              <Path key={i} d={p.d} fill={p.fill ?? "none"} stroke={p.stroke} strokeWidth={p.sw} opacity={p.op ?? 1}
                strokeLinecap={p.cap} translateY={p.ty} />
            );
          case "line":
            return <Line key={i} x1={p.x1} y1={p.y1} x2={p.x2} y2={p.y2} stroke={p.stroke} strokeWidth={p.sw} opacity={p.op ?? 1} />;
          case "rect":
            return <Rect key={i} x={p.x} y={p.y} width={p.w} height={p.h} rx={p.rx} fill={p.fill} stroke={p.stroke} strokeWidth={p.sw} />;
          case "circle":
            return <Circle key={i} cx={p.cx} cy={p.cy} r={p.r} fill={p.fill} stroke={p.stroke} strokeWidth={p.sw} opacity={p.op ?? 1} />;
          case "ellipse":
            return <Ellipse key={i} cx={p.cx} cy={p.cy} rx={p.rx} ry={p.ry} fill={p.fill} opacity={p.op ?? 1} />;
          default:
            return null;
        }
      })}
    </>
  );
}

// ---------- игрушка с перетаскиванием ----------
function Ornament({ it, w, h, editable, onMove, onRemove }: {
  it: TreeLayoutItem; w: number; h: number; editable: boolean;
  onMove: (uid: string, x: number, y: number) => void; onRemove: (it: TreeLayoutItem) => void;
}) {
  const pos = useRef({ x: it.x, y: it.y });
  const [, force] = useState(0);
  useEffect(() => { pos.current = { x: it.x, y: it.y }; force((v) => v + 1); }, [it.x, it.y]);
  const start = useRef({ x: 0, y: 0 });
  const lastTap = useRef(0);
  // PanResponder создаётся один раз — размеры холста, флаг и колбэки читаем
  // через ref, иначе после поворота/ресайза drag шёл бы по старым w/h
  const live = useRef({ w, h, editable, onMove, onRemove, it });
  live.current = { w, h, editable, onMove, onRemove, it };
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => live.current.editable,
      onMoveShouldSetPanResponder: (_, g) => live.current.editable && (Math.abs(g.dx) > 2 || Math.abs(g.dy) > 2),
      onPanResponderGrant: () => { start.current = { ...pos.current }; },
      onPanResponderMove: (_, g) => {
        pos.current = {
          x: Math.min(1, Math.max(0, start.current.x + g.dx / live.current.w)),
          y: Math.min(1, Math.max(0, start.current.y + g.dy / live.current.h)),
        };
        force((v) => v + 1);
      },
      onPanResponderRelease: (_, g) => {
        const L = live.current;
        if (Math.abs(g.dx) < 3 && Math.abs(g.dy) < 3) {
          const now = Date.now();
          if (now - lastTap.current < 350) L.onRemove(L.it);
          lastTap.current = now;
          return;
        }
        L.onMove(L.it.uid, pos.current.x, pos.current.y);
      },
      onPanResponderTerminate: () => { live.current.onMove(live.current.it.uid, pos.current.x, pos.current.y); },
    }),
  ).current;
  return (
    <View
      {...(editable ? pan.panHandlers : {})}
      accessibilityLabel={it.from_name ? `${it.name ?? it.key} — подарок от ${it.from_name}` : it.name ?? it.key}
      style={{ position: "absolute", left: pos.current.x * w - 16, top: pos.current.y * h - 16, width: 32, height: 32, alignItems: "center", justifyContent: "center" }}
    >
      <Text style={{ fontSize: 24, lineHeight: 30 }}>{it.emoji ?? "❔"}</Text>
      {it.from_name ? <Text style={{ position: "absolute", top: 30, fontSize: 7, color: "#f5c242", width: 90, textAlign: "center" }}>от {it.from_name}</Text> : null}
    </View>
  );
}

export function TreeCanvas({ tree, editable, onLayout, width, theme }: {
  tree: TreeData; editable?: boolean; onLayout?: (l: TreeLayoutItem[]) => void; width: number; theme: ThemeT;
}) {
  const w = width, h = (width * VH) / VW;
  const [items, setItems] = useState<TreeLayoutItem[]>(tree.layout);
  const itemsRef = useRef(items);   // onLayout — вне апдейтера setItems (см. десктоп)
  itemsRef.current = items;
  useEffect(() => { setItems(tree.layout); }, [tree.layout]);
  const move = (uid: string, x: number, y: number) => {
    const next = itemsRef.current.map((p) => (p.uid === uid ? { ...p, x, y } : p));
    itemsRef.current = next; setItems(next); onLayout?.(next);
  };
  const remove = (it: TreeLayoutItem) => {
    if (!editable || it.from_id) return;
    const next = itemsRef.current.filter((p) => p.uid !== it.uid);
    itemsRef.current = next; setItems(next); onLayout?.(next);
  };
  return (
    <View style={{ width: w, height: h, borderRadius: theme.decorate ? 0 : 10, overflow: "hidden", backgroundColor: tree.burned ? "#1a1410" : "transparent" }}>
      <Svg width={w} height={h} viewBox={`0 0 ${VW} ${VH}`} style={{ position: "absolute", left: 0, top: 0 }} opacity={tree.burned ? 0.75 : 1}>
        <TreeShape type={tree.type} burned={tree.burned} />
      </Svg>
      {items.map((it) => (
        <Ornament key={it.uid} it={it} w={w} h={h} editable={!!editable && !tree.burned} onMove={move} onRemove={remove} />
      ))}
      {tree.burned
        ? Array.from({ length: 7 }, (_, i) => (
          <Text key={i} style={{ position: "absolute", left: `${12 + i * 12}%` as any, bottom: 6 + (i % 3) * 26, fontSize: 28 + (i % 2) * 8 }}>🔥</Text>
        ))
        : null}
    </View>
  );
}

// ---------- кирпичики (на уровне модуля: объявленные внутри компонента —
// новый тип на каждый рендер, React перемонтировал бы их на каждый setSt) ----------
function Btn({ t, label, primary, onPress, disabled }: { t: ThemeT; label: string; primary?: boolean; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} style={{
      paddingHorizontal: 10, paddingVertical: 7, borderRadius: t.radius.sm, opacity: disabled ? 0.45 : 1,
      backgroundColor: primary ? t.colors.accent : t.colors.bgElev, borderWidth: 1, borderColor: primary ? t.colors.accent : t.colors.border,
    }}>
      <Text style={{ fontFamily: t.fonts.mono, fontSize: 11, fontWeight: "700", color: primary ? t.colors.bg : t.colors.ink }}>{label}</Text>
    </Pressable>
  );
}
function Panel({ t, children }: { t: ThemeT; children: React.ReactNode }) {
  return (
    <View style={{ marginHorizontal: 14, marginBottom: 12, padding: 12, gap: 8, backgroundColor: t.colors.bgElev, borderWidth: 1, borderColor: t.colors.border, borderRadius: t.radius.md }}>
      {children}
    </View>
  );
}
function Label({ t, children }: { t: ThemeT; children: string }) {
  return <Text style={{ fontFamily: t.fonts.mono, fontSize: 10, color: t.colors.inkMuted, letterSpacing: 1 }}>{children}</Text>;
}

// ---------- вкладка ----------
export function XmasTreeTab({ myId }: { myId: number }) {
  const theme = useTheme();
  const { width: screenW } = useWindowDimensions();
  const [st, setSt] = useState<TreeState | null>(null);
  const [gallery, setGallery] = useState<TreeGallery | null>(null);
  const [archive, setArchive] = useState<TreeData[] | null>(null);
  const [viewing, setViewing] = useState<(TreeData & { user_id: number }) | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [section, setSection] = useState<"mine" | "shop" | "gallery" | "archive">("mine");
  const [giftPick, setGiftPick] = useState<TreeOrnamentInfo | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveSeq = useRef(0);   // ответ устаревшего PUT не откатывает свежее перетаскивание

  const load = useCallback(async () => {
    try {
      const [s, g] = await Promise.all([treeApi.get(), treeApi.gallery()]);
      setSt(s.data); setGallery(g.data); setErr(null);
    } catch (e: any) {
      setErr(e?.response?.status === 404 ? "Сервер ещё не обновлён до ёлки" : apiErrorMessage(e));
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (section === "archive" && !archive) treeApi.archive().then((r) => setArchive(r.data)).catch(() => setArchive([])); }, [section, archive]);

  const mono = { fontFamily: theme.fonts.mono };
  const editable = !!st && (st.phase === "decorate" || st.phase === "voting") && !st.tree.burned;
  const canvasW = Math.min(screenW - 28, 340);

  const queueSave = (layout: TreeLayoutItem[]) => {
    if (!st) return;
    setSt({ ...st, tree: { ...st.tree, layout }, collection: st.collection.map((c) => ({ ...c, placed: layout.some((l) => l.uid === c.uid) })) });
    if (saveTimer.current) clearTimeout(saveTimer.current);
    const seq = ++saveSeq.current;
    saveTimer.current = setTimeout(async () => {
      try {
        const r = await treeApi.save({ layout: layout.map(({ uid, x, y }) => ({ uid, x, y })) });
        if (seq === saveSeq.current) setSt((prev) => (prev ? { ...prev, tree: r.data } : prev));
      } catch (e: any) { setErr(apiErrorMessage(e)); }
    }, 500);
  };
  const addToTree = (c: TreeCollectionItem) => {
    if (!st || !editable) return;
    // лимит — на СВОИ игрушки, подарки друзей сверх него (как на сервере)
    if (st.tree.layout.filter((l) => !l.from_id).length >= st.max_placed) { setErr(`Больше ${st.max_placed} своих игрушек не повесить`); return; }
    const y = 0.25 + Math.random() * 0.55; const half = 0.08 + 0.3 * (y - 0.2);
    queueSave([...st.tree.layout, { uid: c.uid, key: c.key, x: 0.5 + (Math.random() * 2 - 1) * half, y, emoji: c.emoji, name: c.name,
      ...(c.gift ? { from_id: c.from_id, from_name: c.from_name } : {}) }]);
  };
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try { await fn(); await load(); } catch (e: any) { setErr(apiErrorMessage(e)); } finally { setBusy(false); }
  };
  const chooseTree = (key: string, owned: boolean, price: number, name: string) => {
    if (owned) return act(() => treeApi.save({ tree_type: key }));
    confirmAsk("Купить ёлку", `«${name}» за ${price}⛽?`, () => act(async () => { await treeApi.buy(`tree:${key}`); await treeApi.save({ tree_type: key }); }));
  };

  if (err && !st) return <Text style={{ ...mono, color: theme.colors.inkMuted, margin: 14 }}>{err}</Text>;
  if (!st) return <Text style={{ ...mono, color: theme.colors.inkMuted, margin: 14 }}>Загрузка…</Text>;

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
  const giftTargets = [...others, ...(gallery?.without_tree ?? [])];

  return (
    <View>
      <Panel t={theme}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <Text style={{ ...mono, fontWeight: "800", color: theme.colors.accent, letterSpacing: 1 }}>{theme.decorate ? "// " : ""}ЁЛКА {st.year} 🎄</Text>
          <Text style={{ ...mono, fontSize: 11, color: theme.colors.inkMuted }}>⛽ {st.gas}</Text>
        </View>
        <Text style={{ ...mono, fontSize: 11, color: theme.colors.inkMuted }}>
          {st.phase === "decorate" && `наряжаем до ${st.vote.from_day - 1} декабря, потом голосование`}
          {st.phase === "voting" && "голосование за ёлку года — до Нового года"}
          {st.phase === "burned" && (st.contest ? `ёлки сгорели · ёлка года — ${st.contest.winner_username}` : "ёлки сгорели")}
          {st.phase === "off" && "ёлки будут в декабре"}
        </Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          {(["mine", "shop", "gallery", "archive"] as const).map((k) => (
            <Btn t={theme} key={k} primary={section === k} onPress={() => setSection(k)}
              label={k === "mine" ? "МОЯ ЁЛКА" : k === "shop" ? "МАГАЗИН" : k === "gallery" ? `ДРУЗЬЯ${others.length ? ` · ${others.length}` : ""}` : "АРХИВ"} />
          ))}
        </ScrollView>
        {err ? <Pressable onPress={() => setErr(null)}><Text style={{ ...mono, fontSize: 11, color: "#ff4d4d" }}>{err} · ок</Text></Pressable> : null}
      </Panel>

      {section === "mine" ? (
        <>
          <View style={{ alignItems: "center", marginBottom: 12 }}>
            <TreeCanvas tree={st.tree} editable={editable} onLayout={queueSave} width={canvasW} theme={theme} />
            {st.tree.burned ? (
              <Text style={{ ...mono, fontSize: 11, color: theme.colors.inkMuted, marginTop: 6, textAlign: "center", paddingHorizontal: 20 }}>
                {st.tree.archived ? "🏅 Ёлка года — осталась в архиве" : "Сгорела в новогоднюю ночь. Игрушки целы, увидимся в декабре"}
              </Text>
            ) : null}
          </View>
          <Panel t={theme}>
            <Label t={theme}>ЁЛКА</Label>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {st.trees.map((t) => (
                <Btn t={theme} key={t.key} primary={st.tree.type === t.key} disabled={busy || !editable}
                  label={`${t.name}${t.owned ? "" : ` · ${t.price}⛽`}`} onPress={() => chooseTree(t.key, t.owned, t.price, t.name)} />
              ))}
            </View>
          </Panel>
          <Panel t={theme}>
            <Label t={theme}>{`КОЛЛЕКЦИЯ · ${unplaced.length} ${plural(unplaced.length, "ИГРУШКА", "ИГРУШКИ", "ИГРУШЕК")} НЕ НА ЁЛКЕ`}</Label>
            <Text style={{ ...mono, fontSize: 10, color: theme.colors.inkMuted }}>тап — повесить, потом тащи пальцем; двойной тап по игрушке — снять. Подарки друзей снять нельзя</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {grouped.length === 0 ? <Text style={{ ...mono, fontSize: 11, color: theme.colors.inkMuted }}>всё висит — загляни в магазин или закрывай задания</Text> : null}
              {grouped.map(({ item, n }) => (
                <Btn t={theme} key={item.uid} disabled={!editable} onPress={() => addToTree(item)}
                  label={`${item.emoji} ${item.name}${n > 1 ? ` ×${n}` : ""}${item.gift ? ` · от ${item.from_name}` : ""}`} />
              ))}
            </View>
          </Panel>
          <Panel t={theme}>
            <Label t={theme}>ЧТО ЕЩЁ МОЖНО ОТКРЫТЬ</Label>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {unlockable.map((o) => (
                <View key={o.key} style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: theme.radius.sm, borderWidth: 1, borderColor: theme.colors.border, opacity: o.unlocked ? 1 : 0.5 }}>
                  <Text style={{ ...mono, fontSize: 10.5, color: o.unlocked ? theme.colors.accent : theme.colors.inkDim }}>
                    {o.emoji} {o.name} {o.unlocked ? "✓" : `· ${o.desc}`}
                  </Text>
                </View>
              ))}
            </View>
          </Panel>
        </>
      ) : null}

      {section === "shop" ? (
        <Panel t={theme}>
          <Label t={theme}>МАГАЗИН · ГАЗ ТЕКУЩЕГО СЕЗОНА</Label>
          <Text style={{ ...mono, fontSize: 10, color: theme.colors.inkMuted }}>подарок другу: цена + {st.gift_fee}⛽, с его ёлки не снимается</Text>
          {shop.map((o) => (
            <View key={o.key} style={{ flexDirection: "row", alignItems: "center", gap: 10, borderTopWidth: 1, borderTopColor: theme.colors.border, paddingTop: 8 }}>
              <Text style={{ fontSize: 24 }}>{o.emoji}</Text>
              <View style={{ flex: 1 }}>
                <Text style={{ ...mono, fontSize: 12, fontWeight: "700", color: theme.colors.ink }}>{o.name}</Text>
                <Text style={{ ...mono, fontSize: 10.5, color: theme.colors.inkMuted }}>{o.price}⛽</Text>
              </View>
              <Btn t={theme} primary label="купить" disabled={busy || !editable} onPress={() => act(() => treeApi.buy(`orn:${o.key}`))} />
              <Btn t={theme} label="подарить" disabled={busy || !editable || giftTargets.length === 0} onPress={() => setGiftPick(o)} />
            </View>
          ))}
        </Panel>
      ) : null}

      {section === "gallery" ? (
        <>
          {st.phase === "voting" ? (
            <Panel t={theme}><Text style={{ ...mono, fontSize: 11.5, color: "#f5c242" }}>
              🗳 Голосование за ёлку года — до Нового года. Один голос, за свою нельзя, переголосовать можно.
            </Text></Panel>
          ) : null}
          {st.contest ? (
            <Panel t={theme}><Text style={{ ...mono, fontSize: 11.5, color: "#f5c242" }}>
              🏅 Ёлка года {st.year} — {st.contest.winner_username} ({st.contest.votes} {plural(st.contest.votes, "голос", "голоса", "голосов")})
            </Text></Panel>
          ) : null}
          {others.length === 0 ? <Text style={{ ...mono, color: theme.colors.inkMuted, margin: 14 }}>Пока ни у кого нет ёлки. Подари кому-нибудь игрушку — ёлка появится сама.</Text> : null}
          {others.map((t) => (
            <Panel t={theme} key={t.user_id}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ ...mono, fontWeight: "700", color: theme.colors.ink }}>{t.username} {st.contest?.winner_user_id === t.user_id ? "🏅" : ""}</Text>
                  <Text style={{ ...mono, fontSize: 10.5, color: theme.colors.inkMuted }}>
                    {st.trees.find((x) => x.key === t.type)?.name ?? t.type} · {t.ornaments} {plural(t.ornaments, "игрушка", "игрушки", "игрушек")}{t.votes !== undefined ? ` · ${t.votes} 🗳` : ""}
                  </Text>
                </View>
                <Btn t={theme} label="смотреть" onPress={() => treeApi.user(t.user_id).then((r) => setViewing(r.data)).catch(() => undefined)} />
                {st.phase === "voting" ? (
                  <Btn t={theme} primary={st.vote.voted_for === t.user_id} disabled={busy} label={st.vote.voted_for === t.user_id ? "мой голос ✓" : "голос"} onPress={() => act(() => treeApi.vote(t.user_id))} />
                ) : null}
              </View>
            </Panel>
          ))}
        </>
      ) : null}

      {section === "archive" ? (
        <>
          {!archive ? <Text style={{ ...mono, color: theme.colors.inkMuted, margin: 14 }}>Загрузка…</Text> : null}
          {archive && archive.length === 0 ? <Text style={{ ...mono, color: theme.colors.inkMuted, margin: 14 }}>Архив пуст — первая ёлка года появится 1 января.</Text> : null}
          {archive?.map((t) => (
            <Panel t={theme} key={`${t.year}-${t.username}`}>
              <Text style={{ ...mono, fontWeight: "800", color: "#f5c242" }}>🏅 Ёлка года {t.year} — {t.username}</Text>
              <Text style={{ ...mono, fontSize: 10.5, color: theme.colors.inkMuted }}>{t.votes ?? 0} {plural(t.votes ?? 0, "голос", "голоса", "голосов")} · {t.layout.length} {plural(t.layout.length, "игрушка", "игрушки", "игрушек")}</Text>
              <View style={{ alignItems: "center" }}><TreeCanvas tree={{ ...t, burned: false }} width={Math.min(canvasW, 220)} theme={theme} /></View>
            </Panel>
          ))}
        </>
      ) : null}

      {/* чужая ёлка */}
      <Modal visible={!!viewing} transparent animationType="fade" onRequestClose={() => setViewing(null)}>
        <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.7)", justifyContent: "center", alignItems: "center" }} onPress={() => setViewing(null)}>
          <View style={{ backgroundColor: theme.colors.bgElev, borderRadius: theme.radius.md, padding: 12, gap: 8, alignItems: "center" }}>
            <Text style={{ ...mono, fontWeight: "700", color: theme.colors.ink }}>Ёлка {viewing?.username}</Text>
            {viewing ? <TreeCanvas tree={viewing} width={Math.min(screenW - 60, 300)} theme={theme} /> : null}
            <Btn t={theme} label="закрыть" onPress={() => setViewing(null)} />
          </View>
        </Pressable>
      </Modal>
      {/* кому дарить */}
      <Modal visible={!!giftPick} transparent animationType="fade" onRequestClose={() => setGiftPick(null)}>
        <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.7)", justifyContent: "center", alignItems: "center" }} onPress={() => setGiftPick(null)}>
          <View style={{ backgroundColor: theme.colors.bgElev, borderRadius: theme.radius.md, padding: 14, gap: 8, minWidth: 240 }}>
            <Text style={{ ...mono, fontWeight: "700", color: theme.colors.ink }}>{giftPick?.emoji} {giftPick?.name} — кому?</Text>
            <Text style={{ ...mono, fontSize: 10.5, color: theme.colors.inkMuted }}>{(giftPick?.price ?? 0) + st.gift_fee}⛽, подарок с ёлки не снять</Text>
            {giftTargets.map((u) => (
              <Btn t={theme} key={u.user_id} label={u.username} onPress={() => { const o = giftPick!; setGiftPick(null); act(() => treeApi.gift(u.user_id, o.key)); }} />
            ))}
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

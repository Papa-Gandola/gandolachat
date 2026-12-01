import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Modal, PanResponder, Platform, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import Svg, { Circle, Line, Path, Polygon, Rect } from "react-native-svg";

import { useTheme, type Theme as ThemeT } from "../../theme";
import {
  apiErrorMessage, treeApi, type TreeState, type TreeData, type TreeLayoutItem, type TreeCollectionItem, type TreeGallery, type TreeOrnamentInfo,
} from "../../services/api";

// «Ёлка» Гандолиума на телефоне (декабрь, хозяин 01.12): тот же экран, что
// на десктопе (components/XmasTree.tsx): своя ёлка со свободной развеской
// (игрушки таскаются PanResponder'ом), коллекция, магазин за газ, подарки
// друзьям (не снимаются), ёлки друзей и голосование, архив, пожар 1
// января. Едет по OTA. Сервер: app/compendium/tree.py.

const VW = 300;
const VH = 400;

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
function TreeShape({ type, burned }: { type: string; burned?: boolean }) {
  const g1 = burned ? "#4a4a4a" : "#1f7a3a", g2 = burned ? "#555" : "#27934a", g3 = burned ? "#606060" : "#2faa58";
  const trunk = burned ? "#2b2b2b" : "#6b4423";
  const tiers = (fills: string[], widths: number[], tops: number[], bottoms: number[]) =>
    fills.map((f, i) => <Polygon key={i} points={`150,${tops[i]} ${150 - widths[i]},${bottoms[i]} ${150 + widths[i]},${bottoms[i]}`} fill={f} />);
  switch (type) {
    case "pine":
      return (
        <>
          <Rect x={138} y={330} width={24} height={60} rx={4} fill={trunk} />
          {tiers([g1, g1, g2, g2, g3], [88, 78, 66, 52, 36], [150, 110, 72, 40, 10], [345, 300, 250, 200, 150])}
          {Array.from({ length: 30 }, (_, i) => {
            const y = 60 + (i * 9) % 280; const x = 150 + ((i * 37) % 160) - 80;
            return <Line key={i} x1={x} y1={y} x2={x + 6} y2={y + 10} stroke={burned ? "#333" : "#165c2b"} strokeWidth={1.5} opacity={0.6} />;
          })}
        </>
      );
    case "thuja":
      return (
        <>
          <Rect x={140} y={340} width={20} height={50} rx={4} fill={trunk} />
          <Path d="M150 8 C 200 60, 215 180, 205 345 L 95 345 C 85 180, 100 60, 150 8 Z" fill={burned ? "#4a4a4a" : "#3b7d3e"} />
          <Path d="M150 40 C 185 90, 192 200, 186 335 L 114 335 C 108 200, 115 90, 150 40 Z" fill={burned ? "#555" : "#4c9a4e"} opacity={0.9} />
        </>
      );
    case "fir":
      return (
        <>
          <Rect x={138} y={335} width={24} height={55} rx={4} fill={trunk} />
          {tiers(burned ? ["#444", "#4c4c4c", "#555", "#5e5e5e"] : ["#1e5f5a", "#256f69", "#2e807a", "#3a9189"], [120, 104, 84, 58], [150, 100, 55, 12], [345, 290, 225, 160])}
        </>
      );
    case "palm":
      return (
        <>
          <Path d="M150 390 C 146 300, 160 200, 158 110" stroke={burned ? "#333" : "#8a5a2b"} strokeWidth={18} fill="none" strokeLinecap="round" />
          {[-80, -50, -15, 20, 55, 85].map((a, i) => (
            <Path key={i}
              d={`M158 110 q ${Math.sin((a * Math.PI) / 180) * 60} ${-40 - Math.cos((a * Math.PI) / 180) * 20} ${Math.sin((a * Math.PI) / 180) * 125} ${30 - Math.cos((a * Math.PI) / 180) * 10}`}
              stroke={burned ? "#555" : i % 2 ? "#2faa58" : "#27934a"} strokeWidth={14} fill="none" strokeLinecap="round" />
          ))}
          <Circle cx={154} cy={118} r={10} fill={burned ? "#444" : "#6b4423"} />
        </>
      );
    case "cactus":
      return (
        <>
          <Rect x={112} y={50} width={76} height={330} rx={38} fill={burned ? "#4a4a4a" : "#3a9d5a"} />
          <Rect x={40} y={140} width={40} height={120} rx={20} fill={burned ? "#4a4a4a" : "#3a9d5a"} />
          <Rect x={40} y={230} width={90} height={36} rx={18} fill={burned ? "#4a4a4a" : "#3a9d5a"} />
          <Rect x={220} y={100} width={40} height={140} rx={20} fill={burned ? "#4a4a4a" : "#3a9d5a"} />
          <Rect x={170} y={210} width={90} height={36} rx={18} fill={burned ? "#4a4a4a" : "#3a9d5a"} />
          <Rect x={95} y={372} width={110} height={26} rx={6} fill={burned ? "#2b2b2b" : "#a0522d"} />
        </>
      );
    default:
      return (
        <>
          <Rect x={138} y={335} width={24} height={55} rx={4} fill={trunk} />
          {tiers([g1, g2, g3], [110, 88, 60], [140, 80, 14], [345, 270, 185])}
        </>
      );
  }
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
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => editable,
      onMoveShouldSetPanResponder: (_, g) => editable && (Math.abs(g.dx) > 2 || Math.abs(g.dy) > 2),
      onPanResponderGrant: () => { start.current = { ...pos.current }; },
      onPanResponderMove: (_, g) => {
        pos.current = {
          x: Math.min(1, Math.max(0, start.current.x + g.dx / w)),
          y: Math.min(1, Math.max(0, start.current.y + g.dy / h)),
        };
        force((v) => v + 1);
      },
      onPanResponderRelease: (_, g) => {
        if (Math.abs(g.dx) < 3 && Math.abs(g.dy) < 3) {
          const now = Date.now();
          if (now - lastTap.current < 350) onRemove(it);
          lastTap.current = now;
          return;
        }
        onMove(it.uid, pos.current.x, pos.current.y);
      },
      onPanResponderTerminate: () => { onMove(it.uid, pos.current.x, pos.current.y); },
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
  useEffect(() => { setItems(tree.layout); }, [tree.layout]);
  const move = (uid: string, x: number, y: number) => {
    setItems((prev) => { const next = prev.map((p) => (p.uid === uid ? { ...p, x, y } : p)); onLayout?.(next); return next; });
  };
  const remove = (it: TreeLayoutItem) => {
    if (!editable || it.from_id) return;
    setItems((prev) => { const next = prev.filter((p) => p.uid !== it.uid); onLayout?.(next); return next; });
  };
  return (
    <View style={{ width: w, height: h, borderRadius: theme.decorate ? 0 : 10, overflow: "hidden", backgroundColor: tree.burned ? "#1a1410" : "transparent" }}>
      <Svg width={w} height={h} viewBox={`0 0 ${VW} ${VH}`} style={{ position: "absolute", left: 0, top: 0 }} opacity={tree.burned ? 0.6 : 1}>
        <TreeShape type={tree.type} burned={tree.burned} />
        <Path d="M -5 375 C 60 352, 120 372, 160 365 C 210 358, 260 375, 305 368 L 305 400 L -5 400 Z" fill={tree.burned ? "#555" : "#eef3ff"} opacity={0.9} />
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

  const Btn = ({ label, primary, onPress, disabled }: { label: string; primary?: boolean; onPress: () => void; disabled?: boolean }) => (
    <Pressable onPress={onPress} disabled={disabled} style={{
      paddingHorizontal: 10, paddingVertical: 7, borderRadius: theme.radius.sm, opacity: disabled ? 0.45 : 1,
      backgroundColor: primary ? theme.colors.accent : theme.colors.bgElev, borderWidth: 1, borderColor: primary ? theme.colors.accent : theme.colors.border,
    }}>
      <Text style={{ ...mono, fontSize: 11, fontWeight: "700", color: primary ? theme.colors.bg : theme.colors.ink }}>{label}</Text>
    </Pressable>
  );
  const Panel = ({ children }: { children: React.ReactNode }) => (
    <View style={{ marginHorizontal: 14, marginBottom: 12, padding: 12, gap: 8, backgroundColor: theme.colors.bgElev, borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radius.md }}>
      {children}
    </View>
  );
  const Label = ({ children }: { children: string }) => (
    <Text style={{ ...mono, fontSize: 10, color: theme.colors.inkMuted, letterSpacing: 1 }}>{children}</Text>
  );

  const queueSave = (layout: TreeLayoutItem[]) => {
    if (!st) return;
    setSt({ ...st, tree: { ...st.tree, layout }, collection: st.collection.map((c) => ({ ...c, placed: layout.some((l) => l.uid === c.uid) })) });
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      try {
        const r = await treeApi.save({ layout: layout.map(({ uid, x, y }) => ({ uid, x, y })) });
        setSt((prev) => (prev ? { ...prev, tree: r.data } : prev));
      } catch (e: any) { setErr(apiErrorMessage(e)); }
    }, 500);
  };
  const addToTree = (c: TreeCollectionItem) => {
    if (!st || !editable) return;
    if (st.tree.layout.length >= st.max_placed) { setErr(`Больше ${st.max_placed} игрушек не повесить`); return; }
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
      <Panel>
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
            <Btn key={k} primary={section === k} onPress={() => setSection(k)}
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
          <Panel>
            <Label>ЁЛКА</Label>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {st.trees.map((t) => (
                <Btn key={t.key} primary={st.tree.type === t.key} disabled={busy || !editable}
                  label={`${t.name}${t.owned ? "" : ` · ${t.price}⛽`}`} onPress={() => chooseTree(t.key, t.owned, t.price, t.name)} />
              ))}
            </View>
          </Panel>
          <Panel>
            <Label>{`КОЛЛЕКЦИЯ · ${unplaced.length} ${plural(unplaced.length, "ИГРУШКА", "ИГРУШКИ", "ИГРУШЕК")} НЕ НА ЁЛКЕ`}</Label>
            <Text style={{ ...mono, fontSize: 10, color: theme.colors.inkMuted }}>тап — повесить, потом тащи пальцем; двойной тап по игрушке — снять. Подарки друзей снять нельзя</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {grouped.length === 0 ? <Text style={{ ...mono, fontSize: 11, color: theme.colors.inkMuted }}>всё висит — загляни в магазин или закрывай задания</Text> : null}
              {grouped.map(({ item, n }) => (
                <Btn key={item.uid} disabled={!editable} onPress={() => addToTree(item)}
                  label={`${item.emoji} ${item.name}${n > 1 ? ` ×${n}` : ""}${item.gift ? ` · от ${item.from_name}` : ""}`} />
              ))}
            </View>
          </Panel>
          <Panel>
            <Label>ЧТО ЕЩЁ МОЖНО ОТКРЫТЬ</Label>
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
        <Panel>
          <Label>МАГАЗИН · ГАЗ ТЕКУЩЕГО СЕЗОНА</Label>
          <Text style={{ ...mono, fontSize: 10, color: theme.colors.inkMuted }}>подарок другу: цена + {st.gift_fee}⛽, с его ёлки не снимается</Text>
          {shop.map((o) => (
            <View key={o.key} style={{ flexDirection: "row", alignItems: "center", gap: 10, borderTopWidth: 1, borderTopColor: theme.colors.border, paddingTop: 8 }}>
              <Text style={{ fontSize: 24 }}>{o.emoji}</Text>
              <View style={{ flex: 1 }}>
                <Text style={{ ...mono, fontSize: 12, fontWeight: "700", color: theme.colors.ink }}>{o.name}</Text>
                <Text style={{ ...mono, fontSize: 10.5, color: theme.colors.inkMuted }}>{o.price}⛽</Text>
              </View>
              <Btn primary label="купить" disabled={busy || !editable} onPress={() => act(() => treeApi.buy(`orn:${o.key}`))} />
              <Btn label="подарить" disabled={busy || !editable || giftTargets.length === 0} onPress={() => setGiftPick(o)} />
            </View>
          ))}
        </Panel>
      ) : null}

      {section === "gallery" ? (
        <>
          {st.phase === "voting" ? (
            <Panel><Text style={{ ...mono, fontSize: 11.5, color: "#f5c242" }}>
              🗳 Голосование за ёлку года — до Нового года. Один голос, за свою нельзя, переголосовать можно.
            </Text></Panel>
          ) : null}
          {st.contest ? (
            <Panel><Text style={{ ...mono, fontSize: 11.5, color: "#f5c242" }}>
              🏅 Ёлка года {st.year} — {st.contest.winner_username} ({st.contest.votes} {plural(st.contest.votes, "голос", "голоса", "голосов")})
            </Text></Panel>
          ) : null}
          {others.length === 0 ? <Text style={{ ...mono, color: theme.colors.inkMuted, margin: 14 }}>Пока ни у кого нет ёлки. Подари кому-нибудь игрушку — ёлка появится сама.</Text> : null}
          {others.map((t) => (
            <Panel key={t.user_id}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ ...mono, fontWeight: "700", color: theme.colors.ink }}>{t.username} {st.contest?.winner_user_id === t.user_id ? "🏅" : ""}</Text>
                  <Text style={{ ...mono, fontSize: 10.5, color: theme.colors.inkMuted }}>
                    {st.trees.find((x) => x.key === t.type)?.name ?? t.type} · {t.ornaments} {plural(t.ornaments, "игрушка", "игрушки", "игрушек")}{t.votes !== undefined ? ` · ${t.votes} 🗳` : ""}
                  </Text>
                </View>
                <Btn label="смотреть" onPress={() => treeApi.user(t.user_id).then((r) => setViewing(r.data)).catch(() => undefined)} />
                {st.phase === "voting" ? (
                  <Btn primary={st.vote.voted_for === t.user_id} disabled={busy} label={st.vote.voted_for === t.user_id ? "мой голос ✓" : "голос"} onPress={() => act(() => treeApi.vote(t.user_id))} />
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
            <Panel key={`${t.year}-${t.username}`}>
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
            <Btn label="закрыть" onPress={() => setViewing(null)} />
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
              <Btn key={u.user_id} label={u.username} onPress={() => { const o = giftPick!; setGiftPick(null); act(() => treeApi.gift(u.user_id, o.key)); }} />
            ))}
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Alert, Platform, Pressable, RefreshControl, ScrollView, Text, TextInput, View, useWindowDimensions } from "react-native";

import { AppBar } from "../../components/AppBar";
import { Avatar } from "../../components/Avatar";
import { DotaRankBadge } from "../../components/DotaRankBadge";
import { HalloweenDecor } from "../../components/HalloweenDecor";
import { NonutDecor } from "../../components/NonutDecor";
import { XmasDecor, XmasGarland, SnowCap } from "../../components/XmasDecor";
import { XmasTreeTab } from "./XmasTreeTab";
import { ScreenContainer } from "../../components/ScreenContainer";
import {
  apiErrorMessage, compendiumApi, CompendiumCosmetics, CompendiumMe, CompendiumQuest,
  CompendiumSeasonRow, CompendiumTrophy, SeasonArchive, BetsOverview, BetOut, SeasonPrizeTeaser,
} from "../../services/api";
import { publishGas } from "../../v2/shellStore";
import { useAuth } from "../../services/AuthContext";
import { useDotaPlaying } from "../../services/dotaPresence";
import { wsService } from "../../services/ws";
import { useUi } from "../../services/ui";
import { useTheme } from "../../theme";
import { V2GBets } from "../../v2/gandolium/V2GBets";
import { V2GCollection } from "../../v2/gandolium/V2GCollection";
import { V2GQuests } from "../../v2/gandolium/V2GQuests";
import { V2GSeason } from "../../v2/gandolium/V2GSeason";
import { V2GHeader, V2GTab, V2GTabs } from "../../v2/gandolium/V2GShell";
import { useV2Theme } from "../../v2/theme";
import { BingoGrid } from "./BingoGrid";
import { CARD_BACK_LABELS, CardBackFace } from "../../components/CardBack";

type ThemeT = ReturnType<typeof useTheme>;
type TabKey = "quests" | "season" | "bets" | "archive" | "trophies" | "bingo" | "cosmetics" | "tree";

const BLOOD = "#ff6a5e";
const GOLD = "#ffd24a";

const MONTHS = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"];
// "2026-09" → "сентябрь 2026"
export function seasonName(season: string): string {
  const [y, m] = season.split("-");
  return `${MONTHS[Number(m) - 1] ?? m} ${y}`;
}

export function CompendiumScreen() {
  const theme = useTheme();
  const auth = useAuth();
  const [data, setData] = useState<CompendiumMe | null>(null);
  const [rows, setRows] = useState<CompendiumSeasonRow[] | null>(null);
  const [seasonErr, setSeasonErr] = useState(false);
  const [archive, setArchive] = useState<SeasonArchive[] | null>(null);
  const [archiveErr, setArchiveErr] = useState(false);
  const [betsTick, setBetsTick] = useState(0);
  // Приз чемпиону сезона — «🎁 ???» с подсказками по неделям; тизер только
  // читаем, пул и розыгрыш — с десктопа админом. 404 (сервер не обновлён) —
  // блока просто нет.
  const [prize, setPrize] = useState<SeasonPrizeTeaser | null>(null);
  const dotaPlaying = useDotaPlaying();
  const [tab, setTab] = useState<TabKey>("quests");
  // Новый интерфейс: 4 раздела (+ Ёлка), шторка ставки; логика и данные общие
  const v2 = useUi() === "v2";
  const t2 = useV2Theme();
  const [v2Tab, setV2Tab] = useState<V2GTab>("quests");
  const [betSheet, setBetSheet] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // Раскрытых полок может быть несколько — удобно сравнивать людей.
  const [expandedUsers, setExpandedUsers] = useState<Set<number>>(new Set());
  const [userTrophies, setUserTrophies] = useState<Record<number, CompendiumTrophy[]>>({});

  const load = useCallback(async () => {
    try {
      const res = await compendiumApi.me();
      publishGas(res.data); // полоса газа в таб-баре нового интерфейса
      setData(res.data);
    } catch {
      /* держим прошлые данные; pull-to-refresh дотянет */
    }
    try {
      const res = await compendiumApi.season();
      setRows(res.data.rows);
      setSeasonErr(false);
    } catch {
      setSeasonErr(true);
    }
    try {
      const res = await compendiumApi.prize();
      setPrize(res.data);
    } catch {
      /* держим прошлое; старый сервер без ручки — блока нет */
    }
  }, []);

  const loadArchive = useCallback(async () => {
    try {
      const res = await compendiumApi.seasons();
      setArchive(res.data);
      setArchiveErr(false);
    } catch {
      setArchiveErr(true);
    }
  }, []);

  useEffect(() => {
    load();
    // Карточка задания в чате = что-то засчитали — обновляем экран живьём
    const onMsg = (m: { content?: string }) => {
      if (typeof m?.content === "string" && m.content.startsWith("/quest_card")) {
        load();
        // Карточка финала = архив пополнился
        if (m.content.includes("season_final")) loadArchive();
        // Ставки рассудились — открытая вкладка обновится
        if (m.content.includes("bet_result")) setBetsTick((t) => t + 1);
        setUserTrophies({});
      }
    };
    wsService.on("message", onMsg);
    return () => wsService.off("message", onMsg);
  }, [load, loadArchive]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    // На вкладке АРХИВ свайп обновляет архив, на СТАВКАХ — ставки
    await (tab === "archive" ? loadArchive() : load());
    if (tab === "bets") setBetsTick((t) => t + 1);
    setRefreshing(false);
  }, [load, loadArchive, tab]);

  const seasonTitle = useMemo(() => {
    if (!data?.season) return "";
    const [y, m] = data.season.split("-");
    return `${MONTHS[Number(m) - 1]} ${y}`;
  }, [data?.season]);

  const toggleUser = async (uid: number) => {
    if (expandedUsers.has(uid)) {
      setExpandedUsers((prev) => {
        const n = new Set(prev);
        n.delete(uid);
        return n;
      });
      return;
    }
    setExpandedUsers((prev) => new Set(prev).add(uid));
    if (!userTrophies[uid]) {
      try {
        const res = await compendiumApi.user(uid);
        setUserTrophies((prev) => ({ ...prev, [uid]: res.data.trophies }));
      } catch {
        /* полка просто не раскроется */
      }
    }
  };

  const treeTab = data?.theme === "xmas" || new Date().getMonth() === 0;
  const myPlace = rows && auth.user ? rows.findIndex((r) => r.user_id === auth.user!.id) + 1 : 0;

  if (v2) {
    return (
      <ScreenContainer>
        {!data ? (
          <View style={{ padding: 40, alignItems: "center" }}><ActivityIndicator color={t2.accent} /></View>
        ) : !data.linked ? (
          <View style={{ flex: 1 }}>
            <View style={{ paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: t2.border, backgroundColor: t2.bgHeader, flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Text style={{ fontSize: 16 }}>⛽</Text>
              <Text accessibilityRole="header" style={{ fontSize: 16, fontFamily: t2.uiBold, fontWeight: "700", color: t2.text }}>Гандолиум</Text>
            </View>
            <View style={{ padding: 24, alignItems: "center", gap: 10 }}>
              <Text style={{ fontSize: 40 }}>⛽</Text>
              <Text style={{ fontFamily: t2.uiBold, fontSize: 15, fontWeight: "700", color: t2.text, textAlign: "center" }}>Steam ещё не привязан</Text>
              <Text style={{ fontFamily: t2.ui, fontSize: 13, color: t2.textDim, textAlign: "center", lineHeight: 19 }}>
                Привяжи Steam во вкладке «Я» → «Dota 2 и Steam» — рейтинговые катки начнут засчитываться, газ закапает, а чат увидит твои подвиги (и позор).
              </Text>
            </View>
          </View>
        ) : (
          <>
            <View style={{ position: "relative", zIndex: 2 }}>
              <V2GHeader t={t2} me={auth.user} data={data} seasonTitle={seasonTitle} place={myPlace || null} total={rows?.length ?? 0} />
              {data.theme === "halloween" ? <HalloweenDecor /> : null}
              {data.theme === "xmas" ? <XmasGarland height={12} bottom={0} /> : null}
            </View>
            <V2GTabs
              t={t2}
              active={v2Tab}
              tree={treeTab}
              badges={{ quests: (data.daily ?? []).filter((q) => !q.done).length || undefined }}
              onChange={(k) => {
                setV2Tab(k);
                if (k === "bets") setBetsTick((x) => x + 1);
                else if (k !== "tree") load();
              }}
            />
            <ScrollView style={{ flex: 1 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); if (v2Tab === "bets") setBetsTick((x) => x + 1); if (v2Tab === "season") await loadArchive(); setRefreshing(false); }} tintColor={t2.accent} />}>
              {v2Tab === "quests" ? <V2GQuests t={t2} data={data} onOpenTree={treeTab ? () => setV2Tab("tree") : undefined} /> : null}
              {v2Tab === "season" ? (
                <V2GSeason t={t2} rows={rows} seasonErr={seasonErr} myId={auth.user?.id ?? 0} dotaPlaying={dotaPlaying} expanded={expandedUsers} trophies={userTrophies} onToggleUser={toggleUser}
                  prize={prize} archive={archive} archiveErr={archiveErr} onLoadArchive={loadArchive} />
              ) : null}
              {v2Tab === "bets" ? <V2GBets t={t2} refreshTick={betsTick} myId={auth.user?.id ?? 0} sheetOpen={betSheet} setSheetOpen={setBetSheet} /> : null}
              {v2Tab === "collection" ? <V2GCollection t={t2} data={data} onCosmeticsSaved={(c) => setData((prev) => (prev ? { ...prev, cosmetics: c } : prev))} /> : null}
              {v2Tab === "tree" ? <View style={{ padding: 14 }}><XmasTreeTab myId={auth.user?.id ?? 0} /></View> : null}
            </ScrollView>
          </>
        )}
      </ScreenContainer>
    );
  }

  return (
    <ScreenContainer>
      {/* Октябрь: паутина по углам и паучок поверх шапки (тема с сервера) */}
      <View style={{ position: "relative", zIndex: 2 }}>
        <AppBar title={theme.decorate ? "// ГАНДОЛИУМ ⛽" : "⛽ Гандолиум"} />
        {data?.theme === "halloween" ? <HalloweenDecor /> : null}
        {/* Декабрь: гирлянда с лампочками по нижнему краю шапки */}
        {data?.theme === "xmas" ? <XmasGarland /> : null}
      </View>
      <ScrollView
        style={{ flex: 1 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.colors.accent} />}
      >
        {!data ? (
          <View style={{ padding: 40, alignItems: "center" }}>
            <ActivityIndicator color={theme.colors.accent} />
          </View>
        ) : !data.linked ? (
          <View style={{ padding: 24, alignItems: "center", gap: 10 }}>
            <Text style={{ fontSize: 40 }}>⛽</Text>
            <Text style={{ fontFamily: theme.fonts.mono, fontSize: 15, fontWeight: "700", color: theme.colors.ink, textAlign: "center" }}>
              Steam ещё не привязан
            </Text>
            <Text style={{ fontFamily: theme.fonts.body, fontSize: 13, color: theme.colors.inkDim, textAlign: "center", lineHeight: 19 }}>
              Привяжи Steam во вкладке «Я» — рейтинговые катки начнут засчитываться, газ закапает, а чат увидит твои подвиги (и позор).
            </Text>
            <Text style={{ fontFamily: theme.fonts.mono, fontSize: 11, color: theme.colors.inkMuted, textAlign: "center" }}>
              Я → DOTA 2 → Привязать
            </Text>
          </View>
        ) : (
          <>
            {/* Ноябрь («nonut»): «Держишься N дней» + календарь срывов */}
            {data.theme === "nonut" && data.abstinence ? <NonutDecor stats={data.abstinence} /> : null}
            {/* Декабрь («xmas»): адвент-календарь — 🎁 катка, ⭐ победа */}
            {data.theme === "xmas" && data.advent ? <XmasDecor stats={data.advent} /> : null}
            {/* Шапка прогресса */}
            <View style={{ margin: 14, padding: 14, backgroundColor: theme.colors.bgElev, borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radius.md, gap: 10, overflow: "hidden" }}>
              {data.theme === "xmas" ? <SnowCap /> : null}
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" }}>
                <Text style={{ fontFamily: theme.fonts.mono, fontSize: 10, color: theme.colors.inkMuted, letterSpacing: 1 }}>
                  СЕЗОН · {seasonTitle.toUpperCase()}{data.theme === "halloween" ? " 🎃" : data.theme === "nonut" ? " · НЕДРОЧАБРЬ 🍆" : data.theme === "xmas" ? " · РОЖДЕСТВО 🎄" : ""}
                </Text>
                <DotaRankBadge rankTier={data.rank_tier} leaderboardRank={data.leaderboard_rank} small />
              </View>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
                <View>
                  <Text style={{ fontFamily: theme.fonts.mono, fontSize: 9.5, color: theme.colors.inkMuted, letterSpacing: 1 }}>УРОВЕНЬ</Text>
                  <Text style={{ fontFamily: theme.fonts.mono, fontSize: 30, fontWeight: "800", color: theme.colors.accent, lineHeight: 34 }}>
                    {data.level}
                  </Text>
                </View>
                <View style={{ flex: 1, gap: 4 }}>
                  <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                    <Text style={{ fontFamily: theme.fonts.mono, fontSize: 11, color: theme.colors.ink }}>⛽ {data.gas} газа</Text>
                    <Text style={{ fontFamily: theme.fonts.mono, fontSize: 10, color: theme.colors.inkMuted }}>
                      {data.level_cap && (data.level ?? 0) >= data.level_cap
                        ? `МАКС · ${data.level_cap}`
                        : `${data.level_progress}/${data.level_target}`}
                    </Text>
                  </View>
                  <View style={{ height: 7, backgroundColor: theme.colors.bgInput, borderRadius: 4, overflow: "hidden" }}>
                    <View
                      style={{
                        height: "100%",
                        width: `${Math.min(100, ((data.level_progress ?? 0) / (data.level_target ?? 100)) * 100)}%`,
                        backgroundColor: theme.colors.accent,
                      }}
                    />
                  </View>
                  <Text style={{ fontFamily: theme.fonts.mono, fontSize: 10, color: theme.colors.inkMuted }}>
                    каток: {data.matches ?? 0} · побед: {data.wins ?? 0}
                  </Text>
                </View>
              </View>
            </View>

            {/* Приз чемпиону сезона — только когда есть что показать */}
            {prize && (prize.drawn || prize.last) ? (
              <View
                style={{
                  marginHorizontal: 14, marginBottom: 14, padding: 12, gap: 4,
                  borderWidth: 1, borderColor: "rgba(255,210,74,0.5)", borderLeftWidth: 3, borderLeftColor: GOLD,
                  borderRadius: theme.radius.md, backgroundColor: "rgba(255,210,74,0.08)",
                }}
              >
                <Text style={{ fontFamily: theme.fonts.mono, fontSize: 9.5, color: GOLD, letterSpacing: 1, fontWeight: "700" }}>
                  🎁 ПРИЗ ЧЕМПИОНУ СЕЗОНА
                </Text>
                {prize.revealed ? (
                  <Text style={{ fontFamily: theme.fonts.mono, fontSize: 13, fontWeight: "700", color: theme.colors.ink }}>
                    «{prize.title}» — забирает <Text style={{ color: GOLD }}>{prize.winner ?? "—"}</Text>
                  </Text>
                ) : prize.drawn ? (
                  <>
                    <Text style={{ fontFamily: theme.fonts.mono, fontSize: 22, fontWeight: "800", color: GOLD, lineHeight: 26 }}>
                      ???
                      <Text style={{ fontSize: 10, fontWeight: "400", color: theme.colors.inkMuted }}>  узнаем 1-го числа вместе с чемпионом</Text>
                    </Text>
                    {prize.hints.map((h, i) => (
                      <Text key={i} style={{ fontFamily: theme.fonts.mono, fontSize: 12, color: theme.colors.ink }}>💡 {h}</Text>
                    ))}
                    {prize.next_hint_day != null ? (
                      <Text style={{ fontFamily: theme.fonts.mono, fontSize: 10.5, color: theme.colors.inkMuted }}>🔒 следующая подсказка — {prize.next_hint_day}-го</Text>
                    ) : null}
                    {prize.hints_total === 0 ? (
                      <Text style={{ fontFamily: theme.fonts.mono, fontSize: 10.5, color: theme.colors.inkMuted }}>без подсказок — чистая интрига</Text>
                    ) : null}
                  </>
                ) : null}
                {prize.last ? (
                  <Text style={{ fontFamily: theme.fonts.mono, fontSize: 11.5, color: prize.drawn ? theme.colors.inkMuted : theme.colors.ink }}>
                    🏆 {seasonName(prize.last.season)}: «{prize.last.title}» —{" "}
                    {prize.last.winner ? <Text style={{ color: GOLD, fontWeight: "700" }}>{prize.last.winner}</Text> : "чемпиона не было"}
                  </Text>
                ) : null}
              </View>
            ) : null}

            {/* Вкладки */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 14, gap: 6 }}>
              {(
                [
                  ["quests", "ЗАДАНИЯ"],
                  ["season", "СЕЗОН"],
                  ["bets", "СТАВКИ"],
                  ["trophies", "ТРОФЕИ"],
                  ["bingo", "БИНГО"],
                  ["cosmetics", "КОСМЕТИКА"],
                  ["archive", "АРХИВ"],
                  // «ЁЛКА» — в декабре (тема xmas) и в январе (сгоревшая + архив)
                  ...((data.theme === "xmas" || new Date().getMonth() === 0) ? [["tree", "ЁЛКА 🎄"]] : []),
                ] as [TabKey, string][]
              ).map(([key, label]) => (
                <Pressable
                  key={key}
                  onPress={() => {
                    setTab(key);
                    if (key === "archive") loadArchive();
                    else if (key === "bets") setBetsTick((t) => t + 1);
                    else load();
                  }}
                  style={{
                    paddingHorizontal: 13,
                    paddingVertical: 7,
                    borderRadius: theme.radius.sm,
                    backgroundColor: tab === key ? theme.colors.accent : theme.colors.bgElev,
                    borderWidth: 1,
                    borderColor: tab === key ? theme.colors.accent : theme.colors.border,
                  }}
                >
                  <Text style={{ fontFamily: theme.fonts.mono, fontSize: 11.5, fontWeight: "700", color: tab === key ? theme.colors.accentText : theme.colors.inkDim, letterSpacing: 0.5 }}>
                    {label}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>

            <View style={{ padding: 14, gap: 14 }}>
              {tab === "quests" && (
                <>
                  <QuestGroup theme={theme} xmas={data.theme === "xmas"} title="ЕЖЕДНЕВКИ" meta="ротация в полночь МСК" quests={data.daily ?? []} pool={data.daily_pool} />
                  <QuestGroup theme={theme} xmas={data.theme === "xmas"} title="ЕЖЕНЕДЕЛЬКИ" meta="сброс в понедельник" quests={data.weekly ?? []} pool={data.weekly_pool} />
                  <QuestGroup theme={theme} xmas={data.theme === "xmas"} title="МАРАФОНЫ СЕЗОНА" meta="весь месяц" quests={data.season_quests ?? []} />
                  <QuestGroup theme={theme} xmas={data.theme === "xmas"} title="КОМАНДНЫЕ" meta="катки с людьми из чата" quests={data.team ?? []} accent />
                  <QuestGroup theme={theme} xmas={data.theme === "xmas"} title="АНТИ-АЧИВКИ" meta="выдаются сами" quests={data.anti ?? []} blood />
                  <Text style={{ fontFamily: theme.fonts.mono, fontSize: 10.5, color: theme.colors.inkMuted, lineHeight: 15 }}>
                    📼 — нужен парс реплея (доезжает чуть позже катки) · ещё есть 20 скрытых пасхалок — узнаешь, когда триггернёшь; открытые собираются во вкладке БИНГО 🔒
                  </Text>
                </>
              )}

              {tab === "season" && (
                <View style={{ gap: 2 }}>
                  {seasonErr ? (
                    <Text style={{ fontFamily: theme.fonts.mono, fontSize: 11, color: BLOOD, marginBottom: 6 }}>
                      ⚠ Не удалось обновить — потяни вниз
                    </Text>
                  ) : null}
                  {!rows ? (
                    <ActivityIndicator color={theme.colors.accent} />
                  ) : rows.length === 0 ? (
                    <Text style={{ fontFamily: theme.fonts.mono, fontSize: 12, color: theme.colors.inkMuted }}>
                      Пока никто не привязал Steam
                    </Text>
                  ) : (
                    rows.map((r, i) => (
                      <View key={r.user_id}>
                        <Pressable
                          onPress={() => toggleUser(r.user_id)}
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 9,
                            paddingVertical: 9,
                            paddingHorizontal: 8,
                            borderBottomWidth: 1,
                            borderBottomColor: theme.colors.border,
                            backgroundColor: r.user_id === auth.user?.id ? `${theme.colors.accent}14` : "transparent",
                            borderRadius: theme.radius.sm,
                          }}
                        >
                          <Text style={{ fontFamily: theme.fonts.mono, fontSize: 13, fontWeight: "800", width: 26, color: i === 0 ? GOLD : i <= 2 ? theme.colors.accent : theme.colors.inkMuted }}>
                            {i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : i + 1}
                          </Text>
                          <Avatar letter={(r.username[0] ?? "?").toUpperCase()} size={28} bg="#5865f2" uri={r.avatar_url} />
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text numberOfLines={1} style={{ fontFamily: theme.fonts.mono, fontSize: 13, fontWeight: "700", color: r.comp_color || theme.colors.ink }}>
                              {r.username}{r.comp_extra?.badge_emoji ? ` ${r.comp_extra.badge_emoji}` : r.comp_badge ? " ⛽" : ""}{r.comp_extra?.star ? " ⭐" : ""}{dotaPlaying.has(r.user_id) ? " 🎮" : ""}{r.user_id === auth.user?.id ? " (ты)" : ""}
                            </Text>
                            <Text numberOfLines={1} style={{ fontFamily: theme.fonts.mono, fontSize: 9.5, color: theme.colors.inkMuted }}>
                              ур.{r.level} · ✓{r.quests_done}{r.anti_count ? ` · 💀${r.anti_count}` : ""}{(r.comp_extra?.custom_title || r.comp_title) ? ` · «${r.comp_extra?.custom_title || r.comp_title}»` : ""}
                            </Text>
                          </View>
                          <Text style={{ fontFamily: theme.fonts.mono, fontSize: 13, fontWeight: "800", color: theme.colors.accent }}>
                            {r.gas} ⛽
                          </Text>
                        </Pressable>
                        {expandedUsers.has(r.user_id) ? (
                          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 5, paddingVertical: 8, paddingLeft: 34 }}>
                            {!userTrophies[r.user_id]?.length ? (
                              <Text style={{ fontFamily: theme.fonts.mono, fontSize: 10.5, color: theme.colors.inkMuted }}>Полка пока пустая</Text>
                            ) : (
                              userTrophies[r.user_id].map((t, j) => <TrophyChip key={j} theme={theme} t={t} />)
                            )}
                          </View>
                        ) : null}
                      </View>
                    ))
                  )}
                </View>
              )}

              {tab === "bets" && (
                <BetsTab theme={theme} refreshTick={betsTick} myId={auth.user?.id ?? 0} />
              )}

              {tab === "archive" && (
                <View style={{ gap: 14 }}>
                  {archiveErr ? (
                    <Text style={{ fontFamily: theme.fonts.mono, fontSize: 11, color: BLOOD }}>
                      ⚠ Не удалось загрузить архив — тыкни вкладку ещё раз
                    </Text>
                  ) : null}
                  {!archive && !archiveErr ? <ActivityIndicator color={theme.colors.accent} /> : null}
                  {archive && archive.length === 0 && !archiveErr ? (
                    <Text style={{ fontFamily: theme.fonts.mono, fontSize: 12, color: theme.colors.inkMuted, lineHeight: 18 }}>
                      Архив пуст — первый сезон ещё не закрыт. Финал случается сам в ночь на 1-е число 🏁
                    </Text>
                  ) : null}
                  {archive?.map((arc) => (
                    <View key={arc.season} style={{ backgroundColor: theme.colors.bgElev, borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radius.md, overflow: "hidden" }}>
                      <Text style={{ fontFamily: theme.fonts.mono, fontSize: 11, fontWeight: "800", color: theme.colors.accent, letterSpacing: 1, padding: 11, borderBottomWidth: 1, borderBottomColor: theme.colors.border }}>
                        СЕЗОН {arc.season_name.toUpperCase()} · {arc.season.slice(0, 4)}
                      </Text>
                      {arc.rows.map((r) => (
                        <View
                          key={r.user_id}
                          style={{
                            flexDirection: "row", alignItems: "center", gap: 9,
                            paddingVertical: 8, paddingHorizontal: 11,
                            borderBottomWidth: 1, borderBottomColor: theme.colors.border,
                            backgroundColor: r.user_id === auth.user?.id ? `${theme.colors.accent}14` : "transparent",
                          }}
                        >
                          <Text style={{ fontFamily: theme.fonts.mono, fontSize: 13, fontWeight: "800", width: 26, color: r.place === 1 ? GOLD : r.place === 2 ? "#c0c6cf" : r.place === 3 ? "#cd7f32" : theme.colors.inkMuted }}>
                            {r.place === 1 ? "🥇" : r.place === 2 ? "🥈" : r.place === 3 ? "🥉" : r.place}
                          </Text>
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text numberOfLines={1} style={{ fontFamily: theme.fonts.mono, fontSize: 12.5, fontWeight: "700", color: theme.colors.ink }}>
                              {r.username}{r.user_id === auth.user?.id ? " (ты)" : ""}
                            </Text>
                            <Text numberOfLines={1} style={{ fontFamily: theme.fonts.mono, fontSize: 9.5, color: r.place === 1 ? GOLD : theme.colors.inkMuted }}>
                              {r.place === 1 ? `«Чемпион ${arc.season_name}» · ` : ""}ур.{r.level} · ✓{r.quests_done}{r.anti_count ? ` · 💀${r.anti_count}` : ""}
                            </Text>
                          </View>
                          <Text style={{ fontFamily: theme.fonts.mono, fontSize: 12.5, fontWeight: "800", color: theme.colors.accent }}>
                            {r.gas} ⛽
                          </Text>
                        </View>
                      ))}
                    </View>
                  ))}
                  {archive && archive.length > 0 ? (
                    <Text style={{ fontFamily: theme.fonts.mono, fontSize: 10, color: theme.colors.inkMuted }}>
                      Ники — на момент закрытия сезона. Рамки подиума — в КОСМЕТИКЕ.
                    </Text>
                  ) : null}
                </View>
              )}

              {tab === "bingo" && <BingoGrid cells={data.bingo} />}
              {tab === "tree" && <XmasTreeTab myId={auth.user?.id ?? 0} />}

              {tab === "trophies" && (
                <View style={{ gap: 6 }}>
                  {!data.trophies?.length ? (
                    <Text style={{ fontFamily: theme.fonts.mono, fontSize: 12, color: theme.colors.inkMuted }}>
                      Пока пусто. Иди катай — газ сам себя не заработает ⛽
                    </Text>
                  ) : (
                    data.trophies.map((t, i) => (
                      <View
                        key={i}
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 9,
                          padding: 10,
                          // Тайные — золотые целиком (фон, рамка, текст), не только
                          // полоска слева: должны бросаться в глаза среди обычных.
                          backgroundColor: t.cat === "secret" ? "rgba(255,210,74,0.12)" : theme.colors.bgElev,
                          borderRadius: theme.radius.sm,
                          borderWidth: t.cat === "secret" ? 1 : 0,
                          borderColor: GOLD,
                          borderLeftWidth: 3,
                          borderLeftColor: t.cat === "anti" ? BLOOD : t.cat === "secret" ? GOLD : theme.colors.accent,
                        }}
                      >
                        <Text style={{ fontSize: 15 }}>{t.cat === "anti" ? "💀" : t.cat === "secret" ? "🔓" : t.cat === "team" ? "🤝" : "⛽"}</Text>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={{ fontFamily: theme.fonts.mono, fontSize: 12.5, fontWeight: "700", color: t.cat === "anti" ? BLOOD : t.cat === "secret" ? GOLD : theme.colors.ink }}>
                            {t.name}
                            {t.cat === "secret" ? <Text style={{ color: GOLD, fontSize: 9, letterSpacing: 1, opacity: 0.85 }}>  ТАЙНОЕ</Text> : null}
                            {t.title ? <Text style={{ color: GOLD, fontSize: 10.5 }}>  титул «{t.title}»</Text> : null}
                          </Text>
                          <Text style={{ fontFamily: theme.fonts.mono, fontSize: 9.5, color: theme.colors.inkMuted }}>
                            {new Date(t.completed_at).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                          </Text>
                        </View>
                        <Text style={{ fontFamily: theme.fonts.mono, fontSize: 12, fontWeight: "800", color: t.cat === "anti" ? BLOOD : t.cat === "secret" ? GOLD : theme.colors.accent }}>
                          +{t.gas} ⛽
                        </Text>
                      </View>
                    ))
                  )}
                </View>
              )}

              {tab === "cosmetics" && data.cosmetics && (
                <CosmeticsTab
                  theme={theme}
                  cos={data.cosmetics}
                  onSaved={(c) => setData((prev) => (prev ? { ...prev, cosmetics: c } : prev))}
                />
              )}
            </View>
          </>
        )}
      </ScrollView>
    </ScreenContainer>
  );
}

function QuestGroup({ theme, title, meta, quests, pool, blood, accent, xmas }: {
  theme: ThemeT;
  title: string;
  meta: string;
  quests: CompendiumQuest[];
  pool?: CompendiumQuest[];
  blood?: boolean;
  accent?: boolean;
  xmas?: boolean; // декабрь: гирлянда по верху заголовка секции
}) {
  const [expanded, setExpanded] = useState(false);
  const { width: screenW } = useWindowDimensions();
  if (!quests.length) return null;
  const hasPool = !!pool?.length && pool.length > quests.length;
  const items = hasPool && expanded ? pool! : quests;
  const edge = blood ? BLOOD : theme.colors.accent;
  return (
    <View style={{ borderWidth: 1, borderColor: theme.colors.border, borderLeftWidth: blood || accent ? 3 : 1, borderLeftColor: blood || accent ? edge : theme.colors.border, borderRadius: theme.radius.md, overflow: "hidden" }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: 10, paddingTop: xmas ? 20 : 10, backgroundColor: theme.colors.bgElev, borderBottomWidth: 1, borderBottomColor: theme.colors.border, gap: 8, overflow: "hidden" }}>
        {xmas ? <XmasGarland top={-4} height={20} width={screenW - 30} /> : null}
        <Text style={{ fontFamily: theme.fonts.mono, fontSize: 11, fontWeight: "800", letterSpacing: 0.8, color: blood ? BLOOD : theme.colors.accent }}>
          // {title}
        </Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flexShrink: 1 }}>
          <Text numberOfLines={1} style={{ fontFamily: theme.fonts.mono, fontSize: 9, color: theme.colors.inkMuted, flexShrink: 1 }}>{meta}</Text>
          {hasPool ? (
            <Pressable onPress={() => setExpanded((v) => !v)} hitSlop={8}>
              <Text style={{ fontFamily: theme.fonts.mono, fontSize: 10, fontWeight: "700", color: theme.colors.accent }}>
                {expanded ? "свернуть ▴" : `пул (${pool!.length}) ▾`}
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>
      {items.map((q) => {
        const inactive = expanded && hasPool && q.active === false;
        return (
          <View key={q.id} style={{ flexDirection: "row", gap: 9, padding: 10, borderBottomWidth: 1, borderBottomColor: theme.colors.border, opacity: inactive ? 0.45 : q.done ? 0.7 : 1 }}>
            <Text style={{ fontFamily: theme.fonts.mono, fontSize: 10.5, width: 24, color: q.done ? theme.colors.accent : theme.colors.inkMuted }}>
              {q.done ? "✓" : String(q.num).padStart(2, "0")}
            </Text>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ fontFamily: theme.fonts.mono, fontSize: 12.5, fontWeight: "700", color: theme.colors.ink, textDecorationLine: q.done ? "line-through" : "none" }}>
                {q.name}
                {q.needs_parse ? " 📼" : ""}
                {q.title ? <Text style={{ color: GOLD, fontSize: 10 }}>  титул</Text> : null}
                {expanded && hasPool && q.active && !q.done ? <Text style={{ color: theme.colors.accent, fontSize: 9.5 }}>  ● активно</Text> : null}
                {inactive ? <Text style={{ color: theme.colors.inkMuted, fontSize: 9.5 }}>  не в ротации</Text> : null}
              </Text>
              <Text style={{ fontFamily: theme.fonts.body, fontSize: 11.5, color: theme.colors.inkDim, marginTop: 1 }}>{q.desc}</Text>
              {typeof q.progress === "number" && typeof q.target === "number" && !q.done ? (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 7, marginTop: 5 }}>
                  <View style={{ flex: 1, maxWidth: 170, height: 4, backgroundColor: theme.colors.bgInput, borderRadius: 3, overflow: "hidden" }}>
                    <View style={{ height: "100%", width: `${Math.min(100, (q.progress / q.target) * 100)}%`, backgroundColor: theme.colors.accent }} />
                  </View>
                  <Text style={{ fontFamily: theme.fonts.mono, fontSize: 9.5, color: theme.colors.inkMuted }}>
                    {q.progress}/{q.target}
                  </Text>
                </View>
              ) : null}
            </View>
            <Text style={{ fontFamily: theme.fonts.mono, fontSize: 11.5, fontWeight: "800", color: blood ? BLOOD : theme.colors.accent }}>
              {blood && q.gas >= 0 ? "+" : ""}{q.gas} ⛽
            </Text>
          </View>
        );
      })}
    </View>
  );
}

export function TrophyChip({ theme, t }: { theme: ThemeT; t: CompendiumTrophy }) {
  const bad = t.cat === "anti";
  const secret = t.cat === "secret";
  const c = bad ? BLOOD : secret ? GOLD : theme.colors.accent;
  const icon = bad ? "💀 " : secret ? "🔓 " : "";
  return (
    <Pressable
      // Тап по ачивке — короткое описание (у тайных сервер шлёт «???»).
      // В вебе RN-овский Alert — пустышка, поэтому window.alert.
      onPress={() => {
        const title = `${icon}${t.name}`;
        if (Platform.OS === "web") window.alert(`${title}\n\n${t.desc || ""}`);
        else Alert.alert(title, t.desc || "");
      }}
      style={{ paddingHorizontal: 7, paddingVertical: 3, borderWidth: 1, borderColor: c, borderRadius: theme.radius.sm, backgroundColor: secret ? `${c}26` : `${c}14` }}
    >
      <Text style={{ fontFamily: theme.fonts.mono, fontSize: 10, fontWeight: "700", color: c }}>
        {icon}{t.name}
      </Text>
    </Pressable>
  );
}

const BET_MARKETS: Array<{ key: string; name: string; sides: Array<[string, string]> }> = [
  { key: "match", name: "ИСХОД", sides: [["win", "победа"], ["lose", "поражение"]] },
  { key: "kills", name: "УБИЙСТВА", sides: [["over", "больше"], ["under", "меньше"]] },
  { key: "kda", name: "KDA", sides: [["over", "больше"], ["under", "меньше"]] },
  { key: "roshan", name: "РОШАНЫ", sides: [["over", "возьмут"], ["under", "не возьмут"]] },
  { key: "streak", name: "ВИНСТРИК", sides: [["win", "подряд"]] },
];

// Логика ставок — ОДНА на классическую вкладку и v2-раздел (обзор, выбор
// цели/рынка/стороны/серии, стейк, размещение, ва-банк с подтверждением).
export function useBetsLogic(refreshTick: number) {
  const [ov, setOv] = useState<BetsOverview | null>(null);
  const [loadErr, setLoadErr] = useState(false);
  const [targetId, setTargetId] = useState(0);
  const [market, setMarket] = useState("match");
  const [side, setSide] = useState("win");
  const [streakLen, setStreakLen] = useState(2);
  const [stake, setStake] = useState("20");
  const [busy, setBusy] = useState(false);
  const [placeErr, setPlaceErr] = useState("");
  const [placedOk, setPlacedOk] = useState("");

  useEffect(() => {
    let alive = true;
    compendiumApi.bets()
      .then((res) => { if (alive) { setOv(res.data); setLoadErr(false); } })
      .catch(() => { if (alive) setLoadErr(true); });
    return () => { alive = false; };
  }, [refreshTick]);

  const target = ov?.targets.find((t) => t.user_id === targetId) || null;
  const onSelf = target?.is_me ?? false;
  const marketDef = BET_MARKETS.find((m) => m.key === market)!;
  const sides = onSelf ? marketDef.sides.filter(([k]) => k === "win" || k === "over") : marketDef.sides;
  const effSide = sides.some(([k]) => k === side) ? side : sides[0][0];
  const cap = !ov ? 0 : market === "streak" ? (ov.streak_stake_max[String(streakLen)] ?? 10) : ov.stake_max;
  const mult = market === "streak" ? 2 ** streakLen : 2;
  const lineText = !target ? "" :
    market === "kills" ? `линия: ${target.kills_line} (средняя)` :
    market === "kda" ? `линия: ${(target.kda_line / 10).toFixed(1)} (средняя)` :
    market === "roshan" ? `линия: ${target.roshan_line} рошана (нужен парс 📼)` :
    market === "streak" ? "победы строго подряд" : "следующая рейтинговая";

  const place = async (allIn: boolean) => {
    if (!target || busy || !ov) return;
    setBusy(true);
    setPlaceErr("");
    setPlacedOk("");
    try {
      const res = await compendiumApi.placeBet({
        target_id: target.user_id, market, side: effSide,
        ...(market === "streak" ? { line: streakLen } : {}),
        stake: allIn ? ov.my_gas : Math.round(Number(stake) || 0),
        ...(allIn ? { all_in: true } : {}),
      });
      setOv((prev) => prev ? { ...prev, my_gas: res.data.my_gas, open: [res.data.bet, ...prev.open] } : prev);
      setPlacedOk(`${allIn ? "Ва-банк принят!" : "Принято!"} ${res.data.bet.label} · ${res.data.bet.stake}⛽ (×${mult})`);
      return true;
    } catch (e) {
      setPlaceErr(apiErrorMessage(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  // Ва-банк: весь газ сезона мимо потолка, на стрик нельзя. Подтверждение:
  // в PWA Alert react-native-web — пустышка, там window.confirm
  const canAllIn = !!ov && market !== "streak" && ov.my_gas >= ov.stake_min;
  const placeAllIn = () => {
    if (!target || busy || !canAllIn || !ov) return;
    const who = target.is_me ? "себя" : target.username;
    const q = `Поставить весь газ сезона (${ov.my_gas}⛽) на ${who}? Отмены нет, в чат уйдёт объявление.`;
    if (Platform.OS === "web") {
      if (typeof window !== "undefined" && window.confirm(q)) void place(true);
      return;
    }
    Alert.alert("Ва-банк", q, [
      { text: "Отмена", style: "cancel" },
      { text: "Ставлю всё", style: "destructive", onPress: () => void place(true) },
    ]);
  };

  const pickTarget = (id: number) => { setTargetId(id); setPlacedOk(""); };
  const pickMarket = (k: string) => { setMarket(k); setPlacedOk(""); };

  return {
    ov, loadErr, targetId, market, side, streakLen, stake, busy, placeErr, placedOk,
    setStake, setSide, setStreakLen, pickTarget, pickMarket,
    target, onSelf, sides, effSide, cap, mult, lineText, place, placeAllIn, canAllIn,
  };
}

export const betOutcome = (b: BetOut, inkMuted: string, accent: string) =>
  b.status === "won" ? { t: `✅ +${b.payout - b.stake}⛽`, c: "#57f287" }
    : b.status === "lost" ? { t: `❌ -${b.stake}⛽`, c: BLOOD }
    : b.status === "refunded" ? { t: "↩ возврат", c: inkMuted }
    : { t: `${b.stake}⛽`, c: accent };

function BetsTab({ theme, refreshTick, myId }: { theme: ThemeT; refreshTick: number; myId: number }) {
  const {
    ov, loadErr, targetId, market, streakLen, stake, busy, placeErr, placedOk,
    setStake, setSide, setStreakLen, pickTarget, pickMarket,
    target, onSelf, sides, effSide, cap, mult, lineText, place, placeAllIn, canAllIn,
  } = useBetsLogic(refreshTick);

  if (loadErr) {
    return <Text style={{ fontFamily: theme.fonts.mono, fontSize: 11, color: BLOOD }}>⚠ Не удалось загрузить — потяни вниз</Text>;
  }
  if (!ov) return <ActivityIndicator color={theme.colors.accent} />;

  const chip = (active: boolean) => ({
    paddingHorizontal: 11, paddingVertical: 7,
    borderRadius: theme.radius.sm,
    backgroundColor: active ? theme.colors.accent : theme.colors.bgElev,
    borderWidth: 1, borderColor: active ? theme.colors.accent : theme.colors.border,
    opacity: busy ? 0.7 : 1,
  }) as const;
  const chipText = (active: boolean) => ({
    fontFamily: theme.fonts.mono, fontSize: 11.5, fontWeight: "700",
    color: active ? theme.colors.accentText : theme.colors.ink,
  }) as const;

  const outcome = (b: BetOut) => betOutcome(b, theme.colors.inkMuted, theme.colors.accent);

  const betRow = (b: BetOut, showOutcome: boolean) => (
    <View key={b.id} style={{ flexDirection: "row", alignItems: "baseline", gap: 8, paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: theme.colors.border }}>
      <Text style={{ fontFamily: theme.fonts.mono, fontSize: 11.5, fontWeight: "700", color: b.bettor_id === myId ? theme.colors.accent : theme.colors.ink }}>
        {b.bettor_id === myId ? "ты" : b.bettor}
      </Text>
      <Text numberOfLines={1} style={{ flex: 1, fontFamily: theme.fonts.mono, fontSize: 10.5, color: theme.colors.inkMuted }}>
        → {b.target_id === b.bettor_id ? "себя" : b.target}: {b.label}
        {b.market === "streak" && b.status === "open" ? ` · ${b.progress}/${b.line}` : ""}
        {b.pending_parse ? " · 📼" : ""}
      </Text>
      <Text style={{ fontFamily: theme.fonts.mono, fontSize: 11.5, fontWeight: "800", color: showOutcome ? outcome(b).c : theme.colors.accent }}>
        {showOutcome ? outcome(b).t : `${b.stake}⛽`}
      </Text>
    </View>
  );

  return (
    <View style={{ gap: 14 }}>
      <View style={{ backgroundColor: theme.colors.bgElev, borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radius.md, padding: 12, gap: 10 }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
          <Text style={{ fontFamily: theme.fonts.mono, fontSize: 11, fontWeight: "800", letterSpacing: 1, color: theme.colors.accent }}>НОВАЯ СТАВКА</Text>
          <Text style={{ fontFamily: theme.fonts.mono, fontSize: 11, color: theme.colors.inkMuted }}>твой газ: <Text style={{ color: theme.colors.accent, fontWeight: "800" }}>{ov.my_gas} ⛽</Text></Text>
        </View>
        {!ov.linked ? (
          <Text style={{ fontFamily: theme.fonts.mono, fontSize: 11.5, color: theme.colors.inkMuted, lineHeight: 17 }}>
            Ставки — только для привязанных к Dota (вкладка «Я»). Чужие видно и так 👇
          </Text>
        ) : (
          <>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
              {ov.targets.map((t) => (
                <Pressable key={t.user_id} onPress={() => pickTarget(t.user_id)} style={chip(targetId === t.user_id)}>
                  <Text style={chipText(targetId === t.user_id)}>{t.is_me ? "на себя 💪" : t.username}</Text>
                </Pressable>
              ))}
            </View>
            {target ? (
              <>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  {BET_MARKETS.map((m) => (
                    <Pressable key={m.key} onPress={() => pickMarket(m.key)} style={chip(market === m.key)}>
                      <Text style={chipText(market === m.key)}>{m.name}</Text>
                    </Pressable>
                  ))}
                </View>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
                  {market === "streak" ? (
                    [2, 3, 5].map((k) => (
                      <Pressable key={k} onPress={() => setStreakLen(k)} style={chip(streakLen === k)}>
                        <Text style={chipText(streakLen === k)}>{k} побед ×{2 ** k}</Text>
                      </Pressable>
                    ))
                  ) : (
                    sides.map(([k, label]) => (
                      <Pressable key={k} onPress={() => setSide(k)} style={chip(effSide === k)}>
                        <Text style={chipText(effSide === k)}>{label}</Text>
                      </Pressable>
                    ))
                  )}
                  <Text style={{ fontFamily: theme.fonts.mono, fontSize: 10, color: theme.colors.inkMuted }}>{lineText}</Text>
                </View>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                  <TextInput
                    value={stake}
                    onChangeText={setStake}
                    keyboardType="number-pad"
                    style={{
                      fontFamily: theme.fonts.mono, width: 74, paddingHorizontal: 10, paddingVertical: 7,
                      backgroundColor: theme.colors.bg, color: theme.colors.ink, fontSize: 13,
                      borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radius.sm,
                    }}
                  />
                  <Text style={{ fontFamily: theme.fonts.mono, fontSize: 10, color: theme.colors.inkMuted }}>
                    {ov.stake_min}–{cap}⛽ · выплата ×{mult}
                  </Text>
                  <Pressable onPress={() => void place(false)} disabled={busy} style={{ backgroundColor: theme.colors.accent, borderRadius: theme.radius.sm, paddingHorizontal: 16, paddingVertical: 9, opacity: busy ? 0.6 : 1 }}>
                    <Text style={{ fontFamily: theme.fonts.mono, fontSize: 11.5, fontWeight: "800", color: theme.colors.accentText }}>ПОСТАВИТЬ</Text>
                  </Pressable>
                  {market !== "streak" ? (
                    <Pressable
                      onPress={placeAllIn}
                      disabled={busy || !canAllIn}
                      accessibilityLabel="Ва-банк"
                      style={{ borderWidth: 1, borderColor: BLOOD, borderRadius: theme.radius.sm, paddingHorizontal: 12, paddingVertical: 8, opacity: busy || !canAllIn ? 0.5 : 1 }}
                    >
                      <Text style={{ fontFamily: theme.fonts.mono, fontSize: 11.5, fontWeight: "800", color: BLOOD }}>ВА-БАНК · {ov.my_gas}⛽</Text>
                    </Pressable>
                  ) : null}
                </View>
                {onSelf ? (
                  <Text style={{ fontFamily: theme.fonts.mono, fontSize: 10, color: theme.colors.inkMuted }}>
                    На себя — только за успех: селф-челлендж. Руин не оплачивается 🙂
                  </Text>
                ) : null}
                {placeErr ? <Text style={{ fontFamily: theme.fonts.mono, fontSize: 11, color: BLOOD }}>{placeErr}</Text> : null}
                {placedOk ? <Text style={{ fontFamily: theme.fonts.mono, fontSize: 11, color: "#57f287" }}>{placedOk}</Text> : null}
              </>
            ) : (
              <Text style={{ fontFamily: theme.fonts.mono, fontSize: 10.5, color: theme.colors.inkMuted }}>Выбери, на кого ставишь 👆</Text>
            )}
            <Text style={{ fontFamily: theme.fonts.mono, fontSize: 9.5, color: theme.colors.inkMuted, lineHeight: 14 }}>
              Газ списывается сразу. Рассудит поллер по следующей катке; сам в катке цели — ставка
              аннулируется (анти-руин). Нет катки 24ч (стрик — 7 дней) — газ вернётся.
            </Text>
          </>
        )}
      </View>

      <View style={{ backgroundColor: theme.colors.bgElev, borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radius.md, padding: 12 }}>
        <Text style={{ fontFamily: theme.fonts.mono, fontSize: 11, fontWeight: "800", letterSpacing: 1, color: theme.colors.accent, marginBottom: 4 }}>
          ОТКРЫТЫЕ · {ov.open.length}
        </Text>
        {!ov.open.length ? (
          <Text style={{ fontFamily: theme.fonts.mono, fontSize: 11, color: theme.colors.inkMuted }}>Пока тихо — стол ждёт смелых ⛽</Text>
        ) : ov.open.map((b) => betRow(b, false))}
      </View>

      <View style={{ backgroundColor: theme.colors.bgElev, borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radius.md, padding: 12 }}>
        <Text style={{ fontFamily: theme.fonts.mono, fontSize: 11, fontWeight: "800", letterSpacing: 1, color: theme.colors.accent, marginBottom: 4 }}>
          МОИ ПОСЛЕДНИЕ
        </Text>
        {!ov.my_recent.length ? (
          <Text style={{ fontFamily: theme.fonts.mono, fontSize: 11, color: theme.colors.inkMuted }}>История пуста — сделай первую ставку</Text>
        ) : ov.my_recent.map((b) => betRow(b, true))}
      </View>
    </View>
  );
}

// Строка косметики — на уровне модуля (внутри CosmeticsTab была новым типом
// на каждый рендер: ввод «Своего титула» терял фокус после каждой буквы).
function Row({ theme, lvl, need, name, desc, children, trophy }: {
  theme: ThemeT; lvl: number; need: number; name: string; desc: string; children?: React.ReactNode; trophy?: boolean;
}) {
  const locked = !trophy && lvl < need;
  return (
    <View style={{ gap: 7, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: theme.colors.border, opacity: locked ? 0.65 : 1 }}>
      <View style={{ flexDirection: "row", gap: 8, alignItems: "baseline" }}>
        <Text style={{ fontFamily: theme.fonts.mono, fontSize: 10, fontWeight: "800", color: locked ? theme.colors.inkMuted : theme.colors.accent, minWidth: 38 }}>
          {trophy ? "🏆" : locked ? `🔒 ${need}` : `ур.${need}`}
        </Text>
        <Text style={{ fontFamily: theme.fonts.mono, fontSize: 12.5, fontWeight: "700", color: theme.colors.ink }}>{name}</Text>
      </View>
      <Text style={{ fontFamily: theme.fonts.body, fontSize: 11, color: theme.colors.inkMuted, paddingLeft: 46 }}>
        {locked ? `Откроется на уровне ${need} · ${desc}` : desc}
      </Text>
      {!locked ? <View style={{ paddingLeft: 46 }}>{children}</View> : null}
    </View>
  );
}

export function CosmeticsTab({ theme, cos, onSaved }: {
  theme: ThemeT;
  cos: CompendiumCosmetics;
  onSaved: (c: CompendiumCosmetics) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [customTitle, setCustomTitle] = useState(cos.extra?.custom_title ?? "");
  const lvl = cos.max_level;
  const U = cos.unlocks;
  const ex = cos.extra ?? {};
  const allColors = [...cos.palette, ...(cos.palette2 ?? [])];
  const p2Need = U.palette2 ?? 14;
  const legendNeed = U.frame_legend ?? 25;

  const save = async (patch: { badge?: boolean; title?: string; color?: string; frame?: string; extra?: Record<string, unknown> }) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await compendiumApi.updateCosmetics(patch);
      onSaved(res.data);
    } catch (e) {
      Alert.alert("Не получилось", apiErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const chip = (active: boolean, locked = false) =>
    ({
      paddingHorizontal: 11,
      paddingVertical: 7,
      borderRadius: theme.radius.sm,
      backgroundColor: active ? theme.colors.accent : theme.colors.bgElev,
      borderWidth: 1,
      borderColor: active ? theme.colors.accent : theme.colors.border,
      opacity: locked ? 0.5 : busy ? 0.7 : 1,
    }) as const;
  const chipText = (active: boolean) =>
    ({
      fontFamily: theme.fonts.mono,
      fontSize: 11.5,
      fontWeight: "700",
      color: active ? theme.colors.accentText : theme.colors.ink,
    }) as const;

  // trophy: разблокировка не уровнем, а местом в финале — замки́ на кнопках
  return (
    <View>
      <Text style={{ fontFamily: theme.fonts.mono, fontSize: 10, color: theme.colors.inkMuted, marginBottom: 4 }}>
        открыто уровнем {lvl} · уровень — по лучшему сезону, ставки могут его опустить 🎲
      </Text>

      <Row theme={theme} lvl={lvl} need={U.badge ?? 2} name="Значок ⛽ у ника" desc="Виден в чате и списках">
        <Pressable onPress={() => save({ badge: !cos.badge })} disabled={busy} style={chip(cos.badge)}>
          <Text style={chipText(cos.badge)}>{cos.badge ? "Вкл" : "Выкл"}</Text>
        </Pressable>
      </Row>

      <Row theme={theme} lvl={lvl} need={U.title ?? 4} trophy={lvl < (U.title ?? 4) && !!cos.podium_frames?.gold} name="Титул под ником" desc="Из заработанных — прожарочные тоже считаются">
        {cos.earned_titles.length === 0 ? (
          <Text style={{ fontFamily: theme.fonts.mono, fontSize: 11, color: theme.colors.inkMuted, fontStyle: "italic" }}>
            Пока ни одного — закрывай громкие задания
          </Text>
        ) : (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            <Pressable onPress={() => save({ title: "" })} disabled={busy} style={chip(!cos.title)}>
              <Text style={chipText(!cos.title)}>без титула</Text>
            </Pressable>
            {cos.earned_titles.filter((t) => lvl >= (U.title ?? 4) || t.startsWith("Чемпион ")).map((t) => (
              <Pressable key={t} onPress={() => save({ title: t })} disabled={busy} style={chip(cos.title === t)}>
                <Text style={chipText(cos.title === t)}>«{t}»</Text>
              </Pressable>
            ))}
          </View>
        )}
      </Row>

      <Row theme={theme} lvl={lvl} need={U.color ?? 6} name="Цвет ника" desc="Палитра Гандолы — виден всем в чате">
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          <Pressable onPress={() => save({ color: "" })} disabled={busy} style={chip(!cos.color)}>
            <Text style={chipText(!cos.color)}>обычный</Text>
          </Pressable>
          {cos.palette.map((c) => (
            <Pressable
              key={c}
              onPress={() => save({ color: c })}
              disabled={busy}
              style={{
                width: 28,
                height: 28,
                borderRadius: 14,
                backgroundColor: c,
                borderWidth: cos.color === c ? 3 : 1,
                borderColor: cos.color === c ? theme.colors.ink : theme.colors.border,
              }}
            />
          ))}
        </View>
        {/* Вторая палитра (ур.14) — тыква, кровь, яд, лёд, кость */}
        {(cos.palette2?.length ?? 0) > 0 ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center", marginTop: 8 }}>
            <Text style={{ fontFamily: theme.fonts.mono, fontSize: 10, color: lvl < p2Need ? theme.colors.inkMuted : theme.colors.accent }}>
              {lvl < p2Need ? `🔒 ${p2Need} · вторая палитра` : "вторая палитра"}
            </Text>
            {cos.palette2!.map((c) => (
              <Pressable
                key={c}
                onPress={() => lvl >= p2Need && save({ color: c })}
                disabled={busy || lvl < p2Need}
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 14,
                  backgroundColor: c,
                  opacity: lvl < p2Need ? 0.35 : 1,
                  borderWidth: cos.color === c ? 3 : 1,
                  borderColor: cos.color === c ? theme.colors.ink : theme.colors.border,
                }}
              />
            ))}
          </View>
        ) : null}
      </Row>

      <Row theme={theme} lvl={lvl} need={U.frame_lime ?? 8} name="Рамка аватарки" desc="Лаймовая — «ветеран сезона», переливающаяся — 12-й, легендарная — 25-й">
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          <Pressable onPress={() => save({ frame: "" })} disabled={busy} style={chip(!cos.frame)}>
            <Text style={chipText(!cos.frame)}>без рамки</Text>
          </Pressable>
          <Pressable onPress={() => save({ frame: "lime" })} disabled={busy} style={chip(cos.frame === "lime")}>
            <Text style={chipText(cos.frame === "lime")}>лаймовая</Text>
          </Pressable>
          <Pressable
            onPress={() => lvl >= (U.frame_animated ?? 12) && save({ frame: "animated" })}
            disabled={busy || lvl < (U.frame_animated ?? 12)}
            style={chip(cos.frame === "animated", lvl < (U.frame_animated ?? 12))}
          >
            <Text style={chipText(cos.frame === "animated")}>
              переливающаяся{lvl < (U.frame_animated ?? 12) ? ` 🔒${U.frame_animated ?? 12}` : ""}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => lvl >= legendNeed && save({ frame: "legend" })}
            disabled={busy || lvl < legendNeed}
            style={chip(cos.frame === "legend", lvl < legendNeed)}
          >
            <Text style={chipText(cos.frame === "legend")}>легендарная{lvl < legendNeed ? ` 🔒${legendNeed}` : ""}</Text>
          </Pressable>
        </View>
      </Row>

      <Row theme={theme} lvl={lvl} trophy need={0} name="Рамки подиума" desc="За место в финале сезона — остаются навсегда">
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          {(cos.podium_frames?.gold || cos.podium_frames?.silver || cos.podium_frames?.bronze) ? (
            <Pressable onPress={() => save({ frame: "" })} disabled={busy} style={chip(!cos.frame)}>
              <Text style={chipText(!cos.frame)}>без рамки</Text>
            </Pressable>
          ) : null}
          {(["gold", "silver", "bronze"] as const).map((f) => {
            const pf = cos.podium_frames || { gold: false, silver: false, bronze: false };
            const has = pf[f];
            const label = f === "gold" ? "🥇 золотая" : f === "silver" ? "🥈 серебряная" : "🥉 бронзовая";
            return (
              <Pressable key={f} onPress={() => has && save({ frame: f })} disabled={busy || !has} style={chip(cos.frame === f, !has)}>
                <Text style={chipText(cos.frame === f)}>{label}{has ? "" : " 🔒"}</Text>
              </Pressable>
            );
          })}
        </View>
      </Row>

      <Row theme={theme} lvl={lvl} need={U.dota_gold ?? 10} name="Золотой /dota" desc="Твой зов «Газуем в дотан» — с короной. Включается сам.">
        <Text style={{ fontFamily: theme.fonts.mono, fontSize: 11, color: GOLD }}>👑 активен — просто напиши /dota</Text>
      </Row>

      {/* --- Октябрь 2026: уровни 13–30 --- */}
      <Row theme={theme} lvl={lvl} need={U.badge_emoji ?? 13} name="Свой значок у ника" desc="Вместо ⛽ — из набора; виден в таблице сезона и профиле">
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          <Pressable onPress={() => save({ extra: { badge_emoji: "" } })} disabled={busy} style={chip(!ex.badge_emoji)}>
            <Text style={chipText(!ex.badge_emoji)}>{cos.badge ? "обычный ⛽" : "без значка"}</Text>
          </Pressable>
          {(cos.badge_emojis ?? []).map((e) => (
            <Pressable key={e} onPress={() => save({ extra: { badge_emoji: e } })} disabled={busy} style={{ ...chip(ex.badge_emoji === e), paddingHorizontal: 9 }}>
              <Text style={{ fontSize: 16 }}>{e}</Text>
            </Pressable>
          ))}
        </View>
      </Row>

      <Row theme={theme} lvl={lvl} need={U.card_back ?? 16} name="Рубашка карт в покере" desc="Соперники видят твои закрытые карты с ней — за столом на компе и в телефоне">
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          <Pressable onPress={() => save({ extra: { card_back: "" } })} disabled={busy} style={chip(!ex.card_back)}>
            <Text style={chipText(!ex.card_back)}>обычная</Text>
          </Pressable>
          {(cos.card_backs ?? []).map((b) => (
            <Pressable
              key={b}
              onPress={() => save({ extra: { card_back: b } })}
              disabled={busy}
              accessibilityLabel={`Рубашка ${CARD_BACK_LABELS[b] ?? b}`}
              style={{ padding: 3, borderWidth: 2, borderColor: ex.card_back === b ? theme.colors.accent : "transparent", borderRadius: theme.radius.sm, opacity: busy ? 0.7 : 1 }}
            >
              <CardBackFace back={b} w={36} h={50} radius={4} />
            </Pressable>
          ))}
        </View>
      </Row>
      <Row theme={theme} lvl={lvl} need={U.glow ?? 15} name="Свечение ника" desc="Ник светится цветом ника в чате на компе и в списках">
        <Pressable onPress={() => save({ extra: { glow: !ex.glow } })} disabled={busy} style={chip(!!ex.glow)}>
          <Text style={chipText(!!ex.glow)}>{ex.glow ? "Вкл" : "Выкл"}</Text>
        </Pressable>
      </Row>

      <Row theme={theme} lvl={lvl} need={U.bubble ?? 17} name="Обводка сообщений" desc="Цветная рамка вокруг твоих пузырей в чате на компе — видят все">
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          <Pressable onPress={() => save({ extra: { bubble: "" } })} disabled={busy} style={chip(!ex.bubble)}>
            <Text style={chipText(!ex.bubble)}>без обводки</Text>
          </Pressable>
          {allColors.map((c) => (
            <Pressable
              key={c}
              onPress={() => save({ extra: { bubble: c } })}
              disabled={busy}
              style={{
                width: 28,
                height: 28,
                borderRadius: 14,
                borderWidth: ex.bubble === c ? 4 : 2.5,
                borderColor: c,
                backgroundColor: ex.bubble === c ? theme.colors.bgElevH : "transparent",
              }}
            />
          ))}
        </View>
      </Row>

      <Row theme={theme} lvl={lvl} need={U.custom_title ?? 19} name="Свой титул" desc="Любой текст до 20 символов — важнее заработанного">
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
          <TextInput
            value={customTitle}
            onChangeText={setCustomTitle}
            maxLength={20}
            placeholder="Тыквенный лорд"
            placeholderTextColor={theme.colors.inkMuted}
            style={{
              fontFamily: theme.fonts.mono,
              fontSize: 12,
              color: theme.colors.ink,
              backgroundColor: theme.colors.bgInput,
              borderWidth: 1,
              borderColor: theme.colors.border,
              borderRadius: theme.radius.sm,
              paddingHorizontal: 10,
              paddingVertical: 7,
              minWidth: 170,
            }}
          />
          <Pressable onPress={() => save({ extra: { custom_title: customTitle.trim() } })} disabled={busy || !customTitle.trim()} style={chip(false)}>
            <Text style={chipText(false)}>Надеть</Text>
          </Pressable>
          {ex.custom_title ? (
            <Pressable onPress={() => { setCustomTitle(""); void save({ extra: { custom_title: "" } }); }} disabled={busy} style={chip(false)}>
              <Text style={chipText(false)}>снять</Text>
            </Pressable>
          ) : null}
        </View>
      </Row>

      <Row theme={theme} lvl={lvl} need={U.star ?? 30} name="Звезда легенды" desc="⭐ после ника — потолок Гандолиума">
        <Pressable onPress={() => save({ extra: { star: !ex.star } })} disabled={busy} style={chip(!!ex.star)}>
          <Text style={chipText(!!ex.star)}>{ex.star ? "Вкл" : "Выкл"}</Text>
        </Pressable>
      </Row>
    </View>
  );
}

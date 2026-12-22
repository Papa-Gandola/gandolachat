import { useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";

import { CompendiumSeasonRow, CompendiumTrophy, SeasonArchive, SeasonPrizeTeaser } from "../../services/api";
import { TrophyChip, seasonName } from "../../screens/compendium/CompendiumScreen";
import { useTheme } from "../../theme";
import { Icon } from "../Icon";
import { Corners, Nick, V2Avatar } from "../primitives";
import { V2Theme, v2Label } from "../theme";
import { BLOOD, GOLD, V2GGroupTitle } from "./V2GShell";

// Раздел СЕЗОН (макет MGandoliumSeason): приз чемпиону, таблица (тап по
// строке — полка трофеев), архив закрытых сезонов раскрывающимся блоком.

export function V2GPrize({ t, prize }: { t: V2Theme; prize: SeasonPrizeTeaser | null }) {
  if (!prize || (!prize.drawn && !prize.last)) return null;
  return (
    <View style={{ padding: 12, gap: 4, borderRadius: t.r.md, backgroundColor: GOLD + "14", borderWidth: 1, borderColor: GOLD + "66", position: "relative" }}>
      <Corners t={t} color={GOLD} size={7} />
      <Text style={{ fontFamily: t.monoFont, fontSize: 9.5, color: GOLD, letterSpacing: 1, fontWeight: "700" }}>{v2Label(t, "🎁 ПРИЗ ЧЕМПИОНУ СЕЗОНА")}</Text>
      {prize.revealed ? (
        <Text style={{ fontFamily: t.uiBold, fontSize: 13, fontWeight: "700", color: t.text }}>«{prize.title}» — забирает <Text style={{ color: GOLD }}>{prize.winner ?? "—"}</Text></Text>
      ) : prize.drawn ? (
        <>
          <Text style={{ fontFamily: t.monoFont, fontSize: 22, fontWeight: "800", color: GOLD, lineHeight: 26 }}>???<Text style={{ fontSize: 10, fontWeight: "400", color: t.textMuted }}>  узнаем 1-го числа вместе с чемпионом</Text></Text>
          {prize.hints.map((h, i) => <Text key={i} style={{ fontFamily: t.ui, fontSize: 12, color: t.text }}>💡 {h}</Text>)}
          {prize.next_hint_day != null ? <Text style={{ fontFamily: t.monoFont, fontSize: 10.5, color: t.textMuted }}>🔒 следующая подсказка — {prize.next_hint_day}-го</Text> : null}
          {prize.hints_total === 0 ? <Text style={{ fontFamily: t.monoFont, fontSize: 10.5, color: t.textMuted }}>без подсказок — чистая интрига</Text> : null}
        </>
      ) : null}
      {prize.last ? (
        <Text style={{ fontFamily: t.ui, fontSize: 11.5, color: prize.drawn ? t.textMuted : t.text }}>
          🏆 {seasonName(prize.last.season)}: «{prize.last.title}» — {prize.last.winner ? <Text style={{ color: GOLD, fontWeight: "700" }}>{prize.last.winner}</Text> : "чемпиона не было"}
        </Text>
      ) : null}
    </View>
  );
}

export function V2GSeason({ t, rows, seasonErr, myId, dotaPlaying, expanded, trophies, onToggleUser, prize, archive, archiveErr, onLoadArchive }: {
  t: V2Theme; rows: CompendiumSeasonRow[] | null; seasonErr: boolean; myId: number; dotaPlaying: Set<number>;
  expanded: Set<number>; trophies: Record<number, CompendiumTrophy[]>; onToggleUser: (uid: number) => void;
  prize: SeasonPrizeTeaser | null; archive: SeasonArchive[] | null; archiveErr: boolean; onLoadArchive: () => void;
}) {
  const theme = useTheme();
  const [archOpen, setArchOpen] = useState(false);
  return (
    <View style={{ paddingHorizontal: 12, paddingTop: 10, paddingBottom: 20 }}>
      <V2GPrize t={t} prize={prize} />
      <V2GGroupTitle t={t} text="Таблица" count={rows?.length} />
      {seasonErr ? <Text style={{ fontFamily: t.monoFont, fontSize: 11, color: BLOOD, marginBottom: 6 }}>⚠ Не удалось обновить — потяни вниз</Text> : null}
      {!rows ? <ActivityIndicator color={t.accent} /> : rows.length === 0 ? (
        <Text style={{ fontFamily: t.ui, fontSize: 12, color: t.textMuted }}>Пока никто не привязал Steam</Text>
      ) : rows.map((r, i) => {
        const me = r.user_id === myId;
        const open = expanded.has(r.user_id);
        return (
          <View key={r.user_id}>
            <Pressable onPress={() => onToggleUser(r.user_id)} accessibilityRole="button" accessibilityLabel={`Полка ${r.username}`}
              style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6, paddingHorizontal: 8, borderRadius: t.r.md, backgroundColor: me ? t.accentSoft : "transparent", borderBottomWidth: 1, borderBottomColor: t.border }}>
              <Text style={{ width: 18, fontFamily: t.monoFont, fontSize: 12, fontWeight: "800", color: i === 0 ? GOLD : i === 1 ? "#c0c0c0" : i === 2 ? "#cd7f32" : t.textMuted }}>{i + 1}</Text>
              <V2Avatar t={t} name={r.username} url={r.avatar_url} size={26} inDota={dotaPlaying.has(r.user_id)} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Nick t={t} name={r.username + (me ? " (ты)" : "")} user={r} size={12.5} withTitle />
                <Text numberOfLines={1} style={{ fontFamily: t.monoFont, fontSize: 9.5, color: t.textMuted }}>ур.{r.level} · ✓{r.quests_done}{r.anti_count ? ` · 💀${r.anti_count}` : ""}</Text>
              </View>
              <Text style={{ fontFamily: t.monoFont, fontSize: 12.5, fontWeight: "700", color: t.gas, minWidth: 44, textAlign: "right" }}>{r.gas} ⛽</Text>
              <Icon name={open ? "chevron-up" : "chevron-down"} size={12} color={t.textMuted} />
            </Pressable>
            {open ? (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 5, paddingVertical: 8, paddingLeft: 34 }}>
                {!trophies[r.user_id]?.length ? <Text style={{ fontFamily: t.monoFont, fontSize: 10.5, color: t.textMuted }}>Полка пока пустая</Text>
                  : trophies[r.user_id].map((tr, j) => <TrophyChip key={j} theme={theme} t={tr} />)}
              </View>
            ) : null}
          </View>
        );
      })}

      <V2GGroupTitle t={t} text="Архив сезонов" right={
        <Pressable onPress={() => { setArchOpen((v) => !v); if (!archOpen) onLoadArchive(); }} accessibilityRole="button" accessibilityLabel="Архив сезонов" hitSlop={8} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <Text style={{ fontFamily: t.monoFont, fontSize: 10.5, color: t.accent }}>{archOpen ? "свернуть" : "показать"}</Text>
          <Icon name={archOpen ? "chevron-up" : "chevron-down"} size={12} color={t.accent} />
        </Pressable>
      } />
      {archOpen ? (
        <View style={{ gap: 10 }}>
          {archiveErr ? <Text style={{ fontFamily: t.monoFont, fontSize: 11, color: BLOOD }}>⚠ Не удалось загрузить архив — тыкни ещё раз</Text> : null}
          {!archive && !archiveErr ? <ActivityIndicator color={t.accent} /> : null}
          {archive && archive.length === 0 ? <Text style={{ fontFamily: t.ui, fontSize: 12, color: t.textMuted }}>Архив пуст — первый сезон ещё не закрыт. Финал случается сам в ночь на 1-е число 🏁</Text> : null}
          {archive?.map((arc) => (
            <View key={arc.season} style={{ backgroundColor: t.bgCard, borderWidth: 1, borderColor: t.border, borderRadius: t.r.md, overflow: "hidden" }}>
              <Text style={{ fontFamily: t.monoFont, fontSize: 10.5, fontWeight: "800", color: t.accent, letterSpacing: 0.8, padding: 10, borderBottomWidth: 1, borderBottomColor: t.border, textTransform: "uppercase" }}>
                {v2Label(t, `СЕЗОН ${arc.season_name} · ${arc.season.slice(0, 4)}`)}
              </Text>
              {arc.rows.map((r) => (
                <View key={r.user_id} style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 7, paddingHorizontal: 10, borderBottomWidth: 1, borderBottomColor: t.border, backgroundColor: r.user_id === myId ? t.accentSoft : "transparent" }}>
                  <Text style={{ width: 22, fontFamily: t.monoFont, fontSize: 12, fontWeight: "800", color: r.place === 1 ? GOLD : r.place === 2 ? "#c0c0c0" : r.place === 3 ? "#cd7f32" : t.textMuted }}>{r.place === 1 ? "🥇" : r.place === 2 ? "🥈" : r.place === 3 ? "🥉" : r.place}</Text>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text numberOfLines={1} style={{ fontFamily: t.uiBold, fontSize: 12.5, fontWeight: "600", color: t.text }}>{r.username}{r.user_id === myId ? " (ты)" : ""}</Text>
                    <Text numberOfLines={1} style={{ fontFamily: t.monoFont, fontSize: 9.5, color: r.place === 1 ? GOLD : t.textMuted }}>{r.place === 1 ? `«Чемпион ${arc.season_name}» · ` : ""}ур.{r.level} · ✓{r.quests_done}{r.anti_count ? ` · 💀${r.anti_count}` : ""}</Text>
                  </View>
                  <Text style={{ fontFamily: t.monoFont, fontSize: 12, fontWeight: "800", color: t.gas }}>{r.gas} ⛽</Text>
                </View>
              ))}
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

import { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";

import { DotaRankBadge } from "../../components/DotaRankBadge";
import { CompendiumMe, CompendiumQuest, UserOut } from "../../services/api";
import { Icon, IconName } from "../Icon";
import { Bar, Chip, Pill, V2Avatar } from "../primitives";
import { V2Theme, v2Label } from "../theme";

// Гандолиум нового интерфейса — оболочка (макет MGandoliumHeader / MGTabs /
// V2GGroupTitle / V2GTask): шапка в две строки, 4 раздела (+ ЁЛКА в декабре
// и январе), заголовок группы, строка задания. Логика и данные — в
// CompendiumScreen (одна на классику и v2).

export const BLOOD = "#ff6a5e";
export const GOLD = "#ffd24a";
export type V2GTab = "quests" | "season" | "bets" | "collection" | "tree";

const THEME_EMOJI: Record<string, string> = { halloween: "🎃", nonut: "🍆", xmas: "🎄", newyear: "🎆" };
const THEME_NAME: Record<string, string> = { halloween: "хеллоуин", nonut: "недрочабрь", xmas: "рождество", newyear: "новый год" };

export function V2GHeader({ t, me, data, seasonTitle, place, total }: {
  t: V2Theme; me: UserOut | null; data: CompendiumMe; seasonTitle: string; place: number | null; total: number;
}) {
  const theme = data.theme ?? null;
  const capped = !!data.level_cap && (data.level ?? 0) >= data.level_cap;
  return (
    <View style={{ paddingHorizontal: 14, paddingTop: 10, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: t.border, backgroundColor: t.bgHeader, gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Text style={{ fontSize: 16 }}>⛽</Text>
        <Text accessibilityRole="header" style={{ flex: 1, fontSize: 16, fontFamily: t.uiBold, fontWeight: "700", color: t.text, textTransform: t.mono ? "uppercase" : "none" }}>Гандолиум</Text>
        <Chip t={t} active icon="calendar" testLabel={`Сезон ${seasonTitle}`}>
          {`${seasonTitle}${theme && THEME_EMOJI[theme] ? ` ${THEME_EMOJI[theme]}` : ""}`}
        </Chip>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <View style={{ position: "relative" }}>
          <V2Avatar t={t} name={me?.username ?? "?"} url={me?.avatar_url} size={40} />
          <View style={{ position: "absolute", right: -6, bottom: -4 }}>
            <Pill t={t} color={t.gas} ink="#1a1200" label={`Уровень ${data.level ?? 1}`}>{data.level ?? 1}</Pill>
          </View>
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
            <Text numberOfLines={1} style={{ flex: 1, fontSize: 11.5, fontFamily: t.monoFont, color: t.textDim }}>
              <Text style={{ color: t.gas, fontWeight: "700" }}>{data.gas ?? 0} ⛽</Text>
              {" · "}{place ? `${place}-е из ${total}` : "без места"} · {data.wins ?? 0}/{data.matches ?? 0}
              {theme && THEME_NAME[theme] ? ` · ${THEME_NAME[theme]}` : ""}
            </Text>
            <Text style={{ fontSize: 11.5, fontFamily: t.monoFont, color: t.textMuted }} accessibilityLabel="До следующего уровня">
              {capped ? `МАКС · ${data.level_cap}` : `${data.level_progress ?? 0} / ${data.level_target ?? "?"}`}
            </Text>
          </View>
          <Bar t={t} value={capped ? 1 : data.level_progress ?? 0} max={capped ? 1 : data.level_target ?? 1} color={t.gas} height={7} />
        </View>
        <DotaRankBadge rankTier={data.rank_tier} leaderboardRank={data.leaderboard_rank} small />
      </View>
    </View>
  );
}

export function V2GTabs({ t, active, onChange, tree, badges }: {
  t: V2Theme; active: V2GTab; onChange: (k: V2GTab) => void; tree: boolean; badges?: Partial<Record<V2GTab, number | string>>;
}) {
  const tabs: { id: V2GTab; label: string; icon: IconName }[] = [
    { id: "quests", label: "Задания", icon: "check-square" },
    { id: "season", label: "Сезон", icon: "trophy" },
    { id: "bets", label: "Ставки", icon: "zap" },
    { id: "collection", label: "Коллекция", icon: "gift" },
    ...(tree ? [{ id: "tree" as V2GTab, label: "Ёлка", icon: "sparkle" as IconName }] : []),
  ];
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: "row", borderBottomWidth: 1, borderBottomColor: t.border, backgroundColor: t.bgSidebar }}>
      {tabs.map((it) => {
        const a = it.id === active;
        const badge = badges?.[it.id];
        return (
          <Pressable key={it.id} accessibilityRole="tab" accessibilityState={{ selected: a }} accessibilityLabel={it.label} onPress={() => onChange(it.id)}
            style={{ flex: 1, height: 40, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 4, borderBottomWidth: 2, borderBottomColor: a ? t.accent : "transparent" }}>
            <Icon name={it.icon} size={13} color={a ? t.accent : t.textDim} />
            <Text style={{ fontSize: 11, fontFamily: t.uiBold, fontWeight: "600", color: a ? t.accent : t.textDim, textTransform: t.mono ? "uppercase" : "none" }}>{it.label}</Text>
            {badge != null && badge !== 0 ? <Pill t={t} color={a ? t.accent : t.bgPanel} ink={a ? t.accentInk : t.textDim} style={{ height: 16, minWidth: 16 }}>{badge}</Pill> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

export function V2GGroupTitle({ t, text, count, right, color, style }: { t: V2Theme; text: string; count?: string | number; right?: ReactNode; color?: string; style?: object }) {
  return (
    <View style={[{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 12, marginBottom: 6 }, style]}>
      <Text style={{ fontSize: 10.5, fontFamily: t.monoFont, fontWeight: "700", letterSpacing: 0.8, color: color ?? t.textDim, textTransform: "uppercase" }}>{v2Label(t, text)}</Text>
      {count != null ? <Text style={{ fontSize: 10.5, fontFamily: t.monoFont, color: t.textMuted }}>{count}</Text> : null}
      <View style={{ flex: 1 }} />
      {right}
    </View>
  );
}

// Строка задания: номер/галочка, название (+📼, титул), описание, прогресс, газ
export function V2GTask({ t, q, blood, inactive, showActive }: { t: V2Theme; q: CompendiumQuest; blood?: boolean; inactive?: boolean; showActive?: boolean }) {
  const gasColor = blood ? BLOOD : t.gas;
  return (
    <View style={{ flexDirection: "row", gap: 9, padding: 10, borderRadius: t.r.md, backgroundColor: t.bgCard, borderWidth: 1, borderColor: q.done ? t.success + "44" : t.border, opacity: inactive ? 0.45 : q.done ? 0.75 : 1 }}>
      <View style={{ width: 22, height: 22, borderRadius: t.r.sm, backgroundColor: q.done ? t.success + "26" : t.bgPanel, alignItems: "center", justifyContent: "center" }}>
        {q.done ? <Icon name="check" size={13} color={t.success} strokeWidth={2.2} /> : <Text style={{ fontFamily: t.monoFont, fontSize: 10, color: t.textMuted }}>{String(q.num).padStart(2, "0")}</Text>}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontFamily: t.uiBold, fontWeight: "600", fontSize: 13, color: t.text, textDecorationLine: q.done ? "line-through" : "none" }}>
          {q.name}{q.needs_parse ? " 📼" : ""}
          {q.title ? <Text style={{ color: GOLD, fontSize: 10, fontFamily: t.monoFont }}>  титул</Text> : null}
          {showActive && q.active && !q.done ? <Text style={{ color: t.accent, fontSize: 9.5, fontFamily: t.monoFont }}>  ● активно</Text> : null}
          {inactive ? <Text style={{ color: t.textMuted, fontSize: 9.5, fontFamily: t.monoFont }}>  не в ротации</Text> : null}
        </Text>
        <Text style={{ fontFamily: t.ui, fontSize: 11.5, color: t.textDim, marginTop: 1 }}>{q.desc}</Text>
        {typeof q.progress === "number" && typeof q.target === "number" && !q.done ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 7, marginTop: 5 }}>
            <Bar t={t} value={q.progress} max={q.target} height={4} style={{ flex: 1, maxWidth: 170 }} />
            <Text style={{ fontFamily: t.monoFont, fontSize: 9.5, color: t.textMuted }}>{q.progress}/{q.target}</Text>
          </View>
        ) : null}
      </View>
      <Text style={{ fontFamily: t.monoFont, fontSize: 11.5, fontWeight: "800", color: gasColor }}>
        {blood && q.gas >= 0 ? "+" : ""}{q.gas} ⛽
      </Text>
    </View>
  );
}

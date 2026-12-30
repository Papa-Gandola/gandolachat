import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import { NonutDecor } from "../../components/NonutDecor";
import { XmasDecor } from "../../components/XmasDecor";
import { CompendiumMe, CompendiumQuest } from "../../services/api";
import { Chip } from "../primitives";
import { V2Theme } from "../theme";
import { BLOOD, V2GGroupTitle, V2GTask } from "./V2GShell";

// Раздел ЗАДАНИЯ (макет MGandoliumTasks): чипы Все / Дневные n/5 /
// Недельные n/7 / Сезон / Командные / Анти + «скрыть выполненные»,
// сезонная панель (адвент / недрочабрь), группы с «весь пул».
type Filter = "all" | "daily" | "weekly" | "season" | "team" | "anti";

export function V2GQuests({ t, data, onOpenTree }: { t: V2Theme; data: CompendiumMe; onOpenTree?: () => void }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [hideDone, setHideDone] = useState(false);
  const done = (qs?: CompendiumQuest[]) => (qs ?? []).filter((q) => q.done).length;
  const groups: { key: Filter; title: string; meta: string; quests: CompendiumQuest[]; pool?: CompendiumQuest[]; blood?: boolean }[] = [
    { key: "daily", title: "Ежедневные", meta: "ротация в полночь МСК", quests: data.daily ?? [], pool: data.daily_pool },
    { key: "weekly", title: "Недельные", meta: "сброс в понедельник", quests: data.weekly ?? [], pool: data.weekly_pool },
    { key: "season", title: "Марафоны сезона", meta: "весь месяц", quests: data.season_quests ?? [] },
    { key: "team", title: "Командные", meta: "катки с людьми из чата", quests: data.team ?? [] },
    { key: "anti", title: "Анти-ачивки", meta: "выдаются сами", quests: data.anti ?? [], blood: true },
  ];
  const visible = groups.filter((g) => (filter === "all" || g.key === filter) && g.quests.length);
  return (
    <View style={{ paddingBottom: 20 }}>
      <View style={{ height: 44 }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 12, paddingVertical: 8, gap: 5, alignItems: "center" }}>
          <Chip t={t} active={filter === "all"} onPress={() => setFilter("all")}>Все</Chip>
          <Chip t={t} active={filter === "daily"} onPress={() => setFilter("daily")} testLabel="Дневные">{`Дневные ${done(data.daily)}/${data.daily?.length ?? 0}`}</Chip>
          <Chip t={t} active={filter === "weekly"} onPress={() => setFilter("weekly")} testLabel="Недельные">{`Недельные ${done(data.weekly)}/${data.weekly?.length ?? 0}`}</Chip>
          <Chip t={t} active={filter === "season"} onPress={() => setFilter("season")}>Сезон</Chip>
          <Chip t={t} active={filter === "team"} onPress={() => setFilter("team")}>Командные</Chip>
          <Chip t={t} active={filter === "anti"} onPress={() => setFilter("anti")} icon="warning" color={BLOOD}>Анти</Chip>
          <Chip t={t} active={hideDone} onPress={() => setHideDone((v) => !v)} icon={hideDone ? "eye-off" : "eye"} testLabel="Скрыть выполненные">{hideDone ? "выполненные скрыты" : "скрыть выполненные"}</Chip>
        </ScrollView>
      </View>
      {data.theme === "nonut" && data.abstinence ? <NonutDecor stats={data.abstinence} /> : null}
      {(data.theme === "xmas" || data.theme === "newyear") && data.advent ? <XmasDecor stats={data.advent} newYear={data.theme === "newyear"} /> : null}
      {onOpenTree ? (
        <Pressable onPress={onOpenTree} accessibilityRole="button" accessibilityLabel="К ёлке"
          style={{ marginHorizontal: 12, marginTop: 4, padding: 10, borderRadius: t.r.md, backgroundColor: t.success + "14", borderWidth: 1, borderColor: t.success + "44", flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Text style={{ fontSize: 22 }}>🎄</Text>
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: t.uiBold, fontWeight: "700", fontSize: 13, color: t.text }}>Ёлка сезона</Text>
            <Text style={{ fontFamily: t.ui, fontSize: 11, color: t.textDim }}>{data.theme === "newyear" ? "Ёлки сгорели в новогоднюю ночь — «Ёлка года» в архиве" : "Игрушки за задания, газ и уровень; 30–31 декабря — голосование"}</Text>
          </View>
          <Text style={{ fontFamily: t.monoFont, fontSize: 11, color: t.success }}>открыть →</Text>
        </Pressable>
      ) : null}
      <View style={{ paddingHorizontal: 12 }}>
        {visible.map(({ key, ...g }) => <Group key={key} t={t} {...g} hideDone={hideDone} />)}
        <Text style={{ fontFamily: t.ui, fontSize: 10.5, color: t.textMuted, lineHeight: 15, marginTop: 12 }}>
          📼 — нужен парс реплея (доезжает чуть позже катки) · 20 скрытых пасхалок открываются сами — собираются в бинго в Коллекции 🔒
        </Text>
      </View>
    </View>
  );
}

function Group({ t, title, meta, quests, pool, blood, hideDone }: { t: V2Theme; title: string; meta: string; quests: CompendiumQuest[]; pool?: CompendiumQuest[]; blood?: boolean; hideDone: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const hasPool = !!pool?.length && pool.length > quests.length;
  const items = (hasPool && expanded ? pool! : quests).filter((q) => !hideDone || !q.done);
  const doneN = quests.filter((q) => q.done).length;
  return (
    <View>
      <V2GGroupTitle t={t} text={title} count={`${doneN} / ${quests.length}`} color={blood ? BLOOD : undefined} right={
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Text numberOfLines={1} style={{ fontSize: 10, color: t.textMuted, fontFamily: t.monoFont }}>{meta}</Text>
          {hasPool ? (
            <Pressable onPress={() => setExpanded((v) => !v)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Весь пул ${title}`}>
              <Text style={{ fontFamily: t.monoFont, fontSize: 10.5, fontWeight: "700", color: t.accent }}>{expanded ? "свернуть ▴" : `весь пул (${pool!.length}) ▾`}</Text>
            </Pressable>
          ) : null}
        </View>
      } />
      <View style={{ gap: 5 }}>
        {items.length === 0 ? <Text style={{ fontFamily: t.ui, fontSize: 11.5, color: t.textMuted }}>всё выполнено ✓</Text> : null}
        {items.map((q) => <V2GTask key={q.id} t={t} q={q} blood={blood} inactive={expanded && hasPool && q.active === false} showActive={expanded && hasPool} />)}
      </View>
    </View>
  );
}

import { ActivityIndicator, Modal, Pressable, ScrollView, Text, TextInput, View } from "react-native";

import { BetOut } from "../../services/api";
import { betOutcome, useBetsLogic } from "../../screens/compendium/CompendiumScreen";
import { Icon } from "../Icon";
import { Btn, Chip, Corners, V2Avatar } from "../primitives";
import { V2Theme, v2Label } from "../theme";
import { BLOOD, V2GGroupTitle } from "./V2GShell";

// Раздел СТАВКИ нового интерфейса (макет MGandoliumBets): кошелёк +
// «Поставить» → конструктор ставки шторкой, открытые ставки всех, мои
// последние. Логика — общий useBetsLogic из CompendiumScreen.

const MARKET_LABEL: Record<string, string> = { match: "Исход", kills: "Убийства", kda: "KDA", roshan: "Рошаны", streak: "Винстрик" };

export function V2GBets({ t, refreshTick, myId, sheetOpen, setSheetOpen }: { t: V2Theme; refreshTick: number; myId: number; sheetOpen: boolean; setSheetOpen: (v: boolean) => void }) {
  const L = useBetsLogic(refreshTick);
  const { ov } = L;
  if (L.loadErr) return <Text style={{ fontFamily: t.monoFont, fontSize: 11, color: BLOOD, padding: 12 }}>⚠ Не удалось загрузить — потяни вниз</Text>;
  if (!ov) return <ActivityIndicator color={t.accent} style={{ padding: 20 }} />;

  const row = (b: BetOut, showOutcome: boolean) => {
    const o = betOutcome(b, t.textMuted, t.gas);
    const mine = b.bettor_id === myId;
    return (
      <View key={b.id} style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 7, paddingHorizontal: 8, marginBottom: 5, borderRadius: t.r.md, backgroundColor: t.bgCard, borderWidth: 1, borderColor: mine ? t.accent + "55" : t.border }}>
        <V2Avatar t={t} name={b.bettor} size={24} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={{ fontSize: 12, fontFamily: t.ui, color: t.text }}>
            <Text style={{ fontFamily: t.uiBold, fontWeight: "700", color: mine ? t.accent : t.text }}>{mine ? "ты" : b.bettor}</Text> → {b.target_id === b.bettor_id ? "себя" : b.target} · {b.label}
          </Text>
          <Text numberOfLines={1} style={{ fontSize: 10, color: t.textMuted, fontFamily: t.monoFont }}>
            {b.market === "streak" && b.status === "open" ? `серия ${b.progress}/${b.line}` : showOutcome ? b.status : "ждёт катку"}{b.pending_parse ? " · 📼" : ""}
          </Text>
        </View>
        <Text style={{ fontFamily: t.monoFont, fontWeight: "700", fontSize: 12.5, color: showOutcome ? o.c : t.gas }}>{showOutcome ? o.t : `${b.stake}⛽`}</Text>
      </View>
    );
  };

  return (
    <View style={{ paddingHorizontal: 12, paddingTop: 10, paddingBottom: 20 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 10, borderRadius: t.r.md, backgroundColor: t.bgCard, borderWidth: 1, borderColor: t.gas + "44", position: "relative" }}>
        <Corners t={t} color={t.gas} size={7} />
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 10, color: t.textMuted, fontFamily: t.monoFont, textTransform: "uppercase" }}>{v2Label(t, "Кошелёк")}</Text>
          <Text style={{ fontSize: 22, fontFamily: t.monoFont, fontWeight: "800", color: t.gas }}>{ov.my_gas} ⛽</Text>
        </View>
        {ov.linked ? (
          <Pressable onPress={() => setSheetOpen(true)} accessibilityRole="button" accessibilityLabel="Поставить"
            style={{ flexDirection: "row", alignItems: "center", gap: 6, height: 36, paddingHorizontal: 14, borderRadius: t.r.md, backgroundColor: t.accent }}>
            <Icon name="zap" size={15} color={t.accentInk} />
            <Text style={{ fontFamily: t.uiBold, fontWeight: "700", fontSize: 13, color: t.accentInk }}>Поставить</Text>
          </Pressable>
        ) : (
          <Text style={{ flex: 1.2, fontSize: 11, color: t.textMuted, fontFamily: t.ui }}>Ставки — только с привязанным Steam («Я» → Dota 2 и Steam)</Text>
        )}
      </View>

      <V2GGroupTitle t={t} text="Открытые ставки" count={ov.open.length} />
      {!ov.open.length ? <Text style={{ fontFamily: t.ui, fontSize: 12, color: t.textMuted }}>Пока тихо — стол ждёт смелых ⛽</Text> : ov.open.map((b) => row(b, false))}
      <V2GGroupTitle t={t} text="Мои последние" count={ov.my_recent.length} />
      {!ov.my_recent.length ? <Text style={{ fontFamily: t.ui, fontSize: 12, color: t.textMuted }}>История пуста — сделай первую ставку</Text> : ov.my_recent.map((b) => row(b, true))}
      <Text style={{ fontFamily: t.ui, fontSize: 10.5, color: t.textMuted, lineHeight: 15, marginTop: 8 }}>
        Газ списывается сразу. Рассудит поллер по следующей катке; сам в катке цели — ставка аннулируется (анти-руин). Нет катки 24ч (стрик — 7 дней) — газ вернётся.
      </Text>

      <Modal visible={sheetOpen} transparent animationType="slide" onRequestClose={() => setSheetOpen(false)}>
        <Pressable onPress={() => setSheetOpen(false)} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.55)", justifyContent: "flex-end" }}>
          <Pressable onPress={() => {}} accessibilityViewIsModal accessibilityLabel="Ставка" style={{ maxHeight: "86%", borderTopLeftRadius: t.mono ? 0 : 20, borderTopRightRadius: t.mono ? 0 : 20, backgroundColor: t.bgSidebar, borderTopWidth: 1, borderColor: t.borderStrong }}>
            <ScrollView contentContainerStyle={{ paddingHorizontal: 14, paddingTop: 8, paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
              <View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: t.borderStrong, alignSelf: "center", marginBottom: 10 }} />
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 6 }}>
                <Icon name="zap" size={15} color={t.accent} />
                <Text style={{ flex: 1, fontSize: 15, fontFamily: t.uiBold, fontWeight: "700", color: t.text }}>
                  {t.mono ? "> " : ""}{L.target ? `Ставка на ${L.target.is_me ? "себя" : L.target.username}` : "Новая ставка"}
                </Text>
                <Btn t={t} size="sm" icon="x" label="Закрыть" onPress={() => setSheetOpen(false)} />
              </View>

              <FieldLabel t={t}>На кого</FieldLabel>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {ov.targets.map((tg) => (
                  <Chip key={tg.user_id} t={t} active={L.targetId === tg.user_id} onPress={() => L.pickTarget(tg.user_id)} testLabel={tg.is_me ? "Ставка на себя" : `Ставка на ${tg.username}`}>
                    {tg.is_me ? "на себя 💪" : tg.username}
                  </Chip>
                ))}
              </View>

              {L.target ? (
                <>
                  <FieldLabel t={t} right={L.lineText}>Линия</FieldLabel>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                    {Object.entries(MARKET_LABEL).map(([k, label]) => {
                      const a = L.market === k;
                      return (
                        <Pressable key={k} onPress={() => L.pickMarket(k)} accessibilityRole="button" accessibilityLabel={`Рынок ${label}`}
                          style={{ width: "48%", flexGrow: 1, flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 9, paddingHorizontal: 10, borderRadius: t.r.md, backgroundColor: a ? t.accentSoft : t.bgCard, borderWidth: 1, borderColor: a ? t.accent + "66" : t.border }}>
                          <Text style={{ fontSize: 12.5, fontFamily: t.uiBold, fontWeight: "600", color: a ? t.accent : t.text }}>{label}</Text>
                          <Text style={{ fontFamily: t.monoFont, color: t.gas, fontWeight: "700", fontSize: 12 }}>×{k === "streak" ? 2 ** L.streakLen : 2}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
                    {L.market === "streak"
                      ? [2, 3, 5].map((k) => <Chip key={k} t={t} active={L.streakLen === k} onPress={() => L.setStreakLen(k)}>{`${k} побед ×${2 ** k}`}</Chip>)
                      : L.sides.map(([k, label]) => <Chip key={k} t={t} active={L.effSide === k} onPress={() => L.setSide(k)}>{label}</Chip>)}
                  </View>
                  {L.onSelf ? <Text style={{ fontFamily: t.monoFont, fontSize: 10, color: t.textMuted, marginTop: 6 }}>На себя — только за успех: селф-челлендж. Руин не оплачивается 🙂</Text> : null}

                  <FieldLabel t={t} right={`${ov.stake_min}–${L.cap} ⛽ · кошелёк ${ov.my_gas}`}>Сумма</FieldLabel>
                  <View style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
                    {[25, 50, 100, 200].filter((v) => v <= L.cap).map((v) => (
                      <Chip key={v} t={t} active={Number(L.stake) === v} onPress={() => L.setStake(String(v))} style={{ flex: 1, justifyContent: "center", height: 32 }}>{String(v)}</Chip>
                    ))}
                    <TextInput value={L.stake} onChangeText={L.setStake} keyboardType="number-pad" accessibilityLabel="Сумма ставки"
                      style={{ width: 64, height: 32, paddingHorizontal: 8, fontFamily: t.monoFont, fontSize: 13, color: t.text, backgroundColor: t.bgInput, borderWidth: 1, borderColor: t.borderStrong, borderRadius: t.r.md, textAlign: "center" }} />
                  </View>
                  {L.placeErr ? <Text style={{ fontFamily: t.monoFont, fontSize: 11, color: BLOOD, marginTop: 8 }}>{L.placeErr}</Text> : null}
                  {L.placedOk ? <Text style={{ fontFamily: t.monoFont, fontSize: 11, color: t.success, marginTop: 8 }}>{L.placedOk}</Text> : null}
                  <Pressable onPress={() => void L.place(false)} disabled={L.busy} accessibilityRole="button" accessibilityLabel="Поставить ставку"
                    style={{ marginTop: 14, height: 44, borderRadius: t.r.md, backgroundColor: t.accent, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 8, opacity: L.busy ? 0.6 : 1 }}>
                    {L.busy ? <ActivityIndicator size="small" color={t.accentInk} /> : <Icon name="zap" size={16} color={t.accentInk} />}
                    <Text style={{ fontFamily: t.uiBold, fontWeight: "700", fontSize: 14, color: t.accentInk }}>
                      Поставить {Math.round(Number(L.stake) || 0)} ⛽ · выигрыш {Math.round(Number(L.stake) || 0) * L.mult}
                    </Text>
                  </Pressable>
                  {L.market !== "streak" ? (
                    <Pressable onPress={L.placeAllIn} disabled={L.busy || !L.canAllIn} accessibilityRole="button" accessibilityLabel="Ва-банк"
                      style={{ marginTop: 8, height: 40, borderRadius: t.r.md, borderWidth: 1, borderColor: BLOOD, alignItems: "center", justifyContent: "center", opacity: L.busy || !L.canAllIn ? 0.5 : 1 }}>
                      <Text style={{ fontFamily: t.monoFont, fontWeight: "800", fontSize: 12, color: BLOOD }}>ВА-БАНК · {ov.my_gas} ⛽</Text>
                    </Pressable>
                  ) : null}
                </>
              ) : (
                <Text style={{ fontFamily: t.ui, fontSize: 12, color: t.textMuted, marginTop: 10 }}>Выбери, на кого ставишь 👆</Text>
              )}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

function FieldLabel({ t, children, right }: { t: V2Theme; children: string; right?: string }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "baseline", marginTop: 12, marginBottom: 6, gap: 8 }}>
      <Text style={{ fontSize: 10, fontFamily: t.monoFont, fontWeight: "700", letterSpacing: 0.8, color: t.textMuted, textTransform: "uppercase" }}>{v2Label(t, children)}</Text>
      <View style={{ flex: 1 }} />
      {right ? <Text numberOfLines={1} style={{ fontSize: 10, fontFamily: t.monoFont, color: t.textMuted, flexShrink: 1 }}>{right}</Text> : null}
    </View>
  );
}

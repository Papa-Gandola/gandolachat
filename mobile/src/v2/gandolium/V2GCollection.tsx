import { Text, View } from "react-native";

import { CompendiumCosmetics, CompendiumMe, CompendiumTrophy } from "../../services/api";
import { BingoGrid } from "../../screens/compendium/BingoGrid";
import { CosmeticsTab } from "../../screens/compendium/CompendiumScreen";
import { useTheme } from "../../theme";
import { Card } from "../primitives";
import { V2Theme } from "../theme";
import { BLOOD, GOLD, V2GGroupTitle } from "./V2GShell";

// Раздел КОЛЛЕКЦИЯ: трофеи плитками, бинго тайных, косметика (классический
// редактор CosmeticsTab в панели — не дублируем).
export function V2GCollection({ t, data, onCosmeticsSaved }: { t: V2Theme; data: CompendiumMe; onCosmeticsSaved: (c: CompendiumCosmetics) => void }) {
  const theme = useTheme();
  const trophies: CompendiumTrophy[] = data.trophies ?? [];
  return (
    <View style={{ paddingHorizontal: 12, paddingTop: 4, paddingBottom: 20 }}>
      <V2GGroupTitle t={t} text="Трофеи" count={trophies.length} />
      {!trophies.length ? (
        <Text style={{ fontFamily: t.ui, fontSize: 12, color: t.textMuted }}>Пока пусто. Иди катай — газ сам себя не заработает ⛽</Text>
      ) : (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          {trophies.map((tr, i) => {
            const bad = tr.cat === "anti", secret = tr.cat === "secret";
            const c = bad ? BLOOD : secret ? GOLD : t.accent;
            return (
              <View key={i} style={{ width: "48%", flexGrow: 1, padding: 10, borderRadius: t.r.md, backgroundColor: secret ? GOLD + "1f" : t.bgCard, borderWidth: 1, borderColor: secret ? GOLD : t.border, borderLeftWidth: 3, borderLeftColor: c, gap: 2 }}>
                <Text style={{ fontSize: 16 }}>{bad ? "💀" : secret ? "🔓" : tr.cat === "team" ? "🤝" : "⛽"}</Text>
                <Text numberOfLines={2} style={{ fontFamily: t.uiBold, fontSize: 12, fontWeight: "600", color: bad ? BLOOD : secret ? GOLD : t.text }}>
                  {tr.name}{secret ? <Text style={{ fontSize: 9, fontFamily: t.monoFont }}>  ТАЙНОЕ</Text> : null}
                </Text>
                {tr.title ? <Text style={{ fontFamily: t.monoFont, fontSize: 9.5, color: GOLD }}>титул «{tr.title}»</Text> : null}
                <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 2 }}>
                  <Text style={{ fontFamily: t.monoFont, fontSize: 9.5, color: t.textMuted }}>{new Date(tr.completed_at).toLocaleDateString("ru-RU", { day: "numeric", month: "short" })}</Text>
                  <Text style={{ fontFamily: t.monoFont, fontSize: 11, fontWeight: "800", color: c }}>+{tr.gas} ⛽</Text>
                </View>
              </View>
            );
          })}
        </View>
      )}
      <V2GGroupTitle t={t} text="Бинго тайных" count={data.bingo ? `${data.bingo.filter((c) => c.open).length} / ${data.bingo.length}` : undefined} />
      <BingoGrid cells={data.bingo} />
      <V2GGroupTitle t={t} text="Косметика" />
      {data.cosmetics ? (
        <Card t={t} style={{ padding: 4 }}>
          <CosmeticsTab theme={theme} cos={data.cosmetics} onSaved={onCosmeticsSaved} />
        </Card>
      ) : null}
    </View>
  );
}

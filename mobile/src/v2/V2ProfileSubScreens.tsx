import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Scanlines } from "../components/Scanlines";
import { ProfileStackParamList } from "../navigation/types";
import { DotaSection, PasswordChange } from "../screens/profile/MyProfileScreen";
import { useTheme } from "../theme";
import { useV2Theme } from "./theme";
import { V2Header } from "./V2Header";

// Подэкраны «Я» нового интерфейса: привязка Steam и смена пароля. Сама
// логика — классические секции MyProfileScreen (DotaSection,
// PasswordChange), они сидят в палитре v2 через ThemeProvider.

type DotaProps = NativeStackScreenProps<ProfileStackParamList, "ProfileDota">;
export function ProfileDotaScreen({ navigation }: DotaProps) {
  const t = useV2Theme();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: insets.top }}>
      <V2Header t={t} title="Dota 2 и Steam" sub="привязка аккаунта и звание" onBack={() => navigation.goBack()} />
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingVertical: 8 }}>
        <DotaSection theme={theme} />
        <Text style={{ paddingHorizontal: 16, paddingTop: 12, fontSize: 11, lineHeight: 16, color: t.textMuted, fontFamily: t.mono ? t.monoFont : t.ui }}>
          {t.mono ? "// " : ""}Ранговые катки после привязки идут в Гандолиум: задания, газ, уровень и ставки.
        </Text>
      </ScrollView>
      <Scanlines />
    </View>
  );
}

type SecProps = NativeStackScreenProps<ProfileStackParamList, "ProfileSecurity">;
export function ProfileSecurityScreen({ navigation }: SecProps) {
  const t = useV2Theme();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: insets.top }}>
      <V2Header t={t} title="Пароль" sub="смена пароля" onBack={() => navigation.goBack()} />
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingVertical: 8 }}>
        <PasswordChange theme={theme} />
        <Text style={{ paddingHorizontal: 16, paddingTop: 12, fontSize: 11, lineHeight: 16, color: t.textMuted, fontFamily: t.mono ? t.monoFont : t.ui }}>
          {t.mono ? "// " : ""}Другие устройства останутся в сети — вход там не слетает.
        </Text>
      </ScrollView>
      <Scanlines />
    </View>
  );
}

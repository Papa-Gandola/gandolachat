import { createNativeStackNavigator } from "@react-navigation/native-stack";

import { MyProfileScreen } from "../screens/profile/MyProfileScreen";
import { useUi } from "../services/ui";
import { ProfileDotaScreen, ProfileSecurityScreen } from "../v2/V2ProfileSubScreens";
import { V2MeScreen } from "../v2/V2MeScreen";
import { SettingsScreen } from "../screens/profile/SettingsScreen";
import { UpdatesScreen } from "../screens/profile/UpdatesScreen";
import { ProfileStackParamList } from "./types";

const Stack = createNativeStackNavigator<ProfileStackParamList>();

export function ProfileStack() {
  const ui = useUi();
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      {/* «Я»: новый интерфейс или классический профиль — по тумблеру */}
      <Stack.Screen name="MyProfile" component={ui === "v2" ? V2MeScreen : MyProfileScreen} />
      <Stack.Screen name="ProfileDota" component={ProfileDotaScreen} />
      <Stack.Screen name="ProfileSecurity" component={ProfileSecurityScreen} />
      <Stack.Screen name="Settings" component={SettingsScreen} />
      <Stack.Screen name="Updates" component={UpdatesScreen} />
    </Stack.Navigator>
  );
}

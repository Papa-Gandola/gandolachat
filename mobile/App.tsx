import { Inter_400Regular, Inter_500Medium, useFonts as useInter } from "@expo-google-fonts/inter";
import {
  JetBrainsMono_500Medium,
  useFonts as useMono,
} from "@expo-google-fonts/jetbrains-mono";
import * as SystemUI from "expo-system-ui";
import { useEffect } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { CircleFloat } from "./src/components/CircleFloat";
import { KeyboardInset } from "./src/components/KeyboardInset";
import { UpdateNagModal } from "./src/components/UpdateNagModal";
import { WhatsNewModal } from "./src/components/WhatsNewModal";
import { RootNavigator } from "./src/navigation/RootNavigator";
import { AuthProvider } from "./src/services/AuthContext";
import { registerCallForegroundRunner } from "./src/services/callForegroundService";
import { installLogBuffer } from "./src/services/logBuffer";
import { CallProvider } from "./src/services/CallContext";
import { useUiLoaded } from "./src/services/ui";
import { initWebPwa } from "./src/services/webPwa";
import { ThemeProvider } from "./src/theme/ThemeProvider";

// На уровне модуля, ДО первого рендера: notifee требует, чтобы обработчик
// фонового сервиса был зарегистрирован при запуске приложения, а не в момент
// показа уведомления. Если система подняла процесс заново (её прибили в
// фоне), сервис стартует раньше любого компонента — без обработчика он не
// успевает «предъявиться» за отведённые 5 секунд, и Андроид рисует «Гандола
// не отвечает». Вызов идемпотентен.
registerCallForegroundRunner();
// Буфер логов для «Нашёл баг» — раньше всех компонентов, чтобы поймать ранние падения
installLogBuffer();

export default function App() {
  const [interLoaded] = useInter({ Inter_400Regular, Inter_500Medium });
  const [monoLoaded] = useMono({ JetBrainsMono_500Medium });
  // Сохранённый режим интерфейса (классика / новый) — читаем до первого
  // рендера, чтобы не мигнуть классикой
  const uiLoaded = useUiLoaded();

  useEffect(() => {
    // Match the system surface so the status bar / nav bar match the dark
    // theme even before React mounts.
    SystemUI.setBackgroundColorAsync("#0a0a0a");
    // iOS PWA meta tags + service worker registration (no-op on native).
    initWebPwa();
  }, []);

  if (!interLoaded || !monoLoaded || !uiLoaded) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          <AuthProvider>
            <CallProvider>
              {/* Клавиатура на Android: всё приложение ужимается над ней
                  (см. KeyboardInset) — мини-бар звонка CallProvider рисует
                  выше, он не двигается. */}
              <KeyboardInset>
                <RootNavigator />
              </KeyboardInset>
              {/* Плавающий кружок — поверх навигатора, когда играющий
                  кружок ушёл с экрана (services/circlePlayback) */}
              <CircleFloat />
              <WhatsNewModal />
              <UpdateNagModal />
            </CallProvider>
          </AuthProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

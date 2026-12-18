import { CommonActions } from "@react-navigation/native";
import { useEffect, useState } from "react";
import { View } from "react-native";

import { ChatsListPane, ChatOpenParams, ChatTarget } from "../screens/chats/ChatsListPane";
import { useUi } from "../services/ui";
import { useTheme } from "../theme";
import { V2ChatsPane } from "../v2/V2ChatsPane";
import { navigationRef } from "./navigationRef";

export const SIDEBAR_WIDTH = 340;

// Левая колонка широкого экрана (PWA в браузере на компе, планшет в
// ландшафте): постоянный список чатов. Живёт ВНЕ стека, поэтому ходит по
// навигации через глобальный ref — так же, как тап по пушу
// (navigateToChat). Открытый чат подсвечивается по текущему маршруту.
export function ChatsSidebar() {
  const theme = useTheme();
  const ui = useUi();
  const [activeChatId, setActiveChatId] = useState<string | null>(null);

  useEffect(() => {
    const read = () => {
      if (!navigationRef.isReady()) return;
      const route = navigationRef.getCurrentRoute();
      const params = route?.params as { chatId?: string | number } | undefined;
      const isChat = route?.name === "Chat" || route?.name === "GroupChat";
      setActiveChatId(isChat && params?.chatId != null ? String(params.chatId) : null);
    };
    read();
    return navigationRef.addListener("state", read);
  }, []);

  // navigate с pop (а не push): если такой чат уже есть в стеке справа —
  // возвращаемся к нему и обновляем параметры, стек не растёт с каждым
  // кликом по списку. В react-navigation 7 navigate сам по себе больше не
  // возвращается к существующему экрану (только к текущему) — без pop
  // чередование ЛС/группа наращивало бы стек Chat/GroupChat/Chat/…
  const goChats = (screen: ChatTarget | "Search" | "NewChat", params?: ChatOpenParams) => {
    if (!navigationRef.isReady()) return;
    navigationRef.dispatch(
      CommonActions.navigate("Main", {
        screen: "Chats",
        params: params ? { screen, params, pop: true } : { screen },
      }),
    );
  };

  return (
    <View style={{ width: SIDEBAR_WIDTH, borderRightWidth: 1, borderRightColor: theme.colors.border, backgroundColor: theme.colors.bg }}>
      {ui === "v2" ? (
        <V2ChatsPane
          sidebar
          activeChatId={activeChatId}
          onOpenChat={(screen, params) => goChats(screen, params)}
          onOpenSearch={() => goChats("Search")}
          onOpenNewChat={() => goChats("NewChat")}
        />
      ) : (
        <ChatsListPane
          activeChatId={activeChatId}
          onOpenChat={(screen, params) => goChats(screen, params)}
          onOpenSearch={() => goChats("Search")}
          onOpenNewChat={() => goChats("NewChat")}
        />
      )}
    </View>
  );
}

import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import ErrorBoundary from "./components/ErrorBoundary";
import "./styles/global.css";
// Шрифты нового интерфейса — в сборке (Electron офлайн, Google Fonts не
// подходят): Inter для интерфейса и текста, JetBrains Mono для Neo и
// метаданных. Классический UI их не использует (см. global.css).
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "@fontsource/jetbrains-mono/600.css";
import "@fontsource/jetbrains-mono/700.css";
import "./styles/v2.css";
import { initTheme } from "./services/theme";
import { initUi } from "./services/ui";
import { applyFont } from "./services/prefs";
import { installLogBuffer } from "./services/logbuffer";

// Буфер логов для «Нашёл баг» — раньше всего остального, чтобы поймать ранние падения
installLogBuffer();
initTheme();
initUi();
applyFont();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "@fontsource/outfit/700.css";
import "@fontsource/outfit/800.css";
import "./styles.css";
import App from "./App";
import { applyTheme, savedTheme } from "./theme";

// 그리기 전에 화면 밝기를 먼저 정해 깜빡이지 않게
applyTheme(savedTheme());

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

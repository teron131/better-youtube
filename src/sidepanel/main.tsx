/**
 * Side-panel entry: mounts the React app into sidepanel.html's #root.
 */

import { createRoot } from "react-dom/client";

import App from "./App.tsx";

import "@fontsource/anton/latin-400.css";
import "./index.css";

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error("Root element not found");
}

createRoot(rootElement).render(<App />);

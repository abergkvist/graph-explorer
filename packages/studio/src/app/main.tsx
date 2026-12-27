import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import "./styles.css";

// Set before the first paint, so a dark system theme does not flash light.
document.documentElement.classList.toggle("dark", window.matchMedia("(prefers-color-scheme: dark)").matches);

createRoot(document.getElementById("root")!).render(<App />);

// Fixtures page for developing ui-core without the MCP Apps shell: /?fixture=graph|table|value|empty|cut&theme=dark
import { createRoot } from "react-dom/client";
import { Fallback, ResultView } from "../src/index.ts";
import { demo } from "../src/fixtures.ts";
import "../src/styles.css";

const query = new URLSearchParams(location.search);
const theme = query.get("theme") === "dark" ? "dark" : "light";
document.documentElement.classList.toggle("dark", theme === "dark");

createRoot(document.getElementById("root")!).render(
  <Fallback>
    <ResultView
      result={demo(query.get("fixture") ?? "graph")}
      theme={theme}
      expandNode={async () => demo("empty")}
      onSelect={(selection) => console.log("onSelect", selection)}
      onCaptionsChange={(captions) => console.log("onCaptionsChange", captions)}
      onViewChange={(state) => console.log("onViewChange", state)}
    />
  </Fallback>,
);

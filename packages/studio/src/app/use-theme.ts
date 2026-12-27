import { useEffect, useState } from "react";

/** Follows the system theme, as the studio has no setting of its own. */
export function useTheme(): "light" | "dark" {
  const [query] = useState(() => window.matchMedia("(prefers-color-scheme: dark)"));
  const [dark, setDark] = useState(query.matches);
  useEffect(() => {
    const change = (event: MediaQueryListEvent) => setDark(event.matches);
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, [query]);
  useEffect(() => void document.documentElement.classList.toggle("dark", dark), [dark]);
  return dark ? "dark" : "light";
}

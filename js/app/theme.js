// Themes ("looks") and light/dark. js/boot.js applies the saved choice before the first paint;
// this module owns the list, the settings migration, and switching while the app runs.
// Keep LOOK_IDS, the storage key and the colors in sync with js/boot.js (tests/theme.test.mjs checks).

export const LOOKS = [
  { id: "baize", name: "Baize", note: "A tile table at night: felt, bone tiles, brass.", color: { light: "#e6ece7", dark: "#0e1b16" } },
  { id: "elements", name: "Elements", note: "Byrne's Euclid: paper, ink and four flat colors.", color: { light: "#f4efe3", dark: "#15130f" } },
  { id: "graphite", name: "Graphite", note: "A computation pad: graphite, blue and red pencil.", color: { light: "#e2ecd9", dark: "#151a16" } },
];
export const DEFAULT_LOOK = "baize";
const MODES = ["system", "light", "dark"];

/** Settings saved by older versions: the accent color is replaced by the theme. */
export function migrateSettings(saved) {
  const s = { ...(saved && typeof saved === "object" ? saved : {}) };
  delete s.accent;
  if (!LOOKS.some((l) => l.id === s.look)) s.look = DEFAULT_LOOK;
  if (!MODES.includes(s.theme)) s.theme = "system";
  return s;
}

/** "light" or "dark", from the Appearance setting and the system preference. */
export const resolveMode = (theme, systemDark) => (theme === "light" || theme === "dark" ? theme : systemDark ? "dark" : "light");

const darkQuery = typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : null;

/** Puts the look and mode on <html> and the browser chrome color in the meta tag. */
export function applyLook(settings, doc = document) {
  const look = LOOKS.find((l) => l.id === settings.look) ?? LOOKS[0];
  const mode = resolveMode(settings.theme, !!darkQuery?.matches);
  const el = doc.documentElement;
  el.dataset.look = look.id;
  el.dataset.mode = mode;
  doc.querySelector('meta[name="theme-color"]')?.setAttribute("content", look.color[mode]);
}

/** Follows the system's light/dark switch while "System" is chosen. */
export function watchSystemMode(getSettings) {
  darkQuery?.addEventListener?.("change", () => applyLook(getSettings()));
}

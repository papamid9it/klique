/**
 * Klique's moods (Dec 2026, reworked for Jonah): 11 of them, each with a light and a dark side that follow the phone's
 * setting, the way Black & White always did. Every side defines the SAME set of tokens; components only ever use the
 * token-backed utilities (bg-canvas, text-ink, border-line, bg-accent…), so a mood can never break a layout, only
 * recolour it. Klique's lime (lib/brand), LIVE red, name effects and shop looks are not the mood's.
 *
 * `scripts/check-contrast.ts` verifies the WCAG contrast of every pair below, on both sides.
 */

export type MoodId = "black-white" | "owambe" | "lagos-heat" | "palm-wine" | "adire" | "coastline" | "street-poster" | "after-hours" | "alte-archive" | "concrete" | "soft-focus";

export interface MoodTokens {
  /** page background */
  canvas: string;
  /** cards, panels */
  surface: string;
  /** hovered / nested / input surfaces */
  raised: string;
  /** primary text */
  ink: string;
  /** secondary text */
  inkMuted: string;
  /** hairline borders */
  line: string;
  /** primary accent fill (buttons, highlights) */
  accent: string;
  /** text/icon colour that sits ON the accent fill */
  accentInk: string;
  /** accent when used AS text/icon on canvas or surface */
  accentText: string;
  /** secondary accent fill */
  accent2: string;
  /** text that sits ON the secondary accent fill */
  accent2Ink: string;
  /** secondary accent used AS text on canvas or surface */
  accent2Text: string;
  /** destructive text/icon on canvas or surface */
  danger: string;
  /** positive text/icon on canvas or surface */
  success: string;
}

export interface Mood {
  id: MoodId;
  name: string;
  description: string;
  light: MoodTokens;
  dark: MoodTokens;
}

/** a mood as it shows right now: one side of it */
export interface ShownMood {
  id: MoodId;
  name: string;
  scheme: "dark" | "light";
  tokens: MoodTokens;
}

/** the mood for anyone who never picked one (and "system"): Black & White, following the phone */
export const DEFAULT_MOOD: MoodId = "black-white";

export const MOODS: Mood[] = [
  {
    id: "black-white",
    name: "Black & White",
    description: "White paper by day, black at night. Nothing but the content.",
    light: {
      canvas: "#f6f6f6",
      surface: "#ffffff",
      raised: "#ececec",
      ink: "#0a0a0a",
      inkMuted: "#525252",
      line: "#d4d4d4",
      accent: "#0a0a0a",
      accentInk: "#ffffff",
      accentText: "#0a0a0a",
      accent2: "#737373",
      accent2Ink: "#ffffff",
      accent2Text: "#525252",
      danger: "#b91c1c",
      success: "#15803d",
    },
    dark: {
      canvas: "#0a0a0a",
      surface: "#141414",
      raised: "#1f1f1f",
      ink: "#f5f5f5",
      inkMuted: "#a3a3a3",
      line: "#333333",
      accent: "#ffffff",
      accentInk: "#0a0a0a",
      accentText: "#ffffff",
      accent2: "#8a8a8a",
      accent2Ink: "#0a0a0a",
      accent2Text: "#b5b5b5",
      danger: "#ff8f8f",
      success: "#8fe0a8",
    },
  },
  {
    id: "owambe",
    name: "Owambe",
    description: "Soft pink and lilac, dressed up for the party.",
    light: {
      canvas: "#fdf4f9",
      surface: "#ffffff",
      raised: "#f7e5f0",
      ink: "#2a1230",
      inkMuted: "#6a4c70",
      line: "#ecd2e3",
      accent: "#f5a3cb",
      accentInk: "#2a0c1e",
      accentText: "#a3266a",
      accent2: "#c9b6f5",
      accent2Ink: "#241640",
      accent2Text: "#6a4bb5",
      danger: "#b3261e",
      success: "#1f7a4a",
    },
    dark: {
      canvas: "#1a1022",
      surface: "#24152e",
      raised: "#301c3c",
      ink: "#fbf0fa",
      inkMuted: "#cdb2d4",
      line: "#4a2f57",
      accent: "#f39ac7",
      accentInk: "#2a0c1e",
      accentText: "#f6a8cf",
      accent2: "#b99bff",
      accent2Ink: "#1b0f33",
      accent2Text: "#c7b0ff",
      danger: "#ff8f9a",
      success: "#8fe0b0",
    },
  },
  {
    id: "lagos-heat",
    name: "Lagos Heat",
    description: "Hot orange and coral, like Lagos at 4pm.",
    light: {
      canvas: "#fff7f0",
      surface: "#ffffff",
      raised: "#fbe8d8",
      ink: "#2a1409",
      inkMuted: "#6e4a36",
      line: "#f0d4be",
      accent: "#ff8a2b",
      accentInk: "#1c0e05",
      accentText: "#a6470a",
      accent2: "#ff5d5d",
      accent2Ink: "#1f0808",
      accent2Text: "#b3261e",
      danger: "#b3261e",
      success: "#1f7a4a",
    },
    dark: {
      canvas: "#1c110c",
      surface: "#27170f",
      raised: "#352015",
      ink: "#fbeee3",
      inkMuted: "#cfae98",
      line: "#4d3022",
      accent: "#ff8a2b",
      accentInk: "#1c0e05",
      accentText: "#ff9a47",
      accent2: "#ff5d5d",
      accent2Ink: "#1f0808",
      accent2Text: "#ff8585",
      danger: "#ff8a80",
      success: "#8fdc9f",
    },
  },
  {
    id: "palm-wine",
    name: "Palm Wine",
    description: "Deep green and gold. Slow afternoons.",
    light: {
      canvas: "#f6f3e8",
      surface: "#fffdf6",
      raised: "#ebe5d1",
      ink: "#14261b",
      inkMuted: "#4d5b4f",
      line: "#dcd3b8",
      accent: "#1f5c3a",
      accentInk: "#fdf6df",
      accentText: "#1f5c3a",
      accent2: "#e8cf7a",
      accent2Ink: "#1a1405",
      accent2Text: "#7a5a12",
      danger: "#b3261e",
      success: "#1f7a4a",
    },
    dark: {
      canvas: "#0f1c15",
      surface: "#16271d",
      raised: "#203629",
      ink: "#f1eadb",
      inkMuted: "#b4c0aa",
      line: "#30493a",
      accent: "#e8cf7a",
      accentInk: "#1a1405",
      accentText: "#e8cf7a",
      accent2: "#c99a6b",
      accent2Ink: "#1b1208",
      accent2Text: "#dcb184",
      danger: "#ff9086",
      success: "#8fe0a2",
    },
  },
  {
    id: "adire",
    name: "Adire",
    description: "Indigo, like the dyed cloth.",
    light: {
      canvas: "#f3f5fc",
      surface: "#ffffff",
      raised: "#e4e8f7",
      ink: "#0f1640",
      inkMuted: "#47507a",
      line: "#cfd6ee",
      accent: "#2c3a9e",
      accentInk: "#ffffff",
      accentText: "#2c3a9e",
      accent2: "#9fd8ff",
      accent2Ink: "#07162b",
      accent2Text: "#1f5f8f",
      danger: "#b3261e",
      success: "#1f7a4a",
    },
    dark: {
      canvas: "#0b1030",
      surface: "#121945",
      raised: "#1c2559",
      ink: "#e8ecff",
      inkMuted: "#a8b2e2",
      line: "#2b367c",
      accent: "#9b8cff",
      accentInk: "#0b0a2a",
      accentText: "#b0a4ff",
      accent2: "#9fd8ff",
      accent2Ink: "#07162b",
      accent2Text: "#9fd8ff",
      danger: "#ff8d9a",
      success: "#7fe3b4",
    },
  },
  {
    id: "coastline",
    name: "Coastline",
    description: "Ocean blue, seafoam and sand. Sunday at Elegushi.",
    light: {
      canvas: "#f1f8f6",
      surface: "#ffffff",
      raised: "#dfeeea",
      ink: "#082a35",
      inkMuted: "#3f6470",
      line: "#c8e0da",
      accent: "#0b7a66",
      accentInk: "#ffffff",
      accentText: "#0b7060",
      accent2: "#e8d3a8",
      accent2Ink: "#2a2010",
      accent2Text: "#8a6420",
      danger: "#b3261e",
      success: "#1f7a4a",
    },
    dark: {
      canvas: "#08202e",
      surface: "#0e2e41",
      raised: "#163f57",
      ink: "#eef7f3",
      inkMuted: "#9fc2ca",
      line: "#215069",
      accent: "#5fe3c0",
      accentInk: "#04231c",
      accentText: "#5fe3c0",
      accent2: "#e8d3a8",
      accent2Ink: "#2a2010",
      accent2Text: "#e8d3a8",
      danger: "#ff8f86",
      success: "#7fe3a8",
    },
  },
  {
    id: "street-poster",
    name: "Street Poster",
    description: "Paper, black ink and one loud red.",
    light: {
      canvas: "#f4f1ea",
      surface: "#ffffff",
      raised: "#ebe6da",
      ink: "#111111",
      inkMuted: "#59554d",
      line: "#d6d0c2",
      accent: "#d71f14",
      accentInk: "#ffffff",
      accentText: "#c91a10",
      accent2: "#111111",
      accent2Ink: "#f4f1ea",
      accent2Text: "#111111",
      danger: "#b3261e",
      success: "#1f7a4a",
    },
    dark: {
      canvas: "#121110",
      surface: "#1b1a18",
      raised: "#262421",
      ink: "#f4f1ea",
      inkMuted: "#b2ada2",
      line: "#3a3732",
      accent: "#ff3b2f",
      accentInk: "#140404",
      accentText: "#ff6a5f",
      accent2: "#f4f1ea",
      accent2Ink: "#121110",
      accent2Text: "#f4f1ea",
      danger: "#ff8f86",
      success: "#8fe0a8",
    },
  },
  {
    id: "after-hours",
    name: "After Hours",
    description: "Charcoal after dark, with an electric lime pulse.",
    light: {
      canvas: "#f6f7f1",
      surface: "#ffffff",
      raised: "#eceee3",
      ink: "#14160f",
      inkMuted: "#4f5545",
      line: "#d8dccb",
      accent: "#c8f560",
      accentInk: "#12150a",
      accentText: "#46600a",
      accent2: "#a79bff",
      accent2Ink: "#14102e",
      accent2Text: "#5546b8",
      danger: "#b3261e",
      success: "#1f7a4a",
    },
    dark: {
      canvas: "#121310",
      surface: "#1a1c17",
      raised: "#242720",
      ink: "#f2f4ea",
      inkMuted: "#a6ab9b",
      line: "#33372c",
      accent: "#c8f560",
      accentInk: "#12150a",
      accentText: "#c8f560",
      accent2: "#a79bff",
      accent2Ink: "#14102e",
      accent2Text: "#b8aeff",
      danger: "#ff7a72",
      success: "#7be0a3",
    },
  },
  {
    id: "alte-archive",
    name: "Alté Archive",
    description: "Muted plum, dusty rose and soft cream. Thrifted-vinyl energy.",
    light: {
      canvas: "#fbf5f2",
      surface: "#fffdfb",
      raised: "#f2e6e4",
      ink: "#2a1a26",
      inkMuted: "#6b5462",
      line: "#e6d4d4",
      accent: "#e3a1b0",
      accentInk: "#2a1420",
      accentText: "#94354f",
      accent2: "#f3e3c8",
      accent2Ink: "#2a1e2b",
      accent2Text: "#7a5a2a",
      danger: "#b3261e",
      success: "#1f7a4a",
    },
    dark: {
      canvas: "#1f1620",
      surface: "#2a1e2b",
      raised: "#382838",
      ink: "#f6ebdd",
      inkMuted: "#cdb3ba",
      line: "#4d3a4c",
      accent: "#e3a1b0",
      accentInk: "#2a1420",
      accentText: "#eaaebb",
      accent2: "#f3e3c8",
      accent2Ink: "#2a1e2b",
      accent2Text: "#f3e3c8",
      danger: "#ff8f8f",
      success: "#9fddb0",
    },
  },
  {
    id: "concrete",
    name: "Concrete",
    description: "Cool greys and graphite, cut through with acid yellow.",
    light: {
      canvas: "#f2f3f5",
      surface: "#ffffff",
      raised: "#e6e8ec",
      ink: "#121418",
      inkMuted: "#4a5058",
      line: "#d3d7dd",
      accent: "#eaff3d",
      accentInk: "#14160a",
      accentText: "#525c00",
      accent2: "#93a7bd",
      accent2Ink: "#101418",
      accent2Text: "#3f5670",
      danger: "#b3261e",
      success: "#1f7a4a",
    },
    dark: {
      canvas: "#16181b",
      surface: "#1f2226",
      raised: "#2a2e33",
      ink: "#eceff3",
      inkMuted: "#a2a9b2",
      line: "#383d44",
      accent: "#eaff3d",
      accentInk: "#14160a",
      accentText: "#eaff3d",
      accent2: "#93a7bd",
      accent2Ink: "#101418",
      accent2Text: "#a9bbce",
      danger: "#ff8a85",
      success: "#86e0a8",
    },
  },
  {
    id: "soft-focus",
    name: "Soft Focus",
    description: "Cream, dusty lavender and a gentle pink.",
    light: {
      canvas: "#faf4ea",
      surface: "#fffdf8",
      raised: "#f1e8da",
      ink: "#2b2530",
      inkMuted: "#544b5c",
      line: "#e1d4c1",
      accent: "#b9a5de",
      accentInk: "#241c33",
      accentText: "#6a549f",
      accent2: "#f2b5c8",
      accent2Ink: "#3a1f2b",
      accent2Text: "#a03a66",
      danger: "#b3261e",
      success: "#26734d",
    },
    dark: {
      canvas: "#1d1824",
      surface: "#261f2f",
      raised: "#322a3d",
      ink: "#f5eef8",
      inkMuted: "#c3b6cf",
      line: "#463c53",
      accent: "#b9a5de",
      accentInk: "#241c33",
      accentText: "#c7b6ec",
      accent2: "#f2b5c8",
      accent2Ink: "#3a1f2b",
      accent2Text: "#f5c2d2",
      danger: "#ff8f9a",
      success: "#8fe0b0",
    },
  },
];

export const MOOD_IDS = MOODS.map((m) => m.id) as MoodId[];

/**
 * The old names from before Dec 2026, and where they went: Indigo Night is Adire now; Paper Mono and Monochrome were
 * Black & White's two sides. (After Hours, Concrete, Soft Focus and Alté Archive stayed, with both sides now.)
 * Accounts keep the old word until they choose again; it's read through this everywhere.
 */
export const LEGACY_MOODS: Record<string, MoodId> = {
  "paper-mono": "black-white",
  monochrome: "black-white",
  "indigo-night": "adire",
};

export function isMoodId(id: unknown): id is MoodId {
  return typeof id === "string" && (MOOD_IDS as string[]).includes(id);
}

export function getMood(id: string | null | undefined): Mood {
  const real = isMoodId(id) ? id : id ? LEGACY_MOODS[id] : undefined;
  return MOODS.find((m) => m.id === real) ?? MOODS[0];
}

/**
 * What someone chose in Settings → Appearance: a mood, or "system" (Black & White, the default). Every mood follows
 * the phone: its light side by day, its dark side when the phone is in dark mode.
 */
export type MoodPref = MoodId | "system";
export const MOOD_PREFS = ["system", ...MOOD_IDS] as MoodPref[];
/** what an account may hold: today's choices, and the old words from before Dec 2026 (read through LEGACY_MOODS) */
export const STORED_MOOD_PREFS = [...MOOD_PREFS, ...Object.keys(LEGACY_MOODS)] as string[];
export const DEFAULT_PREF: MoodPref = "system";
export const isMoodPref = (v: unknown): v is MoodPref => v === "system" || isMoodId(v);
/** a saved choice as today's: an old mood's word becomes where it went; anything unknown is "system" */
export const toMoodPref = (v: unknown): MoodPref => (isMoodPref(v) ? v : typeof v === "string" && LEGACY_MOODS[v] ? (LEGACY_MOODS[v] === DEFAULT_MOOD ? "system" : LEGACY_MOODS[v]) : "system");

/** The side of the chosen mood that shows (`dark`: the device is in dark mode). */
export function resolveMood(pref: MoodPref | string, dark: boolean): ShownMood {
  const m = getMood(pref === "system" ? DEFAULT_MOOD : pref);
  return { id: m.id, name: m.name, scheme: dark ? "dark" : "light", tokens: dark ? m.dark : m.light };
}

/** The website offers every mood too (Dec 2026), on the side chosen in Appearance (Light, Dark, or Default). */
export const WEB_MOODS = MOODS;
export const WEB_DEFAULT_MOOD: MoodId = DEFAULT_MOOD;
export const webMood = (pref: MoodPref | string): MoodId => getMood(pref === "system" ? DEFAULT_MOOD : pref).id;

const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase());

/** CSS custom properties for one side of a mood. */
export function moodToCss(tokens: MoodTokens): string {
  return Object.entries(tokens)
    .map(([k, v]) => `--${kebab(k)}:${v};`)
    .join("");
}

/**
 * Full stylesheet for the website: per mood its dark side (`[data-theme="id"]`), and its light side when the page is
 * light (`[data-scheme="light"]`, set from Appearance's Light / Dark / Default).
 */
export function allMoodsCss(): string {
  const names = ["c0", "c1", "c2", "g", "grad", "rise"];
  return [
    ...MOODS.map((m) => `[data-theme="${m.id}"]{color-scheme:dark;${moodToCss(m.dark)}}`),
    ...MOODS.map((m) => `[data-theme="${m.id}"][data-scheme="light"]{color-scheme:light;${moodToCss(m.light)}}`),
    // name effects (components/ui/UserName): their own colours, and on a light page their deeper set where they have one
    `.kq-name{${names.map((n) => `--${n}:var(--d${n});`).join("")}}`,
    `[data-scheme="light"] .kq-name{${names.map((n) => `--${n}:var(--l${n},var(--d${n}));`).join("")}}`,
  ].join("\n");
}

/**
 * Light or dark (Dec 2026, Appearance): "default" follows the phone or computer; "light" or "dark" keeps that side of
 * every mood. Kept on the device (the app's storage, the browser's), like text size.
 */
export type SchemePref = "default" | "light" | "dark";
export const SCHEME_PREFS: { id: SchemePref; label: string }[] = [
  { id: "default", label: "Default" },
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
];
export const isSchemePref = (v: unknown): v is SchemePref => v === "default" || v === "light" || v === "dark";
export const SCHEME_STORAGE_KEY = "klique.scheme";

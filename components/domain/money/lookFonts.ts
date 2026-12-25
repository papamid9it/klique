import { Alfa_Slab_One, Anton, Audiowide, Bangers, Bebas_Neue, Bowlby_One, Bungee, Cabin_Sketch, Caprasimo, Caveat, Cinzel_Decorative, Creepster, DM_Serif_Display, Fraunces, Fredoka, Graduate, Great_Vibes, Limelight, Lobster, Mountains_of_Christmas, Orbitron, Pacifico, Permanent_Marker, Playfair_Display, Righteous, Rye, Sniglet, Space_Mono, VT323, Yeseva_One, Young_Serif } from "next/font/google";

/*
 * The shop looks' sign fonts (Dec 2026), served from our own site by next/font (nothing loads from Google in the
 * browser). Each is a CSS variable (--lk-*), set on a shop that wears a look; a font's file downloads only when text
 * on the page uses it. "block": the name's space is held while its font loads (a short wait, then the fallback), so the
 * sign doesn't visibly swap fonts. ₦ and anything a font lacks falls back to the next font in the list.
 */
// (each one's options written out in full: next/font only reads plain literals, never a shared object spread in)
const rye = Rye({ subsets: ["latin"], display: "block", preload: false, weight: "400", variable: "--lk-rye" });
const fraunces = Fraunces({ subsets: ["latin"], display: "block", preload: false, weight: "600", style: "italic", variable: "--lk-fraunces" });
const anton = Anton({ subsets: ["latin"], display: "block", preload: false, weight: "400", variable: "--lk-anton" });
const spacemono = Space_Mono({ subsets: ["latin"], display: "block", preload: false, weight: ["400", "700"], variable: "--lk-spacemono" });
const pacifico = Pacifico({ subsets: ["latin"], display: "block", preload: false, weight: "400", variable: "--lk-pacifico" });
const christmas = Mountains_of_Christmas({ subsets: ["latin"], display: "block", preload: false, weight: "700", variable: "--lk-christmas" });
const righteous = Righteous({ subsets: ["latin"], display: "block", preload: false, weight: "400", variable: "--lk-righteous" });
const caprasimo = Caprasimo({ subsets: ["latin"], display: "block", preload: false, weight: "400", variable: "--lk-caprasimo" });
const cabinsketch = Cabin_Sketch({ subsets: ["latin"], display: "block", preload: false, weight: "700", variable: "--lk-cabinsketch" });
const lobster = Lobster({ subsets: ["latin"], display: "block", preload: false, weight: "400", variable: "--lk-lobster" });
const caveat = Caveat({ subsets: ["latin"], display: "block", preload: false, weight: "700", variable: "--lk-caveat" });
const bowlby = Bowlby_One({ subsets: ["latin"], display: "block", preload: false, weight: "400", variable: "--lk-bowlby" });
const alfaslab = Alfa_Slab_One({ subsets: ["latin"], display: "block", preload: false, weight: "400", variable: "--lk-alfaslab" });
const limelight = Limelight({ subsets: ["latin"], display: "block", preload: false, weight: "400", variable: "--lk-limelight" });
const yeseva = Yeseva_One({ subsets: ["latin"], display: "block", preload: false, weight: "400", variable: "--lk-yeseva" });
const bangers = Bangers({ subsets: ["latin"], display: "block", preload: false, weight: "400", variable: "--lk-bangers" });
const audiowide = Audiowide({ subsets: ["latin"], display: "block", preload: false, weight: "400", variable: "--lk-audiowide" });
const graduate = Graduate({ subsets: ["latin"], display: "block", preload: false, weight: "400", variable: "--lk-graduate" });

// the twelve looks added in Dec 2026
const bebas = Bebas_Neue({ subsets: ["latin"], display: "block", preload: false, weight: "400", variable: "--lk-bebas" });
const bungee = Bungee({ subsets: ["latin"], display: "block", preload: false, weight: "400", variable: "--lk-bungee" });
const cinzeldeco = Cinzel_Decorative({ subsets: ["latin"], display: "block", preload: false, weight: "700", variable: "--lk-cinzeldeco" });
const creepster = Creepster({ subsets: ["latin"], display: "block", preload: false, weight: "400", variable: "--lk-creepster" });
const dmserif = DM_Serif_Display({ subsets: ["latin"], display: "block", preload: false, weight: "400", variable: "--lk-dmserif" });
const fredoka = Fredoka({ subsets: ["latin"], display: "block", preload: false, weight: "700", variable: "--lk-fredoka" });
const greatvibes = Great_Vibes({ subsets: ["latin"], display: "block", preload: false, weight: "400", variable: "--lk-greatvibes" });
const orbitron = Orbitron({ subsets: ["latin"], display: "block", preload: false, weight: "800", variable: "--lk-orbitron" });
const marker = Permanent_Marker({ subsets: ["latin"], display: "block", preload: false, weight: "400", variable: "--lk-marker" });
const playfair = Playfair_Display({ subsets: ["latin"], display: "block", preload: false, weight: "700", style: "italic", variable: "--lk-playfair" });
const sniglet = Sniglet({ subsets: ["latin"], display: "block", preload: false, weight: "800", variable: "--lk-sniglet" });
const vt323 = VT323({ subsets: ["latin"], display: "block", preload: false, weight: "400", variable: "--lk-vt323" });
const youngserif = Young_Serif({ subsets: ["latin"], display: "block", preload: false, weight: "400", variable: "--lk-youngserif" });

/** put on an element that shows a look: defines every --lk-* font variable */
export const LOOK_FONT_VARS = [rye, fraunces, anton, spacemono, pacifico, christmas, righteous, caprasimo, cabinsketch, lobster, caveat, bowlby, alfaslab, limelight, yeseva, bangers, audiowide, graduate, bebas, bungee, cinzeldeco, creepster, dmserif, fredoka, greatvibes, orbitron, marker, playfair, sniglet, vt323, youngserif].map((f) => f.variable).join(" ");

/** a design font's name → its variable, then the design's own family, then a fallback */
const BY_NAME: Record<string, string> = {
  Rye: "rye", Fraunces: "fraunces", Anton: "anton", "Space Mono": "spacemono", Pacifico: "pacifico", "Mountains of Christmas": "christmas", Righteous: "righteous", Caprasimo: "caprasimo", "Cabin Sketch": "cabinsketch", Lobster: "lobster", Caveat: "caveat", "Bowlby One": "bowlby", "Alfa Slab One": "alfaslab", Limelight: "limelight", "Yeseva One": "yeseva", Bangers: "bangers", Audiowide: "audiowide", Graduate: "graduate",
  "Bebas Neue": "bebas", Bungee: "bungee", "Cinzel Decorative": "cinzeldeco", Creepster: "creepster", "DM Serif Display": "dmserif", Fredoka: "fredoka", "Great Vibes": "greatvibes", Orbitron: "orbitron", "Permanent Marker": "marker", "Playfair Display": "playfair", Sniglet: "sniglet", VT323: "vt323", "Young Serif": "youngserif",
};
export function lookFontStack(name: string): string {
  const k = BY_NAME[name];
  return k ? `var(--lk-${k}), "${name}", var(--font-sans), system-ui, sans-serif` : `"${name}", var(--font-sans), system-ui, sans-serif`;
}
/** the SVG scenes name fonts in attributes (font-family="Anton"): point them at our variables */
export const sceneFonts = (svg: string) => svg.replace(/font-family="([^"]+)"/g, (_m, f: string) => `style="font-family:${lookFontStack(f.split(",")[0].replace(/['"]/g, "").trim()).replace(/"/g, "'")}"`);

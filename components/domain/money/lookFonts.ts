import { Alfa_Slab_One, Anton, Audiowide, Bangers, Bowlby_One, Cabin_Sketch, Caprasimo, Caveat, Fraunces, Graduate, Limelight, Lobster, Mountains_of_Christmas, Pacifico, Righteous, Rye, Space_Mono, Yeseva_One } from "next/font/google";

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

/** put on an element that shows a look: defines every --lk-* font variable */
export const LOOK_FONT_VARS = [rye, fraunces, anton, spacemono, pacifico, christmas, righteous, caprasimo, cabinsketch, lobster, caveat, bowlby, alfaslab, limelight, yeseva, bangers, audiowide, graduate].map((f) => f.variable).join(" ");

/** a design font's name → its variable, then the design's own family, then a fallback */
const BY_NAME: Record<string, string> = {
  Rye: "rye", Fraunces: "fraunces", Anton: "anton", "Space Mono": "spacemono", Pacifico: "pacifico", "Mountains of Christmas": "christmas", Righteous: "righteous", Caprasimo: "caprasimo", "Cabin Sketch": "cabinsketch", Lobster: "lobster", Caveat: "caveat", "Bowlby One": "bowlby", "Alfa Slab One": "alfaslab", Limelight: "limelight", "Yeseva One": "yeseva", Bangers: "bangers", Audiowide: "audiowide", Graduate: "graduate",
};
export function lookFontStack(name: string): string {
  const k = BY_NAME[name];
  return k ? `var(--lk-${k}), "${name}", var(--font-sans), system-ui, sans-serif` : `"${name}", var(--font-sans), system-ui, sans-serif`;
}
/** the SVG scenes name fonts in attributes (font-family="Anton"): point them at our variables */
export const sceneFonts = (svg: string) => svg.replace(/font-family="([^"]+)"/g, (_m, f: string) => `style="font-family:${lookFontStack(f.split(",")[0].replace(/['"]/g, "").trim()).replace(/"/g, "'")}"`);

import { z } from "zod";
import { LOOK_FONT_FILE } from "@/lib/shop-looks";
import { DESIGN_COLOR_KEYS, MAX_PIECES, isDrawnLook } from "@/lib/look-design";

/* What Admin → Shop may save as a look's design (lib/look-design): colours as #rrggbb, a font the looks already
   have, our own uploaded pictures only, at most four pieces kept inside the front. */

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, "A colour like #1d1620");
const MEDIA = (process.env.NEXT_PUBLIC_MEDIA_URL ?? "").replace(/\/$/, "");
// only a picture uploaded to our own storage (never a link to somewhere else), and not an animated GIF
const ourPicture = z.string().max(500).regex(/^https:\/\/[^\s"'<>]+$/, "A picture link").refine((u) => !!MEDIA && u.startsWith(`${MEDIA}/klique/`), "Upload the picture here").refine((u) => !/\.(svg|gif)(\?|$)/i.test(u), "A PNG, WebP or JPG");

export const pieceSchema = z.object({
  kind: z.enum(["ball", "spider", "star", "heart", "leaf", "note", "gear", "cloud", "confetti", "image"]),
  src: ourPicture.nullable().optional(),
  color: color.optional(),
  x: z.number().min(0).max(360),
  y: z.number().min(0).max(146),
  size: z.number().min(12).max(90),
  motion: z.enum(["still", "float", "swing", "drop", "roll", "spin", "drift", "blink"]),
  speed: z.enum(["slow", "normal", "quick"]),
  amount: z.number().min(0.2).max(1),
}).refine((p) => p.kind !== "image" || !!p.src, "Upload the piece's picture");

export const lookDesignSchema = z.object({
  base: z.string().max(30).refine(isDrawnLook, "Pick a template"),
  custom: z.boolean().optional(),
  name: z.string().trim().min(1).max(30).optional(),
  desc: z.string().trim().max(90).optional(),
  draft: z.boolean().optional(),
  colors: z.object(Object.fromEntries(DESIGN_COLOR_KEYS.map((k) => [k, color.optional()])) as Record<(typeof DESIGN_COLOR_KEYS)[number], z.ZodOptional<typeof color>>).optional(),
  font: z.string().max(40).refine((f) => !!LOOK_FONT_FILE[f], "A font the looks have").optional(),
  front: z.object({ image: ourPicture.nullable().optional(), pos: z.enum(["top", "middle", "bottom"]).optional(), ink: color.optional() }).nullable().optional(),
  pieces: z.array(pieceSchema).max(MAX_PIECES).optional(),
  still: z.boolean().optional(),
  button: z.object({ shape: z.enum(["pill", "rounded", "square", "cut", "ticket", "arrow"]), edge: z.enum(["none", "thin", "thick", "dashed"]), pattern: z.enum(["none", "stripes", "dots", "checks"]) }).nullable().optional(),
});

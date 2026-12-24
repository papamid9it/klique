/**
 * Shop looks (Dec 2026, Jonah's pick, the "Shop looks" design): a whole look for a community's shop, in five parts:
 * the front (a drawn scene with the shop's name on its sign), the backdrop (the page's colours and a light pattern),
 * the product cards, the price tags and the Shop button on the community page. Bought once with Hype and the shop's
 * forever (a full look, or single parts), then switched between at no cost. Shared by the server (prices, ownership),
 * the website and the phone app (`npm run sync` copies this file and lib/shop-looks-art to the app's shared/).
 *
 * Adding a look is one entry in SHOP_LOOKS (its colours, sign, default price) plus its scene in lib/shop-looks-art;
 * cards, price tags and the button are drawn by each app by the look's key (web: shop-looks.css; app:
 * components/ShopLooks.tsx), falling back to plain ones for a key they don't draw. A price of 0 makes a look free.
 */

export type LookPart = "front" | "back" | "cards" | "tags" | "btn";
export const LOOK_PARTS: LookPart[] = ["front", "back", "cards", "tags", "btn"];
export const LOOK_PART_NAMES: Record<LookPart, string> = { front: "Front", back: "Backdrop", cards: "Product cards", tags: "Price tags", btn: "Shop button" };
/** a single part's default price in Hype, paid once (Admin → Plans → Shop can change each) */
export const LOOK_PART_PRICES: Record<LookPart, number> = { front: 400, cards: 300, back: 250, btn: 250, tags: 200 };

export interface ShopLook {
  key: string;
  name: string;
  /** one line for the picker */
  desc: string;
  /** the full look's default price in Hype, paid once (0: free) */
  price: number;
  /** the sign's lettering, as CSS (top, font, colour…): see lookSign for the parts */
  sign: string;
  /** the page: background, words, fields, muted words, and an optional repeating pattern (a w×h tile, drawn at `size`) */
  back: { bg: string; ink: string; fld: string; mut: string; pat?: { w: number; h: number; svg: string; size: string | null } };
  /** the product cards' paper and words */
  card: { bg: string; ink: string };
}

export const SHOP_LOOKS: ShopLook[] = [
 {
  "key": "market",
  "name": "Night market",
  "desc": "Bulbs, a striped awning and wooden stalls at dusk",
  "price": 1000,
  "sign": "top:81px;font:400 20px Rye,serif;color:#46250f",
  "back": {
   "bg": "#1c2f36",
   "ink": "#fff3dc",
   "fld": "#2b434b",
   "mut": "#c3cfcb",
   "pat": {
    "w": 48,
    "h": 48,
    "svg": "<path d=\"M0 47.5h48\" stroke=\"#27404a\" stroke-width=\"2\"/><path d=\"M24 0v47\" stroke=\"#223941\"/>",
    "size": "48px"
   }
  },
  "card": {
   "bg": "#fff3dc",
   "ink": "#3b2318"
  }
 },
 {
  "key": "adire",
  "name": "Adire",
  "desc": "Indigo cloth with hand-drawn resist-dye patterns",
  "price": 1000,
  "sign": "top:60px;font:400 23px Caprasimo,serif;color:#f3ead2",
  "back": {
   "bg": "#f3ead2",
   "ink": "#1c2a63",
   "fld": "#e5d9ba",
   "mut": "#4d5687",
   "pat": {
    "w": 80,
    "h": 80,
    "svg": "<g fill=\"none\" stroke=\"#dccfab\" stroke-width=\"2\"><circle cx=\"20\" cy=\"20\" r=\"12\"/><circle cx=\"20\" cy=\"20\" r=\"6\"/><path d=\"M60 48q9 12 0 24q-9-12 0-24M48 60q12-9 24 0q-12 9-24 0\"/></g>",
    "size": "80px"
   }
  },
  "card": {
   "bg": "#1c2a63",
   "ink": "#f3ead2"
  }
 },
 {
  "key": "drop",
  "name": "Fresh drop",
  "desc": "Streetwear tape, barcodes and big type",
  "price": 1200,
  "sign": "top:34px;left:32px;right:130px;text-align:left;padding:0;font:400 29px Anton,sans-serif;color:#0b0c0a;text-transform:uppercase",
  "back": {
   "bg": "#0f100e",
   "ink": "#fff",
   "fld": "#24261f",
   "mut": "#aeb1a7",
   "pat": {
    "w": 30,
    "h": 30,
    "svg": "<path d=\"M15 11v8M11 15h8\" stroke=\"#2f312b\"/>",
    "size": "30px"
   }
  },
  "card": {
   "bg": "#e9eae4",
   "ink": "#0b0c0a"
  }
 },
 {
  "key": "boutique",
  "name": "Boutique",
  "desc": "A green awning, arched windows and gold lettering",
  "price": 1200,
  "sign": "top:76px;font:italic 600 18px Fraunces,serif;color:#e3c27a",
  "back": {
   "bg": "#f9efe4",
   "ink": "#1f3d31",
   "fld": "#eddccb",
   "mut": "#6a6153",
   "pat": {
    "w": 36,
    "h": 36,
    "svg": "<path d=\"M0 0h18v36H0z\" fill=\"#f4e5d6\"/>",
    "size": "36px"
   }
  },
  "card": {
   "bg": "#fffaf2",
   "ink": "#1f3d31"
  }
 },
 {
  "key": "receipt",
  "name": "Receipt",
  "desc": "Printed like a till receipt, zigzag edges and all",
  "price": 800,
  "sign": "top:47px;font:700 19px \"Space Mono\",monospace;color:#1b1b1b",
  "back": {
   "bg": "#d42a1e",
   "ink": "#fff",
   "fld": "#a81d13",
   "mut": "#fff0ed",
   "pat": {
    "w": 24,
    "h": 24,
    "svg": "<circle cx=\"12\" cy=\"12\" r=\"1.6\" fill=\"#e5524a\"/>",
    "size": "24px"
   }
  },
  "card": {
   "bg": "#fffdf5",
   "ink": "#1b1b1b"
  }
 },
 {
  "key": "sunset",
  "name": "Golden hour",
  "desc": "A low sun over the water, warm all the way down",
  "price": 1000,
  "sign": "top:52px;font:400 24px Pacifico,cursive;color:#7d2a55",
  "back": {
   "bg": "#ffe9cf",
   "ink": "#5a1c3d",
   "fld": "#ffd6ac",
   "mut": "#8a4a4f",
   "pat": {
    "w": 120,
    "h": 40,
    "svg": "<path d=\"M0 20q30-16 60 0t60 0\" fill=\"none\" stroke=\"#ffdcb4\" stroke-width=\"3\"/>",
    "size": "120px 40px"
   }
  },
  "card": {
   "bg": "#fff8ee",
   "ink": "#5a1c3d"
  }
 },
 {
  "key": "snow",
  "name": "First snow",
  "desc": "Snowy pines and a warm little shop, for December",
  "price": 1000,
  "sign": "top:75px;font:700 21px \"Mountains of Christmas\",cursive;color:#fff",
  "back": {
   "bg": "#dcebf1",
   "ink": "#173c4f",
   "fld": "#c5dde7",
   "mut": "#3f6476",
   "pat": {
    "w": 70,
    "h": 70,
    "svg": "<g stroke=\"#c9dfe8\" stroke-width=\"2\"><path d=\"M18 8v20M9 13l18 10M27 13L9 23M52 42v16M45 46l14 8M59 46l-14 8\"/></g>",
    "size": "70px"
   }
  },
  "card": {
   "bg": "#fff",
   "ink": "#173c4f"
  }
 },
 {
  "key": "tape",
  "name": "Mixtape",
  "desc": "A cassette that spins, for music and creators",
  "price": 1000,
  "sign": "top:29px;font:400 19px Righteous,sans-serif;color:#20304a",
  "back": {
   "bg": "#17786e",
   "ink": "#fff",
   "fld": "#11615a",
   "mut": "#e3fbf8",
   "pat": {
    "w": 60,
    "h": 60,
    "svg": "<path d=\"M8 20l10-6M40 44q6-8 12 0M44 10h8v8h-8zM14 46a5 5 0 1 0 .1 0\" fill=\"none\" stroke=\"#35b5a8\" stroke-width=\"3\"/>",
    "size": "60px"
   }
  },
  "card": {
   "bg": "#fff6df",
   "ink": "#20304a"
  }
 },
 {
  "key": "chalk",
  "name": "Chalkboard",
  "desc": "A café board with chalk drawings",
  "price": 0,
  "sign": "top:58px;font:700 28px \"Cabin Sketch\",sans-serif;color:#fff",
  "back": {
   "bg": "#26352f",
   "ink": "#fff",
   "fld": "#35473f",
   "mut": "#c4cfc8",
   "pat": {
    "w": 90,
    "h": 90,
    "svg": "<g fill=\"none\" stroke=\"#31443c\" stroke-width=\"2\"><path d=\"M12 20l5-10 5 10 10 1-8 7 3 10-10-5-9 5 3-10-8-7zM60 60q8-12 16 0t-8 16q-16-4-8-16\"/></g>",
    "size": "90px"
   }
  },
  "card": {
   "bg": "#1d2a25",
   "ink": "#fff"
  }
 },
 {
  "key": "picnic",
  "name": "Picnic",
  "desc": "Red check cloth, fruit and a hand-painted label",
  "price": 0,
  "sign": "top:54px;font:400 30px Lobster,cursive;color:#b42a2a",
  "back": {
   "bg": "#fdf6ea",
   "ink": "#5a1a1a",
   "fld": "#f6e2d4",
   "mut": "#87504a",
   "pat": {
    "w": 36,
    "h": 36,
    "svg": "<path d=\"M0 0h18v36H0zM0 0h36v18H0z\" fill=\"#f3d9ce\" opacity=\".5\"/>",
    "size": "36px"
   }
  },
  "card": {
   "bg": "#fff",
   "ink": "#5a1a1a"
  }
 },
 {
  "key": "note",
  "name": "Notebook",
  "desc": "Lined paper, tape and sticky notes",
  "price": 0,
  "sign": "top:57px;font:700 36px Caveat,cursive;color:#26324d",
  "back": {
   "bg": "#fcfaf0",
   "ink": "#26324d",
   "fld": "#ece9da",
   "mut": "#5d6680",
   "pat": {
    "w": 26,
    "h": 26,
    "svg": "<path d=\"M0 25h26\" stroke=\"#d3e3ea\" stroke-width=\"1.4\"/>",
    "size": "26px"
   }
  },
  "card": {
   "bg": "#fff",
   "ink": "#26324d"
  }
 },
 {
  "key": "danfo",
  "name": "Danfo",
  "desc": "The yellow Lagos bus, stripes and all",
  "price": 1200,
  "sign": "top:83px;font:400 19px \"Bowlby One\",sans-serif;color:#17181a",
  "back": {
   "bg": "#36383e",
   "ink": "#fff",
   "fld": "#4a4d55",
   "mut": "#d5d7dc",
   "pat": {
    "w": 90,
    "h": 60,
    "svg": "<path d=\"M43 8h5v30h-5z\" fill=\"#474a52\"/>",
    "size": "90px 60px"
   }
  },
  "card": {
   "bg": "#f7bd1f",
   "ink": "#17181a"
  }
 },
 {
  "key": "kente",
  "name": "Kente",
  "desc": "Woven gold, green and red strips",
  "price": 1200,
  "sign": "top:62px;font:400 21px \"Alfa Slab One\",serif;color:#f3c64a",
  "back": {
   "bg": "#1d1710",
   "ink": "#fbeecb",
   "fld": "#342a1d",
   "mut": "#d6c69d",
   "pat": {
    "w": 44,
    "h": 44,
    "svg": "<path d=\"M0 0h22v22H0zM22 22h22v22H22z\" fill=\"#251d14\"/><path d=\"M4 11h14M26 33h14\" stroke=\"#34291b\" stroke-width=\"3\"/>",
    "size": "44px"
   }
  },
  "card": {
   "bg": "#fbeecb",
   "ink": "#2a1c0c"
  }
 },
 {
  "key": "cinema",
  "name": "Cinema",
  "desc": "A movie marquee, red curtains and ticket cards",
  "price": 1200,
  "sign": "top:60px;font:400 23px Limelight,serif;color:#3b0d16",
  "back": {
   "bg": "#2b0b12",
   "ink": "#fff3dc",
   "fld": "#481621",
   "mut": "#e0b9b3",
   "pat": {
    "w": 40,
    "h": 40,
    "svg": "<path d=\"M0 40V20a20 20 0 0 1 40 0v20z\" fill=\"none\" stroke=\"#3a111a\" stroke-width=\"2\"/>",
    "size": "40px"
   }
  },
  "card": {
   "bg": "#fff3d6",
   "ink": "#3b0d16"
  }
 },
 {
  "key": "green",
  "name": "Greenhouse",
  "desc": "Glass, big leaves and terracotta pots",
  "price": 1000,
  "sign": "top:78px;font:400 20px \"Yeseva One\",serif;color:#eaf5df",
  "back": {
   "bg": "#e6f0da",
   "ink": "#23472c",
   "fld": "#cfe0bd",
   "mut": "#4c6b48",
   "pat": {
    "w": 90,
    "h": 90,
    "svg": "<g fill=\"#d8e7c8\"><path d=\"M24 48Q6 26 24 4q18 22 0 44M68 88q-14-18 0-36 14 18 0 36\"/></g>",
    "size": "90px"
   }
  },
  "card": {
   "bg": "#fffef6",
   "ink": "#23472c"
  }
 },
 {
  "key": "comic",
  "name": "Comic",
  "desc": "Dots, bursts and thick ink lines",
  "price": 1000,
  "sign": "top:57px;font:400 34px Bangers,cursive;color:#e5322d;text-shadow:2px 2px 0 #111",
  "back": {
   "bg": "#ffd92e",
   "ink": "#111",
   "fld": "#fff3b0",
   "mut": "#5b5122",
   "pat": {
    "w": 20,
    "h": 20,
    "svg": "<circle cx=\"5\" cy=\"5\" r=\"2.6\" fill=\"#f7c413\"/><circle cx=\"15\" cy=\"15\" r=\"2.6\" fill=\"#f7c413\"/>",
    "size": "20px"
   }
  },
  "card": {
   "bg": "#fff",
   "ink": "#111"
  }
 },
 {
  "key": "moon",
  "name": "Moon base",
  "desc": "A little dome shop on the moon, with a rocket",
  "price": 1000,
  "sign": "top:80px;font:400 17px Audiowide,sans-serif;color:#eceefb",
  "back": {
   "bg": "#1b1e3a",
   "ink": "#eceefb",
   "fld": "#2b2f55",
   "mut": "#bcc2e8",
   "pat": {
    "w": 80,
    "h": 80,
    "svg": "<g fill=\"#3a3f6c\"><circle cx=\"12\" cy=\"18\" r=\"1.800\"/><circle cx=\"56\" cy=\"10\" r=\"1.300\"/><circle cx=\"38\" cy=\"52\" r=\"2.300\"/><circle cx=\"70\" cy=\"66\" r=\"1.500\"/></g><circle cx=\"62\" cy=\"38\" r=\"6\" fill=\"none\" stroke=\"#2b2f55\" stroke-width=\"2\"/>",
    "size": "80px"
   }
  },
  "card": {
   "bg": "#2b2f55",
   "ink": "#eceefb"
  }
 },
 {
  "key": "court",
  "name": "Game day",
  "desc": "Hardwood court, scoreboard and a bouncing ball",
  "price": 1000,
  "sign": "top:33px;font:400 20px Graduate,serif;color:#ffb52e",
  "back": {
   "bg": "#d99a5b",
   "ink": "#40200f",
   "fld": "#e9b67f",
   "mut": "#5a2e12",
   "pat": {
    "w": 120,
    "h": 48,
    "svg": "<path d=\"M0 .8h120M0 24h120M36 0v24M92 24v24\" stroke=\"#cb8a4a\" stroke-width=\"1.600\"/>",
    "size": "120px 48px"
   }
  },
  "card": {
   "bg": "#fff",
   "ink": "#16326f"
  }
 }
];

export const shopLook = (k: string | null | undefined) => (k ? (SHOP_LOOKS.find((l) => l.key === k) ?? null) : null);
export const isShopLookKey = (k: string) => SHOP_LOOKS.some((l) => l.key === k);

/** a sign's lettering, read from its CSS (for the app, which has no CSS): where it sits, its font and colour */
export interface LookSign {
  top: number;
  left?: number;
  right?: number;
  align: "center" | "left";
  size: number;
  weight: number;
  italic: boolean;
  /** the font's name ("Rye", "Space Mono"…) */
  family: string;
  color: string;
  upper: boolean;
  /** a hard shadow, e.g. 2 2 #111 */
  shadow?: { x: number; y: number; color: string };
}
export function lookSign(css: string): LookSign {
  const get = (k: string) => css.match(new RegExp(`(?:^|;)${k}:([^;]+)`))?.[1]?.trim();
  const num = (v?: string) => (v ? parseFloat(v) : undefined);
  const font = get("font") ?? "700 20px Figtree";
  const m = font.match(/^(italic\s+)?(\d+)\s+(\d+)px\s+(.+)$/);
  const sh = get("text-shadow")?.match(/(-?\d+)px\s+(-?\d+)px\s+\S+\s+(#\w+)/);
  return {
    top: num(get("top")) ?? 60,
    left: num(get("left")),
    right: num(get("right")),
    align: get("text-align") === "left" ? "left" : "center",
    size: m ? +m[3] : 20,
    weight: m ? +m[2] : 700,
    italic: !!m?.[1],
    family: (m?.[4] ?? "Figtree").split(",")[0].replace(/["']/g, "").trim(),
    color: get("color") ?? "#ffffff",
    upper: get("text-transform") === "uppercase",
    ...(sh ? { shadow: { x: +sh[1], y: +sh[2], color: sh[3] } } : {}),
  };
}

/** a backdrop's repeating pattern as one SVG tile (the website's background-image; the app draws it as an SVG pattern) */
export const lookPatternSvg = (k: string) => {
  const p = shopLook(k)?.back.pat;
  return p ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${p.w} ${p.h}" width="${p.w}" height="${p.h}">${p.svg}</svg>` : null;
};

/** what a shop wears, part by part (a look's key, or null for plain) */
export type ShopLookParts = Partial<Record<LookPart, string | null>>;
/** a part the shop owns: "<look key>:<part>" */
export const ownedKey = (look: string, part: LookPart) => `${look}:${part}`;

/** the price list: each look's full price and each part's, both after the admin's changes */
export interface LookPrices {
  look: Record<string, number>;
  part: Record<LookPart, number>;
}

/**
 * What putting `want` on costs, and what the shop then owns (Dec 2026; the server charges this, the apps show it).
 * Paid once, the shop's forever. Parts it owns already cost nothing. For each look picked: its picked parts it doesn't
 * own yet, but never more than what's left of the look's full price after what the shop has already paid towards that
 * look (`paid`), so buying it part by part never totals more than buying it whole. Once the shop has paid the full
 * price, it owns all five parts. A free look (price 0) is owned whole at once. Prices changed in between (Admin):
 * never below 0, and nothing is refunded. `byLook`: what's charged for each look (added to its `paid` once charged).
 */
export function lookCost(want: ShopLookParts, owned: Iterable<string>, prices: LookPrices, paid: Record<string, number> = {}): { total: number; grants: string[]; byLook: Record<string, number> } {
  const have = new Set(owned);
  const picked = new Map<string, LookPart[]>();
  for (const p of LOOK_PARTS) {
    const k = want[p];
    if (!k) continue;
    picked.set(k, [...(picked.get(k) ?? []), p]);
  }
  let total = 0;
  const grants: string[] = [];
  const byLook: Record<string, number> = {};
  for (const [k, parts] of picked) {
    const missing = parts.filter((p) => !have.has(ownedKey(k, p)));
    if (!missing.length) continue;
    const full = Math.max(0, prices.look[k] ?? 0);
    const left = Math.max(0, full - Math.max(0, paid[k] ?? 0));
    const sum = missing.reduce((n, p) => n + Math.max(0, prices.part[p] ?? 0), 0);
    const charge = Math.min(sum, left);
    if (charge >= left) {
      // this pays the look off: the shop owns all of it
      for (const p of LOOK_PARTS) if (!have.has(ownedKey(k, p))) grants.push(ownedKey(k, p));
    } else grants.push(...missing.map((p) => ownedKey(k, p)));
    total += charge;
    if (charge > 0) byLook[k] = charge;
  }
  return { total, grants, byLook };
}

/** what one more part of a look costs now (the picker's label): its price, but never more than what's left of the look */
export function partCost(k: string, part: LookPart, prices: LookPrices, paid: Record<string, number> = {}): number {
  const left = Math.max(0, Math.max(0, prices.look[k] ?? 0) - Math.max(0, paid[k] ?? 0));
  return Math.min(Math.max(0, prices.part[part] ?? 0), left);
}
/** what's left to pay for the whole look */
export const lookLeft = (k: string, prices: LookPrices, paid: Record<string, number> = {}) => Math.max(0, Math.max(0, prices.look[k] ?? 0) - Math.max(0, paid[k] ?? 0));

/** escapes text for SVG or HTML (a shop's name on its sign) */
export const escapeXml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

/** the looks' fonts by their design name → the file (public/fonts/looks/<file>.ttf, the app loads them from there) */
export const LOOK_FONT_FILE: Record<string, string> = {
  Rye: "rye", Fraunces: "fraunces", Anton: "anton", "Space Mono": "spacemono", Pacifico: "pacifico", "Mountains of Christmas": "christmas", Righteous: "righteous", Caprasimo: "caprasimo", "Cabin Sketch": "cabinsketch", Lobster: "lobster", Caveat: "caveat", "Bowlby One": "bowlby", "Alfa Slab One": "alfaslab", Limelight: "limelight", "Yeseva One": "yeseva", Bangers: "bangers", Audiowide: "audiowide", Graduate: "graduate",
};
/** the letters each font file has (hex code point ranges, made from the files themselves when they were cut down) */
const LOOK_FONT_COVER: Record<string, string> = {
 "alfaslab": "21-7e,a0-17e,300-301,303-304,323,1e62-1e63,1eb8-1eb9,1ecc-1ecd,2013-2014,2018-201a,201c-201e,2022,2026,20a6,20ac,2122",
 "anton": "21-7e,a0-17f,300-301,303-304,323,1e62-1e63,1eb8-1eb9,1ecc-1ecd,2013-2014,2018-201a,201c-201e,2022,2026,20a6,20ac,2122",
 "audiowide": "21-7e,a0-17e,2013-2014,2018-201a,201c-201e,2022,2026,20ac,2122",
 "bangers": "21-7e,a0-ac,ae-17e,300-301,303-304,323,1eb8-1eb9,1ecc-1ecd,2013-2014,2018-201a,201c-201e,2022,2026,20a6,20ac,2122",
 "bowlby": "21-7e,a0-ac,ae-ff,131,141-142,152-153,160-161,178,17d-17e,2013-2014,2018-201a,201c-201e,2022,2026,20ac,2122",
 "cabinsketch": "21-7e,a0-ae,b0-ff,131,152-153,160-161,178,17d-17e,2013-2014,2018-201a,201c-201e,2022,2026,20ac,2122",
 "caprasimo": "21-7e,a0-b6,b8-ff,131,152-153,160-161,178,300-301,303,2013-2014,2018-201a,201c-201e,2022,2026,20ac,2122",
 "caveat": "21-7e,a0-17e,300-301,303-304,323,1e62-1e63,1eb8-1eb9,1ecc-1ecd,2013-2014,2018-201a,201c-201e,2022,2026,20a6,20ac,2122",
 "christmas": "21-7e,a0-ff,131,141-142,152-153,160-161,178,17d-17e,2013-2014,2018-201a,201c-201e,2022,2026,20ac",
 "fraunces": "21-7e,a0-148,14a-17e,300-301,303-304,323,1e62-1e63,1eb8-1eb9,1ecc-1ecd,2013-2014,2018-201a,201c-201e,2022,2026,20a6,20ac,2122",
 "graduate": "21-7e,a1-a3,a5-ac,ae-ff,131,141-142,152-153,160-161,178,17d-17e,2013-2014,2018-201a,201c-201e,2022,2026,20ac,2122",
 "limelight": "21-7e,a0-148,14a-17e,2013-2014,2018-201a,201c-201e,2022,2026,20ac,2122",
 "lobster": "21-7e,a0-17f,300-301,303-304,323,1e62-1e63,1eb8-1eb9,1ecc-1ecd,2013-2014,2018-201a,201c-201e,2022,2026,20a6,20ac,2122",
 "pacifico": "21-7e,a0-131,134-17e,300-301,303-304,323,1eb8-1eb9,1ecc-1ecd,2013-2014,2018-201a,201c-201e,2022,2026,20a6,20ac,2122",
 "righteous": "21-7e,a0-17e,2013-2014,2018-201a,201c-201e,2022,2026,20ac,2122",
 "rye": "21-7e,a0-ff,127-129,131-135,137-138,13f-144,152-154,156-159,2013-2014,2018-201a,201c-201e,2022,2026,20ac",
 "spacemono": "21-7e,a0-ac,ae-13e,141-17f,300-301,303-304,323,1e62-1e63,1eb8-1eb9,1ecc-1ecd,2013-2014,2018-201a,201c-201e,2022,2026,20a6,20ac,2122",
 "yeseva": "21-7e,a0-125,127-131,133-148,14c-161,164-165,168-17e,300-301,303-304,323,1eb8-1eb9,1ecc-1ecd,2013-2014,2018-201a,201c-201e,2022,2026,20ac,2122"
};
const coverOf = new Map<string, [number, number][]>();
/**
 * Can this font draw all of the text? A name with a letter it lacks (Arabic, Chinese, an emoji, ₦ in some) is drawn
 * wholly in the normal font instead, never half in one font and half in another.
 */
export function lookFontFits(family: string | null | undefined, text: string): boolean {
  const file = family ? LOOK_FONT_FILE[family] : undefined;
  if (!file) return true;
  let r = coverOf.get(file);
  if (!r) {
    r = (LOOK_FONT_COVER[file] ?? "").split(",").filter(Boolean).map((x) => { const [a, b] = x.split("-"); return [parseInt(a, 16), parseInt(b ?? a, 16)] as [number, number]; });
    coverOf.set(file, r);
  }
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    if (c <= 0x20 || c === 0xa0) continue;
    if (!r.some(([a, b]) => c >= a && c <= b)) return false;
  }
  return true;
}

/** each look's Shop button font (as shop-looks.css draws it): a name it can't draw wholly uses the normal font */
export const LOOK_BUTTON_FONT: Record<string, string> = {
  market: "Rye", drop: "Anton", boutique: "Fraunces", receipt: "Space Mono", sunset: "Pacifico", snow: "Mountains of Christmas", tape: "Righteous", chalk: "Cabin Sketch", picnic: "Lobster", note: "Caveat", danfo: "Bowlby One", kente: "Alfa Slab One", cinema: "Limelight", green: "Yeseva One", comic: "Bangers", moon: "Audiowide", court: "Graduate",
};

/** each look's price tag colours (paper, words) and card edge, for drawings outside the page (the share picture) */
export const LOOK_TAG_COLORS: Record<string, [string, string]> = {
  market: ["#f6dfae", "#46250f"], adire: ["#f3ead2", "#1c2a63"], drop: ["#c8f560", "#000000"], boutique: ["#1f4a3a", "#fdf6e6"], receipt: ["#fffdf5", "#d42a1e"], sunset: ["#ffcf5a", "#6b1f3a"], snow: ["#c22f35", "#ffffff"], tape: ["#fff6df", "#20304a"], chalk: ["#26352f", "#ffffff"], picnic: ["#cf3a3a", "#ffffff"], note: ["#ffe066", "#26324d"], danfo: ["#ffffff", "#17181a"], kente: ["#d9a21b", "#17120c"], cinema: ["#f1c45c", "#3b0d16"], green: ["#fffef6", "#23472c"], comic: ["#e5322d", "#ffffff"], moon: ["#ff8a4c", "#14162b"], court: ["#141518", "#ffb52e"],
};
export const LOOK_CARD_EDGE: Record<string, string | null> = {
  market: "#8a5a34", adire: "#f3ead2", drop: null, boutique: "#1f4a3a", receipt: null, sunset: null, snow: "#ffffff", tape: "#20304a", chalk: "#eef2ea", picnic: "#cf3a3a", note: null, danfo: "#17181a", kente: "#d9a21b", cinema: "#c79a4b", green: null, comic: "#111111", moon: "#aab2e6", court: "#ffffff",
};

/* ------------------------------ the shop's top bar (Dec 2026) ------------------------------ */

const hex6 = (h: string) => {
  const x = h.replace("#", "");
  return x.length === 3 ? x.split("").map((c) => c + c).join("") : x.slice(0, 6);
};
const rgbOf = (h: string) => {
  const x = hex6(h);
  return [0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16) || 0);
};
/** how light a colour is, 0–255 (the approved design's weights) */
export const lookLum = (h: string) => rgbOf(h).reduce((a, v, i) => a + v * [0.3, 0.59, 0.11][i], 0);
const mixHex = (a: string, b: string, t: number) => {
  const [x, y] = [rgbOf(a), rgbOf(b)];
  return `#${x.map((v, i) => Math.round(v * t + y[i] * (1 - t)).toString(16).padStart(2, "0")).join("")}`;
};
/**
 * The colours of a shop look's top (the approved "Shop top bar" design), from its backdrop: `dim`, the strip behind
 * the phone's clock and the bar that stays at the top; `line`, the borders of search, Filter, the chips and the round
 * back and ⋯ buttons; `fill`, inside them; `light`, a light page (the phone's clock and battery then go dark). Null for
 * the plain shop (it follows the app's theme).
 */
export function lookTop(backKey: string | null | undefined): { bg: string; ink: string; dim: string; line: string; fill: string; light: boolean } | null {
  const l = shopLook(backKey);
  if (!l) return null;
  const bg = l.back.bg;
  const ink = l.back.ink;
  const light = lookLum(bg) > 140;
  const [r, g, b] = rgbOf(ink);
  return { bg, ink, dim: mixHex(bg, "#000000", light ? 0.88 : 0.72), line: `rgba(${r},${g},${b},${light ? 0.62 : 0.55})`, fill: mixHex(bg, "#ffffff", light ? 0.55 : 0.88), light };
}

/** each Shop button's outer colour (its edge or its own border), for the contrast check against the paper it sits on */
export const LOOK_BUTTON_EDGE: Record<string, string> = {
  plain: "#c8f560", market: "#5a3620", adire: "#1c2a63", drop: "#0b0c0a", boutique: "#1f4a3a", receipt: "#fffdf5", sunset: "#c9416b", snow: "#c22f35", tape: "#20304a", chalk: "#9a6b3f",
  picnic: "#e79a9a", note: "#f6c445", danfo: "#f7bd1f", kente: "#17120c", cinema: "#8e1b2c", green: "#3d8049", comic: "#111111", moon: "#eceefb", court: "#40200f",
};
const wcagLum = (h: string) => {
  const c = h.replace("#", "");
  const f = c.length === 3 ? c.split("").map((x) => x + x).join("") : c.slice(0, 6);
  const [r, g, b] = [0, 2, 4].map((i) => {
    const v = parseInt(f.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** WCAG contrast between two #hex colours */
export const contrastOf = (a: string, b: string) => {
  const [x, y] = [wcagLum(a), wcagLum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
/**
 * A look's Shop button on a card's paper (Dec 2026): when its edge doesn't stand out from the paper (under 3:1, e.g.
 * Receipt's white button on its own white card), a 2 px dashed outline in the paper's ink. Null: it stands out.
 */
export function buttonOutline(btn: string | null | undefined, paper: { bg: string; ink: string } | null | undefined): string | null {
  if (!paper || !/^#[0-9a-f]{3,8}$/i.test(paper.bg)) return null;
  const edge = LOOK_BUTTON_EDGE[btn && LOOK_BUTTON_EDGE[btn] ? btn : "plain"];
  return contrastOf(edge, paper.bg) < 3 ? paper.ink : null;
}

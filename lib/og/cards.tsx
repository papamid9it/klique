import type { ReactNode } from "react";
import { LogoArt } from "../brand-logo";
import { lookSign, shopLook, LOOK_CARD_EDGE, LOOK_TAG_COLORS } from "../shop-looks";
import type { OgData } from "@/server/services/og.service";

/*
 * The 1200×630 link preview pictures (Dec 2026, the approved "Klique link previews" design), as plain JSX for
 * ImageResponse. What matters sits in the middle 630×630, so an app that crops it square still shows it. Pictures come
 * in already loaded (JPEG data addresses, or null: the clean Klique version). Long words get smaller, then cut.
 */

export const OG_SIZE = { width: 1200, height: 630 };
const INK = "#ffffff";
const LIME = "#c8f560";
const DARK = "#0b0c0a";

/** pictures for a card, loaded by the renderer: the main one, and a round one (a community's or a person's) */
export type OgPics = { main: string | null; round: string | null; scene: string | null; /** the shop sign's font, loaded under this name (null: it lacks some of the name's letters) */ font: string | null };

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
/** a size for a line of words that has to fit `width` px (about 0.56em a letter in Figtree's heavy weights) */
const fitSize = (s: string, width: number, max: number, min = 30) => Math.max(min, Math.min(max, Math.floor(width / Math.max(1, s.length * 0.56))));

function Logo({ right = 46, bottom = 30, height = 64 }: { right?: number; bottom?: number; height?: number }) {
  return (
    <div style={{ position: "absolute", left: 1200 - right - Math.round((height * 336) / 186), top: 630 - bottom - height, display: "flex" }}>
      <LogoArt height={height} glitch={false} colors={{ ink: INK, accent: LIME, accent2: "#8a8a8a" }} />
    </div>
  );
}

function Fill({ src, shade, color = DARK }: { src: string | null; shade: number; color?: string }) {
  return (
    <div style={{ position: "absolute", left: 0, top: 0, width: 1200, height: 630, display: "flex", background: color }}>
      {src ? <img src={src} alt="" width={1200} height={630} style={{ position: "absolute", left: 0, top: 0, width: 1200, height: 630, objectFit: "cover" }} /> : null}
      <div style={{ position: "absolute", left: 0, top: 0, width: 1200, height: 630, background: color, opacity: src ? shade : 1 }} />
    </div>
  );
}

function Round({ src, name, size, ring = INK }: { src: string | null; name: string; size: number; ring?: string }) {
  return (
    <div style={{ width: size, height: size, borderRadius: size / 2, background: ring, display: "flex", alignItems: "center", justifyContent: "center" }}>
      {src ? (
        <img src={src} alt="" width={size - 16} height={size - 16} style={{ width: size - 16, height: size - 16, borderRadius: (size - 16) / 2, objectFit: "cover" }} />
      ) : (
        <div style={{ width: size - 16, height: size - 16, borderRadius: (size - 16) / 2, background: "#3c6e71", display: "flex", alignItems: "center", justifyContent: "center", color: INK, fontSize: size * 0.42, fontWeight: 800 }}>{(name.trim()[0] ?? "K").toUpperCase()}</div>
      )}
    </div>
  );
}

function Center({ children, top = 0 }: { children: ReactNode; top?: number }) {
  return <div style={{ position: "absolute", left: 0, top, width: 1200, display: "flex", flexDirection: "column", alignItems: "center" }}>{children}</div>;
}

const Pill = ({ text, bg = LIME, ink = DARK }: { text: string; bg?: string; ink?: string }) => (
  <div style={{ marginTop: 26, height: 84, padding: "0 64px", borderRadius: 42, background: bg, color: ink, fontSize: 40, fontWeight: 800, display: "flex", alignItems: "center" }}>{text}</div>
);

function Lock({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100">
      <rect x="22" y="44" width="56" height="44" rx="9" fill={DARK} />
      <path d="M34 44V31a16 16 0 0 1 32 0v13" fill="none" stroke={DARK} strokeWidth="9" />
    </svg>
  );
}

export function OgCard({ d, pics }: { d: OgData; pics: OgPics }) {
  return <div style={{ width: 1200, height: 630, display: "flex", position: "relative", background: DARK, color: INK, fontFamily: "Figtree" }}>{body(d, pics)}</div>;
}

function body(d: OgData, pics: OgPics): ReactNode {
  switch (d.kind) {
    case "post": {
      const name = d.community.name;
      return (
        <>
          <Fill src={pics.main} shade={0.72} />
          {/* the cover in the middle, tall, with a white edge each side */}
          <div style={{ position: "absolute", left: 384, top: 0, width: 432, height: 630, display: "flex", background: pics.main ? "#000" : "linear-gradient(160deg,#2a2c27,#111210)", borderLeft: "5px solid #fff", borderRight: "5px solid #fff" }}>
            {pics.main ? <img src={pics.main} alt="" width={422} height={630} style={{ width: 422, height: 630, objectFit: "cover" }} /> : (
              <div style={{ width: 422, height: 630, display: "flex", alignItems: "center", justifyContent: "center" }}><Round src={pics.round} name={name} size={200} /></div>
            )}
          </div>
          {d.video ? (
            <div style={{ position: "absolute", left: 526, top: 241, width: 148, height: 148, borderRadius: 74, background: "rgba(0,0,0,.66)", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <svg width="66" height="66" viewBox="0 0 24 24" style={{ marginLeft: 10 }}><path d="M5 3.5v17q0 1.5 1.4.8l14-8q1.2-.8 0-1.6l-14-8Q5 2 5 3.5z" fill="#fff" /></svg>
            </div>
          ) : d.photos > 1 ? (
            <svg width="56" height="56" viewBox="0 0 24 24" style={{ position: "absolute", left: 742, top: 22 }}><rect x="7" y="3" width="14" height="14" rx="3" fill="#fff" /><path d="M4 8v9q0 3 3 3h9" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" /></svg>
          ) : null}
          {/* the community it's from (never who posted it) */}
          <div style={{ position: "absolute", left: 56, top: 54, width: 300, display: "flex", flexDirection: "column" }}>
            <Round src={pics.round} name={name} size={96} />
            <div style={{ marginTop: 22, fontSize: fitSize(name, 300, 46, 28), fontWeight: 800, lineHeight: 1.08, display: "flex" }}>{cut(name, 60)}</div>
            <div style={{ marginTop: 14, fontSize: 29, fontWeight: 600, opacity: 0.8, display: "flex" }}>{d.video ? "Video" : d.photos > 1 ? `${d.photos} photos` : d.photos ? "Photo" : "Post"}</div>
          </div>
          <Logo />
        </>
      );
    }
    case "community":
    case "invite": {
      const invite = d.kind === "invite";
      return (
        <>
          <Fill src={pics.main} shade={invite ? 0.66 : 0.5} />
          <Center top={invite ? 34 : 70}>
            {invite ? <div style={{ fontSize: 34, fontWeight: 600, marginBottom: 18, display: "flex" }}>You&apos;re invited to join</div> : null}
            <div style={{ display: "flex", position: "relative" }}>
              <Round src={pics.round} name={d.name} size={224} />
              {invite ? <div style={{ position: "absolute", right: -6, bottom: 0, width: 78, height: 78, borderRadius: 39, background: LIME, border: `6px solid ${DARK}`, display: "flex", alignItems: "center", justifyContent: "center" }}><Lock size={52} /></div> : null}
            </div>
            <div style={{ marginTop: 22, fontSize: fitSize(d.name, 1000, 84, 40), fontWeight: 800, lineHeight: 1.05, display: "flex", textAlign: "center" }}>{cut(d.name, 40)}</div>
            <div style={{ marginTop: 10, fontSize: 36, fontWeight: 600, display: "flex" }}>{d.members === null ? (invite ? "Private community" : "Community on Klique") : `${invite ? "Private, " : ""}${d.members.toLocaleString("en-US")} ${d.members === 1 ? "member" : "members"}`}</div>
            <Pill text="Join" />
          </Center>
          <Logo />
        </>
      );
    }
    case "event":
      return (
        <>
          <Fill src={pics.main} shade={0.68} color="#3b1838" />
          <Center top={58}>
            <div style={{ width: 340, height: 286, borderRadius: 34, background: "#fff", display: "flex", flexDirection: "column", alignItems: "center", overflow: "hidden" }}>
              <div style={{ width: 340, height: 86, background: LIME, color: DARK, fontSize: 44, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center" }}>{d.weekday}</div>
              <div style={{ fontSize: 132, fontWeight: 800, color: DARK, lineHeight: 1, marginTop: 10, display: "flex" }}>{d.day}</div>
              <div style={{ fontSize: 40, fontWeight: 800, color: DARK, display: "flex" }}>{d.month}</div>
            </div>
            <div style={{ marginTop: 30, fontSize: fitSize(d.title, 1080, 76, 38), fontWeight: 800, display: "flex", textAlign: "center" }}>{cut(d.title, 48)}</div>
            <div style={{ marginTop: 10, fontSize: 37, fontWeight: 600, display: "flex" }}>{cut(d.where, 52)}</div>
          </Center>
          <Logo />
        </>
      );
    case "product":
      return product(d, pics);
    case "shop":
      return shop(d, pics);
    case "profile":
      return (
        <>
          <div style={{ position: "absolute", left: 0, top: 0, width: 1200, height: 630, background: LIME }} />
          <Center top={56}>
            <Round src={pics.round} name={d.name} size={344} ring={DARK} />
            <div style={{ marginTop: 26, fontSize: fitSize(d.name, 1000, 86, 40), fontWeight: 800, color: DARK, display: "flex" }}>{cut(d.name, 36)}</div>
            <div style={{ marginTop: 6, fontSize: 38, fontWeight: 600, color: DARK, display: "flex" }}>{`@${d.handle} on Klique`}</div>
          </Center>
        </>
      );
    case "private":
      return (
        <>
          <div style={{ position: "absolute", left: 0, top: 0, width: 1200, height: 630, background: "#1b1d19" }} />
          <svg width="1200" height="630" style={{ position: "absolute", left: 0, top: 0 }}>
            {[170, 280, 390, 500, 610].map((r) => <circle key={r} cx="600" cy="230" r={r} fill="none" stroke="#33362f" strokeWidth="5" />)}
          </svg>
          <Center top={108}>
            <div style={{ width: 244, height: 244, borderRadius: 122, background: LIME, display: "flex", alignItems: "center", justifyContent: "center" }}><Lock size={150} /></div>
            <div style={{ marginTop: 36, fontSize: 72, fontWeight: 800, display: "flex" }}>Private on Klique</div>
            <div style={{ marginTop: 8, fontSize: 38, fontWeight: 600, display: "flex" }}>Ask a member for an invite</div>
          </Center>
          <Logo />
        </>
      );
    case "home":
    default:
      return (
        <>
          <div style={{ position: "absolute", left: 0, top: 0, width: 1200, height: 630, background: "radial-gradient(circle at 50% 40%, #2a1740, #0b0c0a 70%)" }} />
          <Center top={150}>
            <LogoArt height={230} colors={{ ink: INK, accent: LIME, accent2: "#8a8a8a" }} />
            <div style={{ marginTop: 34, fontSize: 46, fontWeight: 600, display: "flex" }}>Find your klique</div>
          </Center>
        </>
      );
  }
}

/** a shop's backdrop colour and the look's colours for its card and tag (plain Klique colours without one) */
function lookColours(look: Partial<Record<string, string>> | null) {
  const back = shopLook(look?.back);
  const cards = shopLook(look?.cards);
  const tag = look?.tags ? LOOK_TAG_COLORS[look.tags] : null;
  return {
    bg: back?.back.bg ?? "#1b1d19",
    ink: back?.back.ink ?? INK,
    card: cards?.card.bg ?? "#ffffff",
    cardInk: cards?.card.ink ?? DARK,
    edge: (look?.cards ? LOOK_CARD_EDGE[look.cards] : null) ?? null,
    tag: tag ?? [LIME, DARK],
  };
}

/** the look's front drawing as a picture, with the shop's name on its sign (in the sign's own font when it has the letters) */
function Front({ k, name, scene, width, top, signFont }: { k: string; name: string; scene: string; width: number; top: number; signFont: string | null }) {
  const look = shopLook(k);
  if (!look) return null;
  const s = width / 360;
  const h = Math.round(146 * s);
  const sign = lookSign(look.sign);
  const left = (sign.left ?? 16) * s;
  const right = (sign.right ?? 16) * s;
  const size = Math.max(22, Math.min(sign.size * s, (width - left - right) / Math.max(1, name.length * (sign.upper ? 0.66 : 0.58))));
  return (
    <div style={{ position: "absolute", left: (1200 - width) / 2, top, width, height: h, display: "flex" }}>
      <img src={scene} alt="" width={width} height={h} style={{ width, height: h }} />
      <div
        style={{
          position: "absolute",
          top: sign.top * s - size * 0.1,
          left,
          right,
          display: "flex",
          justifyContent: sign.align === "left" ? "flex-start" : "center",
          fontSize: size,
          lineHeight: 1.2,
          color: sign.color,
          fontFamily: signFont ?? "Figtree",
          fontWeight: signFont ? 400 : 800,
          textTransform: sign.upper ? "uppercase" : "none",
          ...(sign.shadow ? { textShadow: `${sign.shadow.x * s}px ${sign.shadow.y * s}px 0 ${sign.shadow.color}` } : {}),
        }}
      >
        {cut(name, 28)}
      </div>
    </div>
  );
}

function shop(d: Extract<OgData, { kind: "shop" }>, pics: OgPics): ReactNode {
  const c = lookColours(d.look);
  return (
    <>
      <div style={{ position: "absolute", left: 0, top: 0, width: 1200, height: 630, background: c.bg }} />
      {d.look?.front && pics.scene ? (
        <Front k={d.look.front} name={d.shop} scene={pics.scene} width={1200} top={-6} signFont={pics.font} />
      ) : (
        <Center top={110}>
          <Round src={pics.round} name={d.shop} size={220} />
          <div style={{ marginTop: 26, fontSize: fitSize(d.shop, 1000, 84, 40), fontWeight: 800, color: c.ink, display: "flex" }}>{cut(d.shop, 36)}</div>
          <div style={{ marginTop: 8, fontSize: 36, fontWeight: 600, color: c.ink, display: "flex" }}>Shop on Klique</div>
        </Center>
      )}
      <Logo />
    </>
  );
}

function product(d: Extract<OgData, { kind: "product" }>, pics: OgPics): ReactNode {
  const c = lookColours(d.look);
  return (
    <>
      <div style={{ position: "absolute", left: 0, top: 0, width: 1200, height: 630, background: c.bg }} />
      {/* the look's front along the top, as trim */}
      {d.look?.front && pics.scene ? <img src={pics.scene} alt="" width={1200} height={487} style={{ position: "absolute", left: 0, top: -380, width: 1200, height: 487 }} /> : null}
      {/* the shop's name on the left */}
      <div style={{ position: "absolute", left: 40, top: 230, width: 300, display: "flex", flexDirection: "column", color: c.ink, fontSize: fitSize(d.shop, 300, 52, 28), fontWeight: 800, lineHeight: 1.1 }}>{cut(d.shop, 40)}</div>
      {/* the product's card */}
      <div style={{ position: "absolute", left: 386, top: 162, width: 440, height: 430, borderRadius: 16, background: "rgba(0,0,0,.35)" }} />
      <div style={{ position: "absolute", left: 380, top: 148, width: 440, height: 430, borderRadius: 16, background: c.card, border: c.edge ? `4px solid ${c.edge}` : "none", display: "flex", flexDirection: "column", overflow: "hidden" }}>
        <div style={{ height: 300, display: "flex", background: "#e9e6df", position: "relative" }}>
          {pics.main ? <img src={pics.main} alt="" width={432} height={300} style={{ width: "100%", height: 300, objectFit: "cover", opacity: d.soldOut ? 0.55 : 1 }} /> : null}
          {d.soldOut ? <div style={{ position: "absolute", left: 120, top: 130, padding: "8px 18px", background: "#111", color: "#fff", fontSize: 30, fontWeight: 800, transform: "rotate(-8deg)", display: "flex" }}>Sold out</div> : null}
        </div>
        <div style={{ padding: "12px 20px", display: "flex", flexDirection: "column", color: c.cardInk }}>
          <div style={{ fontSize: fitSize(d.name, 400, d.was ? 34 : 40, 26), fontWeight: 800, display: "flex" }}>{cut(d.name, 30)}</div>
          {d.was ? (
            <div style={{ marginTop: 6, display: "flex", alignItems: "center", gap: 12, fontSize: 26 }}>
              <span style={{ textDecoration: "line-through", opacity: 0.7 }}>{d.was}</span>
              <span style={{ background: "#E23B3B", color: "#fff", borderRadius: 999, padding: "2px 12px", fontWeight: 800, fontSize: 24 }}>{`−${d.pct}%`}</span>
            </div>
          ) : null}
        </div>
      </div>
      {/* the price tag, in the look's tag colours */}
      <div style={{ position: "absolute", left: 650, top: 118, padding: "16px 26px", borderRadius: 14, background: c.tag[0], color: c.tag[1], fontSize: fitSize(d.price, 300, 50, 30), fontWeight: 800, transform: "rotate(5deg)", display: "flex", boxShadow: "0 6px 0 rgba(0,0,0,.25)" }}>{d.price}</div>
      <Logo />
    </>
  );
}

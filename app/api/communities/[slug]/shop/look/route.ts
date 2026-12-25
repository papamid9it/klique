import { z } from "zod";
import { readJson, withApi } from "@/server/http/api";
import { setLook, setLookHidden } from "@/server/services/shop.service";

type P = { slug: string };
const key = z.string().max(30).nullable().optional();

/** Change the shop's look, part by part (null takes a part off), bought once with Hype and kept, switching between owned parts is free; the owner only (lib/shop-looks). */
export const PUT = withApi<P, "required">({ auth: "required" }, async ({ req, params, viewer }) => {
  const body = await readJson(req, z.object({ parts: z.object({ front: key, back: key, cards: key, tags: key, btn: key }), expect: z.number().int().min(0).max(10_000_000).optional() }));
  const parts = Object.fromEntries(Object.entries(body.parts).filter(([, v]) => v !== undefined)) as Record<string, string | null>;
  return setLook(viewer, params.slug, { parts, expect: body.expect });
});

/** Take a look off the owner's own Decorate list, or put it back; it stays the shop's either way. */
export const PATCH = withApi<P, "required">({ auth: "required" }, async ({ req, params, viewer }) => {
  const body = await readJson(req, z.object({ key: z.string().max(30), hidden: z.boolean() }));
  return setLookHidden(viewer, params.slug, body.key, body.hidden);
});

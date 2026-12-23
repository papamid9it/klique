import { readJson, withApi } from "@/server/http/api";
import { assertAdmin, logAction } from "@/server/services/admin.service";
import { fxUpdateSchema, getFx, refreshFx, setFx } from "@/server/services/fx.service";

/** Admin → Plans → Dollar prices: the naira-dollar rate (live, or the admin's own) and the fixed dollar prices. */
export const GET = withApi({ auth: "required" }, async ({ viewer }) => {
  assertAdmin(viewer);
  return getFx();
});

export const PUT = withApi({ auth: "required" }, async ({ req, viewer }) => {
  assertAdmin(viewer);
  const next = await setFx(await readJson(req, fxUpdateSchema));
  await logAction(viewer, "plans.fx", "points", null, "Dollar prices", `₦${next.nairaPerUsd}/$ (${next.source}) · Lite $${next.usd.lite} · Pro $${next.usd.pro} · 100 Hype $${next.usd.hype100}`, "/admin/plans");
  return next;
});

/** "Fetch today's rate now" (it's also fetched every day by the daily job). */
export const POST = withApi({ auth: "required" }, async ({ viewer }) => {
  assertAdmin(viewer);
  const r = await refreshFx();
  return { ...r, fx: await getFx() };
});

import { redirect } from "next/navigation";

/**
 * /kliques: the page of all kliques is gone (Dec 2026, like the app). Kliques are found and started inside a
 * community (its Kliques tab), or on an event's page; a klique's own page (/kliques/<id>) still opens.
 */
export default function Page() {
  redirect("/communities");
}

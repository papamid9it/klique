import { memberKliqueBan } from "@/server/http/space-routes";

/** Stop a member using the community's kliques (seconds: how long, null: until it's lifted, 0: lift it). They can still chat and post. */
export const POST = memberKliqueBan;

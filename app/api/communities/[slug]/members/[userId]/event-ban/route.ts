import { memberEventBan } from "@/server/http/space-routes";

/** Stop a member suggesting events here (seconds: how long, null: until it's lifted, 0: lift it). They can still go and chat. */
export const POST = memberEventBan;

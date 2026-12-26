import { readQuery, withApi } from "@/server/http/api";
import { deleteChatForMe, getConversation } from "@/server/services/messaging.service";
import { messageListQuery } from "@/server/validators/schemas";

export const GET = withApi<{ id: string }, "required">({ auth: "required" }, async ({ req, params, viewer }) => {
  const { before, peek } = readQuery(req, messageListQuery);
  return getConversation(viewer, params.id, before, peek);
});

/** Delete the chat for yourself (the other person keeps theirs). */
export const DELETE = withApi<{ id: string }, "required">({ auth: "required" }, async ({ params, viewer }) => deleteChatForMe(viewer, params.id));

import ApiClient from "@/app/ApiCore";
import type { PollInput } from "./PollService";
import type { ReactionKind } from "@/lib/reactions";
import type { ChatGroupDTO, ChatMediaKind, ChatMediaPageDTO, ChatPinDTO, ConversationDetailDTO, ConversationDTO, Envelope, MessageDTO, ReactionDTO } from "@/lib/types";

const api = new ApiClient();

export const MessageService = {
  inbox: () => api.get<Envelope<ConversationDTO[]>>("/api/conversations"),
  /** a DM's or group's shared pictures, videos and files ("media"), or links, newest first */
  media: (id: string, q: { kind?: ChatMediaKind; before?: string | null } = {}) => api.get<Envelope<ChatMediaPageDTO>>(`/api/conversations/${id}/media`, { ...(q.kind ? { kind: q.kind } : {}), ...(q.before ? { before: q.before } : {}) }),
  /** mute a DM or group for yourself (8 hours, a week, always), or unmute it (null) */
  mute: (id: string, span: "8h" | "week" | "always" | null) => api.put<Envelope<{ muted: boolean; mutedUntil: string | null }>>(`/api/conversations/${id}/mute`, { for: span }),
  /** group chats between friends */
  createGroup: (name: string, memberIds: string[]) => api.post<Envelope<ConversationDetailDTO>>("/api/conversations/groups", { name, memberIds }),
  group: (id: string) => api.get<Envelope<ChatGroupDTO>>(`/api/conversations/${id}/group`),
  renameGroup: (id: string, name: string) => api.patch<Envelope<ChatGroupDTO>>(`/api/conversations/${id}/group`, { name }),
  /** the group's name, photo (null removes it), description, and (the owner) whether members may edit and pin */
  editGroup: (id: string, input: { name?: string; image?: string | null; description?: string; membersCanEdit?: boolean }) => api.patch<Envelope<ChatGroupDTO>>(`/api/conversations/${id}/group`, input),
  /** pin (on) or unpin a message at the top of a group chat */
  pin: (id: string, messageId: string, on: boolean) => api.post<Envelope<{ pins: ChatPinDTO[] }>>(`/api/conversations/${id}/pins`, { messageId, on }),
  addToGroup: (id: string, memberIds: string[]) => api.post<Envelope<ChatGroupDTO>>(`/api/conversations/${id}/group/members`, { memberIds }),
  removeFromGroup: (id: string, userId: string) => api.delete<Envelope<{ left: boolean }>>(`/api/conversations/${id}/group/members/${userId}`),
  /** Opens (or creates) the one-to-one conversation with `handle`. Fails clearly if they can't be messaged. */
  start: (handle: string, message?: string) => api.post<Envelope<ConversationDetailDTO>>("/api/conversations", { handle, message }),
  /** wave at someone (a message request with a 👋, one per request); `chat`: you can already chat, open `conversationId` */
  wave: (handle: string) => api.post<Envelope<{ conversationId: string; chat?: boolean; wavedAt?: string }>>("/api/conversations/wave", { handle }),
  /** delete the chat for yourself: the other person keeps theirs (Dec 2026) */
  deleteChat: (id: string) => api.delete<Envelope<{ deleted: boolean }>>(`/api/conversations/${id}`),
  open: (id: string, before?: string) => api.get<Envelope<ConversationDetailDTO>>(`/api/conversations/${id}`, { before }),
  send: (id: string, input: { body: string; sticker?: string; stickerUrl?: string; images?: string[]; replyToId?: string; poll?: PollInput; /** the shop product it's about (Buy) */ shopItemId?: string }) => api.post<Envelope<MessageDTO>>(`/api/conversations/${id}/messages`, input),
  edit: (id: string, messageId: string, body: string) => api.patch<Envelope<MessageDTO>>(`/api/conversations/${id}/messages/${messageId}`, { body }),
  /** Select mode: several of your messages at once (any that can't go are skipped) */
  removeMany: (id: string, ids: string[]) => api.post<Envelope<{ deleted: string[]; skipped: number }>>(`/api/conversations/${id}/messages/bulk-delete`, { ids }),
  remove: (id: string, messageId: string) => api.delete<Envelope<{ deleted: boolean }>>(`/api/conversations/${id}/messages/${messageId}`),
  react: (id: string, messageId: string, kind: ReactionKind) => api.post<Envelope<ReactionDTO[]>>(`/api/conversations/${id}/messages/${messageId}/reactions`, { kind }),
  markRead: (id: string) => api.post<Envelope<{ read: boolean }>>(`/api/conversations/${id}/read`),
  /** message requests sent to you */
  requests: () => api.get<Envelope<ConversationDTO[]>>("/api/conversations/requests"),
  /** accept, delete (silently) or block a message request */
  answerRequest: (id: string, action: "accept" | "delete" | "block") => api.post<Envelope<{ accepted?: boolean; deleted?: boolean }>>(`/api/conversations/${id}/request`, { action }),
};

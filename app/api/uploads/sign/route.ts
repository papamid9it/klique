import { readJson, withApi } from "@/server/http/api";
import { uploadSignSchema } from "@/server/validators/schemas";
import { signUpload } from "@/server/services/uploads.service";

export const POST = withApi({ auth: "required" }, async ({ req, viewer }) => {
  const { kind, files, purpose, seconds } = await readJson(req, uploadSignSchema);
  return signUpload(viewer, kind, files, purpose === "chat" ? { chat: true, seconds } : purpose === "ad" ? { ad: true, seconds } : undefined);
});

import { Schema, type Types } from "mongoose";
import { defineModel } from "./define";

/**
 * A community owner asking Klique to think again (Dec 2026): their shop closed, a product taken down, or their money
 * held. One per decision while it's open; a Klique admin lifts it (undoing the decision) or keeps it, with a reply.
 */
export interface IAppeal {
  _id: Types.ObjectId;
  communityId: Types.ObjectId;
  kind: "shop_closed" | "takedown" | "money_hold" | "standing";
  /** the product, for a take-down */
  itemId: Types.ObjectId | null;
  byId: Types.ObjectId;
  message: string;
  status: "open" | "lifted" | "kept";
  reply: string;
  decidedBy: Types.ObjectId | null;
  decidedAt: Date | null;
  createdAt: Date;
}

const AppealSchema = new Schema<IAppeal>(
  {
    communityId: { type: Schema.Types.ObjectId, ref: "Community", required: true },
    kind: { type: String, enum: ["shop_closed", "takedown", "money_hold", "standing"], required: true },
    itemId: { type: Schema.Types.ObjectId, default: null },
    byId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    message: { type: String, default: "", maxlength: 1000 },
    status: { type: String, enum: ["open", "lifted", "kept"], default: "open" },
    reply: { type: String, default: "", maxlength: 1000 },
    decidedBy: { type: Schema.Types.ObjectId, default: null },
    decidedAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
AppealSchema.index({ status: 1, createdAt: -1 });
AppealSchema.index({ communityId: 1, kind: 1, itemId: 1, status: 1 });

export const Appeal = defineModel<IAppeal>("Appeal", AppealSchema);

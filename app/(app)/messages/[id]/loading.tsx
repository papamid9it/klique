"use client";

import { useEffect, useState } from "react";
import { ConversationSkeleton } from "@/components/ui/Skeleton";

/** While a conversation is prepared: the chat and the profile beside it (unless they hid it), as the page shows them. */
export default function Loading() {
  const [panel, setPanel] = useState(true);
  useEffect(() => {
    try {
      if (localStorage.getItem("klique.dmPanel") === "off") setPanel(false);
    } catch {
      /* shown */
    }
  }, []);
  return <ConversationSkeleton panel={panel} />;
}

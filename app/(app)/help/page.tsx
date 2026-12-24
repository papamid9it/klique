import { Suspense } from "react";
import { HelpHome } from "@/components/domain/help/HelpPages";

export const metadata = { title: "Help" };

/** Help guides: how every setting works, in short steps (lib/help). */
export default function HelpPage() {
  return (
    <Suspense fallback={null}>
      <HelpHome />
    </Suspense>
  );
}

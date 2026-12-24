import { Suspense } from "react";
import { HelpGuidePage } from "@/components/domain/help/HelpPages";

export const metadata = { title: "Help" };

/** One help guide (lib/help). */
export default function HelpGuideRoute() {
  return (
    <Suspense fallback={null}>
      <HelpGuidePage />
    </Suspense>
  );
}

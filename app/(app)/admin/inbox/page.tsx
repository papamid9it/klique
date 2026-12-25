"use client";

import { AdminHeader } from "@/components/domain/admin/AdminParts";
import { AdminGate, useAdmin } from "@/components/domain/admin/AdminShell";
import { EventInbox } from "@/components/domain/admin/EventInbox";
import { EVENT_FINDER_ON } from "@/lib/constants";

function AdminInboxPageContent() {
  const { summary, refresh } = useAdmin();
  // switched off (lib/constants EVENT_FINDER_ON): nothing to show
  if (!EVENT_FINDER_ON) return <AdminHeader title="Event finder">The event finder is switched off.</AdminHeader>;
  return (
    <>
      <AdminHeader title="Event finder">Find events by place, category and date from official APIs and the pages you add, review them, then post the good ones. Nothing here is public until you post it.</AdminHeader>
      <EventInbox pending={summary?.pendingDrafts ?? null} onChanged={refresh} />
    </>
  );
}

export default function AdminInboxPage() {
  return (
    <AdminGate>
      <AdminInboxPageContent />
    </AdminGate>
  );
}

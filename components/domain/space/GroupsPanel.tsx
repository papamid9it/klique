"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { SubcommunityService } from "@/app/services/SubcommunityService";
import { Icon } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/States";
import { useApi } from "@/lib/hooks/useApi";
import { LIMITS } from "@/lib/constants";
import { GroupFormModal } from "./GroupFormModal";
import { AddButton, ListTop, Row, RowMenu, Rows } from "./SettingsList";
import { compactCount } from "@/lib/format";

/**
 * Community settings → Groups (Dec 2026, as in the app): the groups you run, each with its picture and members, and
 * "+ New group". A group opens its own settings (name, picture, members, invite links).
 */
export function GroupsPanel({ slug, name, canCreate }: { slug: string; name: string; canCreate: boolean }) {
  const router = useRouter();
  const { data, loading, error, reload } = useApi(() => SubcommunityService.list(slug), [slug], { key: `groups:${slug}` });
  const [making, setMaking] = useState(false);
  if (loading && !data) return <Skeleton className="h-48 w-full rounded-card" />;
  if (error || !data) return <ErrorState message={error} onRetry={reload} />;
  const mine = data.filter((g) => g.viewer.canManage || g.viewer.role === "owner");
  const full = data.length >= LIMITS.groupsPerCommunity;
  return (
    <>
      <ListTop line={full ? `${data.length} of ${LIMITS.groupsPerCommunity} groups` : `${mine.length} ${mine.length === 1 ? "group" : "groups"}`}>
        {canCreate && <AddButton label="New group" onClick={() => setMaking(true)} disabled={full} />}
      </ListTop>
      {mine.length ? (
        <Rows>
          {mine.map((g) => (
            <Row
              key={g.id}
              image={g.imageUrl}
              imageName={g.name}
              title={g.name}
              tag={g.visibility === "private" ? <Icon name="lock" size={12} className="shrink-0 text-ink-muted" /> : undefined}
              sub={`${compactCount((g.memberCount ?? 0))} ${g.memberCount === 1 ? "member" : "members"}`}
              onClick={() => router.push(`/communities/${slug}?g=${g.slug}&settings=overview`)}
              right={
                <RowMenu
                  label={`${g.name} options`}
                  items={[
                    { label: "Open group", icon: "chevron-right", onSelect: () => router.push(`/communities/${slug}?g=${g.slug}`) },
                    { label: "Edit", icon: "edit", onSelect: () => router.push(`/communities/${slug}?g=${g.slug}&settings=overview`) },
                    { type: "sep" },
                    { label: "Delete", icon: "trash", danger: true, onSelect: () => router.push(`/communities/${slug}?g=${g.slug}&settings=delete`) },
                  ]}
                />
              }
            />
          ))}
        </Rows>
      ) : (
        <p className="rounded-card border border-dashed border-line px-4 py-6 text-center text-[14px] text-ink-muted">{canCreate ? "No groups yet. Groups are smaller spaces inside the community." : "Groups you run show here."}</p>
      )}
      {making && (
        <GroupFormModal
          slug={slug}
          communityName={name}
          onClose={() => setMaking(false)}
          onCreated={(g) => {
            setMaking(false);
            void reload();
            router.push(`/communities/${slug}?g=${g}&settings=overview`);
          }}
        />
      )}
    </>
  );
}

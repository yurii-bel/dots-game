"use client";

import { RequireNickname } from "@/components/auth/RequireNickname";
import { LiveGamesList } from "@/components/game/LiveGamesList";

export default function LivePage() {
  return (
    <RequireNickname>
      <LiveGamesList />
    </RequireNickname>
  );
}

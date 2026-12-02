"use client";

import { useParams } from "next/navigation";
import { RequireNickname } from "@/components/auth/RequireNickname";
import { SpectateView } from "@/components/game/SpectateView";

function LiveWatchInner() {
  const params = useParams<{ gameId: string }>();
  const gameId = params.gameId;

  if (!gameId) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md items-center justify-center px-6">
        <p className="text-sm text-muted-foreground">Missing game id.</p>
      </main>
    );
  }

  return <SpectateView gameId={gameId} />;
}

export default function LiveWatchPage() {
  return (
    <RequireNickname>
      <LiveWatchInner />
    </RequireNickname>
  );
}

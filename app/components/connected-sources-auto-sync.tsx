"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

const storageKey = "fitos:last-auto-sync";
const autoSyncCooldownMs = 15 * 60 * 1000;

export function ConnectedSourcesAutoSync() {
  const router = useRouter();

  useEffect(() => {
    const lastAttempt = Number(window.sessionStorage.getItem(storageKey) ?? 0);
    if (Date.now() - lastAttempt < autoSyncCooldownMs) return;

    window.sessionStorage.setItem(storageKey, String(Date.now()));

    void fetch("/api/sync/all", { method: "POST" })
      .then((response) => {
        if (response.ok) router.refresh();
      })
      .catch(() => {
        // Background sync is best-effort; the visible sync button remains available.
      });
  }, [router]);

  return null;
}

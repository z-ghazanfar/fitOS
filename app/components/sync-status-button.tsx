"use client";

import { useState } from "react";

type SyncState = "idle" | "syncing" | "synced" | "error";

export function SyncStatusButton() {
  const [state, setState] = useState<SyncState>("idle");

  async function syncNow() {
    setState("syncing");
    try {
      const response = await fetch("/api/sync/all?force=1", { method: "POST" });
      if (!response.ok) throw new Error("Sync failed");
      setState("synced");
    } catch {
      setState("error");
    }
  }

  const label =
    state === "syncing"
      ? "Syncing..."
      : state === "synced"
        ? "Synced"
        : state === "error"
          ? "Sync issue"
          : "Sync Status";

  return (
    <button className={`sync-status ${state}`} type="button" onClick={syncNow} disabled={state === "syncing"}>
      <span className="material-symbols-outlined" aria-hidden="true">
        sync
      </span>
      <span>{label}</span>
    </button>
  );
}

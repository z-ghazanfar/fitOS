"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

type SyncState = "idle" | "syncing" | "synced" | "error";

type SyncResponse = {
  result?: Record<string, unknown>;
  error?: string;
};

export function SyncStatusButton({ compact = false }: { compact?: boolean }) {
  const router = useRouter();
  const [state, setState] = useState<SyncState>("idle");
  const [message, setMessage] = useState<string>("");

  async function syncNow() {
    setState("syncing");
    setMessage("");
    try {
      const response = await fetch("/api/sync/all?force=1", { method: "POST" });
      const body = (await response.json().catch(() => null)) as SyncResponse | null;
      const providerErrors = Object.entries(body?.result ?? {})
        .filter(([key, value]) => key.endsWith("Error") && typeof value === "string")
        .map(([, value]) => String(value));
      if (!response.ok || providerErrors.length) {
        throw new Error(providerErrors[0] ?? body?.error ?? "Sync failed");
      }
      setState("synced");
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Sync failed");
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
    <div className={`sync-status-wrap${compact ? " compact" : ""}`}>
      <button
        className={`sync-status ${state}`}
        type="button"
        onClick={syncNow}
        disabled={state === "syncing"}
        title={message || label}
        aria-label={message ? `${label}: ${message}` : label}
      >
        <span className="material-symbols-outlined" aria-hidden="true">
          sync
        </span>
        {compact ? null : <span>{label}</span>}
      </button>
      {message ? (
        <p className="sync-status-message" role={state === "error" ? "alert" : "status"}>
          {message}
        </p>
      ) : null}
    </div>
  );
}

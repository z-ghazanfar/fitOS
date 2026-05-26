"use client";

import { useEffect, useState } from "react";

export function AutoSyncOnOpen() {
  const [state, setState] = useState<"idle" | "syncing" | "done" | "error">("idle");

  useEffect(() => {
    const controller = new AbortController();
    setState("syncing");
    fetch("/api/sync/all", {
      method: "POST",
      signal: controller.signal,
    })
      .then((response) => {
        if (!response.ok) throw new Error("Sync failed");
        setState("done");
      })
      .catch((error) => {
        if (error.name !== "AbortError") setState("error");
      });

    return () => controller.abort();
  }, []);

  if (state === "idle") return null;

  return (
    <div className={`sync-badge ${state === "error" ? "error" : ""}`}>
      {state === "syncing" ? "Syncing latest data" : state === "done" ? "Data checked" : "Sync needs attention"}
    </div>
  );
}

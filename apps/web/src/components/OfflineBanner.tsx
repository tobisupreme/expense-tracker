import { onlineManager, useQueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { useAuth } from "../auth";
import { discard, entryName, sync, useOutbox, useSyncStatus, type OutboxEntry } from "../outbox";
import { Icon } from "./Icon";
import { Alert } from "./ui";

const subscribe = (onChange: () => void) => onlineManager.subscribe(onChange);

function offlineNote(waiting: number) {
  if (waiting === 0)
    return "You can still add, edit, pay and skip expenses, change payments, and manage categories and payment methods; they sync when you reconnect. Other changes need a connection.";
  const count = waiting === 1 ? "1 change is" : `${waiting} changes are`;
  return `${count} saved on this device and will sync when you reconnect.`;
}

const verbs = { create: "save", update: "save changes to", rename: "rename", delete: "delete" };

function failed(entry: OutboxEntry) {
  const name = entryName(entry);
  if (entry.kind === "payments") {
    if (entry.op === "update") return `save changes to a payment for ${name}`;
    return entry.undo ? `undo the payment for ${name}` : `delete a payment for ${name}`;
  }
  if (entry.op === "pay") return `mark ${name} paid`;
  if (entry.op === "skip") return `skip ${name}`;
  return `${verbs[entry.op]} ${name}`;
}

/** React Query's own online flag, so the banner agrees with when queries pause and resume. */
export function OfflineBanner() {
  const online = useSyncExternalStore(subscribe, () =>
    onlineManager.isOnline(),
  );
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const queued = useOutbox(user?.id);
  const waiting = queued.filter((entry) => !entry.error).length;
  const { stalled, running } = useSyncStatus();
  return (
    <>
      {!online && (
        <output className="flex items-start gap-3 rounded-2xl bg-canvas px-4 py-3.5 text-[15px] text-text sm:px-5">
          <Icon name="wifi-off" size={20} className="mt-0.5 text-muted" />
          <span className="min-w-0 flex-1">
            <span className="font-semibold text-ink">You're offline.</span>{" "}
            {offlineNote(waiting)}
          </span>
        </output>
      )}
      {/* Online, but the last send couldn't reach the API: it retries by itself every 30s; this skips the wait. */}
      {online && stalled && waiting > 0 && (
        <output className="flex items-center gap-3 rounded-2xl bg-canvas px-4 py-3.5 text-[15px] text-text sm:px-5">
          <Icon name="repeat" size={20} className="shrink-0 text-muted" />
          <span className="min-w-0 flex-1">
            {waiting === 1 ? "1 change is" : `${waiting} changes are`} waiting to sync.
          </span>
          <button
            type="button"
            className="shrink-0 font-semibold text-blue-text hover:underline disabled:text-muted disabled:no-underline"
            disabled={running}
            onClick={() => void sync(queryClient, user!.id)}
          >
            {running ? "Syncing…" : "Sync now"}
          </button>
        </output>
      )}
      {/* The API turned these down (e.g. a category deleted on another device). Kept until discarded. */}
      {queued
        .filter((entry) => entry.error)
        .map((entry) => (
          <Alert key={entry.id}>
            <span className="font-semibold">
              Couldn't {failed(entry)}.
            </span>{" "}
            {entry.error}{" "}
            <button
              className="font-semibold text-blue-text hover:underline"
              onClick={() =>
                window.confirm(
                  `Discard this change to ${entryName(entry)}? It was never saved.`,
                ) && discard(entry.id)
              }
            >
              Discard
            </button>
          </Alert>
        ))}
    </>
  );
}

import { onlineManager } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { useAuth } from "../auth";
import { discard, useOutbox, type OutboxOp } from "../outbox";
import { Icon } from "./Icon";
import { Alert } from "./ui";

const subscribe = (onChange: () => void) => onlineManager.subscribe(onChange);

function offlineNote(waiting: number) {
  if (waiting === 0)
    return "You can still add expenses and manage categories and payment methods; they sync when you reconnect. Other changes need a connection.";
  const count = waiting === 1 ? "1 change is" : `${waiting} changes are`;
  return `${count} saved on this device and will sync when you reconnect.`;
}

const failed: Record<OutboxOp, string> = { create: "save", rename: "rename", delete: "delete" };

/** React Query's own online flag, so the banner agrees with when queries pause and resume. */
export function OfflineBanner() {
  const online = useSyncExternalStore(subscribe, () =>
    onlineManager.isOnline(),
  );
  const queued = useOutbox(useAuth().user?.id);
  const waiting = queued.filter((entry) => !entry.error).length;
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
      {/* The API turned these down (e.g. a category deleted on another device). Kept until discarded. */}
      {queued
        .filter((entry) => entry.error)
        .map((entry) => (
          <Alert key={entry.id}>
            <span className="font-semibold">
              Couldn't {failed[entry.op]} {entry.body.name}.
            </span>{" "}
            {entry.error}{" "}
            <button
              className="font-semibold text-blue-text hover:underline"
              onClick={() =>
                window.confirm(
                  `Discard this change to ${entry.body.name}? It was never saved.`,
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

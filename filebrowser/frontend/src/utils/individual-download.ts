export type DownloadState = "pending" | "loading" | "sent" | "failed";

// Keep one original in memory at a time. A browser download request is not
// confirmation that the user saved the file (multi-download policy may block it).
export async function runDownloadQueue<T>(
  items: T[],
  download: (item: T, signal: AbortSignal) => Promise<void>,
  signal: AbortSignal,
  update: (item: T, state: DownloadState) => void
) {
  for (const item of items) {
    if (signal.aborted) break;
    update(item, "loading");
    try {
      await download(item, signal);
      update(item, "sent");
    } catch {
      update(item, signal.aborted ? "pending" : "failed");
    }
  }
}

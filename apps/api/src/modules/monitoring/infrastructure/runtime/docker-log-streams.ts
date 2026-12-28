import { and, desc, eq } from "drizzle-orm";

import { docker } from "@/shared/infrastructure/docker/docker-daemon";
import { emitContainerLog } from "@/shared/infrastructure/realtime/socket";
import { db } from "@/db/index";
import { containerLogs } from "@/db/schema/index";
import { redactSecrets } from "@/shared/infrastructure/security/redact";
import { LogBuffer } from "./log-buffer";
import { LogSplitter, type LogPiece } from "./log-splitter";

import type { LogStreams } from "@/modules/monitoring/domain/log-streams";
import type { ServiceType } from "@/modules/monitoring/domain/running-service";

// Single-owner container log stream manager.
//
// The log collector (CollectLogsHandler) keeps one follow-stream
// open per running container, regardless of whether anyone is watching the UI —
// that's what makes logs persistent. Each demuxed line is (1) emitted live to the
// Socket.IO room (unchanged behaviour) and (2) buffered for batched persistence
// into the container_logs table (secrets redacted, timestamp prefix parsed out).
//
// To avoid duplicate streams (collector + UI subscription), this module is the
// sole owner: ensureLogStream() is idempotent, and persistence metadata can be
// attached/upgraded after the stream already exists.

export const dockerLogStreams: LogStreams = {
  follow: (containerId, { id, type }) =>
    ensureLogStream(containerId, { serviceId: id, serviceType: type }),
  followed: () => [...activeStreams.keys()],
  stop: (containerId) => stopLogStream(containerId),
};

interface StreamMeta {
  serviceId: string;
  /**
   * For a Compose stack the id is the stack's, not a container's: every
   * container in the stack persists its lines under the same serviceId, which
   * is what makes the stack's Logs tab a single stream.
   */
  serviceType: ServiceType;
}

// Track active log streams so we can clean them up.
const activeStreams = new Map<string, NodeJS.ReadableStream>();
// Persistence metadata per container (absent = live-only, no persistence).
const streamMeta = new Map<string, StreamMeta>();

// Streams being opened, so that two requests at once share one.
const opening = new Map<string, Promise<void>>();
// When the last line kept of each container was printed.
const lastKept = new Map<string, Date>();

// Lines recovered at most of what was printed while nobody was following.
const MISSED_MAX = 1000;
// Lines shown at first of a container that is only watched.
const WATCHED_TAIL = 50;
const LINE_MAX = 8000; // cap a single persisted line at 8 KB
const LOG_BUFFER_MAX = Number(process.env.LOG_BUFFER_MAX) || 5000;

const buffer = new LogBuffer(LOG_BUFFER_MAX);

// Ensure a follow-stream exists for a container. If `meta` is provided, lines are
// persisted; calling again with meta upgrades a previously live-only stream.
const ensureLogStream = async (containerId: string, meta?: StreamMeta): Promise<void> => {
  if (meta) streamMeta.set(containerId, meta);

  // Don't create duplicate streams.
  if (activeStreams.has(containerId)) return;
  const underWay = opening.get(containerId);
  if (underWay) return underWay;
  const opened = openStream(containerId, meta).finally(() => opening.delete(containerId));
  opening.set(containerId, opened);
  return opened;
};

/** When the last line that was kept of a container was printed, if any was. */
const lastKeptOf = async (containerId: string, serviceId: string): Promise<Date | undefined> => {
  const inMemory = lastKept.get(containerId);
  if (inMemory) return inMemory; // It may not be stored yet.
  const line = await db.query.containerLogs.findFirst({
    where: and(eq(containerLogs.serviceId, serviceId), eq(containerLogs.containerId, containerId)),
    orderBy: [desc(containerLogs.timestamp)],
    columns: { timestamp: true },
  });
  return line?.timestamp;
};

const openStream = async (containerId: string, meta?: StreamMeta): Promise<void> => {
  try {
    // Goes on where it was left, or a restart would keep the same lines again.
    const since = meta && (await lastKeptOf(containerId, meta.serviceId));
    const container = docker.getContainer(containerId);
    const stream = await container.logs({
      follow: true,
      stdout: true,
      stderr: true,
      timestamps: true,
      // One that is new has already printed how it started.
      tail: meta ? MISSED_MAX : WATCHED_TAIL,
      ...(since && { since: since.getTime() / 1000 }),
    });

    activeStreams.set(containerId, stream);

    const keep = (piece: LogPiece): void => {
      if (!piece.text.trim()) return;
      const { ts, text } = parseDockerLine(piece.text);
      // Docker counts from `since`, that line included.
      if (since && ts <= since) return;
      // Live tail: emit the raw line (with timestamp prefix) — unchanged.
      emitContainerLog(containerId, piece.text);

      // Persist (only if this container has persistence metadata).
      const m = streamMeta.get(containerId);
      if (!m) return;
      lastKept.set(containerId, ts);
      buffer.add({
        serviceId: m.serviceId,
        serviceType: m.serviceType,
        containerId,
        stream: piece.stream,
        level: parseLogLevel(text),
        // PostgreSQL refuses a NUL, and every line stored along with it.
        message: redactSecrets(text.replaceAll("\0", "")).slice(0, LINE_MAX),
        timestamp: ts,
      });
    };

    const splitter = new LogSplitter();
    stream.on("data", (chunk: Buffer) => splitter.push(chunk).forEach(keep));

    stream.on("end", () => {
      splitter.end().forEach(keep);
      activeStreams.delete(containerId);
    });

    stream.on("error", () => {
      activeStreams.delete(containerId);
    });
  } catch (err) {
    console.error(`[logs] Failed to start stream for ${containerId}:`, err);
  }
};

// Stop streaming logs for a container and forget its persistence metadata.
const stopLogStream = (containerId: string): void => {
  const stream = activeStreams.get(containerId);
  if (stream) {
    (stream as any).destroy?.();
    activeStreams.delete(containerId);
  }
  streamMeta.delete(containerId);
  lastKept.delete(containerId);
};

// Whether a container's stream is owned by the collector (i.e. has persistence
// metadata). Used so a UI unsubscribe doesn't tear down a collected stream.
const isCollected = (containerId: string): boolean => streamMeta.has(containerId);

// Flush buffered lines to the DB in chunks. Safe to call concurrently-ish:
// taking them empties the buffer, so new lines accumulate while we insert.
const flushLogBuffer = async (): Promise<void> => {
  const { lines: pending, dropped } = buffer.take();
  if (dropped > 0) {
    console.warn(
      `[logs] Dropped ${dropped} log line(s) due to buffer overflow (LOG_BUFFER_MAX=${LOG_BUFFER_MAX})`,
    );
  }

  const CHUNK = 1000;
  try {
    for (let i = 0; i < pending.length; i += CHUNK) {
      await db.insert(containerLogs).values(pending.slice(i, i + CHUNK));
    }
  } catch (err: any) {
    console.error("[logs] Failed to flush log buffer:", err.message);
    // Drop on failure rather than re-queue — avoids unbounded growth if the
    // DB is unhealthy; the live tail is unaffected.
  }
};

// Split Docker's RFC3339 timestamp prefix from the log text. With timestamps:true
// each line looks like "2024-01-15T10:30:00.123456789Z the message".
const parseDockerLine = (line: string): { ts: Date; text: string } => {
  const trimmed = line.replace(/\r?\n$/, "");
  const sp = trimmed.indexOf(" ");
  if (sp > 0) {
    const maybeTs = trimmed.slice(0, sp);
    const parsed = new Date(maybeTs);
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(maybeTs) && !isNaN(parsed.getTime())) {
      return { ts: parsed, text: trimmed.slice(sp + 1) };
    }
  }
  return { ts: new Date(), text: trimmed };
};

// Best-effort severity detection from common log formats. Scans the start of the
// line for an ERROR/WARN/INFO/DEBUG/FATAL token.
const parseLogLevel = (text: string): string | null => {
  const head = text.slice(0, 80);
  if (/\b(fatal|panic)\b/i.test(head)) return "fatal";
  if (/\b(error|err)\b/i.test(head)) return "error";
  if (/\b(warn|warning)\b/i.test(head)) return "warn";
  if (/\b(debug|trace)\b/i.test(head)) return "debug";
  if (/\b(info|notice)\b/i.test(head)) return "info";
  return null;
};

export { ensureLogStream, stopLogStream, isCollected, flushLogBuffer };

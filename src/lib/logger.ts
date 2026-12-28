// Centralised logging.
//
//     import { getLogger } from "../lib/logger.ts";
//     const log = getLogger("youtube");
//     log.info("yt-dlp ok", { id, title });
//
// Writes to the console at $LOG_LEVEL (default INFO) and, unless
// $LOG_FILE=0, to <data dir>/librenotebook.log. The file rotates at 5 MB
// and keeps three old copies.

import { appendFileSync, mkdirSync, renameSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { styleText } from "node:util";
import { baseDataDir } from "./base-dir.ts";

const RANK = { DEBUG: 10, INFO: 20, WARN: 30, ERROR: 40, CRITICAL: 50 };
type Level = keyof typeof RANK;

const MAX_BYTES = 5_000_000;
const MAX_BACKUPS = 3;

export function logLevel(): Level {
  const raw = (process.env.LOG_LEVEL ?? "INFO").toUpperCase();
  return raw in RANK ? (raw as Level) : "INFO";
}

const COLOURS = {
  DEBUG: "dim",
  INFO: "blue",
  WARN: "yellow",
  ERROR: "red",
  CRITICAL: "bgRed",
} as const;

function stringify(ctx: unknown): string {
  try {
    return JSON.stringify(ctx) ?? String(ctx);
  } catch {
    return String(ctx);
  }
}

// ---------------------------------------------------------------- file

let filePath: string | null = null;
let fileBytes = 0;

function rotate(path: string): void {
  for (let i = MAX_BACKUPS - 1; i >= 1; i--) {
    try {
      renameSync(`${path}.${i}`, `${path}.${i + 1}`);
    } catch {
      // That backup doesn't exist yet.
    }
  }
  renameSync(path, `${path}.1`);
  fileBytes = 0;
}

/** File logging is best-effort: it must never take the server down. */
function writeFileLine(line: string): void {
  if ((process.env.LOG_FILE ?? "1") === "0") return;
  try {
    const path = join(baseDataDir(), "librenotebook.log");
    if (path !== filePath) {
      mkdirSync(dirname(path), { recursive: true });
      filePath = path;
      fileBytes = statSync(path, { throwIfNoEntry: false })?.size ?? 0;
    }
    const bytes = Buffer.byteLength(line) + 1;
    if (fileBytes > 0 && fileBytes + bytes > MAX_BYTES) rotate(path);
    appendFileSync(path, `${line}\n`);
    fileBytes += bytes;
  } catch {
    // Read-only or full disk.
  }
}

// ---------------------------------------------------------------- API

function emit(level: Level, scope: string, msg: string, ctx?: unknown): void {
  if (RANK[level] < RANK[logLevel()]) return;
  const iso = new Date().toISOString();
  const detail = ctx === undefined ? "" : ` ${stringify(ctx)}`;
  const line = [
    styleText("dim", iso.slice(11, 19)),
    styleText(COLOURS[level], level.padEnd(5)),
    styleText("gray", `[${scope.padEnd(12)}]`),
    msg + (detail && styleText("dim", detail)),
  ].join(" ");
  if (RANK[level] >= RANK.WARN) console.error(line);
  else console.log(line);
  writeFileLine(`${iso} ${level.padEnd(5)} [${scope}] ${msg}${detail}`);
}

export interface ScopedLogger {
  debug(msg: string, ctx?: unknown): void;
  info(msg: string, ctx?: unknown): void;
  warn(msg: string, ctx?: unknown): void;
  error(msg: string, ctx?: unknown): void;
}

/** Get a logger whose lines carry `scope`, e.g. "youtube". */
export function getLogger(scope: string): ScopedLogger {
  return {
    debug: (m, c) => emit("DEBUG", scope, m, c),
    info: (m, c) => emit("INFO", scope, m, c),
    warn: (m, c) => emit("WARN", scope, m, c),
    error: (m, c) => emit("ERROR", scope, m, c),
  };
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

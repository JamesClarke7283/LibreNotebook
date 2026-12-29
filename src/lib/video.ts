// A narrated presentation as an MP4: pictures of the slides, which the
// browser draws, and the recording, put together by ffmpeg.

import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getLogger } from "./logger.ts";
import type { AudioType } from "./speech.ts";
import { findTool } from "./tools.ts";

const log = getLogger("video");

export const FRAME = { width: 1920, height: 1080 };
const TIMEOUT_MS = 15 * 60 * 1000;

export class NoFfmpeg extends Error {
  constructor() {
    super(
      "Making an MP4 needs ffmpeg on the computer LibreNotebook runs on. Install it with your package manager, or from ffmpeg.org, then try again.",
    );
  }
}

/** Is this a picture of a slide? What's sent here is handed to ffmpeg, which
 *  opens anything, playlists with addresses in them included. */
export function isFrame(data: Uint8Array): boolean {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (data.length < 33 || signature.some((b, i) => data[i] !== b)) return false;
  const view = new DataView(data.buffer, data.byteOffset);
  return (
    view.getUint32(16) === FRAME.width && view.getUint32(20) === FRAME.height
  );
}

/** One at a time: this keeps every core busy. */
let queue: Promise<unknown> = Promise.resolve();

export function makeVideo(
  /** Each slide, and how many seconds it's shown. */
  slides: Array<{ picture: Uint8Array; seconds: number }>,
  sound: { data: Uint8Array; type: AudioType },
  signal: AbortSignal,
): Promise<Uint8Array<ArrayBuffer>> {
  const job = queue.then(async () => {
    signal.throwIfAborted();
    const ffmpeg = await findTool("ffmpeg", process.env.FFMPEG_PATH);
    if (!ffmpeg) throw new NoFfmpeg();
    const dir = await mkdtemp(join(tmpdir(), "librenotebook-video-"));
    try {
      return await encode(ffmpeg, dir, slides, sound, signal);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  queue = job.catch(() => {});
  return job;
}

async function encode(
  ffmpeg: string,
  dir: string,
  slides: Array<{ picture: Uint8Array; seconds: number }>,
  sound: { data: Uint8Array; type: AudioType },
  signal: AbortSignal,
): Promise<Uint8Array<ArrayBuffer>> {
  const list = ["ffconcat version 1.0"];
  for (const [n, { picture, seconds }] of slides.entries()) {
    await writeFile(join(dir, `${n}.png`), picture);
    list.push(`file ${n}.png`, `duration ${seconds.toFixed(3)}`);
  }
  // Without this the last one's duration is ignored.
  list.push(`file ${slides.length - 1}.png`);
  await writeFile(join(dir, "slides.txt"), list.join("\n"));
  await writeFile(join(dir, `sound.${sound.type}`), sound.data);

  const total = slides.reduce((n, s) => n + s.seconds, 0);
  const run = async (codec: string[]) => {
    const child = Bun.spawn(
      [
        ffmpeg,
        ...["-hide_banner", "-loglevel", "error", "-nostdin", "-y"],
        // Few threads: each one holds on to frames of its own.
        ...["-filter_threads", "1", "-threads", "1"],
        ...["-protocol_whitelist", "file"],
        ...["-f", "concat", "-i", "slides.txt"],
        ...["-f", sound.type, "-i", `sound.${sound.type}`],
        ...["-map", "0:v", "-map", "1:a"],
        // In this order a slide is converted once and then repeated. The
        // other way round takes gigabytes.
        ...["-vf", "format=yuv420p,fps=10", "-threads", "2", ...codec],
        ...["-c:a", "aac", "-b:a", "128k", "-ar", "48000"],
        ...["-t", total.toFixed(3), "-movflags", "+faststart", "video.mp4"],
      ],
      {
        cwd: dir,
        stdin: "ignore",
        stdout: "ignore",
        stderr: "pipe",
        signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
      },
    );
    const said = await new Response(child.stderr).text();
    const ok = (await child.exited) === 0;
    return { ok, said, killed: child.signalCode === "SIGKILL" };
  };
  const x264 = "-c:v libx264 -preset veryfast -tune stillimage -crf 20";
  let result = await run([...x264.split(" "), "-rc-lookahead", "5"]);
  // Fedora's ffmpeg comes with another encoder for the same format.
  if (!result.ok && /Unknown encoder/i.test(result.said)) {
    result = await run(["-c:v", "h264", "-b:v", "2M"]);
  }
  signal.throwIfAborted();
  if (!result.ok) {
    log.warn("ffmpeg failed", { ...result, said: result.said.slice(-600) });
    if (result.killed) {
      throw new Error(
        "The computer stopped ffmpeg, most likely because it ran out of memory. Close something and try again.",
      );
    }
    throw new Error(
      `ffmpeg couldn't make the video. ${result.said.trim().split("\n").at(-1)?.slice(0, 200) ?? ""}`,
    );
  }
  return await Bun.file(join(dir, "video.mp4")).bytes();
}

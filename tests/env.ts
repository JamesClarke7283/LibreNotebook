import { afterEach, beforeEach } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const OURS =
  /^(LLM|EMBEDDING|SPEECH|SMTP|BETTER_AUTH)_|^(HOST|PORT|SERVER_MODE|MULTI_USER|SIGNUP_POLICY|PUBLIC_URL|LIBRENOTEBOOK_\w+)$/;

/** Every test in the file starts without any of our variables, and with an
 *  empty data directory. Everything is put back afterwards. */
export function cleanEnvironment(): { dir: () => string } {
  let before: NodeJS.ProcessEnv;
  let dir = "";
  beforeEach(async () => {
    before = { ...process.env };
    for (const name of Object.keys(process.env)) {
      if (OURS.test(name)) delete process.env[name];
    }
    dir = await mkdtemp(join(tmpdir(), "ln-unit-"));
    process.env.LIBRENOTEBOOK_DATA_DIR = dir;
  });
  afterEach(async () => {
    for (const name of Object.keys(process.env)) {
      if (!(name in before)) delete process.env[name];
    }
    Object.assign(process.env, before);
    await rm(dir, { recursive: true, force: true });
  });
  return { dir: () => dir };
}

// Drives the built app in a real Chromium, the way a person would: by the
// words on the page.

import { existsSync } from "node:fs";
import puppeteer, { type Browser, type Page } from "puppeteer-core";

function browserPath(): string {
  const path = [
    process.env.CHROME_PATH,
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  ].find((p) => p && existsSync(p));
  if (!path) throw new Error("No Chrome or Chromium found; set CHROME_PATH.");
  return path;
}

export const launch = (): Promise<Browser> =>
  puppeteer.launch({
    executablePath: browserPath(),
    args: ["--no-sandbox"],
  });

export interface Visitor {
  page: Page;
  /** Uncaught errors and Solid's complaints. Should stay empty. */
  problems: string[];
  /** Path the browser is at. */
  path(): string;
  goto(path: string): Promise<void>;
  /** Wait until this text is on the page. */
  see(text: string): Promise<void>;
  sees(text: string): Promise<boolean>;
  press(button: string): Promise<void>;
  follow(link: string): Promise<void>;
  /** Replace what's in the field with this label. */
  fill(label: string, value: string): Promise<void>;
  tick(label: string): Promise<void>;
  at(path: string): Promise<void>;
  close(): Promise<void>;
}

const quote = (s: string) =>
  s.includes('"') ? `concat("${s.split('"').join(`", '"', "`)}")` : `"${s}"`;

/** A separate person: own cookies, own storage. */
export async function visit(browser: Browser, base: string): Promise<Visitor> {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width: 1280, height: 860 });
  page.setDefaultTimeout(10_000);
  const problems: string[] = [];
  page.on("pageerror", (err) => {
    problems.push(err instanceof Error ? err.message : String(err));
  });
  page.on("console", (m) => {
    // Failed requests are logged by the browser; the tests check those.
    if (m.type() === "error" && !m.text().startsWith("Failed to load")) {
      problems.push(m.text());
    }
  });
  const click = async (xpath: string) => {
    const el = await page.waitForSelector(`xpath/${xpath}`, { visible: true });
    await el!.click();
  };
  const sees = (text: string) =>
    page.evaluate((t) => document.body.innerText.includes(t), text);
  const visitor: Visitor = {
    page,
    problems,
    sees,
    path: () => new URL(page.url()).pathname,
    async goto(path) {
      await page.goto(base + path, { waitUntil: "networkidle0" });
    },
    async see(text) {
      await page
        .waitForFunction((t) => document.body.innerText.includes(t), {}, text)
        .catch(async () => {
          const all = await page.evaluate(() => document.body.innerText);
          throw new Error(`"${text}" isn't on ${page.url()}:\n${all}`);
        });
    },
    press: (name) =>
      click(
        `//*[self::button or @role="button"][not(@disabled)][normalize-space(.)=${quote(name)} or @aria-label=${quote(name)}]`,
      ),
    follow: (name) => click(`//a[normalize-space(.)=${quote(name)}]`),
    async fill(label, value) {
      const el = await page.waitForSelector(
        `xpath///*[@id=//label[normalize-space(.)=${quote(label)}]/@for]`,
        { visible: true },
      );
      await el!.focus();
      await el!.evaluate((e) => (e as HTMLInputElement).select());
      if (value) await el!.type(value);
      else await page.keyboard.press("Delete");
    },
    tick: (label) => click(`//label[contains(., ${quote(label)})]`),
    async at(path) {
      await page
        .waitForFunction((p) => location.pathname === p, {}, path)
        .catch(() => {
          throw new Error(`Expected to be at ${path}, but it's ${page.url()}`);
        });
    },
    close: () => context.close(),
  };
  return visitor;
}

// Several people on one server, and the app they install from it.

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Browser } from "puppeteer-core";
import {
  client,
  json,
  type MockModels,
  startMockModels,
  startServer,
  type TestServer,
} from "../harness.ts";
import { launch, type Visitor, visit } from "./browser.ts";

let browser: Browser;
let models: MockModels;
beforeAll(async () => {
  [browser, models] = await Promise.all([launch(), startMockModels()]);
});
afterAll(async () => {
  await browser?.close();
  await models?.stop();
});

const PASSWORD = "correct horse battery";
const signUp = async (v: Visitor, name: string, action: string) => {
  await v.fill("Name", name);
  await v.fill("Email", `${name.toLowerCase()}@example.org`);
  await v.fill("Password", PASSWORD);
  await v.press(action);
};
const signIn = async (v: Visitor, name: string) => {
  await v.fill("Email", `${name.toLowerCase()}@example.org`);
  await v.fill("Password", PASSWORD);
  await v.press("Sign in");
};

describe("a new server", () => {
  let server: TestServer;
  let ada: Visitor;
  let bo: Visitor;
  let cy: Visitor;
  beforeAll(async () => {
    server = await startServer({ SERVER_MODE: "1", HOST: "127.0.0.1" });
    [ada, bo, cy] = await Promise.all(
      [1, 2, 3].map(() => visit(browser, server.url)),
    );
  });
  afterAll(async () => {
    await Promise.all([ada, bo, cy].map((v) => v?.close()));
    await server?.stop();
  });

  test("the first visitor becomes the admin", async () => {
    await ada.goto("/");
    await ada.see("Create the admin account");
    await signUp(ada, "Ada", "Create account");
    await ada.at("/onboarding");
    const status = await ada.page.evaluate(
      async (body) =>
        (
          await fetch("/api/settings", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body,
          })
        ).status,
      JSON.stringify(models.settings),
    );
    expect(status).toBe(200);
  });

  test("the next one has to wait until the admin lets them in", async () => {
    await bo.goto("/");
    await bo.at("/signin");
    await bo.goto("/signup");
    await bo.see("Ask to join");
    await signUp(bo, "Bo", "Send request");
    await bo.see("Waiting for an admin");
    await bo.goto("/signin");
    await signIn(bo, "Bo");
    await bo.see("accepted your request yet");
    expect(bo.path()).toBe("/signin");

    await ada.goto("/settings#people");
    await ada.see("bo@example.org");
    await ada.press("Let in");
    await ada.page.waitForFunction(
      () => !document.body.innerText.includes("Waiting for you"),
    );

    await signIn(bo, "Bo");
    await bo.at("/notebooks");
    // Members don't run the place.
    await bo.goto("/settings");
    await bo.see("You're using the models an admin set up");
    expect(await bo.sees("People")).toBe(false);
  });

  test("an invite link lets someone straight in, once", async () => {
    await ada.press("Create invite link");
    const field = await ada.page.waitForSelector('input[aria-label^="Invite"]');
    const link = new URL(await field!.evaluate((e) => e.value));
    await cy.goto(link.pathname + link.search);
    await cy.see("Create your account");
    await signUp(cy, "Cy", "Create account");
    await cy.at("/notebooks");

    const late = await visit(browser, server.url);
    await late.goto(link.pathname + link.search);
    await late.see("This invite was used or has expired");
    await late.close();
  });

  test("it can be installed as an app", async () => {
    const { page } = ada;
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => {}));
    await ada.goto("/notebooks");
    const cdp = await page.createCDPSession();
    const { installabilityErrors } = await cdp.send(
      "Page.getInstallabilityErrors",
    );
    expect(
      installabilityErrors
        .map((e) => e.errorId)
        // The test's visitors are in private windows.
        .filter((id) => id !== "in-incognito"),
    ).toEqual([]);
    const { errors, data } = await cdp.send("Page.getAppManifest");
    expect(errors).toEqual([]);
    expect(JSON.parse(data!)).toMatchObject({
      name: "LibreNotebook",
      display: "standalone",
    });
  });

  test("nothing went wrong along the way", () => {
    expect([ada, bo, cy].flatMap((v) => v.problems)).toEqual([]);
  });

  test("without the server the app still opens, and says what's wrong", async () => {
    const { page } = ada;
    await ada.goto("/notebooks");
    await server.pause();
    await page.reload();
    await ada.see("Can't open this");
    await server.restart();
    await ada.press("Try again");
    await ada.press("New notebook");
    await ada.see("Start with something to read");
  });
});

test("server mode is a switch in Settings", async () => {
  const server = await startServer();
  const v = await visit(browser, server.url);
  try {
    const api = client(server.url);
    await api("/api/settings", json("POST", models.settings));
    await api("/api/notebooks", json("POST", { title: "Mine from before" }));
    await v.goto("/settings#server");
    await v.tick("Server mode");
    await v.see("Your admin account");
    await signUp(v, "Ada", "Save server settings");
    await v.see("Open it at");
    // Signed in right away, with everything still there.
    await v.goto("/notebooks");
    await v.see("Mine from before");
    // Everyone else has to sign in.
    const other = await visit(browser, server.url);
    await other.goto("/");
    await other.at("/signin");
    await other.close();
    expect(v.problems).toEqual([]);
  } finally {
    await v.close();
    await server.stop();
  }
});

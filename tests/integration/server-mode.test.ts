// Server mode: who becomes admin, who gets in, and who may change what.

import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type {
  Bootstrap,
  Notebook,
  ServerView,
  SettingsView,
} from "../../src/lib/types.ts";
import type { Invite, Person } from "../../src/server/accounts.ts";
import {
  client,
  freePort,
  json,
  type MockModels,
  startMockModels,
  startServer,
  type TestServer,
  waitFor,
} from "../harness.ts";

const running: Array<{ stop(): Promise<void> }> = [];
afterEach(async () => {
  for (const s of running.splice(0)) await s.stop();
});

async function boot(
  env: Record<string, string> = { SERVER_MODE: "1" },
  prepare?: (dir: string) => Promise<void>,
): Promise<TestServer> {
  const s = await startServer(env, prepare);
  running.push(s);
  return s;
}

type Client = ReturnType<typeof client>;

const signUp = (as: Client, name: string, extra: object = {}) =>
  as(
    "/api/account/sign-up",
    json("POST", {
      name,
      email: `${name}@example.com`,
      password: "correct horse",
      ...extra,
    }),
  );

const signIn = (as: Client, name: string, password = "correct horse") =>
  as(
    "/api/auth/sign-in/email",
    json("POST", { email: `${name}@example.com`, password }),
  );

const read = async <T>(as: Client, path: string) =>
  (await (await as(path)).json()) as T;

async function withAdmin(env?: Record<string, string>) {
  const server = await boot(env);
  const admin = client(server.url);
  expect((await signUp(admin, "ada")).status).toBe(201);
  return { server, admin };
}

describe("first start", () => {
  test("the first account is the admin and is signed in", async () => {
    const server = await boot();
    const ada = client(server.url);
    expect(await read<Bootstrap>(ada, "/api/bootstrap")).toMatchObject({
      accounts: true,
      serverMode: true,
      needsSetup: true,
      user: null,
    });
    expect((await ada("/api/notebooks")).status).toBe(401);

    const res = await signUp(ada, "ada");
    expect(await res.json()).toEqual({ status: "active" });
    expect(await read<Bootstrap>(ada, "/api/bootstrap")).toMatchObject({
      needsSetup: false,
      user: { name: "ada", role: "admin" },
    });
  });

  test("two people racing for the first account: only one admin", async () => {
    const server = await boot();
    const results = await Promise.all(
      ["ada", "bob"].map(async (n) =>
        (await signUp(client(server.url), n)).json(),
      ),
    );
    expect(results.map((r) => (r as { status: string }).status).sort()).toEqual(
      ["active", "pending"],
    );
  });

  test("notebooks from before accounts belong to the first account", async () => {
    const server = await boot({ SERVER_MODE: "0" });
    await fetch(
      `${server.url}/api/notebooks`,
      json("POST", { title: "Old notes" }),
    );
    await server.restart({ SERVER_MODE: "1" });
    const ada = client(server.url);
    await signUp(ada, "ada");
    const list = await read<Notebook[]>(ada, "/api/notebooks");
    expect(list.map((n) => n.title)).toEqual(["Old notes"]);
  });
});

describe("joining", () => {
  test("a request waits until the admin accepts it", async () => {
    const { server, admin } = await withAdmin();
    const bob = client(server.url);
    const asked = await signUp(bob, "bob");
    expect(await asked.json()).toEqual({ status: "pending" });
    expect(asked.headers.getSetCookie()).toEqual([]);

    const refused = await signIn(bob, "bob");
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({
      code: "WAITING_FOR_APPROVAL",
    });

    expect(await read<Bootstrap>(admin, "/api/bootstrap")).toMatchObject({
      pendingPeople: 1,
    });
    const { people } = await read<{ people: Person[] }>(admin, "/api/people");
    const id = people.find((p) => p.status === "pending")!.id;
    expect(
      (await admin(`/api/people/${id}/approve`, json("POST"))).status,
    ).toBe(200);

    expect((await signIn(bob, "bob")).status).toBe(200);
    expect((await bob("/api/notebooks")).status).toBe(200);
  });

  test("declining removes the request", async () => {
    const { server, admin } = await withAdmin();
    await signUp(client(server.url), "bob");
    const { people } = await read<{ people: Person[] }>(admin, "/api/people");
    const id = people.find((p) => p.status === "pending")!.id;
    expect((await admin(`/api/people/${id}`, json("DELETE"))).status).toBe(204);
    expect((await signIn(client(server.url), "bob")).status).toBe(401);
  });

  test("an invite link lets one person straight in", async () => {
    const { server, admin } = await withAdmin({
      SERVER_MODE: "1",
      SIGNUP_POLICY: "invite",
    });
    expect((await signUp(client(server.url), "bob")).status).toBe(403);

    const made = await admin("/api/invites", json("POST", { note: "Bob" }));
    const { link, invite } = (await made.json()) as {
      link: string;
      invite: Invite;
    };
    expect(invite.note).toBe("Bob");
    const token = new URL(link).searchParams.get("invite")!;
    const bob = client(server.url);
    expect(await read<object>(bob, `/api/invites/${token}`)).toEqual({
      valid: true,
    });
    const joined = await signUp(bob, "bob", { invite: token });
    expect(await joined.json()).toEqual({ status: "active" });
    expect((await bob("/api/notebooks")).status).toBe(200);

    const reuse = await signUp(client(server.url), "eve", { invite: token });
    expect(reuse.status).toBe(403);
    expect(await reuse.text()).toContain("has been used");
  });

  test("Better Auth's own sign-up is closed", async () => {
    const { server } = await withAdmin();
    const res = await client(server.url)(
      "/api/auth/sign-up/email",
      json("POST", {
        name: "eve",
        email: "eve@example.com",
        password: "correct horse",
      }),
    );
    expect(res.ok).toBe(false);
  });

  test("nobody can make themselves an admin", async () => {
    const { server, admin } = await withAdmin({
      SERVER_MODE: "1",
      SIGNUP_POLICY: "open",
    });
    const eve = client(server.url);
    await signUp(eve, "eve", { role: "admin", status: "active" });
    await eve("/api/auth/update-user", json("POST", { role: "admin" }));
    const { people } = await read<{ people: Person[] }>(admin, "/api/people");
    expect(people.map((p) => p.role)).toEqual(["admin", "member"]);
  });
});

describe("members", () => {
  async function adminAndMember() {
    const { server, admin } = await withAdmin({
      SERVER_MODE: "1",
      SIGNUP_POLICY: "open",
    });
    const bob = client(server.url);
    await signUp(bob, "bob");
    const { people } = await read<{ people: Person[] }>(admin, "/api/people");
    return { server, admin, bob, bobId: people[1].id, adaId: people[0].id };
  }

  test("can't see each other's notebooks or manage anything", async () => {
    const { admin, bob, bobId } = await adminAndMember();
    const made = await admin("/api/notebooks", json("POST", { title: "Mine" }));
    const { id } = (await made.json()) as Notebook;
    expect(await read<Notebook[]>(bob, "/api/notebooks")).toEqual([]);
    expect((await bob(`/api/notebooks/${id}`)).status).toBe(404);
    for (const [path, init] of [
      ["/api/people", {}],
      ["/api/server", {}],
      ["/api/server", json("POST", { signup: "open" })],
      ["/api/invites", json("POST", {})],
      [`/api/people/${bobId}`, json("PATCH", { role: "admin" })],
    ] as const) {
      expect((await bob(path, init)).status).toBe(403);
    }
  });

  test("use the admin's models without seeing the key", async () => {
    const models: MockModels = await startMockModels();
    running.push(models);
    const { admin, bob } = await adminAndMember();
    await admin("/api/settings", json("POST", models.settings));
    const raw = await (await bob("/api/settings")).text();
    expect(raw).not.toContain("sk-mock");
    expect(JSON.parse(raw) as SettingsView).toMatchObject({
      scope: "shared",
      canEditShared: false,
      llm: { model: "mock-chat", hasApiKey: true },
    });

    const nb = (await (
      await bob("/api/notebooks", json("POST", {}))
    ).json()) as Notebook;
    const add = await bob(
      `/api/notebooks/${nb.id}/sources`,
      json("POST", { kind: "text", content: "Cats sleep." }),
    );
    expect(add.status).toBe(202);
    // Indexing happens after the response, still as bob.
    await waitFor(async () => {
      const [s] = await read<Array<{ status: string }>>(
        bob,
        `/api/notebooks/${nb.id}/sources`,
      );
      return s.status === "ready";
    }, "bob's source");
    const chat = await bob(
      `/api/notebooks/${nb.id}/chat`,
      json("POST", { message: "Do cats sleep?" }),
    );
    expect(await chat.text()).toContain('"type":"done"');
  });

  test("can't make the server fetch its own network", async () => {
    const { bob, admin } = await adminAndMember();
    for (const baseUrl of [
      "http://127.0.0.1:11434",
      "http://[::ffff:127.0.0.1]:80",
      "http://169.254.169.254",
      "http://localhost:1",
    ]) {
      const probe = { provider: "openai", baseUrl };
      const res = await bob("/api/test-connection", json("POST", probe));
      expect(await res.text()).toContain("Only an admin");
    }
    const res = await admin(
      "/api/test-connection",
      json("POST", { provider: "openai", baseUrl: "http://127.0.0.1:1" }),
    );
    expect(await res.text()).toContain("Nothing is answering");
  });

  test("removing someone deletes their account and data; admins stay", async () => {
    const { admin, bob, bobId, adaId } = await adminAndMember();
    await bob("/api/notebooks", json("POST", {}));
    expect((await admin(`/api/people/${adaId}`, json("DELETE"))).status).toBe(
      409,
    );
    expect((await admin(`/api/people/${bobId}`, json("DELETE"))).status).toBe(
      204,
    );
    expect((await bob("/api/notebooks")).status).toBe(401);
  });

  test("an admin can hand out a new password", async () => {
    const { server, admin, bob, bobId } = await adminAndMember();
    const res = await admin(`/api/people/${bobId}/password`, json("POST"));
    const { password } = (await res.json()) as { password: string };
    expect((await bob("/api/notebooks")).status).toBe(401);
    expect((await signIn(client(server.url), "bob")).status).toBe(401);
    expect((await signIn(client(server.url), "bob", password)).status).toBe(
      200,
    );
  });
});

describe("turning it on from Settings", () => {
  test("creates the admin, opens the port, and survives a restart", async () => {
    const server = await boot({});
    const me = client(server.url);
    const before = await read<ServerView>(me, "/api/server");
    expect(before).toMatchObject({ serverMode: false, accounts: false });

    const bare = await me("/api/server", json("POST", { serverMode: true }));
    expect(bare.status).toBe(400);
    expect((await read<ServerView>(me, "/api/server")).serverMode).toBe(false);

    const on = await me(
      "/api/server",
      json("POST", {
        serverMode: true,
        admin: {
          name: "Ada",
          email: "ada@example.com",
          password: "correct horse",
        },
      }),
    );
    expect(on.status).toBe(200);
    // $PORT is set by the harness, so only the address changes.
    const view = await waitFor(async () => {
      const res = await me("/api/server").catch(() => null);
      return res?.ok ? ((await res.json()) as ServerView) : null;
    }, "the listener to move");
    expect(view).toMatchObject({
      serverMode: true,
      accounts: true,
      signup: "approval",
      locks: { port: true, serverMode: false },
    });
    const lan = view.urls[0];
    if (lan) {
      await waitFor(
        () =>
          fetch(`${lan}/api/health`).then(
            (r) => r.ok,
            () => false,
          ),
        "the network address",
      );
    }

    await server.restart({});
    expect((await fetch(`${server.url}/api/notebooks`)).status).toBe(401);

    const off = await me("/api/server", json("POST", { serverMode: false }));
    expect(off.status).toBe(200);
    await waitFor(
      () =>
        fetch(`${server.url}/api/notebooks`).then(
          (r) => r.ok,
          () => false,
        ),
      "accounts to be off",
    );
  });

  test("moves to another port", async () => {
    // No $PORT here: it would lock the field.
    const port = await freePort();
    const server = await boot({ PORT: "" }, async (dir) => {
      await writeFile(join(dir, "server.json"), JSON.stringify({ port }));
    });
    const next = await freePort();
    const res = await fetch(
      `${server.url}/api/server`,
      json("POST", { port: next }),
    );
    expect(res.status).toBe(200);
    await waitFor(
      () =>
        fetch(`http://127.0.0.1:${next}/api/health`).then(
          (r) => r.ok,
          () => false,
        ),
      "the new port",
    );
    expect(fetch(`${server.url}/api/health`)).rejects.toThrow();
  });

  test("variables lock their fields", async () => {
    const { admin } = await withAdmin({
      SERVER_MODE: "1",
      SIGNUP_POLICY: "invite",
    });
    await admin("/api/server", json("POST", { signup: "open" }));
    const view = await read<ServerView>(admin, "/api/server");
    expect(view.signup).toBe("invite");
    expect(view.locks).toMatchObject({ signup: true, serverMode: true });
  });

  test("without accounts, only this computer may change it", async () => {
    const server = await boot({ SERVER_MODE: "1", MULTI_USER: "0" });
    const res = await fetch(`${server.url}/api/server`, {
      headers: { "X-Forwarded-For": "203.0.113.9" },
    });
    expect(res.status).toBe(403);
    expect((await fetch(`${server.url}/api/server`)).status).toBe(200);
  });

  test("the desktop window ignores a stray .env", async () => {
    const server = await boot({
      LIBRENOTEBOOK_WINDOW: "1",
      MULTI_USER: "1",
      SERVER_MODE: "1",
      HOST: "0.0.0.0",
    });
    const res = await fetch(`${server.url}/api/bootstrap`);
    expect(await res.json()).toMatchObject({
      accounts: false,
      serverMode: false,
    });
  });
});

describe("upgrading", () => {
  test("accounts from auth-db.json still work; the oldest is the admin", async () => {
    const { hashPassword } = await import("better-auth/crypto");
    const at = (d: number) => new Date(Date.UTC(2025, 0, d)).toISOString();
    const user = async (name: string, day: number) => ({
      user: {
        id: `id-${name}`,
        name,
        email: `${name}@example.com`,
        emailVerified: false,
        createdAt: at(day),
        updatedAt: at(day),
      },
      account: {
        id: `acc-${name}`,
        accountId: `id-${name}`,
        providerId: "credential",
        userId: `id-${name}`,
        password: await hashPassword("correct horse"),
        createdAt: at(day),
        updatedAt: at(day),
      },
    });
    const all = [await user("bob", 2), await user("ada", 1)];
    const server = await boot({ MULTI_USER: "1" }, async (dir) => {
      await writeFile(
        join(dir, "auth-db.json"),
        JSON.stringify({
          user: all.map((x) => x.user),
          account: all.map((x) => x.account),
          session: [],
        }),
      );
      const nb = join(dir, "users", "id-bob", "notebooks", "n1");
      await mkdir(nb, { recursive: true });
      await writeFile(
        join(nb, "notebook.json"),
        JSON.stringify({ id: "n1", title: "Bob's", updatedAt: at(3) }),
      );
    });
    const bob = client(server.url);
    expect((await signIn(bob, "bob")).status).toBe(200);
    const list = await read<Notebook[]>(bob, "/api/notebooks");
    expect(list.map((n) => n.title)).toEqual(["Bob's"]);
    const ada = client(server.url);
    await signIn(ada, "ada");
    expect(await read<Bootstrap>(ada, "/api/bootstrap")).toMatchObject({
      user: { role: "admin" },
    });
  });
});

describe("behind a proxy", () => {
  test("PUBLIC_URL is accepted as a host, and https makes cookies secure", async () => {
    const server = await boot({
      SERVER_MODE: "0",
      MULTI_USER: "1",
      PUBLIC_URL: "https://notes.example.com",
    });
    const headers = {
      Host: "notes.example.com",
      Origin: "https://notes.example.com",
      "X-Forwarded-For": "203.0.113.9",
      "Content-Type": "application/json",
    };
    const res = await fetch(`${server.url}/api/account/sign-up`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        name: "ada",
        email: "ada@example.com",
        password: "correct horse",
      }),
    });
    expect(res.status).toBe(201);
    expect(res.headers.getSetCookie()[0]).toContain("Secure");
  });
});

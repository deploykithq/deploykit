import { createHmac } from "node:crypto";

import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { notificationChannels, projects } from "../../../src/db/schema/index";

import type { DB } from "../../../src/db/index";

/**
 * What each channel is sent, on a real database with the network faked.
 * Written against the notifier as it was before it joined this module; only the
 * path it is imported from has changed since.
 */

const h = vi.hoisted(() => ({
  db: undefined as any,
  viewers: [] as unknown[][],
  unsafe: false,
  status: 200,
  sent: [] as { url: string; headers: Record<string, string>; raw: string; body: any }[],
}));
vi.mock("../../../src/db/index", () => ({
  get db() {
    return h.db;
  },
}));
vi.mock("../../../src/shared/infrastructure/realtime/socket", () => ({
  emitToViewers: async (...args: unknown[]) => void h.viewers.push(args),
}));
vi.mock("../../../src/shared/infrastructure/security/ssrf", () => ({
  assertSafeUrl: async () => {
    if (h.unsafe) throw new Error("not a public address");
  },
}));

let db: DB;
let close: () => Promise<void>;
let notifier: typeof import("../../../src/modules/notifications/infrastructure/runtime/notifier");
let projectId: string;
let otherId: string;

beforeAll(async () => {
  const { createTestDb } = await import("../../support/test-db");
  ({ db, close } = await createTestDb());
  h.db = db;
  notifier = await import("../../../src/modules/notifications/infrastructure/runtime/notifier");
}, 60_000);
afterAll(() => close?.());

let errors: string[];
beforeEach(async () => {
  Object.assign(h, { viewers: [], unsafe: false, status: 200, sent: [] });
  errors = [];
  vi.spyOn(console, "error").mockImplementation((...args) => void errors.push(args.join(" ")));
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubGlobal("fetch", async (url: string, { method, headers, body }: any) => {
    expect(method).toBe("POST");
    h.sent.push({ url, headers, raw: body, body: JSON.parse(body) });
    return new Response("answer", { status: h.status });
  });
  await db.delete(notificationChannels);
  await db.delete(projects);
  const rows = await db
    .insert(projects)
    .values([{ name: "a" }, { name: "b" }])
    .returning();
  [projectId, otherId] = rows.map(({ id }) => id) as [string, string];
});

const payload = () => ({
  event: "deploy.failed" as const,
  projectId,
  title: "Deploy failed: <web>",
  message: "a & b",
  meta: { applicationName: "web", error: "no <space>", branch: undefined },
});
const channel = (type: string, config: Record<string, string>, values: object = {}) =>
  db
    .insert(notificationChannels)
    .values({ name: type, type, config, events: ["deploy.failed"], projectId, ...values } as any);
const send = async (type: string, config: Record<string, string>) => {
  await db.delete(notificationChannels);
  await channel(type, config);
  h.sent = [];
  await notifier.fireNotification(payload());
  return h.sent[0]!;
};

it("tells the project's channels and the instance's that want it", async () => {
  const url = "https://x.io/";
  await channel("webhook", { url: `${url}mine` });
  await channel("webhook", { url: `${url}all` }, { projectId: null });
  await channel("webhook", { url: `${url}other` }, { projectId: otherId });
  await channel("webhook", { url: `${url}off` }, { enabled: false });
  await channel("webhook", { url: `${url}deaf` }, { events: ["deploy.success"] });
  await notifier.fireNotification(payload());
  expect(h.sent.map((s) => s.url).sort()).toEqual([`${url}all`, `${url}mine`]);
});

it("never fails: one that does stops no other", async () => {
  await channel("slack", {});
  await channel("pigeon", {});
  await channel("webhook", { url: "https://x.io" });
  h.status = 500;
  await notifier.fireNotification(payload());
  expect(h.sent).toHaveLength(2);
  expect(errors.join()).toContain('Failed → webhook "webhook": Error: Webhook HTTP 500');
  h.unsafe = true;
  h.sent = [];
  await notifier.fireNotification(payload());
  expect(h.sent).toEqual([]);
});

it("writes for Discord", async () => {
  const { url, body } = await send("discord", { webhookUrl: "https://discord" });
  expect(url).toBe("https://discord");
  expect(body).toEqual({
    username: "DeployKit",
    embeds: [
      {
        title: "❌ Deploy failed: <web>",
        description: "a & b",
        color: 0xda3633,
        fields: [
          { name: "Application Name", value: "web", inline: true },
          { name: "Error", value: "no <space>", inline: true },
        ],
        timestamp: expect.any(String),
        footer: { text: "DeployKit" },
      },
    ],
  });
});

it("writes for Slack", async () => {
  const { url, body } = await send("slack", { webhookUrl: "https://slack" });
  expect(url).toBe("https://slack");
  expect(body.blocks).toEqual([
    { type: "section", text: { type: "mrkdwn", text: ":x: *Deploy failed: <web>*\na & b" } },
    {
      type: "context",
      elements: [
        { type: "mrkdwn", text: "*applicationName:* web" },
        { type: "mrkdwn", text: "*error:* no <space>" },
      ],
    },
  ]);
});

it("writes for Telegram", async () => {
  const { url, body } = await send("telegram", { botToken: "T", chatId: "7" });
  expect(url).toBe("https://api.telegram.org/botT/sendMessage");
  expect(body).toEqual({
    chat_id: "7",
    text:
      "❌ <b>Deploy failed: &lt;web&gt;</b>\n\na &amp; b\n\n" +
      "<b>applicationName:</b> web\n<b>error:</b> no &lt;space&gt;",
    parse_mode: "HTML",
    disable_web_page_preview: true,
  });
});

it("writes e-mails", async () => {
  const { url, body, headers } = await send("email", { to: "a@x.io, b@x.io,", resendApiKey: "K" });
  expect(url).toBe("https://api.resend.com/emails");
  expect(headers.Authorization).toBe("Bearer K");
  expect(body).toMatchObject({
    from: "DeployKit <notifications@deploykit.es>",
    to: ["a@x.io", "b@x.io"],
    subject: "[DeployKit] Deploy failed: <web>",
  });
  expect(body.html).toContain("<h2>❌ Deploy failed: &lt;web&gt;</h2><p>a &amp; b</p>");
  expect(body.html).toContain("no &lt;space&gt;</td>");
  expect(body.html).not.toContain("branch");
  expect((await send("email", { to: "a@x.io", resendApiKey: "K", from: "me" })).body.from).toBe(
    "me",
  );
});

it("signs webhooks that have a secret", async () => {
  const { body, raw, headers } = await send("webhook", { url: "https://x.io", secret: "S" });
  const signature = createHmac("sha256", "S").update(raw).digest("hex");
  expect(headers["X-DeployKit-Signature"]).toBe(`sha256=${signature}`);
  expect(body).toMatchObject({
    source: "deploykit",
    event: "deploy.failed",
    data: { title: "Deploy failed: <web>", projectId, applicationName: "web" },
  });
  const unsigned = await send("webhook", { url: "https://x.io" });
  expect(unsigned.headers).not.toHaveProperty("X-DeployKit-Signature");
});

it("tests a channel, and says why not", async () => {
  const test = (type: string, config = {}) => notifier.sendTestNotification(type, config);
  expect(await test("webhook", { url: "https://x.io" })).toEqual({ success: true });
  expect(h.sent[0]!.body.data.title).toBe("Test Notification");
  expect(await test("email")).toEqual({
    success: false,
    error: "Email: to and resendApiKey required",
  });
  h.status = 404;
  for (const [type, error] of [
    ["discord", "Discord HTTP 404: answer"],
    ["slack", "Slack HTTP 404"],
    ["telegram", "Telegram HTTP 404: answer"],
    ["webhook", "Webhook HTTP 404"],
  ] as const) {
    expect(await test(type)).toEqual({ success: false, error });
  }
});

it("shows an alert to those who may see it, and sends it where its rule says", async () => {
  const alert = {
    ruleId: "r",
    eventId: "e",
    serviceId: "s",
    serviceName: "web",
    serviceType: "application",
    metric: "cpu",
    value: 9,
    threshold: 5,
    operator: "gt",
    message: "too much",
  };
  await notifier.notify("ui", null, alert);
  expect(h.viewers).toEqual([["s", "alert:fired", alert]]);
  expect(h.sent).toEqual([]);
  await notifier.notify("webhook", { url: "https://x.io" }, alert);
  await notifier.notify("slack", { url: "https://slack" }, alert);
  expect(h.sent[0]!.body).toMatchObject({ event: "alert.fired", data: { title: "Alert: web" } });
  expect(h.sent[1]!.body.blocks[0].text.text).toBe(":white_check_mark: *too much*\ntoo much");
  h.status = 500;
  await notifier.notify("webhook", { url: "https://x.io" }, alert);
});

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * What `template.*` promises its clients, checked through the real appRouter.
 * Written against the router as it was before it joined this module.
 */

const h = vi.hoisted(() => ({ urls: [] as string[], fail: null as Error | null }));

vi.mock("../../../src/db/index", () => ({ db: {} }));
vi.mock("../../../src/lib/redis", () => ({
  redis: {},
  refreshTokenStore: {},
  deployQueue: {},
  composeDeployQueue: {},
  backupQueue: {},
  gameBackupQueue: {},
  taskQueue: {},
  isRateLimited: vi.fn(async () => false),
}));
const LIST = { templates: [{ id: "blog" }], source: "stale", cachedAt: "x" };
vi.mock("../../../src/modules/compose/infrastructure/catalogue/template-catalog", async (orig) => ({
  ...(await orig<typeof import("../../../src/modules/compose/infrastructure/catalogue/template-catalog")>()),
  listTemplates: async () => LIST,
  getTemplate: async (id: string) => (id === "blog" ? { spec: { id }, compose: "c" } : null),
  refreshCatalog: async () => ({ cleared: 3 }),
  registryUrl: () => "https://registry",
  fetchTemplateFromUrl: async (url: string) => {
    h.urls.push(url);
    if (h.fail) throw h.fail;
    return { spec: { id: "far" }, compose: "c" };
  },
}));

let appRouter: typeof import("../../../src/routers/index").appRouter;
beforeAll(async () => {
  ({ appRouter } = await import("../../../src/routers/index"));
}, 60_000);
beforeEach(() => {
  h.urls = [];
  h.fail = null;
});

const as = (role: string | null) =>
  appRouter.createCaller({
    db: {} as any,
    user: role && ({ id: "u", email: "e", role } as any),
    ip: "",
    apiToken: null,
  }).template;
type Caller = ReturnType<typeof as>;
const outcome = (call: Promise<unknown>) =>
  call.then(
    () => "ok",
    (err) => `${err.code}: ${err.message}`,
  );

const INLINE = {
  source: "inline" as const,
  spec: JSON.stringify({ id: "mine", name: "Mine", version: "1", description: "d" }),
  compose: "services:\n  web:\n    image: nginx\n",
};
const REMOTE = { source: "url" as const, url: "https://example.com/t" };

describe("who may do what", () => {
  const calls: Record<string, [string[], (c: Caller) => Promise<unknown>]> = {
    list: [["viewer", "operator", "admin"], (c) => c.list()],
    byId: [["viewer", "operator", "admin"], (c) => c.byId({ id: "blog" })],
    import: [["operator", "admin"], (c) => c.import(REMOTE)],
    registry: [["admin"], (c) => c.registry()],
    refreshCatalog: [["admin"], (c) => c.refreshCatalog()],
  };
  it.each(Object.keys(calls))("%s", async (name) => {
    const [allowed, call] = calls[name]!;
    expect(await outcome(call(as(null)))).toMatch(/^UNAUTHORIZED/);
    for (const role of ["viewer", "operator", "admin"]) {
      const result = await outcome(call(as(role)));
      expect([role, result]).toEqual([
        role,
        allowed.includes(role) ? "ok" : expect.stringMatching(/^FORBIDDEN/),
      ]);
    }
  });
});

it("serves the catalogue, and says how fresh it is", async () => {
  expect(await as("viewer").list()).toEqual(LIST);
  expect(await as("viewer").byId({ id: "blog" })).toEqual({ spec: { id: "blog" }, compose: "c" });
  expect(await outcome(as("viewer").byId({ id: "x" }))).toBe("NOT_FOUND: Template not found");
  expect(await as("admin").registry()).toEqual({ url: "https://registry", source: "stale" });
  expect(await as("admin").refreshCatalog()).toEqual({ cleared: 3 });
});

it("reads a template from elsewhere without storing it", async () => {
  expect(await as("operator").import(REMOTE)).toMatchObject({ spec: { id: "far" } });
  expect(h.urls).toEqual([REMOTE.url]);
  h.fail = new Error("Registry responded 404");
  expect(await outcome(as("operator").import(REMOTE))).toBe("BAD_REQUEST: Registry responded 404");
});

it("reads one that was pasted", async () => {
  expect(await outcome(as("operator").import({ ...INLINE, spec: "{" }))).toBe(
    "BAD_REQUEST: template.json is not valid JSON",
  );
  expect(await outcome(as("operator").import({ ...INLINE, spec: "{}" }))).toMatch(/^BAD_REQUEST/);
  expect(h.urls).toEqual([]);
});

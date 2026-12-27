import { afterAll, beforeAll, expect, it } from "vitest";

import { createTestDb } from "../../../../support/test-db";
import { Server } from "../../../../../src/modules/servers/domain/server.entity";
import { DrizzleServerRepository } from "../../../../../src/modules/servers/infrastructure/persistence/drizzle-server.repository";

import type { DB } from "../../../../../src/db/index";

let db: DB;
let close: () => Promise<void>;

beforeAll(async () => {
  ({ db, close } = await createTestDb());
}, 60_000);
afterAll(() => close?.());

it("a slow health check does not undo an edit made meanwhile, nor a deletion", async () => {
  const servers = new DrizzleServerRepository(db);
  const server = Server.local();
  await servers.save(server);
  const [checked, edited] = [
    (await servers.findById(server.id))!,
    (await servers.findById(server.id))!,
  ];
  edited.configure({ name: "renamed" });
  await servers.save(edited);
  checked.recordHealth({ status: "error", dockerInstalled: false });
  await servers.save(checked);
  expect((await servers.findLocal())!.toState()).toMatchObject({
    name: "renamed",
    status: "error",
  });

  await servers.delete(server.id);
  await expect(servers.save(checked)).rejects.toThrow("does not exist");
  expect(await servers.findLocal()).toBeNull();
});

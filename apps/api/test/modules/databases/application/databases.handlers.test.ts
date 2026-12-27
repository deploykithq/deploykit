import { beforeEach, describe, expect, it } from "vitest";

import { actorWithRole, InMemoryAuditLog } from "../../../shared/application/in-memory";
import { Database } from "../../../../src/modules/databases/domain/database.entity";
import { CreateDatabaseCommand } from "../../../../src/modules/databases/application/commands/create-database.command";
import { CreateDatabaseHandler } from "../../../../src/modules/databases/application/commands/create-database.handler";
import { DeleteDatabaseCommand } from "../../../../src/modules/databases/application/commands/delete-database.command";
import { DeleteDatabaseHandler } from "../../../../src/modules/databases/application/commands/delete-database.handler";
import { StartDatabaseCommand } from "../../../../src/modules/databases/application/commands/start-database.command";
import { StartDatabaseHandler } from "../../../../src/modules/databases/application/commands/start-database.handler";
import { StopDatabaseCommand } from "../../../../src/modules/databases/application/commands/stop-database.command";
import { StopDatabaseHandler } from "../../../../src/modules/databases/application/commands/stop-database.handler";
import { DatabaseProvisioner } from "../../../../src/modules/databases/application/database-provisioner";
import { GetDatabaseHandler } from "../../../../src/modules/databases/application/queries/get-database.handler";
import { GetDatabaseQuery } from "../../../../src/modules/databases/application/queries/get-database.query";
import {
  FixedDatabaseAccess,
  fixedEngines,
  InMemoryDatabaseRepository,
  readableVault,
  RecordingBackupScheduler,
  RecordingDatabaseRuntime,
} from "./in-memory";

/** No database, no tRPC, no mocks: a handler and in-memory ports. */

let databases: InMemoryDatabaseRepository;
let runtime: RecordingDatabaseRuntime;
let scheduler: RecordingBackupScheduler;
let audit: InMemoryAuditLog;
/** Imported: it has a password, but no container yet. */
let main: Database;

const user = actorWithRole("viewer");
const operator = new FixedDatabaseAccess("operator");
const viewer = new FixedDatabaseAccess("viewer");
const provisioner = () => new DatabaseProvisioner(databases, runtime);

beforeEach(async () => {
  databases = new InMemoryDatabaseRepository();
  runtime = new RecordingDatabaseRuntime();
  scheduler = new RecordingBackupScheduler();
  audit = new InMemoryAuditLog();
  main = Database.create(
    { projectId: "p", name: "main", type: "postgresql" },
    fixedEngines.defaultsOf("postgresql"),
    readableVault.seal("s3cret"),
  );
  await databases.save(main);
});

describe("CreateDatabaseHandler", () => {
  const create = (access = operator) =>
    new CreateDatabaseHandler(
      access,
      databases,
      readableVault,
      fixedEngines,
      provisioner(),
      audit,
    ).execute(new CreateDatabaseCommand(user, { projectId: "p", name: "new", type: "mysql" }));

  it("gives the container the password it stores and shows", async () => {
    const created = await create();
    expect(runtime.calls).toEqual(["provision dk-new generated"]);
    expect(databases.rows.get(created.id)).toMatchObject({
      dbPassword: "sealed(generated)",
      containerId: "container",
    });
    expect(created.connectionString).toBe("mysql://admin:generated@dk-new:5432/new");
    expect(created).not.toHaveProperty("dbPassword");
  });

  it("leaves nothing behind for a viewer", async () => {
    await expect(create(viewer)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(databases.rows.size).toBe(1);
    expect(runtime.calls).toEqual([]);
  });

  it("keeps the row if the container fails, for Start to try again", async () => {
    runtime.error = new Error("no space left");
    await expect(create()).rejects.toThrow("no space left");
    expect(databases.rows.size).toBe(2);
    expect(audit.entries).toEqual([]);
  });
});

describe("StartDatabaseHandler", () => {
  const start = (access = operator) =>
    new StartDatabaseHandler(
      access,
      databases,
      readableVault,
      runtime,
      provisioner(),
      audit,
    ).execute(new StartDatabaseCommand(user, main.id));

  it("provisions it the first time only", async () => {
    expect(await start()).toEqual({ provisioned: true });
    expect(await start()).toEqual({ provisioned: false });
    expect(runtime.calls).toEqual(["provision dk-main s3cret", "start container"]);
    expect(audit.entries.map((e) => e.action)).toEqual(["database.create", "database.restart"]);
  });

  it("hides it from strangers, and refuses viewers", async () => {
    await expect(start(new FixedDatabaseAccess(null))).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(start(viewer)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(runtime.calls).toEqual([]);
  });
});

describe("StopDatabaseHandler", () => {
  it("does not call it stopped if Docker fails", async () => {
    main.provisionedIn("c1");
    await databases.save(main);
    runtime.error = new Error("docker is down");
    const handler = new StopDatabaseHandler(operator, databases, runtime, audit);
    await expect(handler.execute(new StopDatabaseCommand(user, main.id))).rejects.toThrow("down");
    expect(databases.rows.get(main.id)!.status).toBe("running");
  });
});

describe("DeleteDatabaseHandler", () => {
  const remove = (access: FixedDatabaseAccess) =>
    new DeleteDatabaseHandler(access, databases, runtime, scheduler, audit).execute(
      new DeleteDatabaseCommand(user, main.id),
    );

  it("goes on if the container is already gone", async () => {
    main.provisionedIn("c1");
    await databases.save(main);
    runtime.error = new Error("no such container");
    await remove(new FixedDatabaseAccess("admin"));
    expect(runtime.calls).toEqual(["remove c1"]);
    expect(databases.rows.size).toBe(0);
    expect(scheduler.calls).toEqual([`remove ${main.id}`]);
  });

  it("takes a project admin", async () => {
    await expect(remove(operator)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(databases.rows.size).toBe(1);
  });
});

describe("GetDatabaseHandler", () => {
  const get = (access: FixedDatabaseAccess) =>
    new GetDatabaseHandler(access, databases, readableVault).execute(
      new GetDatabaseQuery(user, main.id),
    );

  it("opens the password for an operator only", async () => {
    expect((await get(operator)).connectionString).toContain("s3cret");
    expect(JSON.stringify(await get(viewer))).not.toContain("s3cret");
  });
});

import { describe, expect, it } from "vitest";

import { connectionString } from "../../../../src/modules/databases/domain/connection-string";
import { Database } from "../../../../src/modules/databases/domain/database.entity";

import type { DatabaseType, NewDatabase } from "../../../../src/modules/databases/domain/database.entity";

const create = (input: Partial<NewDatabase> = {}) =>
  Database.create(
    { projectId: "p", name: "main", type: "postgresql", ...input },
    { port: 5432, version: "16" },
    "sealed",
  );

describe("Database", () => {
  it("starts without a container", () => {
    const database = create();
    expect(database.toState()).toMatchObject({
      version: "16",
      dbUser: "admin",
      dbPassword: "sealed",
      databaseName: "main",
      containerId: null,
      status: "idle",
      backupRetention: 7,
    });
    expect(database.containerName).toBe("dk-main");
  });

  it("has no credentials if it is a redis, and needs none", () => {
    const redis = create({ type: "redis" });
    expect(redis.toState()).toMatchObject({ dbUser: null, dbPassword: null, databaseName: null });
    expect(redis.sealedPasswordToProvision()).toBeNull();
  });

  it("is only a replica set if it is a mongodb", () => {
    expect(create({ type: "mongodb", replicaSet: true }).toState().replicaSet).toBe(true);
    expect(create({ type: "mongodb" }).toState().replicaSet).toBe(false);
    expect(create({ type: "mysql", replicaSet: true }).toState().replicaSet).toBe(false);
  });

  it("cannot be provisioned if its password is lost", () => {
    const database = new Database({ ...create().toState(), dbPassword: null });
    expect(() => database.sealedPasswordToProvision()).toThrow("no stored password");
  });

  it("runs once provisioned", () => {
    const database = create();
    database.provisionedIn("c1");
    expect(database.toState()).toMatchObject({ containerId: "c1", status: "running" });
  });

  it("changes only the backup settings it is given", () => {
    const database = create();
    database.configureBackups({ backupEnabled: true, backupCron: "0 3 * * *", backupRetention: 2 });
    database.configureBackups({ backupEnabled: false });
    expect(database.toState()).toMatchObject({
      backupEnabled: false,
      backupCron: "0 3 * * *",
      backupRetention: 2,
    });
  });

  it("says whether it has a password, not which", () => {
    expect(create().toPublic()).toMatchObject({ hasPassword: true });
    expect(create().toPublic()).not.toHaveProperty("dbPassword");
    expect(create({ type: "redis" }).toPublic().hasPassword).toBe(false);
  });

  it("gives away a copy of its state", () => {
    const database = create();
    database.toState().name = "other";
    expect(database.name).toBe("main");
  });
});

describe("connectionString", () => {
  it.each<[DatabaseType, boolean, string]>([
    ["postgresql", false, "postgresql://u:p@h:1/d"],
    ["mongodb", false, "mongodb://u:p@h:1/d?authSource=admin"],
    ["mongodb", true, "mongodb://u:p@h:1/d?authSource=admin&replicaSet=rs0"],
    ["mysql", false, "mysql://u:p@h:1/d"],
    ["mariadb", false, "mysql://u:p@h:1/d"],
    ["redis", false, "redis://h:1"],
  ])("of a %s (replica set: %s)", (type, replicaSet, expected) => {
    expect(
      connectionString({
        type,
        host: "h",
        port: 1,
        user: "u",
        password: "p",
        database: "d",
        replicaSet,
      }),
    ).toBe(expected);
  });
});

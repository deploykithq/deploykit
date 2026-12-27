import { DomainError } from "@/shared/domain/errors";
import { assertCanOperate, canView } from "@/shared/domain/project-role";

import type { Actor } from "@/shared/application/actor";
import type { DatabaseAccess } from "@/modules/databases/domain/database-access";
import type { Database } from "@/modules/databases/domain/database.entity";
import type { DatabaseRepository } from "@/modules/databases/domain/database.repository";

export const databaseNotFound = () => new DomainError("NOT_FOUND", "Database not found");

/** For what every member may see. Others cannot tell whether it exists. */
export const findVisible = async (
  access: DatabaseAccess,
  databases: DatabaseRepository,
  actor: Actor,
  databaseId: string,
): Promise<Database> => {
  const database = await databases.findById(databaseId);
  const role = database ? await access.roleIn(actor.user, database.projectId) : null;
  if (!database || !canView(role)) throw databaseNotFound();
  return database;
};

/** For what takes a project operator. */
export const findOperable = async (
  access: DatabaseAccess,
  databases: DatabaseRepository,
  actor: Actor,
  databaseId: string,
): Promise<Database> => {
  const database = await databases.findById(databaseId);
  if (!database) throw databaseNotFound();
  assertCanOperate(await access.roleIn(actor.user, database.projectId));
  return database;
};

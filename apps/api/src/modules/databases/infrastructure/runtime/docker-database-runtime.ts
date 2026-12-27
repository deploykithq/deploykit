import { DATABASE_IMAGES } from "@deploykit/shared";

import { getDockerForServer } from "../../../../shared/infrastructure/docker/docker-for-server";
import { INITIATE_REPLICA_SET } from "./engine-commands";

import type { DockerHost } from "../../../../shared/infrastructure/docker/docker-host";
import type { ContainerStats } from "../../../../shared/domain/container-stats";
import type { DatabaseRuntime } from "../../domain/database-runtime";
import type { Database, DatabaseType } from "../../domain/database.entity";

const DATA_PATH: Record<DatabaseType, string> = {
  postgresql: "/var/lib/postgresql/data",
  mongodb: "/data/db",
  mysql: "/var/lib/mysql",
  mariadb: "/var/lib/mysql",
  redis: "/data",
};

/** What each image reads the first time it starts. */
const initialEnv = (type: DatabaseType, password: string, database: string): string[] => {
  switch (type) {
    case "postgresql":
      return ["POSTGRES_USER=admin", `POSTGRES_PASSWORD=${password}`, `POSTGRES_DB=${database}`];
    case "mongodb":
      return [
        "MONGO_INITDB_ROOT_USERNAME=admin",
        `MONGO_INITDB_ROOT_PASSWORD=${password}`,
        `MONGO_INITDB_DATABASE=${database}`,
      ];
    case "mysql":
    case "mariadb": {
      const prefix = type.toUpperCase();
      return [
        `${prefix}_ROOT_PASSWORD=${password}`,
        `${prefix}_USER=admin`,
        `${prefix}_PASSWORD=${password}`,
        `${prefix}_DATABASE=${database}`,
      ];
    }
    case "redis":
      return [];
  }
};

/** The members of a replica set authenticate each other with a shared key file. */
const REPLICA_SET_COMMAND = [
  "bash",
  "-c",
  "[ -f /data/db/replica.key ] || openssl rand -base64 756 > /data/db/replica.key; " +
    "chmod 400 /data/db/replica.key; chown 999:999 /data/db/replica.key; " +
    "exec docker-entrypoint.sh mongod --replSet rs0 --keyFile /data/db/replica.key --bind_ip_all",
];

const dockerOn = async (serverId: string | null): Promise<DockerHost> =>
  (await getDockerForServer(serverId)).docker;

export class DockerDatabaseRuntime implements DatabaseRuntime {
  async provision(database: Database, password: string): Promise<string> {
    const { id, projectId, name, type, serverId, databaseName, replicaSet } = database.toState();
    const { image } = DATABASE_IMAGES[type];
    const isReplicaSet = type === "mongodb" && replicaSet;
    const docker = await dockerOn(serverId);

    // The image may already be there, so failing to pull it is not fatal.
    await docker.pullImage(image).catch(() => {});
    const containerId = await docker.createAndStart({
      name: database.containerName,
      image,
      env: initialEnv(type, password, databaseName || name),
      networkName: "deploykit-network",
      volumes: [`${database.containerName}-data:${DATA_PATH[type]}`],
      labels: {
        "deploykit.managed": "true",
        "deploykit.type": "database",
        "deploykit.project": projectId,
        "deploykit.service": id,
      },
      ...(isReplicaSet && { command: REPLICA_SET_COMMAND }),
    });
    if (isReplicaSet) {
      await docker
        .execInContainer(containerId, INITIATE_REPLICA_SET, { timeoutMs: 120_000 })
        .catch((err: Error) => {
          throw new Error(`Failed to initiate replica set: ${err.message}`);
        });
    }
    return containerId;
  }

  async start(serverId: string | null, containerId: string): Promise<void> {
    await (await dockerOn(serverId)).start(containerId);
  }

  async stop(serverId: string | null, containerId: string): Promise<void> {
    await (await dockerOn(serverId)).stop(containerId);
  }

  async remove(serverId: string | null, containerId: string): Promise<void> {
    await (await dockerOn(serverId)).stopAndRemove(containerId);
  }

  async stats(serverId: string | null, containerId: string): Promise<ContainerStats | null> {
    return (await dockerOn(serverId)).getStats(containerId);
  }
}

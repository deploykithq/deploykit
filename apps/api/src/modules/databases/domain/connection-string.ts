import type { DatabaseType } from "./database.entity";

export interface Connection {
  type: DatabaseType;
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
  replicaSet: boolean;
}

export const connectionString = (connection: Connection): string => {
  const { type, host, port, user, password, database, replicaSet } = connection;
  switch (type) {
    case "postgresql":
      return `postgresql://${user}:${password}@${host}:${port}/${database}`;
    case "mongodb":
      return (
        `mongodb://${user}:${password}@${host}:${port}/${database}` +
        `?authSource=admin${replicaSet ? "&replicaSet=rs0" : ""}`
      );
    case "mysql":
    case "mariadb":
      return `mysql://${user}:${password}@${host}:${port}/${database}`;
    case "redis":
      return `redis://${host}:${port}`;
  }
};

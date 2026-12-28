import type { DatabaseType } from "@/modules/databases/domain/database.entity";

/**
 * How each engine is dumped and restored, as commands for its own container.
 * They read the password from the environment the container was created with,
 * so it never travels. Values come as positional arguments, never as code.
 */

interface TargetI {
  type: DatabaseType;
  user: string;
  database: string;
}

export const DUMP_EXTENSION: Record<DatabaseType, string> = {
  postgresql: "sql.gz",
  mongodb: "archive.gz",
  mysql: "sql.gz",
  mariadb: "sql.gz",
  redis: "rdb",
};

/** MariaDB 11 has only the `mariadb*` names, and MySQL only the `mysql*` ones. */
const SQL_PASSWORD = 'export MYSQL_PWD="${MARIADB_PASSWORD:-$MYSQL_PASSWORD}"';

const MONGO_LOGIN =
  '--username "$MONGO_INITDB_ROOT_USERNAME" --password "$MONGO_INITDB_ROOT_PASSWORD"' +
  " --authenticationDatabase admin";

/** In the volume, so that moving it over the real one is instantaneous. */
const REDIS_STAGED = "/data/dk-restore.rdb";

/** Writes the dump to stdout, and fails if any part of it does. */
export const dumpCommand = ({ type, user, database }: TargetI): string[] => {
  switch (type) {
    case "postgresql":
      return ["pg_dump", "-U", user, "-d", database, "-Z", "6"];
    case "mongodb":
      return ["sh", "-c", `mongodump ${MONGO_LOGIN} --db "$1" --archive --gzip`, "sh", database];
    case "mysql":
    case "mariadb":
      // Without pipefail, a failed dump piped to gzip looks like a good one.
      return [
        "bash",
        "-o",
        "pipefail",
        "-c",
        `${SQL_PASSWORD}
dump=$(command -v mariadb-dump || command -v mysqldump) || { echo "No dump tool" >&2; exit 1; }
"$dump" --single-transaction --no-tablespaces -u "$1" -- "$2" | gzip`,
        "bash",
        user,
        database,
      ];
    case "redis":
      // Asks for a snapshot of its own instead of guessing when BGSAVE is done.
      return [
        "sh",
        "-c",
        `f=$(mktemp) || exit 1
trap 'rm -f "$f"' EXIT
redis-cli --rdb "$f" >&2 && redis-check-rdb "$f" >&2 && cat "$f"`,
      ];
  }
};

/**
 * Keeps stdin in `$f`, and goes on only if all of it arrived. A connection
 * lost halfway looks like the end of the file, and half a dump may be valid.
 */
const receive = (size: number): string => `
f=$(mktemp /tmp/dk-restore.XXXXXX) || exit 1
trap 'rm -f "$f" "$f.sql"' EXIT
cat > "$f"
[ "$(wc -c < "$f")" -eq ${size} ] || { echo "The backup did not arrive whole" >&2; exit 1; }
`;

/**
 * Empties the database first: a dump creates its tables, and those already
 * there would keep their data. Runs in the same transaction as the dump.
 */
const EMPTY_POSTGRES = `
SET LOCAL lock_timeout = '30s';
DO $$
DECLARE s name;
BEGIN
  FOR s IN SELECT nspname FROM pg_namespace
    WHERE nspname !~ '^pg_' AND nspname <> 'information_schema'
  LOOP
    EXECUTE format('DROP SCHEMA %I CASCADE', s);
  END LOOP;
END $$;
CREATE SCHEMA public AUTHORIZATION pg_database_owner;
GRANT USAGE ON SCHEMA public TO PUBLIC;
`;

/** Replaces the database with the dump of `size` bytes that comes by stdin. */
export const restoreCommand = ({ type, user, database }: TargetI, size: number): string[] => {
  const script = (code: string, ...values: string[]) => ["sh", "-c", code, "sh", ...values];
  switch (type) {
    case "postgresql":
      return script(
        `${receive(size)}
gunzip -c "$f" > "$f.sql" || exit 1
psql -X -q -v ON_ERROR_STOP=1 --single-transaction -U "$1" -d "$2" -c "$3" -f "$f.sql"`,
        user,
        database,
        EMPTY_POSTGRES,
      );
    case "mongodb":
      return script(
        `${receive(size)}
mongorestore ${MONGO_LOGIN} --archive="$f" --gzip --drop --stopOnError`,
      );
    case "mysql":
    case "mariadb":
      return script(
        `${receive(size)}
gunzip -c "$f" > "$f.sql" || exit 1
${SQL_PASSWORD}
client=$(command -v mariadb || command -v mysql) || { echo "No client" >&2; exit 1; }
"$client" -u "$1" -D "$2" < "$f.sql"`,
        user,
        database,
      );
    case "redis":
      // Only leaves it ready: `REDIS_LOAD` is what replaces the data.
      return script(
        `${receive(size)}
redis-check-rdb "$f" >&2 || exit 1
cp "$f" ${REDIS_STAGED}`,
      );
  }
};

/**
 * Redis reads its file only when it starts, and writes its memory over it when
 * it is stopped. So the file is replaced and Redis told to exit without saving,
 * at once. Its container ends too, so the exit code of this says nothing.
 */
export const REDIS_LOAD = [
  "sh",
  "-c",
  `mv ${REDIS_STAGED} /data/dump.rdb && redis-cli SHUTDOWN NOSAVE`,
];

/** Succeeds once Redis has loaded its data. */
export const REDIS_READY = [
  "sh",
  "-c",
  'for i in $(seq 1 240); do [ "$(redis-cli ping 2>/dev/null)" = PONG ] && exit 0; sleep 1; done; exit 1',
];

/**
 * Tries for a while: on first boot the entrypoint writes the key file and
 * creates the users before mongod answers, which can take 15-20 seconds. An
 * old volume may hold a replica set already.
 */
export const INITIATE_REPLICA_SET = [
  "bash",
  "-c",
  `for i in $(seq 1 15); do
  mongosh -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" \\
    --authenticationDatabase admin --quiet \\
    --eval "try { rs.status() } catch (e) { rs.initiate() }" && exit 0
  sleep 3
done
exit 1`,
];

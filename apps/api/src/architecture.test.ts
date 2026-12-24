import { readdirSync, readFileSync } from "fs";
import { dirname, join, relative, resolve } from "path";

import { describe, expect, it } from "vitest";

/**
 * The dependency rule of the modules: `infrastructure` → `application` →
 * `domain`, never the other way. The two inner layers import nothing but each
 * other and their `shared/` counterparts: no package, no `lib/`, no `db/`, not
 * even a type.
 */

const SRC = import.meta.dirname;

const posix = (path: string) => path.replaceAll("\\", "/");

/** `["modules/projects", "domain"]` or `["shared", "domain"]`, if it is in a layer. */
const placeOf = (path: string) =>
  /^(modules\/[^/]+|shared)\/(domain|application|infrastructure)\//.exec(path)?.slice(1, 3);

/** Everything a file imports or re-exports, relative paths resolved from `src/`. */
const importsOf = (file: string, source: string): string[] =>
  [
    ...source.matchAll(
      /(?:^|\n)\s*(?:import|export)\s+(?:[^"';]*?\sfrom\s+)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g,
    ),
  ].map(([, from, dynamic]) => {
    const target = (from ?? dynamic)!;
    return target.startsWith(".")
      ? posix(relative(SRC, resolve(SRC, dirname(file), target)))
      : target;
  });

const ALLOWED: Record<string, string[]> = {
  domain: ["domain"],
  application: ["domain", "application"],
};

const violations = (file: string, source: string): string[] => {
  const [owner, layer] = placeOf(file) ?? [];
  const allowed = ALLOWED[layer ?? ""];
  if (!allowed) return [];

  return importsOf(file, source)
    .filter((target) => {
      const [targetOwner, targetLayer] = placeOf(target) ?? [];
      const reachable = targetOwner === owner || targetOwner === "shared";
      return !reachable || !allowed.includes(targetLayer!);
    })
    .map((target) => `${file} → ${target}`);
};

const sourceFiles = ["modules", "shared"].flatMap((root) =>
  readdirSync(join(SRC, root), { recursive: true, encoding: "utf8" })
    .map((path) => posix(join(root, path)))
    .filter((path) => path.endsWith(".ts") && !path.endsWith(".test.ts")),
);

describe("the dependency rule", () => {
  it("holds in every module", () => {
    expect(sourceFiles.length).toBeGreaterThan(0);
    expect(
      sourceFiles.flatMap((file) => violations(file, readFileSync(join(SRC, file), "utf8"))),
    ).toEqual([]);
  });

  it("catches what it is meant to catch", () => {
    const handler = "modules/x/application/commands/do-x.handler.ts";
    const bad = (line: string, file = handler) => violations(file, line).length > 0;
    expect(bad(`import { eq } from "drizzle-orm";`)).toBe(true);
    expect(bad(`import {\n  TRPCError,\n} from "@trpc/server";`)).toBe(true);
    expect(bad(`import type { UserT } from "../../../../db/schema/index";`)).toBe(true);
    expect(bad(`import { r } from "../../infrastructure/x.repository";`)).toBe(true);
    expect(bad(`const d = await import("../../../../services/docker");`)).toBe(true);
    expect(bad(`import "../../../../lib/redis";`)).toBe(true);
    expect(bad(`import { Y } from "../../../y/domain/y.entity";`)).toBe(true);
    expect(bad(`import type { Q } from "../application/q";`, "modules/x/domain/x.ts")).toBe(true);

    expect(bad(`import { X } from "../../domain/x.entity";`)).toBe(false);
    expect(bad(`import { DomainError } from "../../../../shared/domain/errors";`)).toBe(false);
    expect(bad(`import { eq } from "drizzle-orm";`, "modules/x/infrastructure/x.ts")).toBe(false);
  });
});

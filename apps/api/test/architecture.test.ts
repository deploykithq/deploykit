import { readdirSync, readFileSync } from "fs";
import { dirname, join, relative, resolve } from "path";

import { describe, expect, it } from "vitest";

/**
 * The dependency rule of the modules: `infrastructure` → `application` →
 * `domain`, never the other way. The two inner layers import nothing but each
 * other and their `shared/` counterparts: no package, no `db/`, not
 * even a type.
 */

const SRC = join(import.meta.dirname, "../src");

const posix = (path: string) => path.replaceAll("\\", "/");

/** `["modules/projects", "domain"]` or `["shared", "domain"]`, if it is in a layer. */
const placeOf = (path: string) =>
  /^(modules\/[^/]+|shared)\/(domain|application|infrastructure)\//.exec(path)?.slice(1, 3);

/** Everything a file imports or re-exports; what is ours, as its path from `src/`. */
const importsOf = (file: string, source: string): string[] =>
  [
    ...source.matchAll(
      /(?:^|\n)\s*(?:import|export)\s+(?:[^"';]*?\sfrom\s+)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g,
    ),
  ].map(([, from, dynamic]) => {
    const target = (from ?? dynamic)!;
    if (target.startsWith("@/")) return target.slice(2);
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

const sourceFiles = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .map(posix)
  .filter((path) => path.endsWith(".ts"));

/**
 * A module is used through its `<name>.api.ts`, or `<name>.module.ts` by those
 * who put things together: never through its insides. `shared/` uses none.
 */
const trespasses = (file: string, source: string): string[] => {
  const moduleOf = (path: string) => /^modules\/([^/]+)\//.exec(path)?.[1];
  const isRoot = !file.startsWith("modules/") || file.endsWith(".module.ts");
  return importsOf(file, source)
    .filter((target) => {
      const owner = moduleOf(target);
      if (!owner || owner === moduleOf(file)) return false;
      if (file.startsWith("shared/")) return true;
      const door = `modules/${owner}/${owner}`;
      return target !== `${door}.api` && !(isRoot && target === `${door}.module`);
    })
    .map((target) => `${file} → ${target}`);
};

describe("the dependency rule", () => {
  it("holds in every module", () => {
    expect(sourceFiles.length).toBeGreaterThan(0);
    expect(
      sourceFiles.flatMap((file) => violations(file, readFileSync(join(SRC, file), "utf8"))),
    ).toEqual([]);
  });

  it("has a place for everything: a module or `shared/`", () => {
    // No `services/`, `lib/` or `utils/`: what does not say whose it is ends up
    // belonging to nobody.
    const places = /^(modules|shared|db|routers)\/|^(index|trpc)\.ts$/;
    expect(sourceFiles.filter((file) => !places.test(file))).toEqual([]);
  });

  it("keeps `shared/` in layers, and `infrastructure/` in subjects", () => {
    const loose = sourceFiles.filter((file) => file.startsWith("shared/") && !placeOf(file));
    expect(loose).toEqual([]);
  });

  it("lets nobody into the insides of a module", () => {
    expect(
      sourceFiles.flatMap((file) => trespasses(file, readFileSync(join(SRC, file), "utf8"))),
    ).toEqual([]);

    const bad = (file: string, target: string) =>
      trespasses(file, `import { x } from "${target}";`).length > 0;
    const adapter = "modules/x/infrastructure/runtime/a.ts";
    expect(bad(adapter, "../../../y/infrastructure/runtime/b")).toBe(true);
    expect(bad(adapter, "../../../y/y.module")).toBe(true);
    expect(bad("db/a.ts", "../modules/y/domain/y")).toBe(true);
    expect(bad("shared/infrastructure/a.ts", "../../modules/y/y.api")).toBe(true);

    expect(bad(adapter, "@/modules/y/infrastructure/runtime/b")).toBe(true);
    expect(bad(adapter, "@/modules/y/y.module")).toBe(true);
    expect(bad("shared/infrastructure/a.ts", "@/modules/y/y.api")).toBe(true);

    expect(bad(adapter, "@/modules/y/y.api")).toBe(false);
    expect(bad(adapter, "../../../y/y.api")).toBe(false);
    expect(bad(adapter, "./b")).toBe(false);
    expect(bad("modules/x/x.module.ts", "../y/y.module")).toBe(false);
    expect(bad("index.ts", "./modules/y/y.module")).toBe(false);
  });

  it("is written with `@/`, or `./` for what is in the same folder", () => {
    const elsewhere = (source: string) =>
      [
        ...source.matchAll(
          /(?:\bfrom|\bimport|\bimport\(|ock\()\s*["'](\.\.\/[^"']*|\.\/[^"']*\/[^"']*)["']/g,
        ),
      ].map(([, target]) => target);
    expect(
      sourceFiles.flatMap((file) =>
        elsewhere(readFileSync(join(SRC, file), "utf8")).map((target) => `${file} → ${target}`),
      ),
    ).toEqual([]);
    expect(elsewhere(`import { x } from "../x";\nexport * from "./a/b";`)).toHaveLength(2);
    expect(elsewhere(`import { x } from "@/x";\nimport "./b";`)).toEqual([]);
  });

  it("catches what it is meant to catch", () => {
    const handler = "modules/x/application/commands/do-x.handler.ts";
    const bad = (line: string, file = handler) => violations(file, line).length > 0;
    expect(bad(`import { eq } from "drizzle-orm";`)).toBe(true);
    expect(bad(`import {\n  TRPCError,\n} from "@trpc/server";`)).toBe(true);
    expect(bad(`import type { UserT } from "../../../../db/schema/index";`)).toBe(true);
    expect(bad(`import { r } from "../../infrastructure/x.repository";`)).toBe(true);
    expect(bad(`const d = await import("../../../../db/index");`)).toBe(true);
    expect(bad(`import "../../../../db/index";`)).toBe(true);
    expect(bad(`import { Y } from "../../../y/domain/y.entity";`)).toBe(true);
    expect(bad(`import { Y } from "@/modules/y/domain/y.entity";`)).toBe(true);
    expect(bad(`import { r } from "@/modules/x/infrastructure/x.repository";`)).toBe(true);
    expect(bad(`import type { UserT } from "@/db/schema/index";`)).toBe(true);
    expect(bad(`import type { Q } from "../application/q";`, "modules/x/domain/x.ts")).toBe(true);

    expect(bad(`import { X } from "../../domain/x.entity";`)).toBe(false);
    expect(bad(`import { X } from "@/modules/x/domain/x.entity";`)).toBe(false);
    expect(bad(`import { DomainError } from "@/shared/domain/errors";`)).toBe(false);
    expect(bad(`import { DomainError } from "../../../../shared/domain/errors";`)).toBe(false);
    expect(bad(`import { eq } from "drizzle-orm";`, "modules/x/infrastructure/x.ts")).toBe(false);
  });
});

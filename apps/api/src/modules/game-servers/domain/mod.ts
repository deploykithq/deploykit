import { DomainError } from "../../../shared/domain/errors";

export type ModSource = "modrinth" | "curseforge" | "steam-workshop";
export type ModKind = "mod" | "plugin" | "modpack";

/** A mod a server wants. Its image installs it when the changes are applied. */
export interface Mod {
  id: string;
  gameServerId: string;
  source: ModSource;
  projectId: string;
  slug: string | null;
  name: string;
  iconUrl: string | null;
  kind: "mod" | "plugin";
  /** Null for Workshop items, which cannot be pinned. */
  versionId: string | null;
  versionLabel: string | null;
  enabled: boolean;
  addedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface Modpack {
  source: ModSource;
  projectId: string;
  slug: string | null;
  name: string;
  iconUrl: string | null;
  versionId: string;
  versionLabel: string;
  gameVersion: string | null;
  loader: string | null;
}

/** A mod or modpack as its catalogue describes it. */
export interface ModProject {
  source: ModSource;
  projectId: string;
  slug: string | null;
  name: string;
  summary: string;
  iconUrl: string | null;
  author: string | null;
  downloads: number;
  url: string;
  kind: ModKind;
  installable: boolean;
  reason?: string;
}

export interface ModVersion {
  id: string;
  label: string;
  gameVersions: string[];
  loaders: string[];
  publishedAt: string;
  type: "release" | "beta" | "alpha";
}

/** What a server can take. */
export interface ModFilter {
  loaders: string[] | null;
  kind: ModKind;
  gameVersion: string | null;
}

/** The Workshop always serves an item's latest upload. */
export const canPin = (source: ModSource): boolean => source !== "steam-workshop";

/** Catalogues list the newest first. */
export const newestVersion = (versions: ModVersion[]): ModVersion | undefined =>
  versions.find((v) => v.type === "release") ?? versions[0];

/** The wanted version if it fits the server, or the newest one. */
export const pickVersion = (
  versions: ModVersion[],
  wanted: string | undefined,
  name: string,
  filter: ModFilter,
): ModVersion => {
  if (wanted) {
    const hit = versions.find((v) => v.id === wanted);
    if (hit) return hit;
    throw new DomainError("BAD_REQUEST", `That version of ${name} does not fit this server`);
  }
  const newest = newestVersion(versions);
  if (newest) return newest;
  const what = [filter.loaders?.[0], filter.gameVersion].filter(Boolean).join(" ");
  throw new DomainError("BAD_REQUEST", `No version of ${name} works with ${what || "this server"}`);
};

export const pinTo = (version: ModVersion) => ({
  versionId: version.id,
  versionLabel: version.label.slice(0, 200),
});

export const createMod = (
  gameServerId: string,
  project: ModProject,
  version: ModVersion,
  kind: ModKind,
  addedBy: string,
): Mod => {
  const now = new Date();
  return {
    id: crypto.randomUUID(),
    gameServerId,
    source: project.source,
    projectId: project.projectId,
    slug: project.slug,
    name: project.name.slice(0, 200),
    iconUrl: project.iconUrl?.slice(0, 1000) ?? null,
    kind: kind === "plugin" ? "plugin" : "mod",
    ...pinTo(version),
    ...(canPin(project.source) ? {} : { versionId: null }),
    enabled: true,
    addedBy,
    createdAt: now,
    updatedAt: now,
  };
};

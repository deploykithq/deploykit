import { z } from "zod";

export const listInstallationsDto = z.object({ projectId: z.string().uuid() });

export const listRepositoriesDto = listInstallationsDto.extend({
  installationId: z.string().uuid(),
});

export const listBranchesDto = listRepositoriesDto.extend({
  repoFullName: z
    .string()
    .max(255)
    // Anchored: it goes into the path of a request to GitHub.
    .regex(/^[\w.-]+\/[\w.-]+$/, "Expected owner/repo"),
});

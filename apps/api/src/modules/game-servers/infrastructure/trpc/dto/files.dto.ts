import { z } from "zod";

export const pathDto = z.object({
  id: z.string().uuid(),
  volume: z.string().min(1).max(32),
  path: z.string().max(1024),
});
export const writeFileDto = pathDto.extend({ content: z.string().max(1024 * 1024) });
export const makeDirectoryDto = pathDto.extend({ name: z.string().min(1).max(255) });
export const renamePathDto = pathDto.extend({ to: z.string().min(1).max(1024) });

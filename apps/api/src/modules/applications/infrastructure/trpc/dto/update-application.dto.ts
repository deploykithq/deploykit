import {
  BuildType,
  DOCKERFILE_PATH_REGEX,
  HTTP_PATH_REGEX,
  RELATIVE_PATH_REGEX,
  repositoryUrlSchema,
  SourceType,
} from "@deploykit/shared";
import { z } from "zod";

import { byIdDto } from "./application-id.dto";

export const updateApplicationDto = byIdDto.extend({
  name: z.string().min(1).max(100).optional(),
  sourceType: SourceType.optional(),
  repositoryUrl: repositoryUrlSchema.optional(),
  branch: z.string().max(100).optional(),
  buildType: BuildType.optional(),
  dockerfilePath: z
    .string()
    .max(255)
    .regex(DOCKERFILE_PATH_REGEX, "Invalid Dockerfile path")
    .optional(),
  startCommand: z.string().max(500).nullable().optional(),
  port: z.number().int().min(1).max(65535).optional(),
  serverId: z.string().uuid().nullable().optional(),
  sourceToken: z.string().max(500).nullable().optional(),
  webhookSecret: z.string().min(16).max(200).nullable().optional(),
  // GitHub App connection. Null on either field disconnects.
  githubInstallationId: z.string().uuid().nullable().optional(),
  githubRepoId: z.number().int().positive().nullable().optional(),
  commitStatusEnabled: z.boolean().optional(),
  rootDirectory: z
    .string()
    .max(255)
    .regex(RELATIVE_PATH_REGEX, "Invalid root directory")
    .nullable()
    .optional(),
  volumes: z.array(z.string().max(500)).max(20).nullable().optional(),
  // Resources
  cpuLimit: z.number().int().min(100).max(8000).nullable().optional(),
  memoryLimit: z.number().int().min(64).max(32768).nullable().optional(),
  replicas: z.number().int().min(1).max(10).optional(),
  // Autoscaling
  autoscaleEnabled: z.boolean().optional(),
  autoscaleMin: z.number().int().min(1).max(10).optional(),
  autoscaleMax: z.number().int().min(1).max(10).optional(),
  autoscaleCpuTarget: z.number().int().min(10).max(100).nullable().optional(),
  autoscaleMemTarget: z.number().int().min(10).max(100).nullable().optional(),
  autoscaleCooldown: z.number().int().min(30).max(3600).optional(),
  // Health check
  healthCheckType: z.enum(["http", "tcp", "none"]).optional(),
  healthCheckPath: z
    .string()
    .max(255)
    .regex(HTTP_PATH_REGEX, "Invalid health check path")
    .optional(),
  healthCheckTimeout: z.number().int().min(1).max(60).optional(),
  healthCheckInterval: z.number().int().min(1).max(60).optional(),
  healthCheckRetries: z.number().int().min(1).max(20).optional(),
  healthCheckRequired: z.boolean().optional(),
  // Preview deployments
  previewEnabled: z.boolean().optional(),
  previewDomain: z.string().max(255).nullable().optional(),
  // Public status page visibility
  statusPageVisible: z.boolean().optional(),
  // Image vulnerability scanning (null = inherit global default)
  scanEnabled: z.boolean().nullable().optional(),
});

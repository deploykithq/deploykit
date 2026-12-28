import { DomainError } from "@/shared/domain/errors";
import { assertCanOperate } from "@/shared/domain/project-role";
import { canHaveCertificate, createStackDomain } from "@/modules/compose/domain/stack-domain";
import { Stack } from "@/modules/compose/domain/stack.entity";

import type { AuditLog } from "@/shared/application/audit.port";
import type { SecretBox } from "@/shared/domain/secret-box";
import type { ComposeFiles } from "@/modules/compose/domain/compose-files";
import type { Hostnames } from "@/modules/compose/domain/hostnames";
import type { StackAccess } from "@/modules/compose/domain/stack-access";
import type { StackDomainRepository } from "@/modules/compose/domain/stack-domain.repository";
import type { StackRepository } from "@/modules/compose/domain/stack.repository";
import type {
  ResolvedTemplate,
  Template,
  TemplateCatalog,
} from "@/modules/compose/domain/template-catalog";
import type { StackLauncher } from "@/modules/compose/application/stack-launcher";
import type { DeployTemplateCommand, DeployTemplateInput } from "./deploy-template.command";

export interface DeployedTemplate {
  composeServiceId: string;
  projectId: string;
  name: string;
  deploymentId: string;
  domains: { host: string; https: boolean }[];
  /** Shown this once: from now on they exist only sealed. */
  secrets: Record<string, string>;
}

export class DeployTemplateHandler {
  constructor(
    private readonly access: StackAccess,
    private readonly stacks: StackRepository,
    private readonly domains: StackDomainRepository,
    private readonly files: ComposeFiles,
    private readonly templates: TemplateCatalog,
    private readonly hostnames: Hostnames,
    private readonly secrets: SecretBox,
    private readonly launcher: StackLauncher,
    private readonly audit: AuditLog<"compose.create", "compose">,
  ) {}

  async execute({ actor, input }: DeployTemplateCommand): Promise<DeployedTemplate> {
    assertCanOperate(await this.access.roleIn(actor.user, input.projectId));
    const template = await this.templates.find(input.templateId);
    if (!template) throw new DomainError("NOT_FOUND", "Template not found");

    const resolved = template.resolve(await this.domainFor(template, input));
    this.assertRoutable(template, resolved);

    const stack = Stack.create(
      { ...input, composeFile: template.composeFile },
      {
        templateId: template.id,
        templateVersion: template.version,
        sealedEnvironment: this.secrets.sealEnvironment(resolved.environment),
        mounts: resolved.mounts,
      },
    );
    const domains = resolved.domains.map(({ service, host, port, path }) =>
      createStackDomain(stack.id, {
        serviceName: service,
        domain: host,
        port,
        path,
        https: canHaveCertificate(host),
      }),
    );
    await this.stacks.save(stack);
    await this.domains.add(domains);

    await this.audit.record(actor, {
      action: "compose.create",
      resourceType: "compose",
      resourceId: stack.id,
      resourceName: stack.name,
      metadata: {
        projectId: stack.projectId,
        sourceType: "template",
        templateId: template.id,
      },
    });

    const deploymentId = await this.launcher.launch(stack, "up");
    return {
      composeServiceId: stack.id,
      projectId: stack.projectId,
      name: stack.name,
      deploymentId,
      domains: domains.map(({ domain, https }) => ({ host: domain, https })),
      secrets: resolved.secrets,
    };
  }

  private async domainFor(template: Template, input: DeployTemplateInput): Promise<string> {
    if (input.domain !== undefined) return input.domain;
    // A template that routes nothing does without one.
    if (!template.isRouted) return "";
    return this.hostnames.generate(input.name, input.serverId);
  }

  private assertRoutable(template: Template, resolved: ResolvedTemplate): void {
    const services = this.files.servicesOf(template.composeFile);
    for (const { service } of resolved.domains) {
      if (!services.includes(service)) {
        throw new DomainError(
          "BAD_REQUEST",
          `Template routes to service "${service}", which its Compose file does not define`,
        );
      }
    }
  }
}

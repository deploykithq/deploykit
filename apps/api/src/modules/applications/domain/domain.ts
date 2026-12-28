/** A hostname routed to an application. */
export interface Domain {
  id: string;
  applicationId: string;
  domain: string;
  port: number;
  https: boolean;
  certificateResolver: string | null;
  createdAt: Date;
}

export const createDomain = (
  input: Pick<Domain, "applicationId" | "domain" | "port" | "https">,
): Domain => ({
  ...input,
  id: crypto.randomUUID(),
  certificateResolver: "letsencrypt",
  createdAt: new Date(),
});

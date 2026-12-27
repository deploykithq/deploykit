/** What GitHub says of one account that installed an App. */
export interface InstallationFacts {
  /** GitHub's own number for it. */
  installationId: number;
  accountLogin: string;
  accountType: string | null;
  accountId: number | null;
  /** Whether it reaches "all" repositories or only "selected" ones. */
  repositorySelection: string | null;
  suspendedAt: Date | null;
}

export interface Installation extends InstallationFacts {
  id: string;
  /** The App it was made through, by our id. */
  githubAppId: string;
  createdAt: Date;
  updatedAt: Date;
}

export type PublicInstallation = Pick<
  Installation,
  "id" | "installationId" | "accountLogin" | "accountType" | "repositorySelection"
> & {
  suspended: boolean;
  /** Where an admin adds or removes its repositories. */
  settingsUrl: string;
};

export const toPublicInstallation = (installation: Installation): PublicInstallation => ({
  id: installation.id,
  installationId: installation.installationId,
  accountLogin: installation.accountLogin,
  accountType: installation.accountType,
  repositorySelection: installation.repositorySelection,
  suspended: !!installation.suspendedAt,
  settingsUrl: `https://github.com/settings/installations/${installation.installationId}`,
});

export const toDate = (value: string | undefined): Date | undefined =>
  value ? new Date(value) : undefined;

/** Port: who may see how a service is doing. */
export interface ServiceAccess {
  /** Whether they are in its project. False as well if there is no such service. */
  canView(user: { id: string; role: string }, serviceId: string): Promise<boolean>;
}

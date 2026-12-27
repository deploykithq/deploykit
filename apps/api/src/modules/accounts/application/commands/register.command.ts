export class RegisterCommand {
  constructor(
    public readonly ip: string,
    public readonly email: string,
    public readonly password: string,
  ) {}
}

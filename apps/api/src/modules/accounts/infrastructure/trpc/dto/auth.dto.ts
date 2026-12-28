import { z } from "zod";

const newPassword = z.string().min(8);

export const registerDto = z.object({ email: z.string().email(), password: newPassword });
export const loginDto = z.object({ email: z.string().email(), password: z.string() });
export const refreshTokenDto = z.object({ refreshToken: z.string() });
export const changePasswordDto = z.object({ currentPassword: z.string(), newPassword });
/** Nothing else: a role here would let anyone become an admin. */
export const updateProfileDto = z.object({ email: z.string().email() });

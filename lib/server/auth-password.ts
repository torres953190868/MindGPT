import { z } from "zod";

export const AUTH_PASSWORD_MIN_LENGTH = 8;
export const AUTH_PASSWORD_MAX_LENGTH = 128;
export const AUTH_ACCOUNT_NAME_MIN_LENGTH = 3;
export const AUTH_ACCOUNT_NAME_MAX_LENGTH = 32;
export const INTERNAL_ACCOUNT_EMAIL_DOMAIN = "users.branchmind.invalid";

export const emailSchema = z.string().trim().email().max(320).toLowerCase();
export const passwordSchema = z.string().min(AUTH_PASSWORD_MIN_LENGTH).max(AUTH_PASSWORD_MAX_LENGTH);
const commonPasswords = new Set([
  "password",
  "password1",
  "password123",
  "passw0rd",
  "qwerty",
  "qwerty123",
  "qwertyuiop",
  "123456",
  "1234567",
  "12345678",
  "123456789",
  "1234567890",
  "111111",
  "11111111",
  "00000000",
  "123123123",
  "123321",
  "654321",
  "abc123",
  "abc12345",
  "iloveyou",
  "letmein",
  "welcome",
  "monkey",
  "dragon",
  "sunshine",
  "football",
  "baseball",
  "princess",
  "admin123",
  "login123",
  "whatever",
  "trustno1",
  "starwars",
  "1q2w3e4r",
  "1qaz2wsx",
  "zxcvbnm",
  "qazwsx",
  "asdfghjk",
  "ashley",
  "michael",
  "shadow",
  "superman",
  "master",
  "welcome1",
  "changeme",
  "88888888",
  "66666666",
  "a1234567",
  "woaini1314",
  "5201314520",
  "qq123456",
  "aa123456",
  "woaini520",
  "5201314",
  "1314520",
  "123456a",
  "a123456",
  "qwe123456",
  "123qwe",
  "abc123456",
  "666888",
  "888888",
  "666666",
  "520520",
  "iloveyou1",
]);
export const PASSWORD_TOO_WEAK_MESSAGE =
  "Password is too common. Choose a less predictable password.";
export const newPasswordSchema = passwordSchema.superRefine((password, context) => {
  const normalized = password.toLowerCase();
  const characters = [...password];
  if (
    commonPasswords.has(normalized) ||
    (characters.length > 0 &&
      characters.every(
        (character) => character.toLowerCase() === characters[0].toLowerCase(),
      ))
  ) {
    context.addIssue({
      code: "custom",
      message: PASSWORD_TOO_WEAK_MESSAGE,
    });
  }
});
export const authNextSchema = z.string().trim().max(2048).optional();
export const accountNameSchema = z
  .string()
  .trim()
  .min(AUTH_ACCOUNT_NAME_MIN_LENGTH)
  .max(AUTH_ACCOUNT_NAME_MAX_LENGTH)
  .regex(/^[a-z0-9._-]+$/i, {
    message: "Account name can only include letters, numbers, dots, underscores, and hyphens.",
  })
  .toLowerCase();
export const signInAccountNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(320)
  .toLowerCase()
  .superRefine((accountName, context) => {
    if (emailSchema.safeParse(accountName).success) return;
    if (accountNameSchema.safeParse(accountName).success) return;

    context.addIssue({
      code: "custom",
      message: "Account name must be a valid username or email address.",
    });
  });

export const signInAuthSchema = z.object({
  accountName: signInAccountNameSchema,
  password: passwordSchema,
  next: authNextSchema,
});

export const signUpAuthSchema = z.object({
  accountName: accountNameSchema,
  password: newPasswordSchema,
  next: authNextSchema,
}).superRefine(({ accountName, password }, context) => {
  if (accountName.toLowerCase() === password.toLowerCase()) {
    context.addIssue({
      code: "custom",
      path: ["password"],
      message: PASSWORD_TOO_WEAK_MESSAGE,
    });
  }
});

export const updatePasswordSchema = z.object({
  currentPassword: z.string().max(AUTH_PASSWORD_MAX_LENGTH).optional(),
  password: newPasswordSchema,
  next: authNextSchema,
});

export function userHasPasswordIdentity(user: {
  app_metadata?: Record<string, unknown> | null;
  identities?: Array<{ provider?: string }> | null;
}) {
  const providers = user.app_metadata?.providers;
  return (
    (Array.isArray(providers) && providers.includes("email")) ||
    Boolean(user.identities?.some((identity) => identity.provider === "email"))
  );
}

export function buildInternalAccountEmail(accountName: string) {
  return `${accountName.trim().toLowerCase()}@${INTERNAL_ACCOUNT_EMAIL_DOMAIN}`;
}

export function getAuthEmailForAccountName(accountName: string) {
  const parsedEmail = emailSchema.safeParse(accountName);
  if (parsedEmail.success) return parsedEmail.data;
  return buildInternalAccountEmail(accountName);
}

export function isInternalAccountEmail(email: string | null | undefined) {
  return Boolean(
    email?.trim().toLowerCase().endsWith(`@${INTERNAL_ACCOUNT_EMAIL_DOMAIN}`),
  );
}

type SupabaseUserAccountIdentity = {
  email?: string | null;
  user_metadata?: Record<string, unknown> | null;
};

export function getSupabaseUserPublicEmail(user: SupabaseUserAccountIdentity) {
  const email = user.email?.trim() || null;
  return isInternalAccountEmail(email) ? null : email;
}

export function getSupabaseUserAccountName(user: SupabaseUserAccountIdentity) {
  const metadataAccountName = user.user_metadata?.account_name;
  if (typeof metadataAccountName === "string" && metadataAccountName.trim()) {
    return metadataAccountName.trim().toLowerCase();
  }

  const email = user.email?.trim() || null;
  if (!email) return null;
  if (!isInternalAccountEmail(email)) return email;

  return email.slice(0, -1 * (`@${INTERNAL_ACCOUNT_EMAIL_DOMAIN}`).length);
}

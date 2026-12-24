import type { NextRequest } from "next/server";
import { sanitizeAuthNext } from "@/lib/server/auth-redirect";
import {
  getAuthEmailForAccountName,
  signUpAuthSchema,
} from "@/lib/server/auth-password";
import { tryMigrateAnonymousDataToUser } from "@/lib/server/account-migration";
import { HttpError, jsonWithSession } from "@/lib/server/http";
import { enforceAuthRateLimits, handleAuthRoute } from "@/lib/server/auth-route";
import { getClientIp } from "@/lib/server/rate-limit";
import {
  createSupabaseCookieClient,
  getSupabaseAdminClient,
} from "@/lib/supabase/server";
import { parseJsonBody } from "@/lib/server/validation";

function getAuthCreateErrorField(error: unknown, field: "code" | "message") {
  if (!error || typeof error !== "object") return null;
  const value = (error as Record<string, unknown>)[field];
  return typeof value === "string" ? value.toLowerCase() : null;
}

function isAccountAlreadyRegisteredError(error: unknown) {
  const code = getAuthCreateErrorField(error, "code");
  const message = getAuthCreateErrorField(error, "message");
  const text = [code, message].filter(Boolean).join(" ");

  return (
    text.includes("already") ||
    text.includes("exists") ||
    text.includes("email_exists") ||
    text.includes("user_already_exists")
  );
}

export async function POST(request: NextRequest) {
  return handleAuthRoute(request, async (session) => {
    const { accountName, password, next } = await parseJsonBody(
      request,
      signUpAuthSchema,
      { maxBytes: 8 * 1024 },
    );
    await enforceAuthRateLimits([
      {
        action: "auth-sign-up-ip",
        key: getClientIp(request),
        limit: 5,
        windowMs: 60 * 60_000,
      },
    ]);
    const authEmail = getAuthEmailForAccountName(accountName);
    const adminSupabase = getSupabaseAdminClient();
    const { data: createdData, error: createError } =
      await adminSupabase.auth.admin.createUser({
        email: authEmail,
        password,
        email_confirm: true,
        user_metadata: { account_name: accountName },
      });

    if (createError || !createdData.user) {
      if (isAccountAlreadyRegisteredError(createError)) {
        throw new HttpError("Account name is already taken.", {
          code: "ACCOUNT_NAME_TAKEN",
          expose: true,
          status: 409,
        });
      }

      throw new HttpError("Unable to create account. Please try again.", {
        code: "SIGN_UP_FAILED",
        expose: true,
        status: 400,
      });
    }

    const supabase = await createSupabaseCookieClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: authEmail,
      password,
    });

    if (error || !data.user) {
      try {
        const { error: deleteError } =
          await adminSupabase.auth.admin.deleteUser(createdData.user.id);
        if (deleteError) {
          console.error("Failed to delete account after sign-in failed.", deleteError);
        }
      } catch (deleteError) {
        console.error("Failed to delete account after sign-in failed.", deleteError);
      }
      throw new HttpError("Account was created, but sign-in failed.", {
        code: "SIGN_IN_AFTER_SIGN_UP_FAILED",
        status: 502,
      });
    }

    const migration = await tryMigrateAnonymousDataToUser(session.id, data.user.id);

    return jsonWithSession(
      {
        ok: true,
        accountName,
        next: sanitizeAuthNext(next),
        migration,
      },
      session,
    );
  });
}

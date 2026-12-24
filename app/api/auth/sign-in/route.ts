import type { NextRequest } from "next/server";
import { sanitizeAuthNext } from "@/lib/server/auth-redirect";
import {
  getAuthEmailForAccountName,
  signInAuthSchema,
} from "@/lib/server/auth-password";
import { isSupabaseUserEmailConfirmed } from "@/lib/server/auth";
import { tryMigrateAnonymousDataToUser } from "@/lib/server/account-migration";
import { HttpError, jsonWithSession } from "@/lib/server/http";
import { enforceAuthRateLimits, handleAuthRoute } from "@/lib/server/auth-route";
import { getClientIp } from "@/lib/server/rate-limit";
import { createSupabaseCookieClient } from "@/lib/supabase/server";
import { parseJsonBody } from "@/lib/server/validation";

export async function POST(request: NextRequest) {
  return handleAuthRoute(request, async (session) => {
    const { accountName, password, next } = await parseJsonBody(
      request,
      signInAuthSchema,
      { maxBytes: 8 * 1024 },
    );
    const authEmail = getAuthEmailForAccountName(accountName);
    await enforceAuthRateLimits([
      {
        action: "auth-sign-in-ip",
        key: getClientIp(request),
        limit: 20,
        windowMs: 10 * 60_000,
      },
      {
        action: "auth-sign-in-account",
        key: authEmail,
        limit: 10,
        windowMs: 15 * 60_000,
      },
    ]);
    const supabase = await createSupabaseCookieClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: authEmail,
      password,
    });

    if (error || !data.user || !isSupabaseUserEmailConfirmed(data.user)) {
      throw new HttpError(
        "Invalid account name or password.",
        {
          code: "SIGN_IN_FAILED",
          expose: true,
          status: 401,
        },
      );
    }

    const migration = await tryMigrateAnonymousDataToUser(session.id, data.user.id);

    return jsonWithSession(
      {
        ok: true,
        next: sanitizeAuthNext(next),
        migration,
      },
      session,
    );
  });
}

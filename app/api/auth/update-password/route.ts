import type { NextRequest } from "next/server";
import { sanitizeAuthNext } from "@/lib/server/auth-redirect";
import {
  updatePasswordSchema,
  userHasPasswordIdentity,
} from "@/lib/server/auth-password";
import { HttpError, jsonWithSession } from "@/lib/server/http";
import { enforceAuthRateLimits, handleAuthRoute } from "@/lib/server/auth-route";
import {
  createSupabaseCookieClient,
  createSupabaseEphemeralAuthClient,
} from "@/lib/supabase/server";
import { parseJsonBody } from "@/lib/server/validation";

export async function POST(request: NextRequest) {
  return handleAuthRoute(request, async (session) => {
    const { currentPassword, password, next } = await parseJsonBody(
      request,
      updatePasswordSchema,
      { maxBytes: 8 * 1024 },
    );
    const supabase = await createSupabaseCookieClient();
    const { data: userData, error: userError } = await supabase.auth.getUser();

    if (userError || !userData.user) {
      throw new HttpError("You need to sign in to do that.", {
        code: "AUTH_REQUIRED",
        expose: true,
        status: 401,
      });
    }

    const user = userData.user;
    await enforceAuthRateLimits([
      {
        action: "auth-update-password-user",
        key: user.id,
        limit: 5,
        windowMs: 15 * 60_000,
      },
    ]);

    if (userHasPasswordIdentity(user)) {
      if (!currentPassword) {
        throw new HttpError("Current password is required.", {
          code: "CURRENT_PASSWORD_REQUIRED",
          expose: true,
          status: 400,
        });
      }
      const ephemeralSupabase = createSupabaseEphemeralAuthClient();
      const { error: currentPasswordError } =
        await ephemeralSupabase.auth.signInWithPassword({
          email: user.email ?? "",
          password: currentPassword,
        });
      if (currentPasswordError) {
        throw new HttpError("Current password is incorrect.", {
          code: "CURRENT_PASSWORD_INVALID",
          expose: true,
          status: 403,
        });
      }
      if (currentPassword === password) {
        throw new HttpError("New password must be different from the current password.", {
          code: "PASSWORD_UNCHANGED",
          expose: true,
          status: 400,
        });
      }
    } else {
      const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
      const claims = claimsData?.claims;
      const amr = claims?.amr;
      const authTimestamps = Array.isArray(amr)
        ? amr.flatMap((entry) =>
            typeof entry === "object" &&
            entry !== null &&
            "timestamp" in entry &&
            typeof entry.timestamp === "number" &&
            Number.isFinite(entry.timestamp)
              ? [entry.timestamp]
              : [],
          )
        : [];
      const authenticatedAt =
        Array.isArray(amr) && amr.length > 0 && authTimestamps.length === amr.length
          ? Math.max(...authTimestamps) * 1_000
          : Number.NaN;
      const timeSinceAuthentication = Date.now() - authenticatedAt;
      if (
        claimsError ||
        claims?.sub !== user.id ||
        !Number.isFinite(authenticatedAt) ||
        timeSinceAuthentication < 0 ||
        timeSinceAuthentication > 10 * 60_000
      ) {
        throw new HttpError("Please sign in again before setting a password.", {
          code: "REAUTH_REQUIRED",
          expose: true,
          status: 403,
        });
      }
    }

    const { error } = await supabase.auth.updateUser({ password });
    if (error) {
      throw new HttpError("Unable to update password.", {
        code: "PASSWORD_UPDATE_FAILED",
        expose: true,
        status: 400,
      });
    }

    let otherSessionsRevoked = false;
    try {
      const { error: signOutError } = await supabase.auth.signOut({ scope: "others" });
      otherSessionsRevoked = !signOutError;
      if (signOutError) {
        console.error("Unable to revoke other sessions after password update.", signOutError);
      }
    } catch (signOutError) {
      console.error("Unable to revoke other sessions after password update.", signOutError);
    }

    return jsonWithSession(
      {
        ok: true,
        next: sanitizeAuthNext(next),
        otherSessionsRevoked,
      },
      session,
    );
  });
}

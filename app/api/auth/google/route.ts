import type { NextRequest } from "next/server";
import { z } from "zod";
import { buildAuthCallbackUrl } from "@/lib/server/auth-redirect";
import { HttpError, jsonWithSession } from "@/lib/server/http";
import { enforceAuthRateLimits, handleAuthRoute } from "@/lib/server/auth-route";
import { getClientIp } from "@/lib/server/rate-limit";
import { createSupabaseCookieClient } from "@/lib/supabase/server";
import { parseJsonBody } from "@/lib/server/validation";

const googleAuthSchema = z.object({
  next: z.string().trim().max(2048).optional(),
});

export async function POST(request: NextRequest) {
  return handleAuthRoute(request, async (session) => {
    const { next } = await parseJsonBody(request, googleAuthSchema, {
      maxBytes: 4 * 1024,
    });
    await enforceAuthRateLimits([
      {
        action: "auth-google-ip",
        key: getClientIp(request),
        limit: 20,
        windowMs: 10 * 60_000,
      },
    ]);
    const supabase = await createSupabaseCookieClient();
    const redirectTo = buildAuthCallbackUrl(request.url, next);
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo },
    });

    if (error || !data.url) {
      throw new HttpError("Unable to start Google sign-in.", {
        code: "GOOGLE_AUTH_FAILED",
        status: 502,
      });
    }

    return jsonWithSession({ url: data.url }, session);
  });
}

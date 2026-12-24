import type { NextRequest } from "next/server";
import { HttpError, jsonWithSession, safeErrorWithSession } from "@/lib/server/http";
import { assertValidRequestOrigin } from "@/lib/server/security";
import { getOrCreateSession, type BranchMindSession } from "@/lib/server/session";
import {
  checkKeyedRateLimitAsync,
  type KeyedRateLimitOptions,
} from "@/lib/server/rate-limit";

export class AuthRateLimitError extends HttpError {
  retryAfterSeconds: number;

  constructor(retryAfterSeconds: number) {
    super("Too many requests.", {
      code: "TOO_MANY_REQUESTS",
      expose: true,
      status: 429,
    });
    this.name = "AuthRateLimitError";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export async function enforceAuthRateLimits(checks: KeyedRateLimitOptions[]) {
  for (const check of checks) {
    const result = await checkKeyedRateLimitAsync(check);
    if (!result.allowed) {
      throw new AuthRateLimitError(result.retryAfterSeconds);
    }
  }
}

export async function handleAuthRoute(
  request: NextRequest,
  handler: (session: BranchMindSession) => Promise<Response>,
) {
  const session = getOrCreateSession(request);

  try {
    assertValidRequestOrigin(request, {
      allowMissingOrigin: process.env.NODE_ENV !== "production",
    });
    return await handler(session);
  } catch (error) {
    if (error instanceof AuthRateLimitError) {
      return jsonWithSession(
        { error: "Too many requests." },
        session,
        {
          status: 429,
          headers: { "Retry-After": String(error.retryAfterSeconds) },
        },
      );
    }
    return safeErrorWithSession(error, session);
  }
}

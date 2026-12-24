import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildAuthCallbackUrl,
  sanitizeAuthNext,
} from "@/lib/server/auth-redirect";

const createSupabaseCookieClientMock = vi.hoisted(() => vi.fn());
const createSupabaseEphemeralAuthClientMock = vi.hoisted(() => vi.fn());
const getSupabaseAdminClientMock = vi.hoisted(() => vi.fn());
const hasSupabaseServerConfigMock = vi.hoisted(() => vi.fn());
const signInWithOAuthMock = vi.hoisted(() => vi.fn());
const signInWithPasswordMock = vi.hoisted(() => vi.fn());
const ephemeralSignInWithPasswordMock = vi.hoisted(() => vi.fn());
const createUserMock = vi.hoisted(() => vi.fn());
const deleteUserMock = vi.hoisted(() => vi.fn());
const updateUserMock = vi.hoisted(() => vi.fn());
const signOutMock = vi.hoisted(() => vi.fn());
const getUserMock = vi.hoisted(() => vi.fn());
const getClaimsMock = vi.hoisted(() => vi.fn());
const exchangeCodeForSessionMock = vi.hoisted(() => vi.fn());
const tryMigrateAnonymousDataToUserMock = vi.hoisted(() => vi.fn());
const authOriginEnvKeys = [
  "APP_ORIGIN",
  "NEXT_PUBLIC_APP_ORIGIN",
  "SITE_URL",
  "NEXT_PUBLIC_SITE_URL",
  "VERCEL_URL",
  "VERCEL_BRANCH_URL",
];
const originalAuthOriginEnv = new Map(
  authOriginEnvKeys.map((key) => [key, process.env[key]]),
);

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseCookieClient: createSupabaseCookieClientMock,
  createSupabaseEphemeralAuthClient: createSupabaseEphemeralAuthClientMock,
  getSupabaseAdminClient: getSupabaseAdminClientMock,
  hasSupabaseServerConfig: hasSupabaseServerConfigMock,
}));

vi.mock("@/lib/server/account-migration", () => ({
  tryMigrateAnonymousDataToUser: tryMigrateAnonymousDataToUserMock,
}));

function createJsonRequest(
  url: string,
  body: Record<string, unknown>,
  headers: Record<string, string> = {},
) {
  return new NextRequest(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: new URL(url).origin,
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  for (const key of authOriginEnvKeys) delete process.env[key];
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const key of authOriginEnvKeys) {
    const value = originalAuthOriginEnv.get(key);
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
});

describe("auth redirects", () => {
  it("accepts relative app paths and rejects external URLs", () => {
    expect(sanitizeAuthNext("/projects")).toBe("/projects");
    expect(sanitizeAuthNext("/reader?document=doc_1#page-2")).toBe(
      "/reader?document=doc_1#page-2",
    );
    expect(sanitizeAuthNext("projects")).toBe("/projects");
    expect(sanitizeAuthNext("https://attacker.example/projects")).toBe("/projects");
    expect(sanitizeAuthNext("//attacker.example/projects")).toBe("/projects");
    expect(sanitizeAuthNext("/\\attacker.example/projects")).toBe("/projects");
  });

  it("builds a same-site callback URL with sanitized next", () => {
    const callbackUrl = new URL(
      buildAuthCallbackUrl("https://branchmind.example/api/auth/sign-in", "/reader"),
    );

    expect(callbackUrl.origin).toBe("https://branchmind.example");
    expect(callbackUrl.pathname).toBe("/auth/callback");
    expect(callbackUrl.searchParams.get("next")).toBe("/reader");
  });

  it("prefers the configured app origin for callback URLs", () => {
    process.env.APP_ORIGIN = "https://app.branchmind.example";

    const callbackUrl = new URL(
      buildAuthCallbackUrl("http://127.0.0.1:3002/api/auth/google", "/projects"),
    );

    expect(callbackUrl.origin).toBe("https://app.branchmind.example");
    expect(callbackUrl.pathname).toBe("/auth/callback");
    expect(callbackUrl.searchParams.get("next")).toBe("/projects");
  });

  it("accepts Vercel host env vars without a protocol", () => {
    process.env.VERCEL_URL = "branchmind-preview.vercel.app";

    const callbackUrl = new URL(
      buildAuthCallbackUrl("http://127.0.0.1:3002/api/auth/google", "/projects"),
    );

    expect(callbackUrl.origin).toBe("https://branchmind-preview.vercel.app");
    expect(callbackUrl.pathname).toBe("/auth/callback");
  });
});

describe("auth routes", () => {
  beforeEach(() => {
    vi.resetModules();
    createSupabaseCookieClientMock.mockReset();
    createSupabaseEphemeralAuthClientMock.mockReset();
    getSupabaseAdminClientMock.mockReset();
    hasSupabaseServerConfigMock.mockReset();
    signInWithOAuthMock.mockReset();
    signInWithPasswordMock.mockReset();
    ephemeralSignInWithPasswordMock.mockReset();
    createUserMock.mockReset();
    deleteUserMock.mockReset();
    updateUserMock.mockReset();
    signOutMock.mockReset();
    getUserMock.mockReset();
    getClaimsMock.mockReset();
    exchangeCodeForSessionMock.mockReset();
    tryMigrateAnonymousDataToUserMock.mockReset();
    tryMigrateAnonymousDataToUserMock.mockResolvedValue({
      ok: true,
      projectsUpdated: 0,
      documentsUpdated: 0,
      skipped: true,
    });
    hasSupabaseServerConfigMock.mockReturnValue(true);
    createSupabaseCookieClientMock.mockResolvedValue({
      auth: {
        signInWithOAuth: signInWithOAuthMock,
        signInWithPassword: signInWithPasswordMock,
        updateUser: updateUserMock,
        getUser: getUserMock,
        getClaims: getClaimsMock,
        signOut: signOutMock,
        exchangeCodeForSession: exchangeCodeForSessionMock,
      },
    });
    createSupabaseEphemeralAuthClientMock.mockReturnValue({
      auth: { signInWithPassword: ephemeralSignInWithPasswordMock },
    });
    getSupabaseAdminClientMock.mockReturnValue({
      auth: {
        admin: {
          createUser: createUserMock,
          deleteUser: deleteUserMock,
        },
      },
    });
  });

  it("creates a username account, signs in, and migrates anonymous browser data", async () => {
    const anonymousSessionId = "anon_session_12345678901234567890";
    createUserMock.mockResolvedValue({
      data: { user: { id: "created_user" } },
      error: null,
    });
    signInWithPasswordMock.mockResolvedValue({
      data: {
        user: {
          id: "created_user",
          email: "learner-1@users.branchmind.invalid",
          email_confirmed_at: "2026-05-16T00:00:00.000Z",
          user_metadata: { account_name: "learner-1" },
        },
      },
      error: null,
    });
    tryMigrateAnonymousDataToUserMock.mockResolvedValue({
      ok: true,
      projectsUpdated: 1,
      documentsUpdated: 2,
      skipped: false,
    });
    const { POST } = await import("@/app/api/auth/sign-up/route");

    const response = await POST(
      createJsonRequest(
        "https://branchmind.example/api/auth/sign-up",
        {
          accountName: "Learner-1",
          password: "correct horse battery",
          next: "/projects",
        },
        { Cookie: `branchmind_session=${anonymousSessionId}` },
      ),
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      ok: true,
      accountName: "learner-1",
      next: "/projects",
      migration: { ok: true, projectsUpdated: 1, documentsUpdated: 2 },
    });
    expect(createUserMock).toHaveBeenCalledWith({
      email: "learner-1@users.branchmind.invalid",
      password: "correct horse battery",
      email_confirm: true,
      user_metadata: { account_name: "learner-1" },
    });
    expect(signInWithPasswordMock).toHaveBeenCalledWith({
      email: "learner-1@users.branchmind.invalid",
      password: "correct horse battery",
    });
    expect(tryMigrateAnonymousDataToUserMock).toHaveBeenCalledWith(
      anonymousSessionId,
      "created_user",
    );
  });

  it("rejects email-formatted password sign-ups", async () => {
    const { POST } = await import("@/app/api/auth/sign-up/route");

    const response = await POST(
      createJsonRequest("https://branchmind.example/api/auth/sign-up", {
        accountName: "Learner@Example.com",
        password: "correct horse battery",
        next: "/projects",
      }),
    );
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.error.code).toBe("VALIDATION_FAILED");
    expect(createUserMock).not.toHaveBeenCalled();
  });

  it("reports taken account names during sign-up", async () => {
    createUserMock.mockResolvedValue({
      data: { user: null },
      error: {
        code: "email_exists",
        message: "A user with this email address has already been registered",
        status: 422,
      },
    });
    const { POST } = await import("@/app/api/auth/sign-up/route");

    const response = await POST(
      createJsonRequest("https://branchmind.example/api/auth/sign-up", {
        accountName: "learner-1",
        password: "correct horse battery",
        next: "/projects",
      }),
    );
    const body = await response.json();

    expect(response.status).toBe(409);
    expect(body.error).toMatchObject({
      code: "ACCOUNT_NAME_TAKEN",
      message: "Account name is already taken.",
    });
    expect(signInWithPasswordMock).not.toHaveBeenCalled();
  });

  it("rejects common passwords and passwords equal to the account name", async () => {
    const { POST } = await import("@/app/api/auth/sign-up/route");

    for (const [accountName, password] of [
      ["learner-1", "password1"],
      ["abcdefgh", "ABCDEFGH"],
      ["learner-1", "88888888"],
      ["learner-1", "AAAAAAAA"],
    ]) {
      const response = await POST(
        createJsonRequest("https://branchmind.example/api/auth/sign-up", {
          accountName,
          password,
        }),
      );
      const body = await response.json();

      expect(response.status).toBe(400);
      expect(body.error.code).toBe("PASSWORD_TOO_WEAK");
    }
    expect(createUserMock).not.toHaveBeenCalled();
  });

  it("deletes a created user when sign-in after sign-up fails", async () => {
    createUserMock.mockResolvedValue({
      data: { user: { id: "created_user" } },
      error: null,
    });
    signInWithPasswordMock.mockResolvedValue({
      data: { user: null },
      error: new Error("sign-in failed"),
    });
    deleteUserMock.mockResolvedValue({ error: new Error("delete failed") });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { POST } = await import("@/app/api/auth/sign-up/route");

    const response = await POST(
      createJsonRequest("https://branchmind.example/api/auth/sign-up", {
        accountName: "learner-1",
        password: "an uncommon phrase",
      }),
    );
    const body = await response.json();

    expect(response.status).toBe(502);
    expect(body.error.code).toBe("SIGN_IN_AFTER_SIGN_UP_FAILED");
    expect(deleteUserMock).toHaveBeenCalledWith("created_user");
    expect(errorSpy).toHaveBeenCalledWith(
      "Failed to delete account after sign-in failed.",
      expect.any(Error),
    );
  });

  it("signs in with password and migrates anonymous browser data", async () => {
    const anonymousSessionId = "anon_session_12345678901234567890";
    signInWithPasswordMock.mockResolvedValue({
      data: {
        user: {
          id: "user_password",
          email: "learner@example.com",
          email_confirmed_at: "2026-05-16T00:00:00.000Z",
        },
      },
      error: null,
    });
    tryMigrateAnonymousDataToUserMock.mockResolvedValue({
      ok: true,
      projectsUpdated: 1,
      documentsUpdated: 2,
      skipped: false,
    });
    const { POST } = await import("@/app/api/auth/sign-in/route");

    const response = await POST(
      createJsonRequest(
        "https://branchmind.example/api/auth/sign-in",
        {
          accountName: "Learner@Example.com",
          password: "correct horse battery",
          next: "/reader",
        },
        { Cookie: `branchmind_session=${anonymousSessionId}` },
      ),
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      ok: true,
      next: "/reader",
      migration: { ok: true, projectsUpdated: 1, documentsUpdated: 2 },
    });
    expect(signInWithPasswordMock).toHaveBeenCalledWith({
      email: "learner@example.com",
      password: "correct horse battery",
    });
    expect(tryMigrateAnonymousDataToUserMock).toHaveBeenCalledWith(
      anonymousSessionId,
      "user_password",
    );
  });

  it("maps username sign-ins to an internal Supabase auth email", async () => {
    signInWithPasswordMock.mockResolvedValue({
      data: {
        user: {
          id: "user_username",
          email: "learner-1@users.branchmind.invalid",
          email_confirmed_at: "2026-05-16T00:00:00.000Z",
          user_metadata: { account_name: "learner-1" },
        },
      },
      error: null,
    });
    const { POST } = await import("@/app/api/auth/sign-in/route");

    const response = await POST(
      createJsonRequest("https://branchmind.example/api/auth/sign-in", {
        accountName: "Learner-1",
        password: "correct horse battery",
      }),
    );

    expect(response.status).toBe(200);
    expect(signInWithPasswordMock).toHaveBeenCalledWith({
      email: "learner-1@users.branchmind.invalid",
      password: "correct horse battery",
    });
  });

  it("allows existing users to sign in with a common password", async () => {
    signInWithPasswordMock.mockResolvedValue({
      data: {
        user: {
          id: "user_weak_password",
          email: "learner@example.com",
          email_confirmed_at: "2026-05-16T00:00:00.000Z",
        },
      },
      error: null,
    });
    const { POST } = await import("@/app/api/auth/sign-in/route");

    const response = await POST(
      createJsonRequest("https://branchmind.example/api/auth/sign-in", {
        accountName: "learner@example.com",
        password: "password1",
      }),
    );

    expect(response.status).toBe(200);
    expect(signInWithPasswordMock).toHaveBeenCalledWith({
      email: "learner@example.com",
      password: "password1",
    });
  });

  it("enforces sign-in account limits across session cookies and user agents", async () => {
    signInWithPasswordMock.mockResolvedValue({
      data: {
        user: {
          id: "user_limit",
          email: "learner@example.com",
          email_confirmed_at: "2026-05-16T00:00:00.000Z",
        },
      },
      error: null,
    });
    const { POST } = await import("@/app/api/auth/sign-in/route");
    const responses: Response[] = [];

    for (let index = 0; index < 11; index += 1) {
      responses.push(
        await POST(
          createJsonRequest(
            "https://branchmind.example/api/auth/sign-in",
            {
              accountName: "learner@example.com",
              password: "correct horse battery",
            },
            {
              Cookie: `branchmind_session=branchmind_session_${String(index).padStart(4, "0")}`,
              "User-Agent": `auth-test-agent-${index}`,
              "x-forwarded-for": "198.51.100.10",
            },
          ),
        ),
      );
    }

    expect(responses.slice(0, 10).every((response) => response.status === 200)).toBe(true);
    expect(responses[10].status).toBe(429);
    expect(responses[10].headers.get("Retry-After")).toBeTruthy();
    expect(signInWithPasswordMock).toHaveBeenCalledTimes(10);
  });

  it("enforces the sign-in IP limit across distinct accounts", async () => {
    signInWithPasswordMock.mockResolvedValue({
      data: {
        user: {
          id: "user_ip_limit",
          email: "learner@example.com",
          email_confirmed_at: "2026-05-16T00:00:00.000Z",
        },
      },
      error: null,
    });
    const { POST } = await import("@/app/api/auth/sign-in/route");
    const responses: Response[] = [];

    for (let index = 0; index < 21; index += 1) {
      responses.push(
        await POST(
          createJsonRequest(
            "https://branchmind.example/api/auth/sign-in",
            {
              accountName: `learner-${index}@example.com`,
              password: "correct horse battery",
            },
            { "x-forwarded-for": "198.51.100.20" },
          ),
        ),
      );
    }

    expect(responses.slice(0, 20).every((response) => response.status === 200)).toBe(true);
    expect(responses[20].status).toBe(429);
    expect(signInWithPasswordMock).toHaveBeenCalledTimes(20);
  });

  it("rejects unverified password sign-ins without migrating data", async () => {
    signInWithPasswordMock.mockResolvedValue({
      data: {
        user: {
          id: "user_unverified",
          email: "learner@example.com",
          email_confirmed_at: null,
        },
      },
      error: null,
    });
    const { POST } = await import("@/app/api/auth/sign-in/route");

    const response = await POST(
      createJsonRequest("https://branchmind.example/api/auth/sign-in", {
        accountName: "learner@example.com",
        password: "correct horse battery",
      }),
    );
    const body = await response.json();

    expect(response.status).toBe(401);
    expect(body.error.code).toBe("SIGN_IN_FAILED");
    expect(tryMigrateAnonymousDataToUserMock).not.toHaveBeenCalled();
  });

  it("reports old email accounts with the email as the account name", async () => {
    getUserMock.mockResolvedValue({
      data: {
        user: {
          id: "user_email",
          email: "learner@example.com",
          email_confirmed_at: "2026-05-16T00:00:00.000Z",
          user_metadata: {},
        },
      },
      error: null,
    });
    const { GET } = await import("@/app/api/auth/session/route");

    const response = await GET(
      new NextRequest("https://branchmind.example/api/auth/session"),
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.user).toMatchObject({
      id: "user_email",
      email: "learner@example.com",
      accountName: "learner@example.com",
    });
  });

  it("reports username accounts without leaking their internal auth email", async () => {
    getUserMock.mockResolvedValue({
      data: {
        user: {
          id: "user_username",
          email: "learner-1@users.branchmind.invalid",
          email_confirmed_at: "2026-05-16T00:00:00.000Z",
          user_metadata: { account_name: "learner-1" },
        },
      },
      error: null,
    });
    const { GET } = await import("@/app/api/auth/session/route");

    const response = await GET(
      new NextRequest("https://branchmind.example/api/auth/session"),
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.user).toMatchObject({
      id: "user_username",
      email: null,
      accountName: "learner-1",
    });
  });

  it("requires an authenticated user before updating a password", async () => {
    getUserMock.mockResolvedValue({ data: { user: null }, error: null });
    const { POST } = await import("@/app/api/auth/update-password/route");

    const response = await POST(
      createJsonRequest("https://branchmind.example/api/auth/update-password", {
        password: "new correct horse",
      }),
    );
    const body = await response.json();

    expect(response.status).toBe(401);
    expect(body.error.code).toBe("AUTH_REQUIRED");
  });

  it("requires and verifies the current password for password identities", async () => {
    getUserMock.mockResolvedValue({
      data: {
        user: {
          id: "user_password",
          email: "learner@example.com",
          app_metadata: { providers: ["email"] },
        },
      },
      error: null,
    });
    const { POST } = await import("@/app/api/auth/update-password/route");

    const missingCurrentResponse = await POST(
      createJsonRequest("https://branchmind.example/api/auth/update-password", {
        password: "new uncommon phrase",
      }),
    );
    const missingCurrentBody = await missingCurrentResponse.json();
    expect(missingCurrentResponse.status).toBe(400);
    expect(missingCurrentBody.error.code).toBe("CURRENT_PASSWORD_REQUIRED");

    ephemeralSignInWithPasswordMock.mockResolvedValue({
      data: { user: null },
      error: new Error("invalid password"),
    });
    const invalidCurrentResponse = await POST(
      createJsonRequest("https://branchmind.example/api/auth/update-password", {
        currentPassword: "wrong password",
        password: "new uncommon phrase",
      }),
    );
    const invalidCurrentBody = await invalidCurrentResponse.json();
    expect(invalidCurrentResponse.status).toBe(403);
    expect(invalidCurrentBody.error.code).toBe("CURRENT_PASSWORD_INVALID");
    expect(updateUserMock).not.toHaveBeenCalled();
  });

  it("rejects an unchanged password and updates a new password while revoking other sessions", async () => {
    getUserMock.mockResolvedValue({
      data: {
        user: {
          id: "user_password",
          email: "learner@example.com",
          app_metadata: { providers: ["email"] },
        },
      },
      error: null,
    });
    ephemeralSignInWithPasswordMock.mockResolvedValue({
      data: { user: { id: "user_password" } },
      error: null,
    });
    updateUserMock.mockResolvedValue({ data: { user: { id: "user_password" } }, error: null });
    signOutMock.mockResolvedValue({ error: null });
    const { POST } = await import("@/app/api/auth/update-password/route");

    const unchangedResponse = await POST(
      createJsonRequest("https://branchmind.example/api/auth/update-password", {
        currentPassword: "existing password",
        password: "existing password",
      }),
    );
    const unchangedBody = await unchangedResponse.json();
    expect(unchangedResponse.status).toBe(400);
    expect(unchangedBody.error.code).toBe("PASSWORD_UNCHANGED");

    const response = await POST(
      createJsonRequest("https://branchmind.example/api/auth/update-password", {
        currentPassword: "existing password",
        password: "new uncommon phrase",
        next: "/projects",
      }),
    );
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      ok: true,
      next: "/projects",
      otherSessionsRevoked: true,
    });
    expect(updateUserMock).toHaveBeenCalledWith({ password: "new uncommon phrase" });
    expect(signOutMock).toHaveBeenCalledWith({ scope: "others" });
  });

  it("does not fail a password update when revoking other sessions throws", async () => {
    getUserMock.mockResolvedValue({
      data: {
        user: {
          id: "user_password",
          email: "learner@example.com",
          app_metadata: { providers: ["email"] },
        },
      },
      error: null,
    });
    ephemeralSignInWithPasswordMock.mockResolvedValue({
      data: { user: { id: "user_password" } },
      error: null,
    });
    updateUserMock.mockResolvedValue({ data: { user: { id: "user_password" } }, error: null });
    signOutMock.mockRejectedValue(new Error("revocation failed"));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { POST } = await import("@/app/api/auth/update-password/route");

    const response = await POST(
      createJsonRequest("https://branchmind.example/api/auth/update-password", {
        currentPassword: "existing password",
        password: "new uncommon phrase",
      }),
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.otherSessionsRevoked).toBe(false);
    expect(signOutMock).toHaveBeenCalledWith({ scope: "others" });
    expect(errorSpy).toHaveBeenCalledWith(
      "Unable to revoke other sessions after password update.",
      expect.any(Error),
    );
  });

  it("allows OAuth-only users to set a password after recent sign-in", async () => {
    getUserMock.mockResolvedValue({
      data: {
        user: {
          id: "user_oauth",
          email: "learner@example.com",
          app_metadata: { providers: ["google"] },
          identities: [{ provider: "google" }],
        },
      },
      error: null,
    });
    getClaimsMock.mockResolvedValue({
      data: {
        claims: {
          sub: "user_oauth",
          amr: [
            {
              method: "oauth",
              timestamp: Math.floor((Date.now() - 5 * 60_000) / 1_000),
            },
          ],
        },
      },
      error: null,
    });
    updateUserMock.mockResolvedValue({ data: { user: { id: "user_oauth" } }, error: null });
    signOutMock.mockResolvedValue({ error: null });
    const { POST } = await import("@/app/api/auth/update-password/route");

    const response = await POST(
      createJsonRequest("https://branchmind.example/api/auth/update-password", {
        password: "new uncommon phrase",
      }),
    );

    expect(response.status).toBe(200);
    expect(createSupabaseEphemeralAuthClientMock).not.toHaveBeenCalled();
    expect(updateUserMock).toHaveBeenCalledWith({ password: "new uncommon phrase" });
  });

  it("requires OAuth-only users to reauthenticate after stale session authentication", async () => {
    getUserMock.mockResolvedValue({
      data: {
        user: {
          id: "user_oauth",
          email: "learner@example.com",
          app_metadata: { providers: ["google"] },
          identities: [{ provider: "google" }],
        },
      },
      error: null,
    });
    getClaimsMock.mockResolvedValue({
      data: {
        claims: {
          sub: "user_oauth",
          amr: [
            {
              method: "oauth",
              timestamp: Math.floor((Date.now() - 11 * 60_000) / 1_000),
            },
          ],
        },
      },
      error: null,
    });
    const { POST } = await import("@/app/api/auth/update-password/route");

    const response = await POST(
      createJsonRequest("https://branchmind.example/api/auth/update-password", {
        password: "new uncommon phrase",
      }),
    );
    const body = await response.json();

    expect(response.status).toBe(403);
    expect(body.error.code).toBe("REAUTH_REQUIRED");
    expect(updateUserMock).not.toHaveBeenCalled();
  });

  it("requires reauthentication when the user signed in recently on another session", async () => {
    getUserMock.mockResolvedValue({
      data: {
        user: {
          id: "user_oauth",
          email: "learner@example.com",
          app_metadata: { providers: ["google"] },
          identities: [{ provider: "google" }],
          last_sign_in_at: new Date(Date.now() - 2 * 60_000).toISOString(),
        },
      },
      error: null,
    });
    getClaimsMock.mockResolvedValue({
      data: {
        claims: {
          sub: "user_oauth",
          amr: [
            {
              method: "oauth",
              timestamp: Math.floor((Date.now() - 11 * 60_000) / 1_000),
            },
          ],
        },
      },
      error: null,
    });
    const { POST } = await import("@/app/api/auth/update-password/route");

    const response = await POST(
      createJsonRequest("https://branchmind.example/api/auth/update-password", {
        password: "new uncommon phrase",
      }),
    );
    const body = await response.json();

    expect(response.status).toBe(403);
    expect(body.error.code).toBe("REAUTH_REQUIRED");
    expect(updateUserMock).not.toHaveBeenCalled();
  });

  it("requires reauthentication when the verified claims belong to another user", async () => {
    getUserMock.mockResolvedValue({
      data: {
        user: {
          id: "user_oauth",
          email: "learner@example.com",
          app_metadata: { providers: ["google"] },
          identities: [{ provider: "google" }],
        },
      },
      error: null,
    });
    getClaimsMock.mockResolvedValue({
      data: {
        claims: {
          sub: "different_user",
          amr: [
            {
              method: "oauth",
              timestamp: Math.floor((Date.now() - 2 * 60_000) / 1_000),
            },
          ],
        },
      },
      error: null,
    });
    const { POST } = await import("@/app/api/auth/update-password/route");

    const response = await POST(
      createJsonRequest("https://branchmind.example/api/auth/update-password", {
        password: "new uncommon phrase",
      }),
    );
    const body = await response.json();

    expect(response.status).toBe(403);
    expect(body.error.code).toBe("REAUTH_REQUIRED");
    expect(updateUserMock).not.toHaveBeenCalled();
  });

  it.each([
    ["missing", undefined],
    ["string-only", ["oauth"]],
  ])("requires reauthentication when claims.amr is %s", async (_, amr) => {
    getUserMock.mockResolvedValue({
      data: {
        user: {
          id: "user_oauth",
          email: "learner@example.com",
          app_metadata: { providers: ["google"] },
          identities: [{ provider: "google" }],
        },
      },
      error: null,
    });
    getClaimsMock.mockResolvedValue({
      data: {
        claims: {
          sub: "user_oauth",
          ...(amr === undefined ? {} : { amr }),
        },
      },
      error: null,
    });
    const { POST } = await import("@/app/api/auth/update-password/route");

    const response = await POST(
      createJsonRequest("https://branchmind.example/api/auth/update-password", {
        password: "new uncommon phrase",
      }),
    );
    const body = await response.json();

    expect(response.status).toBe(403);
    expect(body.error.code).toBe("REAUTH_REQUIRED");
    expect(updateUserMock).not.toHaveBeenCalled();
  });

  it("validates origin and returns the Supabase Google OAuth URL", async () => {
    signInWithOAuthMock.mockResolvedValue({
      data: { url: "https://supabase.branchmind.example/auth/v1/authorize?provider=google" },
      error: null,
    });
    const { POST } = await import("@/app/api/auth/google/route");

    const response = await POST(
      createJsonRequest("https://branchmind.example/api/auth/google", {
        next: "/projects",
      }),
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.url).toBe(
      "https://supabase.branchmind.example/auth/v1/authorize?provider=google",
    );
    expect(createSupabaseCookieClientMock).toHaveBeenCalledOnce();
    expect(signInWithOAuthMock).toHaveBeenCalledWith({
      provider: "google",
      options: {
        redirectTo: expect.any(String),
      },
    });
  });

  it("rejects cross-site Google auth starts", async () => {
    const { POST } = await import("@/app/api/auth/google/route");

    const response = await POST(
      createJsonRequest(
        "https://branchmind.example/api/auth/google",
        { next: "/projects" },
        { Origin: "https://attacker.example" },
      ),
    );
    const body = await response.json();

    expect(response.status).toBe(403);
    expect(body.error.code).toBe("FORBIDDEN_ORIGIN");
    expect(signInWithOAuthMock).not.toHaveBeenCalled();
  });

  it("falls back to projects for unsafe callback next paths", async () => {
    const { GET } = await import("@/app/auth/callback/route");

    const response = await GET(
      new NextRequest(
        "https://branchmind.example/auth/callback?next=https%3A%2F%2Fattacker.example%2Fsteal",
      ),
    );

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://branchmind.example/projects");
    expect(createSupabaseCookieClientMock).not.toHaveBeenCalled();
  });

  it("exchanges callback codes for a Supabase cookie session", async () => {
    exchangeCodeForSessionMock.mockResolvedValue({ error: null });
    const { GET } = await import("@/app/auth/callback/route");

    const response = await GET(
      new NextRequest(
        "https://branchmind.example/auth/callback?code=auth-code&next=%2Freader",
      ),
    );

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://branchmind.example/reader");
    expect(createSupabaseCookieClientMock).toHaveBeenCalledOnce();
    expect(exchangeCodeForSessionMock).toHaveBeenCalledWith("auth-code");
  });

  it("migrates anonymous data after callback code exchange", async () => {
    const anonymousSessionId = "anon_session_12345678901234567890";
    exchangeCodeForSessionMock.mockResolvedValue({
      data: { user: { id: "user_callback" } },
      error: null,
    });
    const { GET } = await import("@/app/auth/callback/route");

    const response = await GET(
      new NextRequest(
        "https://branchmind.example/auth/callback?code=auth-code&next=%2Fprojects",
        { headers: { Cookie: `branchmind_session=${anonymousSessionId}` } },
      ),
    );

    expect(response.status).toBe(307);
    expect(tryMigrateAnonymousDataToUserMock).toHaveBeenCalledWith(
      anonymousSessionId,
      "user_callback",
    );
  });

  it("marks callback redirects when code exchange fails", async () => {
    exchangeCodeForSessionMock.mockResolvedValue({ error: new Error("PKCE failed") });
    const { GET } = await import("@/app/auth/callback/route");

    const response = await GET(
      new NextRequest(
        "https://branchmind.example/auth/callback?code=auth-code&next=%2Freader%3Fdocument%3Ddoc_1",
      ),
    );

    const location = new URL(response.headers.get("location") ?? "");
    expect(response.status).toBe(307);
    expect(location.origin).toBe("https://branchmind.example");
    expect(location.pathname).toBe("/reader");
    expect(location.searchParams.get("document")).toBe("doc_1");
    expect(location.searchParams.get("auth")).toBe("failed");
  });
});

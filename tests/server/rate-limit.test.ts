import type { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  checkRateLimit,
  checkRateLimitAsync,
  getClientIp,
} from "@/lib/server/rate-limit";

const createClientMock = vi.hoisted(() => vi.fn());
const rpcMock = vi.hoisted(() => vi.fn());

vi.mock("@supabase/supabase-js", () => ({
  createClient: createClientMock,
}));

function request(headers: Record<string, string> = {}) {
  return {
    headers: new Headers({
      "user-agent": "vitest",
      ...headers,
    }),
  } as unknown as NextRequest;
}

describe("rate-limit helper", () => {
  beforeEach(() => {
    createClientMock.mockReset();
    rpcMock.mockReset();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("blocks requests after the configured limit until the window resets", () => {
    const options = {
      action: "unit-rate-limit-window",
      sessionId: "session-a",
      limit: 2,
      windowMs: 1_000,
    };

    expect(checkRateLimit(request(), options)).toMatchObject({
      allowed: true,
      retryAfterSeconds: 0,
    });
    expect(checkRateLimit(request(), options)).toMatchObject({
      allowed: true,
      retryAfterSeconds: 0,
    });
    expect(checkRateLimit(request(), options)).toMatchObject({
      allowed: false,
      retryAfterSeconds: 1,
    });

    vi.advanceTimersByTime(1_001);
    expect(checkRateLimit(request(), options)).toMatchObject({
      allowed: true,
      retryAfterSeconds: 0,
    });
  });

  it("keeps separate buckets for sessions and client fingerprints", () => {
    const baseOptions = {
      action: "unit-rate-limit-buckets",
      limit: 1,
      windowMs: 60_000,
    };

    expect(
      checkRateLimit(request({ "x-forwarded-for": "10.0.0.1" }), {
        ...baseOptions,
        sessionId: "session-a",
      }),
    ).toMatchObject({ allowed: true });
    expect(
      checkRateLimit(request({ "x-forwarded-for": "10.0.0.1" }), {
        ...baseOptions,
        sessionId: "session-a",
      }),
    ).toMatchObject({ allowed: false });
    expect(
      checkRateLimit(request({ "x-forwarded-for": "10.0.0.2" }), {
        ...baseOptions,
        sessionId: "session-a",
      }),
    ).toMatchObject({ allowed: true });
    expect(
      checkRateLimit(request({ "x-forwarded-for": "10.0.0.1" }), {
        ...baseOptions,
        sessionId: "session-b",
      }),
    ).toMatchObject({ allowed: true });
  });

  it("shares keyed limits independently of request session and user-agent", async () => {
    vi.resetModules();
    vi.stubEnv("SUPABASE_URL", "https://supabase.example");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role");
    rpcMock
      .mockResolvedValueOnce({
        data: [{ count: 1, reset_at: "2026-01-01T00:01:00.000Z" }],
        error: null,
      })
      .mockResolvedValueOnce({
        data: [{ count: 2, reset_at: "2026-01-01T00:01:00.000Z" }],
        error: null,
      });
    createClientMock.mockReturnValue({ rpc: rpcMock });
    const { checkKeyedRateLimitAsync: checkKeyedLimit } =
      await import("@/lib/server/rate-limit");
    const options = {
      action: "unit-rate-limit-keyed",
      key: "shared-account",
      limit: 1,
      windowMs: 60_000,
    };

    expect(await checkKeyedLimit(options)).toMatchObject({
      allowed: true,
      storage: "supabase",
    });
    expect(await checkKeyedLimit(options)).toMatchObject({
      allowed: false,
      storage: "supabase",
    });
    expect(rpcMock).toHaveBeenNthCalledWith(1, "increment_rate_limit", {
      p_key: expect.any(String),
      p_action: options.action,
      p_session_id: "keyed",
      p_fingerprint: "keyed",
      p_window_ms: options.windowMs,
      p_table: "rate_limits",
    });
    expect(rpcMock.mock.calls[0][1].p_key).toBe(rpcMock.mock.calls[1][1].p_key);
  });

  it("uses the atomic Supabase RPC and respects its count and reset time", async () => {
    vi.resetModules();
    vi.stubEnv("SUPABASE_URL", "https://supabase.example");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role");
    rpcMock
      .mockResolvedValueOnce({
        data: [{ count: 2, reset_at: "2026-01-01T00:01:00.000Z" }],
        error: null,
      })
      .mockResolvedValueOnce({
        data: [{ count: 3, reset_at: "2026-01-01T00:01:00.000Z" }],
        error: null,
      });
    createClientMock.mockReturnValue({ rpc: rpcMock });
    const { checkRateLimitAsync: checkRpcRateLimit } =
      await import("@/lib/server/rate-limit");
    const options = {
      action: "unit-rate-limit-rpc",
      sessionId: "session-rpc",
      limit: 2,
      windowMs: 60_000,
    };

    expect(await checkRpcRateLimit(request(), options)).toMatchObject({
      allowed: true,
      storage: "supabase",
    });
    expect(await checkRpcRateLimit(request(), options)).toMatchObject({
      allowed: false,
      retryAfterSeconds: 60,
      storage: "supabase",
    });
    expect(rpcMock).toHaveBeenCalledWith("increment_rate_limit", {
      p_key: expect.any(String),
      p_action: options.action,
      p_session_id: options.sessionId,
      p_fingerprint: "local:vitest",
      p_window_ms: options.windowMs,
      p_table: "rate_limits",
    });
    expect(rpcMock).toHaveBeenCalledTimes(2);
  });

  it("passes the configured rate-limit table to the atomic Supabase RPC", async () => {
    vi.resetModules();
    vi.stubEnv("SUPABASE_URL", "https://supabase.example");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role");
    vi.stubEnv("RATE_LIMIT_TABLE", "custom_rate_limits");
    rpcMock.mockResolvedValue({
      data: [{ count: 1, reset_at: "2026-01-01T00:01:00.000Z" }],
      error: null,
    });
    createClientMock.mockReturnValue({ rpc: rpcMock });
    const { checkRateLimitAsync: checkRpcRateLimit } =
      await import("@/lib/server/rate-limit");

    await checkRpcRateLimit(request(), {
      action: "unit-rate-limit-custom-table",
      sessionId: "session-custom-table",
      limit: 2,
      windowMs: 60_000,
    });

    expect(rpcMock).toHaveBeenCalledWith("increment_rate_limit", {
      p_key: expect.any(String),
      p_action: "unit-rate-limit-custom-table",
      p_session_id: "session-custom-table",
      p_fingerprint: "local:vitest",
      p_window_ms: 60_000,
      p_table: "custom_rate_limits",
    });
  });

  it("falls back to the in-memory map when the atomic Supabase RPC fails", async () => {
    vi.resetModules();
    vi.stubEnv("SUPABASE_URL", "https://supabase.example");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role");
    rpcMock.mockResolvedValue({
      data: null,
      error: new Error("rpc unavailable"),
    });
    createClientMock.mockReturnValue({ rpc: rpcMock });
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { checkRateLimitAsync: checkRpcRateLimit } =
      await import("@/lib/server/rate-limit");
    const options = {
      action: "unit-rate-limit-rpc-fallback",
      sessionId: "session-rpc",
      limit: 1,
      windowMs: 60_000,
    };

    expect(await checkRpcRateLimit(request(), options)).toMatchObject({
      allowed: true,
      storage: "map",
    });
    expect(await checkRpcRateLimit(request(), options)).toMatchObject({
      allowed: false,
      storage: "map",
    });
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining("in-memory"),
      expect.objectContaining({ reason: "supabase-rpc-failed" }),
    );
  });

  it("resolves client IP from forwarded, real, then unknown headers", () => {
    expect(
      getClientIp(request({ "x-forwarded-for": "10.0.0.1, 10.0.0.2" })),
    ).toBe("10.0.0.1");
    expect(getClientIp(request({ "x-real-ip": "10.0.0.3" }))).toBe("10.0.0.3");
    expect(getClientIp(request())).toBe("unknown");
  });

  it("warns once when Supabase is unavailable and limits fall back to the map", async () => {
    vi.stubEnv("SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    vi.stubEnv("SUPABASE_ANON_KEY", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "");
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const options = {
      action: "unit-rate-limit-fallback",
      sessionId: "session-a",
      limit: 1,
      windowMs: 60_000,
    };

    const first = await checkRateLimitAsync(request(), options);
    const second = await checkRateLimitAsync(request(), options);

    expect(first).toMatchObject({ allowed: true, storage: "map" });
    expect(second).toMatchObject({ allowed: false, storage: "map" });
    expect(warnSpy).toHaveBeenCalledOnce();
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining("in-memory"),
      expect.objectContaining({ reason: "supabase-client-unavailable" }),
    );
  });
});

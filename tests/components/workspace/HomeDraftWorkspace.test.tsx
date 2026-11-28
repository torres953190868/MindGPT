import { screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HomeDraftWorkspace } from "@/components/workspace/HomeDraftWorkspace";
import { HOME_DEMO_DISMISSED_STORAGE_KEY } from "@/lib/home-onboarding-demo";
import { resetAuthStoreForTests } from "@/store/useAuthStore";
import { mockReactFlow } from "../../setup/react-flow";
import { jsonResponse, renderWithProviders } from "../../setup/render";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    prefetch: vi.fn(),
  }),
  usePathname: () => "/",
}));

mockReactFlow();

function mockMatchMedia(reducedMotion: boolean) {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string): MediaQueryList => ({
      matches: query === "(prefers-reduced-motion: reduce)" ? reducedMotion : false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

function mockHomeFetch(sessionBody: {
  configured: boolean;
  user: { id: string; email: string | null; accountName: string | null } | null;
}) {
  const fetchMock = vi.fn((input: RequestInfo | URL) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;

    if (url.includes("/api/auth/session")) {
      return Promise.resolve(jsonResponse(sessionBody));
    }
    if (url.includes("/api/account")) {
      return Promise.resolve(
        jsonResponse({
          plan: "free",
          usage: {
            projects: { used: 0, limit: 5 },
            nodes: { used: 0, limit: 100 },
            documents: { used: 0, limit: 3 },
            aiMessages: { used: 0, limit: 50 },
          },
        }),
      );
    }
    if (url.includes("/api/projects")) {
      return Promise.resolve(jsonResponse({ projects: [] }));
    }
    if (url.includes("/api/chat/models")) {
      return Promise.resolve(jsonResponse({ models: [], defaultSelection: null }));
    }

    return Promise.resolve(jsonResponse({ error: `Unexpected: ${url}` }, { status: 404 }));
  });

  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("HomeDraftWorkspace onboarding demo gating", () => {
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    resetAuthStoreForTests();
    mockMatchMedia(false);
  });

  afterEach(() => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: originalMatchMedia,
    });
  });

  it("auto-plays for first-time anonymous visitors and shows /demo explore link", () => {
    mockHomeFetch({ configured: true, user: null });
    renderWithProviders(<HomeDraftWorkspace />, { language: "en" });

    expect(screen.getByTestId("mind-map")).toHaveAttribute("data-home-demo", "playing");
    expect(screen.queryByTestId("replay-home-demo-button")).not.toBeInTheDocument();

    const exploreLink = screen.getByTestId("home-explore-demo-link");
    expect(exploreLink).toHaveAttribute("href", "/demo");
  });

  it("skips auto-play when previously dismissed and allows on-demand replay", async () => {
    window.localStorage.setItem(HOME_DEMO_DISMISSED_STORAGE_KEY, "1");
    mockHomeFetch({ configured: true, user: null });
    const { user } = renderWithProviders(<HomeDraftWorkspace />, { language: "en" });

    expect(screen.getByTestId("mind-map")).not.toHaveAttribute("data-home-demo");
    const replayButton = screen.getByTestId("replay-home-demo-button");
    expect(replayButton).toBeInTheDocument();

    await user.click(replayButton);

    expect(screen.getByTestId("mind-map")).toHaveAttribute("data-home-demo", "playing");
    expect(screen.queryByTestId("replay-home-demo-button")).not.toBeInTheDocument();
  });

  it("dismisses immediately without requiring a click when session resolves to authenticated", async () => {
    mockHomeFetch({
      configured: true,
      user: { id: "user-1", email: "alice@example.com", accountName: "alice" },
    });
    renderWithProviders(<HomeDraftWorkspace />, { language: "en" });

    await waitFor(() =>
      expect(screen.getByTestId("mind-map")).not.toHaveAttribute("data-home-demo"),
    );
    expect(screen.getByTestId("replay-home-demo-button")).toBeInTheDocument();
  });

  it("persists dismissal to localStorage when the composer receives focus", async () => {
    mockHomeFetch({ configured: true, user: null });
    renderWithProviders(<HomeDraftWorkspace />, { language: "en" });

    expect(screen.getByTestId("mind-map")).toHaveAttribute("data-home-demo", "playing");

    const input = screen.getByTestId("message-instruction-input");
    input.focus();

    await waitFor(() =>
      expect(window.localStorage.getItem(HOME_DEMO_DISMISSED_STORAGE_KEY)).toBe("1"),
    );
    expect(screen.getByTestId("mind-map")).toHaveAttribute("data-home-demo", "closing");
  });

  it("skips auto-play and hides the replay button under prefers-reduced-motion", () => {
    mockMatchMedia(true);
    mockHomeFetch({ configured: true, user: null });
    renderWithProviders(<HomeDraftWorkspace />, { language: "en" });

    expect(screen.getByTestId("mind-map")).not.toHaveAttribute("data-home-demo");
    expect(screen.queryByTestId("replay-home-demo-button")).not.toBeInTheDocument();
    expect(screen.getByTestId("home-explore-demo-link")).toHaveAttribute("href", "/demo");
  });
});

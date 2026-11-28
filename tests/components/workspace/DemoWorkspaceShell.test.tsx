import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DemoWorkspaceShell } from "@/components/workspace/DemoWorkspaceShell";
import { SAMPLE_NODE_IDS, createSampleProject } from "@/lib/sample-project";
import { resetAuthStoreForTests } from "@/store/useAuthStore";
import { mockReactFlow } from "../../setup/react-flow";
import { copy, jsonResponse, renderWithProviders } from "../../setup/render";

const pushMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
    replace: vi.fn(),
    refresh: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    prefetch: vi.fn(),
  }),
  usePathname: () => "/demo",
}));

mockReactFlow();

function mockDemoFetch(sessionBody: {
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

    if (url.includes("/api/chat/models")) {
      return Promise.resolve(jsonResponse({ models: [], defaultSelection: null }));
    }

    return Promise.resolve(
      jsonResponse({ error: `Unexpected request: ${url}` }, { status: 404 }),
    );
  });

  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function getNodeCard(nodeId: string) {
  const card = screen
    .getAllByTestId("branch-node-card")
    .find((element) => element.dataset.nodeId === nodeId);
  if (!card) throw new Error(`Node card ${nodeId} not rendered`);
  return card;
}

function assertNoProjectMutations(fetchMock: ReturnType<typeof vi.fn>) {
  const mutationCalls = fetchMock.mock.calls.filter(([input]) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : (input as Request).url;
    return url.includes("/api/projects") || url.includes("/api/chat") && !url.includes("/api/chat/models");
  });
  expect(mutationCalls).toHaveLength(0);
}

describe("DemoWorkspaceShell", () => {
  beforeEach(() => {
    resetAuthStoreForTests();
    pushMock.mockReset();
  });

  it("renders all 7 sample nodes, the read-only banner, and multi-turn badge", () => {
    mockDemoFetch({ configured: false, user: null });
    renderWithProviders(<DemoWorkspaceShell />, { language: "en" });

    expect(screen.getByTestId("demo-workspace-banner")).toBeInTheDocument();
    expect(screen.getAllByTestId("branch-node-card")).toHaveLength(7);

    const sqrtNodeCard = getNodeCard(SAMPLE_NODE_IDS.sqrtDk);
    expect(within(sqrtNodeCard).getByTestId("branch-node-turn-count")).toHaveTextContent(
      copy.workspace.turnCountShort(2),
    );
  });

  it("displays the selected node's conversation when clicking a node", async () => {
    mockDemoFetch({ configured: false, user: null });
    const sample = createSampleProject("en");
    const { user } = renderWithProviders(<DemoWorkspaceShell />, { language: "en" });

    const sqrtNode = sample.nodes[SAMPLE_NODE_IDS.sqrtDk];
    await user.click(
      await within(getNodeCard(SAMPLE_NODE_IDS.sqrtDk)).findByRole("button", {
        name: copy.workspace.openNode(sqrtNode.title),
      }),
    );

    expect(getNodeCard(SAMPLE_NODE_IDS.sqrtDk)).toHaveAttribute("data-selected", "true");
    const detailPanel = screen.getByTestId("node-detail-panel");
    expect(within(detailPanel).getByRole("heading", { name: sqrtNode.title })).toBeInTheDocument();
    expect(detailPanel).toHaveTextContent("LayerNorm");
  });

  it("toggles folding and expanding a node's descendants in local state", async () => {
    mockDemoFetch({ configured: false, user: null });
    const sample = createSampleProject("en");
    const selfAttentionNode = sample.nodes[SAMPLE_NODE_IDS.selfAttention];
    const { user } = renderWithProviders(<DemoWorkspaceShell />, { language: "en" });

    expect(screen.getAllByTestId("branch-node-card")).toHaveLength(7);

    await user.click(
      await within(getNodeCard(SAMPLE_NODE_IDS.selfAttention)).findByRole("button", {
        name: copy.workspace.collapseChildrenFor(selfAttentionNode.title),
      }),
    );

    // Collapsing self-attention hides multi-head, sqrt-dk, positional-residual, and kv-cache
    expect(screen.getAllByTestId("branch-node-card")).toHaveLength(3);

    await user.click(
      await within(getNodeCard(SAMPLE_NODE_IDS.selfAttention)).findByRole("button", {
        name: copy.workspace.expandChildrenFor(selfAttentionNode.title),
      }),
    );

    expect(screen.getAllByTestId("branch-node-card")).toHaveLength(7);
  });

  it("intercepts mutations for local/signed-in sessions without calling project mutation APIs", async () => {
    const fetchMock = mockDemoFetch({ configured: false, user: null });
    const { user } = renderWithProviders(<DemoWorkspaceShell />, { language: "en" });

    // Attempt quick branch creation on the root node
    await user.click(
      await within(getNodeCard(SAMPLE_NODE_IDS.root)).findByRole("button", {
        name: copy.workspace.newBranchRight,
      }),
    );

    expect(screen.getByTestId("demo-readonly-notice")).toHaveTextContent(
      copy.demo.readOnlyActionNotice,
    );
    expect(screen.getAllByTestId("branch-node-card")).toHaveLength(7);

    // Attempt sending a message in the node detail composer
    const composerInput = screen.getByTestId("message-instruction-input");
    await user.type(composerInput, "Try adding a turn");
    await user.click(screen.getByTestId("send-message-button"));

    expect(screen.getByTestId("demo-readonly-notice")).toBeInTheDocument();
    assertNoProjectMutations(fetchMock);
  });

  it("opens AuthPromptDialog on mutation attempt when anonymous and never mutates projects", async () => {
    const fetchMock = mockDemoFetch({ configured: true, user: null });
    const { user } = renderWithProviders(<DemoWorkspaceShell />, { language: "en" });

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith("/api/auth/session"),
    );

    await user.click(
      await within(getNodeCard(SAMPLE_NODE_IDS.root)).findByRole("button", {
        name: copy.workspace.newBranchRight,
      }),
    );

    expect(await screen.findByTestId("auth-required-dialog")).toBeInTheDocument();
    assertNoProjectMutations(fetchMock);
  });

  it("navigates to home from the banner CTA when local or signed in", async () => {
    mockDemoFetch({ configured: false, user: null });
    const { user } = renderWithProviders(<DemoWorkspaceShell />, { language: "en" });

    await user.click(screen.getByTestId("demo-start-own-workspace-button"));

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith("/"));
  });
});

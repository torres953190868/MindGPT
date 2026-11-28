import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkspaceCanvasShell } from "@/components/workspace/WorkspaceCanvasShell";
import { WorkspaceSidebar } from "@/components/workspace/WorkspaceSidebar";
import { makeMessage, makeNode, makeProject } from "../fixtures";
import { mockReactFlow } from "../../setup/react-flow";
import { copy, renderWithProviders } from "../../setup/render";

vi.mock("next/navigation", () => ({
  usePathname: () => "/workspace/project-1",
}));

mockReactFlow();

function makeSearchProject() {
  const root = makeNode({
    id: "root",
    title: "Linear Algebra",
    summary: "Vectors and spaces",
    children: ["child-1"],
    messages: [
      makeMessage({
        id: "m-root-u",
        role: "user",
        content: "Introduce vector spaces.",
      }),
      makeMessage({
        id: "m-root-a",
        role: "assistant",
        content: "Vector spaces are closed under linear combinations.",
      }),
    ],
  });
  const child = makeNode({
    id: "child-1",
    parentId: "root",
    branchType: "continue",
    title: "Matrix Decompositions",
    summary: "Factoring matrices",
    children: ["grandchild-1"],
    messages: [
      makeMessage({
        id: "m-child-u",
        role: "user",
        content: "Explain eigen decompositions.",
      }),
    ],
  });
  const grandchild = makeNode({
    id: "grandchild-1",
    parentId: "child-1",
    branchType: "branch",
    title: "Orthogonal Projections",
    summary: "Geometric intuition",
    messages: [
      makeMessage({
        id: "m-gc-u",
        role: "user",
        content: "How does Gram-Schmidt orthogonalization work step by step?",
      }),
      makeMessage({
        id: "m-gc-a",
        role: "assistant",
        content:
          "Each step subtracts the projection onto previously constructed orthonormal basis vectors to eliminate overlap.",
      }),
    ],
  });

  return makeProject([root, child, grandchild]);
}

describe("WorkspaceSidebar", () => {
  const originalPlatformDescriptor = Object.getOwnPropertyDescriptor(
    window.navigator,
    "platform",
  );
  const originalUserAgentDataDescriptor = Object.getOwnPropertyDescriptor(
    window.navigator,
    "userAgentData",
  );

  afterEach(() => {
    if (originalPlatformDescriptor) {
      Object.defineProperty(window.navigator, "platform", originalPlatformDescriptor);
    } else {
      Reflect.deleteProperty(window.navigator, "platform");
    }
    if (originalUserAgentDataDescriptor) {
      Object.defineProperty(
        window.navigator,
        "userAgentData",
        originalUserAgentDataDescriptor,
      );
    } else {
      Reflect.deleteProperty(window.navigator, "userAgentData");
    }
  });

  it("matches node message content and renders a snippet only while searching matching message text", async () => {
    const project = makeSearchProject();
    const { user } = renderWithProviders(
      <WorkspaceSidebar
        project={project}
        selectedNodeId="root"
        onSelectNode={vi.fn()}
        onCollapse={vi.fn()}
      />,
    );

    expect(screen.queryByTestId("conversation-outline-match-snippet")).not.toBeInTheDocument();

    const searchInput = screen.getByTestId("node-search-input");
    await user.type(searchInput, "orthonormal");

    const rows = screen.getAllByTestId("conversation-outline-row");
    expect(rows.map((row) => row.dataset.nodeId)).toEqual([
      "root",
      "child-1",
      "grandchild-1",
    ]);

    const grandchildRow = rows.find((row) => row.dataset.nodeId === "grandchild-1");
    expect(grandchildRow).toBeDefined();
    const snippet = within(grandchildRow!).getByTestId("conversation-outline-match-snippet");
    expect(snippet).toHaveTextContent(/orthonormal/i);

    const rootRow = rows.find((row) => row.dataset.nodeId === "root");
    expect(within(rootRow!).queryByTestId("conversation-outline-match-snippet")).toBeNull();

    // Searching by title alone should match the node without rendering a message snippet.
    await user.clear(searchInput);
    await user.type(searchInput, "Linear Algebra");
    expect(screen.getAllByTestId("conversation-outline-row")).toHaveLength(1);
    expect(screen.queryByTestId("conversation-outline-match-snippet")).not.toBeInTheDocument();
  });

  it("focuses and selects the search input when searchFocusRequest increments", async () => {
    const project = makeSearchProject();
    const onSelectNode = vi.fn();
    const onCollapse = vi.fn();

    const { user, rerender } = renderWithProviders(
      <WorkspaceSidebar
        project={project}
        selectedNodeId="root"
        searchFocusRequest={0}
        onSelectNode={onSelectNode}
        onCollapse={onCollapse}
      />,
    );

    const searchInput = screen.getByTestId("node-search-input") as HTMLInputElement;
    await user.type(searchInput, "Gram-Schmidt");
    searchInput.blur();
    expect(searchInput).not.toHaveFocus();

    rerender(
      <WorkspaceSidebar
        project={project}
        selectedNodeId="root"
        searchFocusRequest={1}
        onSelectNode={onSelectNode}
        onCollapse={onCollapse}
      />,
    );

    expect(searchInput).toHaveFocus();
    expect(searchInput.selectionStart).toBe(0);
    expect(searchInput.selectionEnd).toBe("Gram-Schmidt".length);
  });

  it("clears query and blurs the search input on Escape", async () => {
    const project = makeSearchProject();
    const { user } = renderWithProviders(
      <WorkspaceSidebar
        project={project}
        selectedNodeId="root"
        onSelectNode={vi.fn()}
        onCollapse={vi.fn()}
      />,
    );

    const searchInput = screen.getByTestId("node-search-input");
    await user.click(searchInput);
    await user.type(searchInput, "nonexistent term");
    expect(screen.getByTestId("conversation-outline-empty-state")).toHaveTextContent(
      copy.workspace.noMatchingNodes,
    );

    await user.keyboard("{Escape}");

    expect(searchInput).toHaveValue("");
    expect(searchInput).not.toHaveFocus();
    expect(screen.queryByTestId("conversation-outline-empty-state")).not.toBeInTheDocument();

    // Pressing Escape on an already-empty search input still blurs it.
    await user.click(searchInput);
    expect(searchInput).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(searchInput).not.toHaveFocus();
  });

  it("shows platform-appropriate shortcut badge", async () => {
    Object.defineProperty(window.navigator, "userAgentData", {
      configurable: true,
      value: { platform: "Windows" },
    });
    Object.defineProperty(window.navigator, "platform", {
      configurable: true,
      value: "Win32",
    });

    const project = makeSearchProject();
    const { unmount } = renderWithProviders(
      <WorkspaceSidebar
        project={project}
        selectedNodeId="root"
        onSelectNode={vi.fn()}
        onCollapse={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId("node-search-shortcut-badge")).toHaveTextContent("Ctrl K");
    });
    unmount();

    Object.defineProperty(window.navigator, "userAgentData", {
      configurable: true,
      value: { platform: "macOS" },
    });
    Object.defineProperty(window.navigator, "platform", {
      configurable: true,
      value: "MacIntel",
    });

    renderWithProviders(
      <WorkspaceSidebar
        project={project}
        selectedNodeId="root"
        onSelectNode={vi.fn()}
        onCollapse={vi.fn()}
      />,
    );

    expect(screen.getByTestId("node-search-shortcut-badge")).toHaveTextContent("⌘K");
  });
});

describe("WorkspaceCanvasShell ⌘K / Ctrl+K shortcut", () => {
  const originalMatchMedia = window.matchMedia;

  function mockMatchMedia(isMobile: boolean) {
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes("max-width: 1023px") ? isMobile : !isMobile,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
  }

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
  });

  function renderShell(overrides: Partial<Parameters<typeof WorkspaceCanvasShell>[0]> = {}) {
    return renderWithProviders(
      <WorkspaceCanvasShell
        project={makeSearchProject()}
        selectedNodeId="root"
        aiError={null}
        creatingNodeId={null}
        streamingNodeId={null}
        streamingMessageId={null}
        onSelectNode={vi.fn()}
        onQuickCreateNode={vi.fn()}
        onCreateNode={vi.fn(async () => null)}
        onAppendNodeMessage={vi.fn(async () => true)}
        onPopulateNode={vi.fn(async () => true)}
        onEditUserMessage={vi.fn(async () => true)}
        onRetryAssistantMessage={vi.fn(async () => true)}
        onUpdateNodeTitle={vi.fn(async () => true)}
        onToggleNode={vi.fn()}
        onDeleteNode={vi.fn()}
        onMoveNode={vi.fn()}
        {...overrides}
      />,
    );
  }

  it("expands a collapsed desktop sidebar and focuses the search input on Meta+K", async () => {
    mockMatchMedia(false);
    renderShell({ initialWorkspaceSidebarCollapsed: true });

    expect(screen.queryByTestId("node-search-input")).not.toBeInTheDocument();

    const event = new KeyboardEvent("keydown", {
      key: "k",
      metaKey: true,
      bubbles: true,
      cancelable: true,
    });
    fireEvent(window, event);

    expect(event.defaultPrevented).toBe(true);
    const searchInput = await screen.findByTestId("node-search-input");
    expect(searchInput).toHaveFocus();
  });

  it("opens the mobile outline drawer and focuses search on Ctrl+K when using drawers", async () => {
    mockMatchMedia(true);
    renderShell({
      initialWorkspaceSidebarCollapsed: true,
      mobileNavigationMode: "drawers",
    });

    expect(screen.queryByTestId("node-search-input")).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: "k", ctrlKey: true });

    const searchInput = await screen.findByTestId("node-search-input");
    expect(searchInput).toHaveFocus();
  });

  it("switches to the mobile outline tab and focuses search on Ctrl+K when using tabs", async () => {
    mockMatchMedia(true);
    renderShell({
      initialWorkspaceSidebarCollapsed: false,
      mobileNavigationMode: "tabs",
    });

    const outlineTab = screen.getByTestId("workspace-mobile-view-outline");
    expect(outlineTab).toHaveAttribute("aria-selected", "false");

    fireEvent.keyDown(window, { key: "k", ctrlKey: true });

    await waitFor(() => {
      expect(outlineTab).toHaveAttribute("aria-selected", "true");
    });
    expect(screen.getByTestId("node-search-input")).toHaveFocus();
  });
});

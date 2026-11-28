import { screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProjectCardList } from "@/components/ProjectCardList";
import type { Project } from "@/lib/types";
import { useBranchMindStore } from "@/store/useBranchMindStore";
import { mockFetchRoutes } from "./chat/composer-harness";
import { makeNode, makeProject } from "./fixtures";
import { copy, renderWithProviders } from "../setup/render";

const pushMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
    replace: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    refresh: vi.fn(),
  }),
  usePathname: () => "/projects",
}));

const PROJECTS: Project[] = [
  makeProject([makeNode({ id: "root-alpha", projectId: "proj-alpha", title: "Alpha" })], {
    id: "proj-alpha",
    title: "Quantum Computing Notes",
    updatedAt: "2026-05-01T10:00:00.000Z",
  }),
  makeProject([makeNode({ id: "root-beta", projectId: "proj-beta", title: "Beta" })], {
    id: "proj-beta",
    title: "Organic Chemistry Review",
    updatedAt: "2026-05-02T10:00:00.000Z",
  }),
];

function setupProjects(projects: Project[] = PROJECTS) {
  useBranchMindStore.setState({
    projects,
    activeProjectId: projects[0]?.id ?? null,
    selectedNodeId: projects[0]?.rootNodeId ?? null,
    hydrated: true,
    aiError: null,
  });

  mockFetchRoutes({
    "/api/projects": { projects },
    "/api/auth/session": { configured: false, user: null },
  });
}

describe("ProjectCardList", () => {
  beforeEach(() => {
    pushMock.mockReset();
    useBranchMindStore.setState({
      projects: [],
      activeProjectId: null,
      selectedNodeId: null,
      hydrated: false,
      aiError: null,
    });
  });

  it("wires the Settings link to /settings/account and removes disabled Shared/Templates placeholders", async () => {
    setupProjects();
    renderWithProviders(<ProjectCardList />);

    const nav = screen.getByTestId("projects-navigation");
    const settingsLink = within(nav).getByTestId("projects-navigation-settings-link");
    expect(settingsLink).toHaveAttribute("href", "/settings/account");
    expect(settingsLink).toHaveTextContent(copy.common.settings);

    expect(within(nav).queryByText(copy.projects.sharedWithMe)).not.toBeInTheDocument();
    expect(within(nav).queryByText(copy.projects.templates)).not.toBeInTheDocument();

    const starredButton = within(nav).getByTestId("projects-navigation-starred-button");
    expect(starredButton).toBeEnabled();
    expect(starredButton).toHaveAttribute("aria-pressed", "false");

    const filterButton = screen.getByTestId("project-filter-button");
    expect(filterButton).toBeEnabled();
    expect(filterButton).toHaveTextContent(copy.projects.allProjects);
  });

  it("shows a starred empty state and resets back to all projects when no projects are starred", async () => {
    setupProjects();
    const { user } = renderWithProviders(<ProjectCardList />);

    expect(await screen.findAllByTestId("project-card")).toHaveLength(2);

    const nav = screen.getByTestId("projects-navigation");
    const starredNavButton = within(nav).getByTestId("projects-navigation-starred-button");
    await user.click(starredNavButton);

    expect(starredNavButton).toHaveAttribute("aria-pressed", "true");
    expect(starredNavButton).toHaveAttribute("data-highlighted", "true");
    expect(screen.getByTestId("project-filter-button")).toHaveTextContent(copy.projects.starred);

    const emptyState = screen.getByTestId("project-starred-empty-state");
    expect(emptyState).toHaveTextContent(copy.projects.noStarredProjects);

    await user.click(within(emptyState).getByTestId("show-all-projects-button"));

    expect(starredNavButton).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByTestId("project-filter-button")).toHaveTextContent(copy.projects.allProjects);
    expect(screen.getAllByTestId("project-card")).toHaveLength(2);
  });

  it("filters starred projects via both the sidebar and toolbar filter controls and combines with search", async () => {
    window.localStorage.setItem("branchmind-starred-projects", JSON.stringify(["proj-beta"]));
    setupProjects();
    const { user } = renderWithProviders(<ProjectCardList />);

    expect(await screen.findAllByTestId("project-card")).toHaveLength(2);

    // Toggle via toolbar filter button.
    const filterButton = screen.getByTestId("project-filter-button");
    await user.click(filterButton);

    expect(filterButton).toHaveAttribute("aria-pressed", "true");
    expect(filterButton).toHaveTextContent(copy.projects.starred);
    const starredCards = screen.getAllByTestId("project-card");
    expect(starredCards).toHaveLength(1);
    expect(starredCards[0]).toHaveAttribute("data-project-id", "proj-beta");

    // Combine starred filter with search query.
    await user.type(screen.getByTestId("project-search-input"), "Quantum");
    expect(screen.getByTestId("project-search-empty-state")).toBeInTheDocument();

    await user.clear(screen.getByTestId("project-search-input"));
    expect(screen.getAllByTestId("project-card")).toHaveLength(1);

    // Clicking the Projects nav link switches back to All projects.
    await user.click(screen.getByTestId("projects-navigation-projects-link"));
    expect(filterButton).toHaveAttribute("aria-pressed", "false");
    expect(filterButton).toHaveTextContent(copy.projects.allProjects);
    expect(screen.getAllByTestId("project-card")).toHaveLength(2);
  });
});

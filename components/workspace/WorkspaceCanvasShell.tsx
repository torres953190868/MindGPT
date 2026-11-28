"use client";

import {
  Map as MapIcon,
  MessageSquare,
  NotebookPen,
  PanelLeftOpen,
  PanelRightOpen,
  RefreshCcw,
} from "lucide-react";
import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AuthPanel } from "@/components/AuthPanel";
import { useLanguage } from "@/components/language/LanguageProvider";
import { collectDescendantIds, getNodeConversationMessages } from "@/lib/graph";
import type {
  ChatAttachment,
  ChatModelSelection,
  ChatSkill,
  NodePosition,
  Project,
} from "@/lib/types";
import type { InlineNodeComposerData } from "./BranchNodeCard";
import { MindMap } from "./MindMap";
import { NodeDetailPanel } from "./NodeDetailPanel";
import { ProjectNotesPanel } from "./ProjectNotesPanel";
import {
  getResizeInputMode,
  type ResizeStartEvent,
  WorkspaceResizeHandle,
} from "./WorkspaceResizeHandle";
import { WorkspaceSidebar } from "./WorkspaceSidebar";

const SIDE_PANEL_LAYOUT_WIDTH = 300;
const SIDE_PANEL_MIN_WIDTH = 48;
const SIDE_PANEL_COLLAPSE_WIDTH = 32;
const SIDE_PANEL_PREFERRED_MIN_WIDTH = 300;
const DETAIL_PANEL_DEFAULT_WIDTH = 344;
const PROJECT_NOTES_PANEL_DEFAULT_WIDTH = 344;
const PROJECT_NOTES_PANEL_MIN_WIDTH = 280;
const PROJECT_NOTES_PANEL_MAX_WIDTH = 720;
const DESKTOP_MAP_MIN_WIDTH = 220;
const WORKSPACE_SIDEBAR_DEFAULT_WIDTH = SIDE_PANEL_PREFERRED_MIN_WIDTH;
const DESKTOP_RESIZE_HANDLE_WIDTH = 8;
const WORKSPACE_GRID_GAP = 0;

type MobileWorkspaceView = "map" | "outline" | "chat" | "notes";
type MobileDrawerView = "none" | "outline" | "chat" | "notes";
type ResizableSide = "left" | "right";

type CreateNodeHandler = (
  nodeId: string,
  mode: "continue" | "branch",
  instruction: string,
  sourceText?: string,
  attachments?: ChatAttachment[],
  modelSelection?: ChatModelSelection,
  skill?: ChatSkill,
) => Promise<string | null>;

type AppendNodeMessageHandler = (
  nodeId: string,
  instruction: string,
  sourceText?: string,
  attachments?: ChatAttachment[],
  modelSelection?: ChatModelSelection,
  skill?: ChatSkill,
) => Promise<boolean>;

type PopulateNodeHandler = (
  nodeId: string,
  instruction: string,
  attachments?: ChatAttachment[],
  modelSelection?: ChatModelSelection,
  skill?: ChatSkill,
) => Promise<boolean>;

type EditUserMessageHandler = (
  nodeId: string,
  userMessageId: string,
  instruction: string,
  modelSelection?: ChatModelSelection,
  skill?: ChatSkill,
) => Promise<boolean>;

type RetryAssistantMessageHandler = (
  nodeId: string,
  assistantMessageId: string,
  modelSelection?: ChatModelSelection,
  skill?: ChatSkill,
) => Promise<boolean>;

type UpdateNodeTitleHandler = (nodeId: string, title: string) => Promise<boolean>;

type ProjectNotesConfig = {
  projectNotes: string;
  onUpdateProjectNotes: (projectId: string, notes: string) => Promise<boolean>;
};

type NodeDetailOptions = {
  initialSubmit?: boolean;
  autoPreparePdfAttachments?: boolean;
  onBeforeInitialSubmit?: (resumeSubmit: () => void) => boolean | Promise<boolean>;
  onStartProject?: (
    instruction: string,
    attachments?: ChatAttachment[],
    modelSelection?: ChatModelSelection,
    skill?: ChatSkill,
  ) => Promise<string | null>;
  showNotesAction?: boolean;
  showCollapseButton?: boolean;
  composerPlaceholder?: string;
  submitLabel?: string;
};

type WorkspaceCanvasShellProps = {
  project: Project;
  selectedNodeId: string | null;
  aiError: string | null;
  creatingNodeId: string | null;
  streamingNodeId: string | null;
  streamingMessageId: string | null;
  onSelectNode: (nodeId: string) => void;
  onQuickCreateNode: (nodeId: string, mode: "continue" | "branch") => void | Promise<void>;
  onCreateNode: CreateNodeHandler;
  onAppendNodeMessage: AppendNodeMessageHandler;
  onPopulateNode: PopulateNodeHandler;
  onEditUserMessage: EditUserMessageHandler;
  onRetryAssistantMessage: RetryAssistantMessageHandler;
  onUpdateNodeTitle: UpdateNodeTitleHandler;
  onToggleNode: (nodeId: string) => void;
  onDeleteNode: (nodeId: string) => void;
  onMoveNode: (nodeId: string, position: NodePosition) => void;
  onStopStreaming?: () => void;
  dataDraftWorkspace?: boolean;
  disableNodeCreationActions?: boolean;
  initialWorkspaceSidebarCollapsed?: boolean;
  initialNodeDetailPanelCollapsed?: boolean;
  inlineNodeComposer?: InlineNodeComposerData;
  syncFailure?: {
    message: string;
    onRetry: () => void;
  } | null;
  nodeDetailOptions?: NodeDetailOptions;
  projectNotesConfig?: ProjectNotesConfig;
  topBanner?: ReactNode;
  canvasIntro?: ReactNode;
  canvasFooter?: ReactNode;
  mobileNavigationMode?: "tabs" | "drawers";
};

type SidePanelResizeBoundsOptions = {
  side: ResizableSide;
  gridWidth: number;
  detailPanelWidth: number;
  projectNotesPanelWidth: number;
  isNodeDetailPanelCollapsed: boolean;
  isProjectNotesSidePanelOpen: boolean;
  canShowInlineProjectNotes: boolean;
};

type ProjectNotesPanelResizeBoundsOptions = {
  gridWidth: number;
  detailPanelWidth: number;
};

const mobileWorkspaceTabs: Array<{
  id: MobileWorkspaceView;
  label: string;
  icon: ReactNode;
}> = [
  { id: "map", label: "Map", icon: <MapIcon size={16} /> },
  { id: "outline", label: "Outline", icon: <PanelLeftOpen size={16} /> },
  { id: "chat", label: "Chat", icon: <MessageSquare size={16} /> },
  { id: "notes", label: "Notes", icon: <NotebookPen size={16} /> },
];

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

function isDesktopForInlineNotes() {
  return window.matchMedia("(min-width: 1024px)").matches;
}

function isCompactDesktopForInlineNotes() {
  return window.matchMedia("(min-width: 1024px) and (max-width: 1279px)").matches;
}

function isMobileWorkspaceViewport() {
  return window.matchMedia("(max-width: 1023px)").matches;
}

function getGridGapCount(includedColumns: boolean[]) {
  const columnCount = includedColumns.filter(Boolean).length;

  return Math.max(0, columnCount - 1);
}

function getSidePanelResizeBounds({
  side,
  gridWidth,
  detailPanelWidth,
  projectNotesPanelWidth,
  isNodeDetailPanelCollapsed,
  isProjectNotesSidePanelOpen,
  canShowInlineProjectNotes,
}: SidePanelResizeBoundsOptions) {
  const isNodeDetailPanelVisible =
    side === "right" ? true : !isNodeDetailPanelCollapsed;
  const reserveProjectNotesPanel =
    canShowInlineProjectNotes && isProjectNotesSidePanelOpen && isNodeDetailPanelVisible;
  const gapCount = getGridGapCount([
    true,
    isNodeDetailPanelVisible,
    isNodeDetailPanelVisible,
    reserveProjectNotesPanel,
    reserveProjectNotesPanel,
  ]);
  const handleWidth =
    (isNodeDetailPanelVisible ? DESKTOP_RESIZE_HANDLE_WIDTH : 0) +
    (reserveProjectNotesPanel ? DESKTOP_RESIZE_HANDLE_WIDTH : 0);
  const occupiedPanelWidth =
    side === "left"
      ? (isNodeDetailPanelVisible ? detailPanelWidth : 0) +
        (reserveProjectNotesPanel ? projectNotesPanelWidth : 0)
      : reserveProjectNotesPanel ? projectNotesPanelWidth : 0;
  const maxWidthForViewport =
    gridWidth -
    occupiedPanelWidth -
    handleWidth -
    DESKTOP_MAP_MIN_WIDTH -
    WORKSPACE_GRID_GAP * gapCount;

  return {
    minWidth: SIDE_PANEL_MIN_WIDTH,
    collapseWidth: SIDE_PANEL_COLLAPSE_WIDTH,
    maxWidth: Math.max(SIDE_PANEL_MIN_WIDTH, Math.floor(maxWidthForViewport)),
  };
}

function getProjectNotesPanelResizeBounds({
  gridWidth,
  detailPanelWidth,
}: ProjectNotesPanelResizeBoundsOptions) {
  const gapCount = getGridGapCount([
    true,
    true,
    true,
    true,
    true,
  ]);
  const handleWidth =
    DESKTOP_RESIZE_HANDLE_WIDTH +
    DESKTOP_RESIZE_HANDLE_WIDTH;
  const maxWidthForViewport =
    gridWidth -
    detailPanelWidth -
    handleWidth -
    DESKTOP_MAP_MIN_WIDTH -
    WORKSPACE_GRID_GAP * gapCount;

  return {
    minWidth: PROJECT_NOTES_PANEL_MIN_WIDTH,
    maxWidth: Math.max(
      PROJECT_NOTES_PANEL_MIN_WIDTH,
      Math.min(PROJECT_NOTES_PANEL_MAX_WIDTH, Math.floor(maxWidthForViewport)),
    ),
  };
}

type CanvasCornerToggleButtonProps = {
  side: "left" | "right";
  ariaLabel: string;
  testId: string;
  expanded?: boolean;
  showOnMobile?: boolean;
  mobileOnly?: boolean;
  onClick: () => void;
  children: ReactNode;
};

function CanvasCornerToggleButton({
  side,
  ariaLabel,
  testId,
  expanded = false,
  showOnMobile = false,
  mobileOnly = false,
  onClick,
  children,
}: CanvasCornerToggleButtonProps) {
  const visibilityClassName = mobileOnly
    ? "grid lg:hidden"
    : showOnMobile
      ? "grid"
      : "hidden lg:grid";

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      aria-expanded={expanded}
      data-testid={testId}
      className={`branchmind-canvas-toggle absolute top-4 z-20 h-9 w-9 place-items-center rounded-md border border-neutral-200 bg-white/95 text-neutral-700 shadow-sm backdrop-blur transition hover:bg-neutral-100 focus:outline-none focus:ring-2 focus:ring-brand-200/40 ${visibilityClassName} ${
        side === "left" ? "left-4" : "right-4"
      }`}
    >
      {children}
    </button>
  );
}

export function WorkspaceCanvasShell({
  project,
  selectedNodeId,
  aiError,
  creatingNodeId,
  streamingNodeId,
  streamingMessageId,
  onSelectNode,
  onQuickCreateNode,
  onCreateNode,
  onAppendNodeMessage,
  onPopulateNode,
  onEditUserMessage,
  onRetryAssistantMessage,
  onUpdateNodeTitle,
  onToggleNode,
  onDeleteNode,
  onMoveNode,
  onStopStreaming,
  dataDraftWorkspace = false,
  disableNodeCreationActions = false,
  initialWorkspaceSidebarCollapsed = false,
  initialNodeDetailPanelCollapsed = false,
  inlineNodeComposer,
  syncFailure = null,
  nodeDetailOptions,
  projectNotesConfig,
  topBanner,
  canvasIntro,
  canvasFooter,
  mobileNavigationMode = "tabs",
}: WorkspaceCanvasShellProps) {
  const { copy } = useLanguage();
  const workspaceGridRef = useRef<HTMLDivElement | null>(null);
  const workspaceSidebarRestoreWidthRef = useRef(WORKSPACE_SIDEBAR_DEFAULT_WIDTH);
  const detailPanelRestoreWidthRef = useRef(DETAIL_PANEL_DEFAULT_WIDTH);
  const autoCollapsedSidebarForNotesRef = useRef(false);
  const activeStreamingMessageRef = useRef<{
    nodeId: string;
  } | null>(null);
  const [workspaceSidebarWidth, setWorkspaceSidebarWidth] = useState(
    WORKSPACE_SIDEBAR_DEFAULT_WIDTH,
  );
  const [detailPanelWidth, setDetailPanelWidth] = useState(DETAIL_PANEL_DEFAULT_WIDTH);
  const [projectNotesPanelWidth, setProjectNotesPanelWidth] = useState(
    PROJECT_NOTES_PANEL_DEFAULT_WIDTH,
  );
  const [mobileWorkspaceView, setMobileWorkspaceView] =
    useState<MobileWorkspaceView>(() => (dataDraftWorkspace ? "map" : "chat"));
  const [mobileDrawerView, setMobileDrawerView] =
    useState<MobileDrawerView>("none");
  const [conversationFocusRequest, setConversationFocusRequest] = useState(0);
  const [sidebarSearchFocusRequest, setSidebarSearchFocusRequest] = useState(0);
  const [isWorkspaceSidebarCollapsed, setIsWorkspaceSidebarCollapsed] = useState(
    initialWorkspaceSidebarCollapsed,
  );
  const [isNodeDetailPanelCollapsed, setIsNodeDetailPanelCollapsed] = useState(
    initialNodeDetailPanelCollapsed,
  );
  const [isProjectNotesPanelOpen, setIsProjectNotesPanelOpen] = useState(false);
  const [canvasIntroPanOffsetY, setCanvasIntroPanOffsetY] = useState(0);

  const usesMobileDrawers = mobileNavigationMode === "drawers";
  const usesHomeDrawerLayout = usesMobileDrawers && dataDraftWorkspace;
  const usesMobileOnlyDrawers = usesMobileDrawers && !dataDraftWorkspace;
  // On desktop home the left sidebar floats over the canvas instead of taking a grid column.
  // Expose its width so the hero and composer can center in the part of the canvas that stays visible.
  const homeCanvasLeftInset =
    usesHomeDrawerLayout && !isWorkspaceSidebarCollapsed ? workspaceSidebarWidth : 0;
  const hasProjectNotes = Boolean(projectNotesConfig);
  const isWorkspaceSidebarMobileDrawerOpen =
    usesMobileDrawers && mobileDrawerView === "outline";
  const isNodeDetailMobileDrawerOpen =
    usesMobileDrawers && mobileDrawerView === "chat";
  const isProjectNotesMobileDrawerOpen =
    usesMobileDrawers && mobileDrawerView === "notes";
  const isAnyMobileDrawerOpen = usesMobileDrawers && mobileDrawerView !== "none";
  const selectedNode = selectedNodeId ? project.nodes[selectedNodeId] ?? null : null;
  const selectedNodeDescendantCount = selectedNode
    ? collectDescendantIds(project, selectedNode.id).length - 1
    : 0;
  const selectedConversationMessages = useMemo(
    () =>
      selectedNode
        ? getNodeConversationMessages(project, selectedNode.id)
        : [],
    [project, selectedNode],
  );
  const isSelectedNodeCreating = selectedNode
    ? creatingNodeId === selectedNode.id || streamingNodeId === selectedNode.id
    : false;
  const isProjectNotesSidePanelOpen =
    hasProjectNotes && isProjectNotesPanelOpen && !isNodeDetailPanelCollapsed;
  const isProjectNotesMobileViewOpen =
    hasProjectNotes &&
    (usesMobileDrawers
      ? isProjectNotesMobileDrawerOpen
      : mobileWorkspaceView === "notes");
  const shouldShowProjectNotesPanel =
    hasProjectNotes && (isProjectNotesSidePanelOpen || isProjectNotesMobileViewOpen);
  const shouldShowProjectNotesDrawer =
    hasProjectNotes && isProjectNotesSidePanelOpen && !isProjectNotesMobileViewOpen;
  const shouldRenderWorkspaceSidebar =
    !isWorkspaceSidebarCollapsed || isWorkspaceSidebarMobileDrawerOpen;
  const shouldRenderNodeDetailPanel =
    !isNodeDetailPanelCollapsed || isNodeDetailMobileDrawerOpen;
  const shouldRenderWorkspaceSidebarToggle =
    isWorkspaceSidebarCollapsed || usesMobileOnlyDrawers;
  const shouldRenderNodeDetailPanelToggle =
    isNodeDetailPanelCollapsed || usesMobileOnlyDrawers;
  const visibleMobileTabs = hasProjectNotes
    ? mobileWorkspaceTabs
    : mobileWorkspaceTabs.filter((tab) => tab.id !== "notes");
  const desktopGridColumns = [
    `minmax(${DESKTOP_MAP_MIN_WIDTH}px,1fr)`,
    !isNodeDetailPanelCollapsed ? `${DESKTOP_RESIZE_HANDLE_WIDTH}px` : null,
    !isNodeDetailPanelCollapsed ? "var(--detail-panel-width)" : null,
    isProjectNotesSidePanelOpen ? `${DESKTOP_RESIZE_HANDLE_WIDTH}px` : null,
    isProjectNotesSidePanelOpen ? "var(--project-notes-panel-width)" : null,
  ]
    .filter(Boolean)
    .join(" ");
  const workspaceGridStyle = {
    "--workspace-sidebar-width": `${workspaceSidebarWidth}px`,
    "--detail-panel-width": `${detailPanelWidth}px`,
    "--project-notes-panel-width": `${projectNotesPanelWidth}px`,
    "--workspace-side-panel-layout-width": `${SIDE_PANEL_LAYOUT_WIDTH}px`,
    "--workspace-grid-columns": desktopGridColumns,
    "--home-canvas-left-inset": `${homeCanvasLeftInset}px`,
  } as CSSProperties;
  // The home onboarding demo writes these two variables while it moves the camera.
  const canvasIntroStyle = {
    transform: `translate3d(0, calc(${canvasIntroPanOffsetY}px + var(--home-demo-hero-offset-y, 0px)), 0)`,
    opacity: "var(--home-demo-hero-opacity, 1)",
  } as CSSProperties;
  const desktopGridHeightClass = topBanner ? "lg:min-h-0 lg:flex-1" : "lg:h-full lg:flex-1";
  const workspaceGridClassName = usesHomeDrawerLayout
    ? `branchmind-workspace-grid branchmind-home-workspace-grid relative grid min-h-0 min-w-0 flex-1 grid-cols-1 overflow-hidden bg-transparent ${desktopGridHeightClass} lg:grid-cols-[var(--workspace-grid-columns)] lg:grid-rows-[minmax(0,1fr)] lg:items-stretch lg:gap-0`
    : [
        `branchmind-workspace-grid relative grid min-h-0 min-w-0 grid-cols-1 grid-rows-[minmax(0,1fr)] gap-3 overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-xl md:gap-4 ${desktopGridHeightClass} lg:grid-cols-[var(--workspace-grid-columns)] lg:grid-rows-[minmax(0,1fr)] lg:items-stretch lg:gap-0 lg:rounded-none lg:border-0 lg:shadow-none`,
        dataDraftWorkspace ? "" : "flex-1",
      ].join(" ");
  const mobileTabsClassName = hasProjectNotes
    ? "branchmind-mobile-tabs grid grid-cols-4 gap-1.5 rounded-[18px] border border-white/80 bg-white/68 p-1.5 shadow-sm sm:gap-2 sm:rounded-[24px] sm:p-2 lg:hidden"
    : "branchmind-mobile-tabs grid grid-cols-3 gap-1.5 rounded-[18px] border border-white/80 bg-white/68 p-1.5 shadow-sm sm:gap-2 sm:rounded-[24px] sm:p-2 lg:hidden";
  const workspaceSidebarMobileClassName = usesMobileDrawers
    ? isWorkspaceSidebarMobileDrawerOpen
      ? "branchmind-mobile-drawer branchmind-mobile-drawer-left branchmind-side-panel-clip branchmind-side-panel-clip-left fixed bottom-2 left-2 top-2 z-40 flex w-[min(86vw,320px)] min-w-0 lg:absolute lg:inset-y-0 lg:left-0 lg:z-30 lg:h-full lg:w-[var(--workspace-sidebar-width)] lg:overflow-hidden"
      : "branchmind-side-panel-clip branchmind-side-panel-clip-left hidden lg:absolute lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:w-[var(--workspace-sidebar-width)] lg:min-w-0 lg:overflow-hidden"
    : mobileWorkspaceView === "outline"
      ? "branchmind-side-panel-clip branchmind-side-panel-clip-left contents lg:absolute lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:w-[var(--workspace-sidebar-width)] lg:min-w-0 lg:overflow-hidden"
      : "branchmind-side-panel-clip branchmind-side-panel-clip-left hidden lg:absolute lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:w-[var(--workspace-sidebar-width)] lg:min-w-0 lg:overflow-hidden";
  const nodeDetailMobileClassName = usesMobileDrawers
      ? isNodeDetailMobileDrawerOpen
        ? "branchmind-mobile-drawer branchmind-mobile-drawer-right branchmind-side-panel-clip branchmind-side-panel-clip-right fixed bottom-2 right-2 top-2 z-40 flex w-[min(88vw,360px)] min-w-0 lg:relative lg:inset-auto lg:z-40 lg:h-full lg:w-full lg:!overflow-visible"
        : "branchmind-side-panel-clip branchmind-side-panel-clip-right hidden lg:flex lg:min-w-0 lg:overflow-hidden"
    : mobileWorkspaceView === "chat"
      ? "branchmind-side-panel-clip branchmind-side-panel-clip-right h-full max-h-full min-h-0 min-w-0 overflow-hidden lg:relative lg:z-40 lg:flex lg:!overflow-visible"
      : "branchmind-side-panel-clip branchmind-side-panel-clip-right hidden lg:relative lg:z-40 lg:flex lg:min-w-0 lg:!overflow-visible";
  const mapShellClassName = usesMobileDrawers
    ? "branchmind-map-shell relative h-full min-h-0 overflow-hidden bg-surface-canvas lg:h-full lg:min-h-0"
    : `branchmind-map-shell relative h-full min-h-0 overflow-hidden rounded-lg border border-neutral-200 bg-surface-canvas shadow-sm lg:h-full lg:min-h-0 lg:rounded-none lg:border-0 lg:shadow-none ${
        mobileWorkspaceView === "map" ? "" : "hidden lg:block"
      }`;
  const canvasIntroClassName = usesMobileDrawers
    ? "branchmind-canvas-intro branchmind-canvas-intro-floating pointer-events-none absolute inset-x-14 top-16 z-10 flex justify-center px-0 lg:left-[calc(var(--home-canvas-left-inset,0px)+1rem)] lg:right-4 lg:top-24"
    : "branchmind-canvas-intro relative z-10 flex justify-center px-3 pt-4 sm:px-4 sm:pt-6 lg:pointer-events-none lg:absolute lg:inset-x-4 lg:top-24 lg:p-0";
  const mindMapFrameClassName =
    canvasIntro && !usesMobileDrawers
      ? "h-[calc(100%-6.5rem)] sm:h-[calc(100%-7.75rem)] lg:h-full"
      : "h-full";

  const getWorkspaceGridWidth = useCallback(() => {
    return workspaceGridRef.current?.clientWidth ?? 0;
  }, []);

  const getSideBounds = useCallback(
    (side: ResizableSide, gridWidth = getWorkspaceGridWidth()) => {
      return getSidePanelResizeBounds({
        side,
        gridWidth,
        detailPanelWidth,
        projectNotesPanelWidth,
        isNodeDetailPanelCollapsed,
        isProjectNotesSidePanelOpen,
        canShowInlineProjectNotes: isDesktopForInlineNotes(),
      });
    },
    [
      detailPanelWidth,
      getWorkspaceGridWidth,
      isNodeDetailPanelCollapsed,
      isProjectNotesSidePanelOpen,
      projectNotesPanelWidth,
    ],
  );

  const clampWorkspacePanels = useCallback(
    (gridWidth = getWorkspaceGridWidth()) => {
      if (!gridWidth || window.matchMedia("(max-width: 1023px)").matches) return;

      const canShowInlineProjectNotes = isDesktopForInlineNotes();
      let nextWorkspaceSidebarWidth = workspaceSidebarWidth;
      let nextDetailPanelWidth = detailPanelWidth;
      let nextProjectNotesPanelWidth = projectNotesPanelWidth;

      if (!isWorkspaceSidebarCollapsed) {
        const bounds = getSidePanelResizeBounds({
          side: "left",
          gridWidth,
          detailPanelWidth: nextDetailPanelWidth,
          projectNotesPanelWidth: nextProjectNotesPanelWidth,
          isNodeDetailPanelCollapsed,
          isProjectNotesSidePanelOpen,
          canShowInlineProjectNotes,
        });
        nextWorkspaceSidebarWidth = clamp(
          nextWorkspaceSidebarWidth,
          bounds.minWidth,
          bounds.maxWidth,
        );
      }

      if (!isNodeDetailPanelCollapsed) {
        const bounds = getSidePanelResizeBounds({
          side: "right",
          gridWidth,
          detailPanelWidth: nextDetailPanelWidth,
          projectNotesPanelWidth: nextProjectNotesPanelWidth,
          isNodeDetailPanelCollapsed,
          isProjectNotesSidePanelOpen,
          canShowInlineProjectNotes,
        });
        nextDetailPanelWidth = clamp(nextDetailPanelWidth, bounds.minWidth, bounds.maxWidth);
      }

      if (canShowInlineProjectNotes && isProjectNotesSidePanelOpen) {
        const bounds = getProjectNotesPanelResizeBounds({
          gridWidth,
          detailPanelWidth: nextDetailPanelWidth,
        });
        nextProjectNotesPanelWidth = clamp(
          nextProjectNotesPanelWidth,
          bounds.minWidth,
          bounds.maxWidth,
        );
      }

      if (nextWorkspaceSidebarWidth !== workspaceSidebarWidth) {
        setWorkspaceSidebarWidth(nextWorkspaceSidebarWidth);
      }
      if (nextDetailPanelWidth !== detailPanelWidth) {
        setDetailPanelWidth(nextDetailPanelWidth);
      }
      if (nextProjectNotesPanelWidth !== projectNotesPanelWidth) {
        setProjectNotesPanelWidth(nextProjectNotesPanelWidth);
      }
    },
    [
      detailPanelWidth,
      getWorkspaceGridWidth,
      isNodeDetailPanelCollapsed,
      isProjectNotesSidePanelOpen,
      isWorkspaceSidebarCollapsed,
      projectNotesPanelWidth,
      workspaceSidebarWidth,
    ],
  );

  const restoreAutoCollapsedSidebarForNotes = useCallback(() => {
    if (!autoCollapsedSidebarForNotesRef.current) return;

    autoCollapsedSidebarForNotesRef.current = false;
    setWorkspaceSidebarWidth(workspaceSidebarRestoreWidthRef.current);
    setIsWorkspaceSidebarCollapsed(false);
  }, []);

  const autoCollapseSidebarForNotesIfNeeded = useCallback(() => {
    if (isWorkspaceSidebarCollapsed || !isCompactDesktopForInlineNotes()) return;

    workspaceSidebarRestoreWidthRef.current = workspaceSidebarWidth;
    autoCollapsedSidebarForNotesRef.current = true;
    setIsWorkspaceSidebarCollapsed(true);
  }, [isWorkspaceSidebarCollapsed, workspaceSidebarWidth]);

  const handleCollapseWorkspaceSidebar = useCallback(() => {
    autoCollapsedSidebarForNotesRef.current = false;
    workspaceSidebarRestoreWidthRef.current = workspaceSidebarWidth;
    setIsWorkspaceSidebarCollapsed(true);
  }, [workspaceSidebarWidth]);

  const handleExpandWorkspaceSidebar = useCallback(() => {
    autoCollapsedSidebarForNotesRef.current = false;
    const bounds = getSideBounds("left");
    setWorkspaceSidebarWidth(
      clamp(workspaceSidebarRestoreWidthRef.current, bounds.minWidth, bounds.maxWidth),
    );
    setIsWorkspaceSidebarCollapsed(false);
  }, [getSideBounds]);

  const handleOpenWorkspaceSidebar = useCallback(() => {
    if (usesMobileDrawers && isMobileWorkspaceViewport()) {
      setMobileDrawerView("outline");
      return;
    }

    handleExpandWorkspaceSidebar();
  }, [handleExpandWorkspaceSidebar, usesMobileDrawers]);

  const handleCloseWorkspaceSidebar = useCallback(() => {
    setSidebarSearchFocusRequest(0);
    if (usesMobileDrawers && isMobileWorkspaceViewport()) {
      setMobileDrawerView("none");
      return;
    }

    handleCollapseWorkspaceSidebar();
  }, [handleCollapseWorkspaceSidebar, usesMobileDrawers]);

  const handleCollapseNodeDetailPanel = useCallback(() => {
    detailPanelRestoreWidthRef.current = detailPanelWidth;
    setIsNodeDetailPanelCollapsed(true);
    setIsProjectNotesPanelOpen(false);
    restoreAutoCollapsedSidebarForNotes();
  }, [detailPanelWidth, restoreAutoCollapsedSidebarForNotes]);

  const handleExpandNodeDetailPanel = useCallback(() => {
    const bounds = getSideBounds("right");
    setDetailPanelWidth(
      clamp(detailPanelRestoreWidthRef.current, bounds.minWidth, bounds.maxWidth),
    );
    setIsNodeDetailPanelCollapsed(false);
  }, [getSideBounds]);

  const openMobileChatDrawerIfNeeded = useCallback(() => {
    if (!usesMobileDrawers || !isMobileWorkspaceViewport()) return false;

    setMobileDrawerView("chat");
    return true;
  }, [usesMobileDrawers]);

  const handleOpenNodeDetailPanel = useCallback(() => {
    if (openMobileChatDrawerIfNeeded()) return;

    handleExpandNodeDetailPanel();
  }, [handleExpandNodeDetailPanel, openMobileChatDrawerIfNeeded]);

  const handleCloseNodeDetailPanel = useCallback(() => {
    if (usesMobileDrawers && isMobileWorkspaceViewport()) {
      setMobileDrawerView("none");
      return;
    }

    handleCollapseNodeDetailPanel();
  }, [handleCollapseNodeDetailPanel, usesMobileDrawers]);

  const handleToggleProjectNotesPanel = useCallback(() => {
    if (!hasProjectNotes) return;

    if (isMobileWorkspaceViewport()) {
      setIsProjectNotesPanelOpen(false);
      restoreAutoCollapsedSidebarForNotes();
      if (usesMobileDrawers) {
        setMobileDrawerView((current) => (current === "notes" ? "chat" : "notes"));
        return;
      }
      setMobileWorkspaceView((current) => (current === "notes" ? "chat" : "notes"));
      return;
    }

    if (isProjectNotesPanelOpen) {
      setIsProjectNotesPanelOpen(false);
      restoreAutoCollapsedSidebarForNotes();
      return;
    }

    autoCollapseSidebarForNotesIfNeeded();
    setIsProjectNotesPanelOpen(true);
  }, [
    autoCollapseSidebarForNotesIfNeeded,
    hasProjectNotes,
    isProjectNotesPanelOpen,
    restoreAutoCollapsedSidebarForNotes,
    usesMobileDrawers,
  ]);

  const handleCloseProjectNotesPanel = useCallback(() => {
    setIsProjectNotesPanelOpen(false);
    if (usesMobileDrawers) {
      setMobileDrawerView((current) => (current === "notes" ? "none" : current));
    } else {
      setMobileWorkspaceView((current) => (current === "notes" ? "chat" : current));
    }
    restoreAutoCollapsedSidebarForNotes();
  }, [restoreAutoCollapsedSidebarForNotes, usesMobileDrawers]);

  const handleOpenProjectNotesPanel = useCallback(() => {
    if (!hasProjectNotes) return;

    if (isMobileWorkspaceViewport()) {
      setIsProjectNotesPanelOpen(false);
      restoreAutoCollapsedSidebarForNotes();
      if (usesMobileDrawers) {
        setMobileDrawerView("notes");
        return;
      }
      setMobileWorkspaceView("notes");
      return;
    }

    if (isNodeDetailPanelCollapsed) {
      handleExpandNodeDetailPanel();
    }
    autoCollapseSidebarForNotesIfNeeded();
    setIsProjectNotesPanelOpen(true);
  }, [
    autoCollapseSidebarForNotesIfNeeded,
    handleExpandNodeDetailPanel,
    hasProjectNotes,
    isNodeDetailPanelCollapsed,
    restoreAutoCollapsedSidebarForNotes,
    usesMobileDrawers,
  ]);

  const handleReturnToChatFromProjectNotes = useCallback(() => {
    setIsProjectNotesPanelOpen(false);
    if (usesMobileDrawers) {
      setMobileDrawerView("chat");
    } else {
      setMobileWorkspaceView("chat");
    }
    restoreAutoCollapsedSidebarForNotes();
  }, [restoreAutoCollapsedSidebarForNotes, usesMobileDrawers]);

  const handleSelectMobileWorkspaceView = useCallback(
    (view: MobileWorkspaceView) => {
      if (view === "notes" && !hasProjectNotes) return;
      setMobileWorkspaceView(view);
      if (view === "notes") {
        setIsProjectNotesPanelOpen(false);
        restoreAutoCollapsedSidebarForNotes();
      }
    },
    [hasProjectNotes, restoreAutoCollapsedSidebarForNotes],
  );

  const selectNodeAndFocusConversation = useCallback(
    (nodeId: string) => {
      setConversationFocusRequest((current) => current + 1);
      onSelectNode(nodeId);
    },
    [onSelectNode],
  );

  const handleSelectNodeFromOutline = useCallback(
    (nodeId: string) => {
      selectNodeAndFocusConversation(nodeId);
      if (openMobileChatDrawerIfNeeded()) return;
      setMobileWorkspaceView("chat");
    },
    [openMobileChatDrawerIfNeeded, selectNodeAndFocusConversation],
  );

  const handleSelectNodeFromMap = useCallback(
    (nodeId: string) => {
      selectNodeAndFocusConversation(nodeId);
      openMobileChatDrawerIfNeeded();
    },
    [openMobileChatDrawerIfNeeded, selectNodeAndFocusConversation],
  );

  const handleCloseMobileDrawers = useCallback(() => {
    setSidebarSearchFocusRequest(0);
    setMobileDrawerView("none");
  }, []);

  const handleSidePanelResizeStart = useCallback((side: ResizableSide, event: ResizeStartEvent) => {
    event.preventDefault();
    const isPointerResize = getResizeInputMode(event) === "pointer";

    const startX = event.clientX;
    const startWidth = side === "left" ? workspaceSidebarWidth : detailPanelWidth;
    const gridWidth =
      event.currentTarget.parentElement?.parentElement?.clientWidth ??
      getWorkspaceGridWidth();
    const bounds = getSidePanelResizeBounds({
      side,
      gridWidth,
      detailPanelWidth,
      projectNotesPanelWidth,
      isNodeDetailPanelCollapsed,
      isProjectNotesSidePanelOpen,
      canShowInlineProjectNotes: isDesktopForInlineNotes(),
    });
    const restoreWidthRef =
      side === "left" ? workspaceSidebarRestoreWidthRef : detailPanelRestoreWidthRef;

    function resizeTo(clientX: number) {
      const deltaX = side === "left" ? clientX - startX : startX - clientX;
      const rawWidth = startWidth + deltaX;

      if (rawWidth < bounds.collapseWidth) {
        restoreWidthRef.current = startWidth;
        if (side === "left") {
          setIsWorkspaceSidebarCollapsed(true);
        } else {
          setIsNodeDetailPanelCollapsed(true);
          setIsProjectNotesPanelOpen(false);
        }
        return;
      }

      const nextWidth = clamp(rawWidth, bounds.minWidth, bounds.maxWidth);
      if (side === "left") {
        setWorkspaceSidebarWidth(nextWidth);
        if (rawWidth >= bounds.minWidth) setIsWorkspaceSidebarCollapsed(false);
      } else {
        setDetailPanelWidth(nextWidth);
        if (rawWidth >= bounds.minWidth) setIsNodeDetailPanelCollapsed(false);
      }
    }

    function handlePointerMove(moveEvent: globalThis.PointerEvent) {
      resizeTo(moveEvent.clientX);
    }

    function handleMouseMove(moveEvent: globalThis.MouseEvent) {
      resizeTo(moveEvent.clientX);
    }

    function handlePointerUp() {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
    }

    function handleMouseUp() {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    }

    if (isPointerResize) {
      window.addEventListener("pointermove", handlePointerMove);
      window.addEventListener("pointerup", handlePointerUp, { once: true });
    } else {
      window.addEventListener("mousemove", handleMouseMove);
      window.addEventListener("mouseup", handleMouseUp, { once: true });
    }
  }, [
    detailPanelWidth,
    getWorkspaceGridWidth,
    isNodeDetailPanelCollapsed,
    isProjectNotesSidePanelOpen,
    projectNotesPanelWidth,
    workspaceSidebarWidth,
  ]);

  const handleWorkspaceSidebarResizeStart = useCallback(
    (event: ResizeStartEvent) => handleSidePanelResizeStart("left", event),
    [handleSidePanelResizeStart],
  );

  const handlePanelResizeStart = useCallback(
    (event: ResizeStartEvent) => handleSidePanelResizeStart("right", event),
    [handleSidePanelResizeStart],
  );

  const handleProjectNotesPanelResizeStart = useCallback((event: ResizeStartEvent) => {
    event.preventDefault();
    const isPointerResize = getResizeInputMode(event) === "pointer";

    const startX = event.clientX;
    const startWidth = projectNotesPanelWidth;
    const gridWidth = event.currentTarget.parentElement?.parentElement?.clientWidth ?? 0;
    const bounds = getProjectNotesPanelResizeBounds({
      gridWidth,
      detailPanelWidth,
    });

    function resizeTo(clientX: number) {
      const deltaX = startX - clientX;
      setProjectNotesPanelWidth(
        clamp(startWidth + deltaX, bounds.minWidth, bounds.maxWidth),
      );
    }

    function handlePointerMove(moveEvent: globalThis.PointerEvent) {
      resizeTo(moveEvent.clientX);
    }

    function handleMouseMove(moveEvent: globalThis.MouseEvent) {
      resizeTo(moveEvent.clientX);
    }

    function handlePointerUp() {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
    }

    function handleMouseUp() {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    }

    if (isPointerResize) {
      window.addEventListener("pointermove", handlePointerMove);
      window.addEventListener("pointerup", handlePointerUp, { once: true });
    } else {
      window.addEventListener("mousemove", handleMouseMove);
      window.addEventListener("mouseup", handleMouseUp, { once: true });
    }
  }, [detailPanelWidth, projectNotesPanelWidth]);

  useEffect(() => {
    if (canvasIntro) return;
    setCanvasIntroPanOffsetY(0);
  }, [canvasIntro]);

  useEffect(() => {
    const completedStreamingMessage = activeStreamingMessageRef.current;
    activeStreamingMessageRef.current =
      streamingNodeId && streamingMessageId
        ? { nodeId: streamingNodeId }
        : null;

    if (!completedStreamingMessage || streamingNodeId || aiError) return;

    const completedNode =
      project.nodes[completedStreamingMessage.nodeId] ??
      (selectedNodeId ? project.nodes[selectedNodeId] : null);
    const completedMessage = completedNode?.messages.find(
      (message) => message.role === "assistant" && message.content.trim(),
    );

    if (!completedMessage?.content.trim()) return;
    openMobileChatDrawerIfNeeded();
  }, [
    aiError,
    openMobileChatDrawerIfNeeded,
    project.nodes,
    selectedNodeId,
    streamingMessageId,
    streamingNodeId,
  ]);

  useEffect(() => {
    if (!hasProjectNotes && mobileWorkspaceView === "notes") {
      setMobileWorkspaceView("chat");
      restoreAutoCollapsedSidebarForNotes();
    }
    if (!hasProjectNotes && mobileDrawerView === "notes") {
      setMobileDrawerView("chat");
      restoreAutoCollapsedSidebarForNotes();
    }
  }, [
    hasProjectNotes,
    mobileDrawerView,
    mobileWorkspaceView,
    restoreAutoCollapsedSidebarForNotes,
  ]);

  useEffect(() => {
    if (!isProjectNotesPanelOpen) return undefined;

    function syncSidebarForInlineNotes() {
      if (isCompactDesktopForInlineNotes()) {
        if (!isWorkspaceSidebarCollapsed) {
          workspaceSidebarRestoreWidthRef.current = workspaceSidebarWidth;
          autoCollapsedSidebarForNotesRef.current = true;
          setIsWorkspaceSidebarCollapsed(true);
        }
        return;
      }

      restoreAutoCollapsedSidebarForNotes();
    }

    syncSidebarForInlineNotes();
    window.addEventListener("resize", syncSidebarForInlineNotes);

    return () => window.removeEventListener("resize", syncSidebarForInlineNotes);
  }, [
    isProjectNotesPanelOpen,
    isWorkspaceSidebarCollapsed,
    restoreAutoCollapsedSidebarForNotes,
    workspaceSidebarWidth,
  ]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (
        !(event.metaKey || event.ctrlKey) ||
        event.altKey ||
        event.key.toLowerCase() !== "k"
      ) {
        return;
      }

      event.preventDefault();
      if (isMobileWorkspaceViewport()) {
        if (usesMobileDrawers) {
          setMobileDrawerView("outline");
        } else {
          setMobileWorkspaceView("outline");
          if (isWorkspaceSidebarCollapsed) {
            handleExpandWorkspaceSidebar();
          }
        }
      } else if (isWorkspaceSidebarCollapsed) {
        handleExpandWorkspaceSidebar();
      }
      setSidebarSearchFocusRequest((current) => current + 1);
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleExpandWorkspaceSidebar, isWorkspaceSidebarCollapsed, usesMobileDrawers]);

  useEffect(() => {
    if (!isProjectNotesPanelOpen) return undefined;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        handleCloseProjectNotesPanel();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleCloseProjectNotesPanel, isProjectNotesPanelOpen]);

  useEffect(() => {
    const grid = workspaceGridRef.current;
    if (!grid) return undefined;

    let animationFrame = 0;
    const scheduleClamp = () => {
      window.cancelAnimationFrame(animationFrame);
      animationFrame = window.requestAnimationFrame(() => {
        clampWorkspacePanels(grid.clientWidth);
      });
    };
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(scheduleClamp);

    scheduleClamp();
    observer?.observe(grid);
    window.addEventListener("resize", scheduleClamp);

    return () => {
      window.cancelAnimationFrame(animationFrame);
      observer?.disconnect();
      window.removeEventListener("resize", scheduleClamp);
    };
  }, [clampWorkspacePanels]);

  return (
    <main
      aria-labelledby="workspace-title"
      data-testid="workspace-shell"
      data-draft-workspace={dataDraftWorkspace ? "true" : undefined}
      className="branchmind-workspace-surface relative flex h-[100svh] min-h-[100svh] flex-col overflow-hidden bg-surface-bg p-2 text-neutral-900 sm:p-3 lg:h-[100dvh] lg:min-h-[640px] lg:p-0"
    >
      <h1 id="workspace-title" className="sr-only">
        {project.title}
      </h1>

      {topBanner}

      {aiError && !selectedNode && (
        <p
          role="alert"
          data-testid="workspace-error-alert"
          className="rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm font-bold text-danger-700"
        >
          {aiError}
        </p>
      )}

      {syncFailure && (
        <div
          role="alert"
          aria-live="polite"
          data-testid="project-sync-status"
          data-status="failed"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm font-bold text-danger-700"
        >
          <span>{syncFailure.message}</span>
          <button
            type="button"
            data-testid="retry-project-sync-button"
            onClick={syncFailure.onRetry}
            className="inline-flex min-h-9 items-center gap-2 rounded-xl bg-white px-3 text-xs font-black text-danger-700 transition hover:bg-danger-50"
          >
            <RefreshCcw size={15} />
            {copy.common.retry}
          </button>
        </div>
      )}

      {isAnyMobileDrawerOpen && (
        <button
          type="button"
          aria-label={copy.workspace.closeSidePanels}
          data-testid="mobile-drawer-backdrop"
          onClick={handleCloseMobileDrawers}
          className="fixed inset-0 z-30 bg-neutral-900/20 backdrop-blur-[1px] lg:hidden"
        />
      )}

      {!usesMobileDrawers && (
        <div
          role="tablist"
          aria-label={copy.workspace.views}
          data-testid="workspace-mobile-view-tabs"
          className={mobileTabsClassName}
        >
          {visibleMobileTabs.map((tab) => {
            const selected = mobileWorkspaceView === tab.id;

            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                data-testid={`workspace-mobile-view-${tab.id}`}
                onClick={() => handleSelectMobileWorkspaceView(tab.id)}
                className={`inline-flex min-h-10 items-center justify-center gap-1 rounded-xl text-[11px] font-black transition focus:outline-none focus:ring-2 focus:ring-brand-300 sm:min-h-11 sm:gap-1.5 sm:text-xs ${
                  selected
                    ? "bg-brand-600 text-white shadow-md shadow-brand-200/30"
                    : "bg-white/80 text-neutral-700 hover:bg-white"
                }`}
              >
                {tab.icon}
                <span>
                  {tab.id === "map"
                    ? copy.workspace.map
                    : tab.id === "outline"
                      ? copy.workspace.outline
                      : tab.id === "chat"
                        ? copy.workspace.chat
                        : copy.common.notes}
                </span>
              </button>
            );
          })}
        </div>
      )}

      <div
        ref={workspaceGridRef}
        className={workspaceGridClassName}
        style={workspaceGridStyle}
      >
        {shouldRenderWorkspaceSidebar && (
          <div className={workspaceSidebarMobileClassName}>
            <WorkspaceSidebar
              footer={<AuthPanel placement="top" variant="sidebar" className="w-full" />}
              project={project}
              selectedNodeId={selectedNodeId}
              searchFocusRequest={sidebarSearchFocusRequest}
              onSelectNode={handleSelectNodeFromOutline}
              onCollapse={handleCloseWorkspaceSidebar}
              onOpenNotes={hasProjectNotes ? handleOpenProjectNotesPanel : undefined}
            />
          </div>
        )}
        {!isWorkspaceSidebarCollapsed && (
          <WorkspaceResizeHandle
            orientation="vertical"
            ariaLabel={copy.workspace.resizeSidebar}
            testId="resize-workspace-sidebar"
            className="lg:absolute lg:inset-y-0 lg:left-[var(--workspace-sidebar-width)] lg:z-30 lg:h-full lg:w-2"
            onResizeStart={handleWorkspaceSidebarResizeStart}
          />
        )}
        <section
          aria-labelledby="mind-map-section-title"
          data-testid="mind-map-canvas"
          className={mapShellClassName}
        >
          <h2 id="mind-map-section-title" className="sr-only">
            {copy.workspace.map}
          </h2>
          {canvasIntro && (
            <div
              data-home-canvas-intro
              className={canvasIntroClassName}
              style={canvasIntroStyle}
            >
              {canvasIntro}
            </div>
          )}
          {shouldRenderWorkspaceSidebarToggle && (
            <CanvasCornerToggleButton
              side="left"
              ariaLabel={copy.workspace.expandSidebar}
              testId="expand-workspace-sidebar-button"
              expanded={isWorkspaceSidebarMobileDrawerOpen || !isWorkspaceSidebarCollapsed}
              showOnMobile={usesMobileDrawers}
              mobileOnly={usesMobileOnlyDrawers && !isWorkspaceSidebarCollapsed}
              onClick={handleOpenWorkspaceSidebar}
            >
              <PanelLeftOpen size={18} />
            </CanvasCornerToggleButton>
          )}
          {shouldRenderNodeDetailPanelToggle && (
            <CanvasCornerToggleButton
              side="right"
              ariaLabel={copy.workspace.expandNodeDetails}
              testId="expand-node-detail-panel-button"
              expanded={isNodeDetailMobileDrawerOpen || !isNodeDetailPanelCollapsed}
              showOnMobile={usesMobileDrawers}
              mobileOnly={usesMobileOnlyDrawers && !isNodeDetailPanelCollapsed}
              onClick={handleOpenNodeDetailPanel}
            >
              <PanelRightOpen size={18} />
            </CanvasCornerToggleButton>
          )}
          <div className={mindMapFrameClassName}>
            <MindMap
              project={project}
              selectedNodeId={selectedNodeId}
              onSelectNode={handleSelectNodeFromMap}
              onCreateNode={onQuickCreateNode}
              onToggleNode={onToggleNode}
              onMoveNode={onMoveNode}
              creatingNodeId={
                disableNodeCreationActions ? project.rootNodeId : creatingNodeId
              }
              streamingNodeId={streamingNodeId}
              inlineNodeComposer={inlineNodeComposer}
              onHomeCanvasPanOffsetChange={
                canvasIntro ? setCanvasIntroPanOffsetY : undefined
              }
              homeCanvasLeftInset={canvasIntro ? homeCanvasLeftInset : 0}
              canvasLeftInset={isWorkspaceSidebarCollapsed ? 0 : workspaceSidebarWidth}
            />
          </div>
          {canvasFooter && (
            <div
              data-home-canvas-footer
              className="pointer-events-none absolute inset-x-3 bottom-4 z-20 flex justify-center lg:left-[calc(var(--home-canvas-left-inset,0px)+1rem)] lg:right-4"
            >
              {canvasFooter}
            </div>
          )}
        </section>
        {!isNodeDetailPanelCollapsed && (
          <WorkspaceResizeHandle
            orientation="vertical"
            ariaLabel={copy.workspace.resizeNodeDetails}
            testId="resize-node-details-panel"
            onResizeStart={handlePanelResizeStart}
          />
        )}
        {shouldRenderNodeDetailPanel && (
          <div className={nodeDetailMobileClassName}>
            <NodeDetailPanel
              node={selectedNode}
              conversationMessages={selectedConversationMessages}
              conversationFocusRequest={conversationFocusRequest}
              onCreateNode={onCreateNode}
              onAppendNodeMessage={onAppendNodeMessage}
              onPopulateNode={onPopulateNode}
              onEditUserMessage={onEditUserMessage}
              onRetryAssistantMessage={onRetryAssistantMessage}
              onUpdateNodeTitle={onUpdateNodeTitle}
              onToggleNode={onToggleNode}
              onDeleteNode={onDeleteNode}
              deleteDescendantCount={selectedNodeDescendantCount}
              isCreating={isSelectedNodeCreating}
              streamingMessageId={streamingMessageId}
              onStopStreaming={onStopStreaming}
              isNotesOpen={isProjectNotesSidePanelOpen || isProjectNotesMobileViewOpen}
              error={aiError}
              onToggleNotes={handleToggleProjectNotesPanel}
              onCollapse={handleCloseNodeDetailPanel}
              initialSubmit={nodeDetailOptions?.initialSubmit}
              autoPreparePdfAttachments={nodeDetailOptions?.autoPreparePdfAttachments}
              onBeforeInitialSubmit={nodeDetailOptions?.onBeforeInitialSubmit}
              onStartProject={nodeDetailOptions?.onStartProject}
              showNotesAction={
                hasProjectNotes && (nodeDetailOptions?.showNotesAction ?? true)
              }
              showCollapseButton={nodeDetailOptions?.showCollapseButton ?? true}
              showComposer={inlineNodeComposer?.nodeId !== selectedNode?.id}
              composerPlaceholder={nodeDetailOptions?.composerPlaceholder}
              submitLabel={nodeDetailOptions?.submitLabel}
            />
          </div>
        )}
        {shouldShowProjectNotesDrawer && (
          <WorkspaceResizeHandle
            orientation="vertical"
            ariaLabel={copy.workspace.resizeProjectNotes}
            testId="resize-project-notes-panel"
            onResizeStart={handleProjectNotesPanelResizeStart}
          />
        )}
        {shouldShowProjectNotesPanel && projectNotesConfig && (
          <div
            data-testid="project-notes-window"
            className={
              isProjectNotesMobileDrawerOpen
                ? "branchmind-mobile-drawer branchmind-mobile-drawer-right fixed bottom-2 right-2 top-2 z-40 flex w-[min(88vw,360px)] min-w-0 lg:hidden"
                : isProjectNotesMobileViewOpen
                ? "h-full max-h-full min-h-0 min-w-0 overflow-hidden lg:relative lg:inset-auto lg:z-auto lg:h-full lg:max-h-full lg:w-full lg:max-w-none"
                : "fixed bottom-3 right-3 top-3 z-40 flex min-h-0 w-[calc(100vw-24px)] max-w-[420px] min-w-0 overflow-hidden lg:relative lg:inset-auto lg:z-auto lg:h-full lg:max-h-full lg:w-full lg:max-w-none"
            }
          >
            <ProjectNotesPanel
              projectId={project.id}
              projectTitle={project.title}
              projectNotes={projectNotesConfig.projectNotes}
              projectNodes={project.nodes}
              node={selectedNode}
              isCreating={isSelectedNodeCreating}
              onUpdateProjectNotes={projectNotesConfig.onUpdateProjectNotes}
              onClose={handleCloseProjectNotesPanel}
              backAction={
                isProjectNotesMobileViewOpen
                  ? {
                      label: copy.workspace.backToChat,
                      onClick: handleReturnToChatFromProjectNotes,
                    }
                  : undefined
              }
            />
          </div>
        )}
      </div>
    </main>
  );
}

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Compass, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AuthPromptDialog } from "@/components/auth/AuthPromptDialog";
import { useLanguage } from "@/components/language/LanguageProvider";
import { ROOT_POSITION } from "@/lib/graph";
import { HOME_DEMO_DISMISSED_STORAGE_KEY } from "@/lib/home-onboarding-demo";
import type {
  ChatAttachment,
  ChatModelSelection,
  ChatSkill,
  NodePosition,
  Project,
} from "@/lib/types";
import { useAuthStore } from "@/store/useAuthStore";
import { useBranchMindStore } from "@/store/useBranchMindStore";
import { WorkspaceCanvasShell } from "./WorkspaceCanvasShell";

const DRAFT_PROJECT_ID = "home-draft-project";
const DRAFT_ROOT_NODE_ID = "home-draft-root";
const DRAFT_TIMESTAMP = "2026-01-01T00:00:00.000Z";
const HOME_TAGLINE_INTERVAL_MS = 4000;
const HOME_TAGLINE_EXIT_MS = 260;
const HOME_TAGLINE_ENTER_MS = 420;

type HomeTaglinePhase = "idle" | "leaving" | "entering";

function createDraftProject(
  rootPosition: NodePosition,
  copy: ReturnType<typeof useLanguage>["copy"],
): Project {
  return {
    id: DRAFT_PROJECT_ID,
    title: copy.home.newWorkspace,
    notes: "",
    rootNodeId: DRAFT_ROOT_NODE_ID,
    nodes: {
      [DRAFT_ROOT_NODE_ID]: {
        id: DRAFT_ROOT_NODE_ID,
        projectId: DRAFT_PROJECT_ID,
        parentId: null,
        title: copy.home.newNode,
        titleManuallyEdited: false,
        summary: copy.home.draftNodeSummary,
        messages: [],
        children: [],
        position: rootPosition,
        branchType: "root",
        collapsed: false,
        createdAt: DRAFT_TIMESTAMP,
        updatedAt: DRAFT_TIMESTAMP,
      },
    },
    createdAt: DRAFT_TIMESTAMP,
    updatedAt: DRAFT_TIMESTAMP,
  };
}

function ignoreQuickCreateNode() {}

async function ignoreCreateNode() {
  return null;
}

async function ignoreMessageMutation() {
  return false;
}

function ignoreNodeMutation() {}

const HOME_DEMO_E2E_SKIP_STORAGE_KEY = "branchmind-e2e-skip-home-demo";

function shouldShowHomeOnboardingDemo() {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  try {
    if (window.localStorage.getItem(HOME_DEMO_E2E_SKIP_STORAGE_KEY) === "1") return false;
    if (window.localStorage.getItem(HOME_DEMO_DISMISSED_STORAGE_KEY) === "1") return false;
    return true;
  } catch {
    return true;
  }
}

export function HomeDraftWorkspace() {
  const { copy } = useLanguage();
  const router = useRouter();
  const [selectedNodeId, setSelectedNodeId] = useState(DRAFT_ROOT_NODE_ID);
  const [rootPosition, setRootPosition] = useState<NodePosition>(ROOT_POSITION);
  const [taglineIndex, setTaglineIndex] = useState(0);
  const [taglinePhase, setTaglinePhase] = useState<HomeTaglinePhase>("idle");
  const [isAuthPromptOpen, setIsAuthPromptOpen] = useState(false);
  const [showOnboardingDemo, setShowOnboardingDemo] = useState<boolean | null>(null);
  const [homeDemoPhase, setHomeDemoPhase] = useState<"off" | "playing" | "closing">("off");
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [replayDemoRequest, setReplayDemoRequest] = useState(0);
  const pendingSubmitRef = useRef<(() => void) | null>(null);
  const sessionStatus = useAuthStore((state) => state.sessionStatus);
  const ensureSessionLoaded = useAuthStore((state) => state.ensureSessionLoaded);
  const hydrate = useBranchMindStore((state) => state.hydrate);
  const createProject = useBranchMindStore((state) => state.createProject);
  const creatingProject = useBranchMindStore((state) => state.creatingProject);
  const aiError = useBranchMindStore((state) => state.aiError);
  const clearAiError = useBranchMindStore((state) => state.clearAiError);
  const draftProject = useMemo(() => createDraftProject(rootPosition, copy), [copy, rootPosition]);
  const promptSuggestions =
    copy.home.suggestions[taglineIndex % copy.home.suggestions.length];

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  // Keep the server-rendered composer hidden until the client knows whether to play the demo.
  useLayoutEffect(() => {
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setPrefersReducedMotion(reducedMotion);
    const canAutoPlay =
      !reducedMotion &&
      useAuthStore.getState().sessionStatus !== "authenticated" &&
      shouldShowHomeOnboardingDemo();
    setShowOnboardingDemo(canAutoPlay);
    if (canAutoPlay) {
      setHomeDemoPhase("playing");
    }
  }, []);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const handleChange = () => setPrefersReducedMotion(mediaQuery.matches);
    handleChange();
    mediaQuery.addEventListener("change", handleChange);
    return () => mediaQuery.removeEventListener("change", handleChange);
  }, []);

  useEffect(() => {
    void ensureSessionLoaded();
  }, [ensureSessionLoaded]);

  useEffect(() => {
    if (sessionStatus === "authenticated" && showOnboardingDemo === true) {
      setShowOnboardingDemo(false);
    }
  }, [sessionStatus, showOnboardingDemo]);

  useEffect(() => {
    if (copy.home.taglines.length < 2) return undefined;

    let exitTimer: number | undefined;
    let enterTimer: number | undefined;
    const interval = window.setInterval(() => {
      setTaglinePhase("leaving");
      exitTimer = window.setTimeout(() => {
        setTaglineIndex(
          (currentIndex) => (currentIndex + 1) % copy.home.taglines.length,
        );
        setTaglinePhase("entering");
        enterTimer = window.setTimeout(() => {
          setTaglinePhase("idle");
        }, HOME_TAGLINE_ENTER_MS);
      }, HOME_TAGLINE_EXIT_MS);
    }, HOME_TAGLINE_INTERVAL_MS);

    return () => {
      window.clearInterval(interval);
      if (exitTimer !== undefined) window.clearTimeout(exitTimer);
      if (enterTimer !== undefined) window.clearTimeout(enterTimer);
    };
  }, [copy.home.taglines]);

  const handleSelectNode = useCallback((nodeId: string) => {
    if (nodeId === DRAFT_ROOT_NODE_ID) setSelectedNodeId(nodeId);
  }, []);

  const handleMoveNode = useCallback((nodeId: string, position: NodePosition) => {
    if (nodeId !== DRAFT_ROOT_NODE_ID) return;
    setRootPosition(position);
  }, []);

  const handleStartProject = useCallback(
    async (
      instruction: string,
      attachments: ChatAttachment[] = [],
      modelSelection?: ChatModelSelection,
      skill?: ChatSkill,
    ) => {
      clearAiError();
      const projectId = await createProject(instruction, attachments, modelSelection, skill);
      if (projectId) router.replace(`/workspace/${projectId}`);
      return projectId;
    },
    [clearAiError, createProject, router],
  );

  const handleBeforeStartProject = useCallback(
    async (resumeSubmit: () => void) => {
      await ensureSessionLoaded();
      if (useAuthStore.getState().sessionStatus !== "anonymous") return true;

      pendingSubmitRef.current = resumeSubmit;
      setIsAuthPromptOpen(true);
      return false;
    },
    [ensureSessionLoaded],
  );

  const handleAuthPromptOpenChange = useCallback((open: boolean) => {
    setIsAuthPromptOpen(open);
    if (!open) pendingSubmitRef.current = null;
  }, []);

  const handleAuthPromptAuthenticated = useCallback(() => {
    setIsAuthPromptOpen(false);
    const resumeSubmit = pendingSubmitRef.current;
    pendingSubmitRef.current = null;
    if (resumeSubmit) window.setTimeout(resumeSubmit, 0);
  }, []);

  const handleDismissHomeOnboardingDemo = useCallback(() => {
    setShowOnboardingDemo(false);
    try {
      window.localStorage.setItem(HOME_DEMO_DISMISSED_STORAGE_KEY, "1");
    } catch {
      // Ignore storage failures in restricted browsing contexts.
    }
  }, []);

  const handleReplayHomeDemo = useCallback(() => {
    if (prefersReducedMotion || creatingProject) return;
    setReplayDemoRequest((current) => current + 1);
  }, [creatingProject, prefersReducedMotion]);

  const effectiveAutoPlay =
    showOnboardingDemo === true && sessionStatus !== "authenticated";
  const canShowReplayButton =
    showOnboardingDemo !== null && homeDemoPhase === "off" && !prefersReducedMotion;

  const autoPrepareHomePdfAttachments =
    sessionStatus === "authenticated" || sessionStatus === "local";
  const visibleAiError =
    sessionStatus === "anonymous" && aiError === copy.auth.authRequired
      ? null
      : aiError;
  const taglineClassName = [
    "home-tagline-rotator",
    `home-tagline-rotator-${taglinePhase}`,
    "mt-4 text-base font-bold text-neutral-500 sm:text-2xl",
  ].join(" ");

  return (
    <div
      className="contents"
      data-home-demo-pending={showOnboardingDemo === null ? "true" : undefined}
    >
      <WorkspaceCanvasShell
        project={draftProject}
        selectedNodeId={selectedNodeId}
        aiError={visibleAiError}
        creatingNodeId={null}
        streamingNodeId={creatingProject ? DRAFT_ROOT_NODE_ID : null}
        streamingMessageId={null}
        onSelectNode={handleSelectNode}
        onQuickCreateNode={ignoreQuickCreateNode}
        onCreateNode={ignoreCreateNode}
        onAppendNodeMessage={ignoreMessageMutation}
        onPopulateNode={ignoreMessageMutation}
        onEditUserMessage={ignoreMessageMutation}
        onRetryAssistantMessage={ignoreMessageMutation}
        onUpdateNodeTitle={ignoreMessageMutation}
        onToggleNode={ignoreNodeMutation}
        onDeleteNode={ignoreNodeMutation}
        onMoveNode={handleMoveNode}
        dataDraftWorkspace
        disableNodeCreationActions
        initialWorkspaceSidebarCollapsed
        initialNodeDetailPanelCollapsed
        mobileNavigationMode="drawers"
        canvasIntro={
          <div
            data-testid="home-hero"
            className="branchmind-home-hero max-w-[min(760px,calc(100vw-36px))] text-center sm:max-w-[min(760px,calc(100vw-48px))]"
          >
            <p className="branchmind-home-logo home-title-soft text-[42px] font-black leading-none text-neutral-900 sm:text-7xl lg:text-[length:var(--home-hero-title-size,6rem)]">
              BranchMind
            </p>
            <p
              data-testid="home-hero-tagline"
              className={taglineClassName}
              aria-live="polite"
              aria-atomic="true"
            >
              {copy.home.taglines[taglineIndex]}
            </p>
          </div>
        }
        canvasFooter={
          <div className="pointer-events-auto inline-flex flex-wrap items-center justify-center gap-1.5 rounded-full border border-neutral-200/85 bg-white/88 px-2 py-1.5 shadow-sm backdrop-blur">
            <Link
              href="/demo"
              data-testid="home-explore-demo-link"
              className="inline-flex min-h-8 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-extrabold text-brand-700 transition hover:bg-brand-50 focus:outline-none focus:ring-2 focus:ring-brand-200"
            >
              <Compass size={14} aria-hidden="true" />
              <span>{copy.home.exploreSampleCanvas}</span>
            </Link>
            {canShowReplayButton && (
              <>
                <span aria-hidden="true" className="h-3.5 w-px bg-neutral-200" />
                <button
                  type="button"
                  onClick={handleReplayHomeDemo}
                  disabled={creatingProject}
                  data-testid="replay-home-demo-button"
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-extrabold text-neutral-600 transition hover:bg-neutral-100 hover:text-neutral-900 focus:outline-none focus:ring-2 focus:ring-brand-200 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <RotateCcw size={13} aria-hidden="true" />
                  <span>{copy.home.replayDemo}</span>
                </button>
              </>
            )}
          </div>
        }
        inlineNodeComposer={{
          nodeId: DRAFT_ROOT_NODE_ID,
          isBusy: creatingProject,
          error: visibleAiError,
          onBeforeSubmit: handleBeforeStartProject,
          onSubmit: handleStartProject,
          autoPreparePdfAttachments: autoPrepareHomePdfAttachments,
          placeholder: copy.home.composerPlaceholder,
          submitLabel: copy.home.start,
          variant: "home",
          suggestions: promptSuggestions,
          suggestionsAnimationPhase: taglinePhase,
          onboardingDemo:
            showOnboardingDemo === null
              ? undefined
              : {
                  autoPlay: effectiveAutoPlay,
                  allowIdleReplay: false,
                  replayRequest: replayDemoRequest,
                  onDismiss: handleDismissHomeOnboardingDemo,
                  onPhaseChange: setHomeDemoPhase,
                },
        }}
        nodeDetailOptions={{
          initialSubmit: true,
          autoPreparePdfAttachments: autoPrepareHomePdfAttachments,
          onBeforeInitialSubmit: handleBeforeStartProject,
          onStartProject: handleStartProject,
          showNotesAction: false,
          composerPlaceholder: copy.home.composerPlaceholder,
          submitLabel: copy.home.start,
        }}
      />
      <AuthPromptDialog
        open={isAuthPromptOpen}
        onOpenChange={handleAuthPromptOpenChange}
        onAuthenticated={handleAuthPromptAuthenticated}
      />
    </div>
  );
}

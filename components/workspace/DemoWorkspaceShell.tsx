"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Compass, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { AuthPromptDialog } from "@/components/auth/AuthPromptDialog";
import { useLanguage } from "@/components/language/LanguageProvider";
import { createSampleProject } from "@/lib/sample-project";
import type { NodePosition, Project } from "@/lib/types";
import { useAuthStore } from "@/store/useAuthStore";
import { WorkspaceCanvasShell } from "./WorkspaceCanvasShell";

export function DemoWorkspaceShell() {
  const { language, copy } = useLanguage();
  const router = useRouter();
  const ensureSessionLoaded = useAuthStore((state) => state.ensureSessionLoaded);
  const [project, setProject] = useState<Project>(() => createSampleProject(language));
  const [selectedNodeId, setSelectedNodeId] = useState<string>(
    () => createSampleProject(language).rootNodeId,
  );
  const [isAuthPromptOpen, setIsAuthPromptOpen] = useState(false);
  const [readOnlyNotice, setReadOnlyNotice] = useState<string | null>(null);
  const previousLanguageRef = useRef(language);

  useEffect(() => {
    void ensureSessionLoaded();
  }, [ensureSessionLoaded]);

  useEffect(() => {
    if (previousLanguageRef.current === language) return;
    previousLanguageRef.current = language;
    const nextProject = createSampleProject(language);
    setProject(nextProject);
    setSelectedNodeId((current) =>
      current && nextProject.nodes[current] ? current : nextProject.rootNodeId,
    );
    setReadOnlyNotice(null);
  }, [language]);

  const promptReadOnlyAction = useCallback(() => {
    if (useAuthStore.getState().sessionStatus === "anonymous") {
      setIsAuthPromptOpen(true);
      return;
    }
    setReadOnlyNotice(copy.demo.readOnlyActionNotice);
  }, [copy.demo.readOnlyActionNotice]);

  const handleStartOwnWorkspace = useCallback(async () => {
    await ensureSessionLoaded();
    if (useAuthStore.getState().sessionStatus === "anonymous") {
      setIsAuthPromptOpen(true);
      return;
    }
    router.push("/");
  }, [ensureSessionLoaded, router]);

  const handleAuthenticated = useCallback(() => {
    setIsAuthPromptOpen(false);
    router.push("/");
  }, [router]);

  const handleSelectNode = useCallback((nodeId: string) => {
    setSelectedNodeId((current) => (project.nodes[nodeId] ? nodeId : current));
  }, [project.nodes]);

  const handleToggleNode = useCallback((nodeId: string) => {
    setProject((current) => {
      const target = current.nodes[nodeId];
      if (!target) return current;
      return {
        ...current,
        nodes: {
          ...current.nodes,
          [nodeId]: {
            ...target,
            collapsed: !target.collapsed,
          },
        },
      };
    });
  }, []);

  const handleMoveNode = useCallback((nodeId: string, position: NodePosition) => {
    setProject((current) => {
      const target = current.nodes[nodeId];
      if (!target) return current;
      return {
        ...current,
        nodes: {
          ...current.nodes,
          [nodeId]: {
            ...target,
            position: { x: position.x, y: position.y },
          },
        },
      };
    });
  }, []);

  const handleQuickCreateNode = useCallback(() => {
    promptReadOnlyAction();
  }, [promptReadOnlyAction]);

  const handleCreateNode = useCallback(async () => {
    promptReadOnlyAction();
    return null;
  }, [promptReadOnlyAction]);

  const handleReadOnlyBooleanMutation = useCallback(async () => {
    promptReadOnlyAction();
    return false;
  }, [promptReadOnlyAction]);

  const handleDeleteNode = useCallback(() => {
    promptReadOnlyAction();
  }, [promptReadOnlyAction]);

  return (
    <div className="contents" data-demo-workspace="true">
      <WorkspaceCanvasShell
        project={project}
        selectedNodeId={selectedNodeId}
        aiError={null}
        creatingNodeId={null}
        streamingNodeId={null}
        streamingMessageId={null}
        onSelectNode={handleSelectNode}
        onQuickCreateNode={handleQuickCreateNode}
        onCreateNode={handleCreateNode}
        onAppendNodeMessage={handleReadOnlyBooleanMutation}
        onPopulateNode={handleReadOnlyBooleanMutation}
        onEditUserMessage={handleReadOnlyBooleanMutation}
        onRetryAssistantMessage={handleReadOnlyBooleanMutation}
        onUpdateNodeTitle={handleReadOnlyBooleanMutation}
        onToggleNode={handleToggleNode}
        onDeleteNode={handleDeleteNode}
        onMoveNode={handleMoveNode}
        projectNotesConfig={{
          projectNotes: project.notes,
          onUpdateProjectNotes: handleReadOnlyBooleanMutation,
        }}
        nodeDetailOptions={{
          autoPreparePdfAttachments: false,
          composerPlaceholder: copy.demo.composerPlaceholder,
        }}
        mobileNavigationMode="drawers"
        topBanner={
          <div className="shrink-0">
            <div
              role="region"
              aria-label={copy.demo.badge}
              data-testid="demo-workspace-banner"
              className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-neutral-200/85 bg-white/95 px-3 py-2 shadow-sm backdrop-blur sm:px-4 lg:mb-0 lg:rounded-none lg:border-x-0 lg:border-t-0 lg:shadow-none"
            >
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-brand-200/80 bg-brand-50 px-2.5 py-0.5 text-xs font-black text-brand-700">
                  <Compass size={13} aria-hidden="true" />
                  {copy.demo.badge}
                </span>
                <p className="text-xs font-bold leading-5 text-neutral-600 sm:text-sm">
                  {copy.demo.bannerDescription}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Link
                  href="/"
                  data-testid="demo-back-home-link"
                  className="inline-flex min-h-8 items-center gap-1 rounded-full border border-neutral-200 bg-white px-3 py-1 text-xs font-extrabold text-neutral-700 transition hover:bg-neutral-50 focus:outline-none focus:ring-2 focus:ring-brand-200"
                >
                  <ArrowLeft size={13} aria-hidden="true" />
                  <span>{copy.demo.backHome}</span>
                </Link>
                <button
                  type="button"
                  onClick={() => void handleStartOwnWorkspace()}
                  data-testid="demo-start-own-workspace-button"
                  className="branchmind-primary-action inline-flex min-h-8 items-center gap-1.5 rounded-full bg-brand-600 px-3.5 py-1 text-xs font-black text-white shadow-sm transition hover:bg-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-200"
                >
                  <span>{copy.demo.startOwnWorkspace}</span>
                  <ArrowRight size={13} aria-hidden="true" />
                </button>
              </div>
            </div>
            {readOnlyNotice && (
              <div
                role="status"
                aria-live="polite"
                data-testid="demo-readonly-notice"
                className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-200/80 bg-brand-50/90 px-3 py-2 text-xs font-bold text-brand-800 sm:px-4 lg:mb-0 lg:rounded-none lg:border-x-0 lg:border-t-0"
              >
                <span>{readOnlyNotice}</span>
                <div className="flex shrink-0 items-center gap-2">
                  <Link
                    href="/"
                    className="inline-flex min-h-7 items-center gap-1 rounded-full bg-white px-2.5 py-0.5 text-xs font-black text-brand-700 shadow-xs transition hover:bg-brand-100/70 focus:outline-none focus:ring-2 focus:ring-brand-200"
                  >
                    {copy.demo.startOwnWorkspace}
                  </Link>
                  <button
                    type="button"
                    onClick={() => setReadOnlyNotice(null)}
                    aria-label={copy.demo.dismissNotice}
                    data-testid="demo-dismiss-readonly-notice-button"
                    className="grid h-7 w-7 place-items-center rounded-full text-brand-700 transition hover:bg-brand-100 focus:outline-none focus:ring-2 focus:ring-brand-200"
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}
          </div>
        }
      />
      <AuthPromptDialog
        open={isAuthPromptOpen}
        onOpenChange={setIsAuthPromptOpen}
        onAuthenticated={handleAuthenticated}
      />
    </div>
  );
}

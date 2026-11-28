import type { Metadata } from "next";
import { DemoWorkspaceShell } from "@/components/workspace/DemoWorkspaceShell";

export const metadata: Metadata = {
  title: "Interactive Demo",
  description:
    "零注册体验 BranchMind 互动示例画布：探索 Transformer 与注意力机制的分支式知识地图与学习笔记。Explore BranchMind's interactive read-only sample canvas: inspect a branching Transformer & Attention knowledge tree with notes, zero sign-up required.",
  alternates: { canonical: "/demo" },
  robots: { index: true, follow: true },
};

export default function DemoPage() {
  return <DemoWorkspaceShell />;
}

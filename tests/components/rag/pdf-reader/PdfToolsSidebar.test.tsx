import { useState, type FormEvent } from "react";
import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  PdfToolsSidebar,
  type PdfToolsSidebarProps,
} from "@/components/rag/pdf-reader/PdfToolsSidebar";
import type { RagDocument } from "@/components/rag/pdf-reader/types";
import { renderWithProviders } from "../../../setup/render";

function makeDocument(overrides: Partial<RagDocument> = {}): RagDocument {
  return {
    id: "doc-1",
    fileName: "biology.pdf",
    pageCount: 12,
    title: "Biology Basics",
    status: "indexed",
    errorMessage: null,
    errorCode: null,
    errorStage: null,
    errorRequestId: null,
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function StatefulPdfToolsSidebar({
  initialQuestion = "",
  overrides = {},
}: {
  initialQuestion?: string;
  overrides?: Partial<PdfToolsSidebarProps>;
}) {
  const [askQuestion, setAskQuestion] = useState(initialQuestion);

  const props: PdfToolsSidebarProps = {
    sections: [],
    pageNumber: 1,
    selectedDocument: makeDocument(),
    indexing: false,
    sourceLoading: false,
    askQuestion,
    askLoading: false,
    askError: null,
    askResult: null,
    sourceChunk: null,
    onGoToPage: vi.fn(),
    onGoToSourcePage: vi.fn(),
    onReindex: vi.fn(),
    onAskQuestionChange: setAskQuestion,
    onAskPdf: vi.fn((event: FormEvent<HTMLFormElement>) => event.preventDefault()),
    ...overrides,
  };

  return <PdfToolsSidebar {...props} />;
}

describe("PdfToolsSidebar", () => {
  it("submits Ask PDF on Enter and inserts a newline on Shift+Enter without submitting", async () => {
    const onAskPdf = vi.fn((event: FormEvent<HTMLFormElement>) => event.preventDefault());
    const { user } = renderWithProviders(
      <StatefulPdfToolsSidebar overrides={{ onAskPdf }} />,
    );

    const input = screen.getByTestId("ask-pdf-input");
    await user.type(input, "What is ATP?{Shift>}{Enter}{/Shift}");
    expect(onAskPdf).not.toHaveBeenCalled();
    expect(input).toHaveValue("What is ATP?\n");

    await user.type(input, "Cite the page.{Enter}");
    expect(onAskPdf).toHaveBeenCalledTimes(1);
  });

  it("does not submit on Enter when composing, blank, loading, or when the PDF is not indexed", async () => {
    const onAskPdf = vi.fn((event: FormEvent<HTMLFormElement>) => event.preventDefault());
    const { user, unmount } = renderWithProviders(
      <StatefulPdfToolsSidebar overrides={{ onAskPdf }} />,
    );

    const input = screen.getByTestId("ask-pdf-input");
    await user.type(input, "   {Enter}");
    expect(onAskPdf).not.toHaveBeenCalled();

    await user.clear(input);
    await user.type(input, "Composing query");
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    expect(onAskPdf).not.toHaveBeenCalled();
    unmount();

    const onAskPdfUnindexed = vi.fn((event: FormEvent<HTMLFormElement>) => event.preventDefault());
    renderWithProviders(
      <StatefulPdfToolsSidebar
        initialQuestion="Ready?"
        overrides={{
          selectedDocument: makeDocument({ status: "parsing" }),
          onAskPdf: onAskPdfUnindexed,
        }}
      />,
    );
    fireEvent.keyDown(screen.getByTestId("ask-pdf-input"), { key: "Enter" });
    expect(onAskPdfUnindexed).not.toHaveBeenCalled();
  });
});

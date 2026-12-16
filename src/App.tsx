import { useEffect, useState } from 'react';
import type {
  DocumentAsset,
  DocumentProject,
  ExtractionProgress,
  SourceMode,
  TagFieldType,
  TemplateTag,
  WorkspaceStep,
} from './types/document';
import { TopBar } from './components/TopBar';
import { StartHub } from './components/StartHub';
import { DocumentEditorView } from './components/DocumentEditorView';
import { TaggingStudioView } from './components/TaggingStudioView';
import { ingestUploadedDocument } from './utils/documentIngestor';
import {
  applyHighlightBookmark,
  insertSpotTagInSource,
  latexToMarkdown,
  markdownToLatex,
  removeTagFromSource,
  renameTagInSource,
  sanitizeTagKey,
} from './utils/documentEngine';
import { exportCompiledPdf } from './utils/pdfExporter';
import {
  createSampleProposalProject,
  createSampleResearchProject,
  createScratchProject,
  deleteProjectFromStorage,
  loadSavedProjects,
  saveProjectToStorage,
} from './utils/sampleDocuments';

export default function App() {
  const [step, setStep] = useState<WorkspaceStep>('start');
  const [project, setProject] = useState<DocumentProject | null>(null);
  const [savedProjects, setSavedProjects] = useState<DocumentProject[]>(() => loadSavedProjects());

  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState<ExtractionProgress | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [aiNotice, setAiNotice] = useState<string | null>(null);
  const [aiAvailable, setAiAvailable] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  // Check server AI capability & support ?autostart=1 for instant editor entry
  useEffect(() => {
    fetch('/api/health')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { aiAvailable?: boolean } | null) => {
        if (data?.aiAvailable) setAiAvailable(true);
      })
      .catch(() => {
        // Server health optional; local conversion always works
      });

    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      const demo = createSampleProposalProject();
      setProject(demo);
      setStep('editor');
    }
  }, []);

  const openProjectInEditor = (nextProj: DocumentProject, notice?: string) => {
    setProject(nextProj);
    setAiNotice(notice ?? null);
    setUploadError(null);
    setStep('editor');
  };

  const handleUploadFile = async (file: File, useAi: boolean) => {
    setIsProcessing(true);
    setUploadError(null);
    setAiNotice(null);
    setProgress({ stage: 'reading', label: 'Inspecting document file...', percent: 10 });

    try {
      const { project: ingested, aiNote } = await ingestUploadedDocument(file, {
        useAiReconstruction: useAi,
        onProgress: setProgress,
      });
      const updatedSaved = saveProjectToStorage(ingested);
      setSavedProjects(updatedSaved);
      openProjectInEditor(ingested, aiNote);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to parse uploaded document.');
    } finally {
      setIsProcessing(false);
      setProgress(null);
    }
  };

  const handleChangeMode = (nextMode: SourceMode) => {
    setProject((prev) => {
      if (!prev || prev.activeMode === nextMode) return prev;
      if (nextMode === 'markdown') {
        return {
          ...prev,
          activeMode: 'markdown',
          markdownSource: latexToMarkdown(prev.latexSource),
        };
      }
      return {
        ...prev,
        activeMode: 'latex',
        latexSource: markdownToLatex(prev.markdownSource),
      };
    });
  };

  const handleChangeSource = (mode: SourceMode, nextValue: string) => {
    setProject((prev) => {
      if (!prev) return prev;
      if (mode === 'latex') {
        return { ...prev, latexSource: nextValue };
      }
      return { ...prev, markdownSource: nextValue };
    });
  };

  const handleChangeTitle = (nextTitle: string) => {
    setProject((prev) =>
      prev ? { ...prev, metadata: { ...prev.metadata, title: nextTitle } } : prev
    );
  };

  const handleChangePaperSize = (paperSize: 'letter' | 'a4') => {
    setProject((prev) =>
      prev ? { ...prev, metadata: { ...prev.metadata, paperSize } } : prev
    );
  };

  const handleAddAsset = (asset: DocumentAsset) => {
    setProject((prev) =>
      prev
        ? {
            ...prev,
            assets: [...prev.assets.filter((a) => a.id !== asset.id), asset],
          }
        : prev
    );
  };

  const handleSaveProject = () => {
    if (!project) return;
    const synced: DocumentProject =
      project.activeMode === 'latex'
        ? { ...project, markdownSource: latexToMarkdown(project.latexSource) }
        : { ...project, latexSource: markdownToLatex(project.markdownSource) };
    setProject(synced);
    setSavedProjects(saveProjectToStorage(synced));
  };

  const handleCreateHighlightBookmark = (params: {
    selectedText: string;
    label: string;
    key: string;
    type: TagFieldType;
    defaultValue: string;
    blockId: string;
  }): { ok: boolean; error?: string } => {
    if (!project) return { ok: false, error: 'No active document.' };

    const activeSrc =
      project.activeMode === 'latex' ? project.latexSource : project.markdownSource;
    const result = applyHighlightBookmark(activeSrc, params.selectedText, params.key);

    if (!result.matched) {
      return {
        ok: false,
        error:
          'Could not match that exact selection across formatting boundaries. Try selecting a single continuous phrase.',
      };
    }

    const newTag: TemplateTag = {
      id: `tag_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      key: sanitizeTagKey(params.key),
      label: params.label,
      type: params.type,
      kind: 'highlight',
      originalText: params.selectedText,
      defaultValue: params.defaultValue || params.selectedText,
      blockId: params.blockId,
      createdAt: new Date().toISOString(),
    };

    const nextLatex =
      project.activeMode === 'latex' ? result.updatedSource : markdownToLatex(result.updatedSource);
    const nextMarkdown =
      project.activeMode === 'markdown' ? result.updatedSource : latexToMarkdown(result.updatedSource);

    const updated: DocumentProject = {
      ...project,
      latexSource: nextLatex,
      markdownSource: nextMarkdown,
      tags: [...project.tags, newTag],
    };

    setProject(updated);
    setSavedProjects(saveProjectToStorage(updated));
    return { ok: true };
  };

  const handleCreateSpotTag = (params: {
    blockAnchorText: string;
    relativeOffset: number;
    label: string;
    key: string;
    type: TagFieldType;
    defaultValue: string;
    blockId: string;
  }): { ok: boolean; error?: string } => {
    if (!project) return { ok: false, error: 'No active document.' };

    const activeSrc =
      project.activeMode === 'latex' ? project.latexSource : project.markdownSource;
    const result = insertSpotTagInSource(
      activeSrc,
      params.blockAnchorText,
      params.relativeOffset,
      params.key
    );

    const newTag: TemplateTag = {
      id: `tag_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      key: sanitizeTagKey(params.key),
      label: params.label,
      type: params.type,
      kind: 'spot',
      originalText: '',
      defaultValue: params.defaultValue,
      blockId: params.blockId,
      createdAt: new Date().toISOString(),
    };

    const nextLatex =
      project.activeMode === 'latex' ? result.updatedSource : markdownToLatex(result.updatedSource);
    const nextMarkdown =
      project.activeMode === 'markdown' ? result.updatedSource : latexToMarkdown(result.updatedSource);

    const updated: DocumentProject = {
      ...project,
      latexSource: nextLatex,
      markdownSource: nextMarkdown,
      tags: [...project.tags, newTag],
    };

    setProject(updated);
    setSavedProjects(saveProjectToStorage(updated));
    return { ok: true };
  };

  const handleUpdateTag = (
    tagId: string,
    updates: { label: string; key: string; type: TagFieldType; defaultValue: string }
  ) => {
    setProject((prev) => {
      if (!prev) return prev;
      const target = prev.tags.find((t) => t.id === tagId);
      if (!target) return prev;

      const cleanNewKey = sanitizeTagKey(updates.key);
      const nextLatex =
        cleanNewKey !== target.key
          ? renameTagInSource(prev.latexSource, target.key, cleanNewKey)
          : prev.latexSource;
      const nextMarkdown =
        cleanNewKey !== target.key
          ? renameTagInSource(prev.markdownSource, target.key, cleanNewKey)
          : prev.markdownSource;

      const updated: DocumentProject = {
        ...prev,
        latexSource: nextLatex,
        markdownSource: nextMarkdown,
        tags: prev.tags.map((t) =>
          t.id === tagId
            ? {
                ...t,
                label: updates.label,
                key: cleanNewKey,
                type: updates.type,
                defaultValue: updates.defaultValue,
              }
            : t
        ),
      };
      setSavedProjects(saveProjectToStorage(updated));
      return updated;
    });
  };

  const handleDeleteTag = (tagId: string, restoreOriginalText: boolean) => {
    setProject((prev) => {
      if (!prev) return prev;
      const target = prev.tags.find((t) => t.id === tagId);
      if (!target) return prev;

      const replacement = restoreOriginalText ? target.originalText : '';
      const nextLatex = removeTagFromSource(prev.latexSource, target.key, replacement);
      const nextMarkdown = removeTagFromSource(prev.markdownSource, target.key, replacement);

      const updated: DocumentProject = {
        ...prev,
        latexSource: nextLatex,
        markdownSource: nextMarkdown,
        tags: prev.tags.filter((t) => t.id !== tagId),
      };
      setSavedProjects(saveProjectToStorage(updated));
      return updated;
    });
  };

  const handleExportPdf = async (mergeValues?: Record<string, string>) => {
    if (!project || isExportingPdf) return;
    setIsExportingPdf(true);
    try {
      await exportCompiledPdf(project, mergeValues);
    } finally {
      setIsExportingPdf(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-slate-900">
      <TopBar
        step={step}
        hasProject={Boolean(project)}
        isExportingPdf={isExportingPdf}
        onNavigate={(nextStep) => {
          if (nextStep === 'tags' && project) {
            // Sync both source representations cleanly before entering Tags Studio
            const synced: DocumentProject =
              project.activeMode === 'latex'
                ? { ...project, markdownSource: latexToMarkdown(project.latexSource) }
                : { ...project, latexSource: markdownToLatex(project.markdownSource) };
            setProject(synced);
          }
          setStep(nextStep);
        }}
        onExportPdf={() => handleExportPdf()}
      />

      {step === 'start' && (
        <StartHub
          savedProjects={savedProjects}
          isProcessing={isProcessing}
          progress={progress}
          errorMessage={uploadError}
          aiAvailable={aiAvailable}
          onUploadFile={handleUploadFile}
          onLoadSampleProposal={() => openProjectInEditor(createSampleProposalProject())}
          onLoadSampleResearch={() => openProjectInEditor(createSampleResearchProject())}
          onStartFromScratch={() => openProjectInEditor(createScratchProject())}
          onOpenSaved={(saved) => openProjectInEditor(saved)}
          onDeleteSaved={(id) => setSavedProjects(deleteProjectFromStorage(id))}
        />
      )}

      {step === 'editor' && project && (
        <DocumentEditorView
          project={project}
          aiNotice={aiNotice}
          isExportingPdf={isExportingPdf}
          onDismissAiNotice={() => setAiNotice(null)}
          onChangeMode={handleChangeMode}
          onChangeSource={handleChangeSource}
          onChangeTitle={handleChangeTitle}
          onChangePaperSize={handleChangePaperSize}
          onAddAsset={handleAddAsset}
          onSaveProject={handleSaveProject}
          onExportPdf={() => handleExportPdf()}
        />
      )}

      {step === 'tags' && project && (
        <TaggingStudioView
          project={project}
          isExportingPdf={isExportingPdf}
          onBackToEditor={() => setStep('editor')}
          onCreateHighlightBookmark={handleCreateHighlightBookmark}
          onCreateSpotTag={handleCreateSpotTag}
          onUpdateTag={handleUpdateTag}
          onDeleteTag={handleDeleteTag}
          onExportPdf={handleExportPdf}
        />
      )}
    </div>
  );
}

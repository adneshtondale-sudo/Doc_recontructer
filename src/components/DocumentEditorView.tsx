import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bold,
  Italic,
  Heading2,
  List,
  Table2,
  Sigma,
  ImagePlus,
  PanelRightClose,
  PanelRightOpen,
  RefreshCw,
  ZoomIn,
  ZoomOut,
  Download,
  Save,
  Check,
  FileCode2,
  ChevronDown,
  ChevronUp,
  Scissors,
} from 'lucide-react';
import type { DocumentAsset, DocumentProject, SourceMode } from '../types/document';
import {
  findSourceRangeForPreviewClick,
  type PreviewLocateTarget,
  type SourceLocateResult,
} from '../utils/documentEngine';
import { CompiledPdfPreview } from './CompiledPdfPreview';
import { downloadTextFile } from '../utils/pdfExporter';

interface DocumentEditorViewProps {
  project: DocumentProject;
  aiNotice: string | null;
  isExportingPdf: boolean;
  onDismissAiNotice: () => void;
  onChangeMode: (mode: SourceMode) => void;
  onChangeSource: (mode: SourceMode, nextValue: string) => void;
  onChangeTitle: (nextTitle: string) => void;
  onChangePaperSize: (paperSize: 'letter' | 'a4') => void;
  onAddAsset: (asset: DocumentAsset) => void;
  onSaveProject: () => void;
  onExportPdf: () => void;
}

export function DocumentEditorView({
  project,
  aiNotice,
  isExportingPdf,
  onDismissAiNotice,
  onChangeMode,
  onChangeSource,
  onChangeTitle,
  onChangePaperSize,
  onAddAsset,
  onSaveProject,
  onExportPdf,
}: DocumentEditorViewProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const highlightMarkRef = useRef<HTMLElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const [showPreview, setShowPreview] = useState(true);
  const [zoom, setZoom] = useState(82);
  const [assetsOpen, setAssetsOpen] = useState(true);
  const [savedFeedback, setSavedFeedback] = useState(false);
  const [compileNonce, setCompileNonce] = useState(0);
  const [compiledAt, setCompiledAt] = useState<string>(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  );
  const [activeHighlight, setActiveHighlight] = useState<
    (SourceLocateResult & { blockId: string; nonce: number }) | null
  >(null);

  const activeSource =
    project.activeMode === 'latex' ? project.latexSource : project.markdownSource;

  const lineCount = useMemo(() => activeSource.split('\n').length, [activeSource]);

  useEffect(() => {
    setActiveHighlight(null);
  }, [project.activeMode, project.id]);

  useEffect(() => {
    if (!activeHighlight) return;
    const rafId = requestAnimationFrame(() => {
      const ta = textareaRef.current;
      const mark = highlightMarkRef.current;
      if (!ta) return;

      let targetScrollTop = ta.scrollTop;
      if (mark) {
        targetScrollTop = Math.max(0, mark.offsetTop - Math.round(ta.clientHeight * 0.35));
      } else {
        const lineHeightPx = 21.45;
        targetScrollTop = Math.max(
          0,
          (activeHighlight.startLine - 1) * lineHeightPx - Math.round(ta.clientHeight * 0.35)
        );
      }

      ta.scrollTop = targetScrollTop;
      if (backdropRef.current) backdropRef.current.scrollTop = targetScrollTop;
      if (gutterRef.current) gutterRef.current.scrollTop = targetScrollTop;

      ta.focus({ preventScroll: true });
      ta.setSelectionRange(activeHighlight.startOffset, activeHighlight.endOffset);
      // Re-apply scrollTop in case browser focus nudged the viewport
      ta.scrollTop = targetScrollTop;
      if (backdropRef.current) backdropRef.current.scrollTop = targetScrollTop;
      if (gutterRef.current) gutterRef.current.scrollTop = targetScrollTop;
    });
    return () => cancelAnimationFrame(rafId);
  }, [activeHighlight]);

  const handleLocateSource = (target: PreviewLocateTarget) => {
    const located = findSourceRangeForPreviewClick(activeSource, project.activeMode, target);
    setActiveHighlight({
      ...located,
      blockId: target.blockId,
      nonce: Date.now(),
    });
  };

  const insertAtCursor = (snippet: string, wrapSelected?: { before: string; after: string }) => {
    const el = textareaRef.current;
    if (!el) {
      onChangeSource(project.activeMode, `${activeSource}\n${snippet}`);
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = activeSource.slice(start, end);

    let insertion = snippet;
    if (wrapSelected && selected.length > 0) {
      insertion = `${wrapSelected.before}${selected}${wrapSelected.after}`;
    }

    const updated = activeSource.slice(0, start) + insertion + activeSource.slice(end);
    onChangeSource(project.activeMode, updated);

    requestAnimationFrame(() => {
      el.focus();
      const nextPos = start + insertion.length;
      el.setSelectionRange(nextPos, nextPos);
    });
  };

  const handleFormatAction = (
    action: 'heading' | 'bold' | 'italic' | 'list' | 'table' | 'math' | 'pagebreak'
  ) => {
    const isTex = project.activeMode === 'latex';
    switch (action) {
      case 'heading':
        insertAtCursor(isTex ? '\n\\section{New Section}\n' : '\n## New Section\n');
        break;
      case 'bold':
        insertAtCursor(
          isTex ? '\\textbf{bold text}' : '**bold text**',
          isTex ? { before: '\\textbf{', after: '}' } : { before: '**', after: '**' }
        );
        break;
      case 'italic':
        insertAtCursor(
          isTex ? '\\textit{italic text}' : '*italic text*',
          isTex ? { before: '\\textit{', after: '}' } : { before: '*', after: '*' }
        );
        break;
      case 'list':
        insertAtCursor(
          isTex
            ? '\n\\begin{itemize}\n  \\item First point\n  \\item Second point\n\\end{itemize}\n'
            : '\n- First point\n- Second point\n'
        );
        break;
      case 'table':
        insertAtCursor(
          isTex
            ? '\n\\begin{tabular}{l r}\n  \\toprule\n  Column A & Column B \\\\\n  \\midrule\n  Row 1 & Value 1 \\\\\n  \\bottomrule\n\\end{tabular}\n'
            : '\n| Column A | Column B |\n| --- | --- |\n| Row 1 | Value 1 |\n'
        );
        break;
      case 'math':
        insertAtCursor(
          isTex
            ? '\n\\begin{equation}\nf(x) = \\int_{0}^{\\infty} e^{-x^2} dx\n\\end{equation}\n'
            : '\n$$\nf(x) = \\int_{0}^{\\infty} e^{-x^2} dx\n$$\n'
        );
        break;
      case 'pagebreak':
        insertAtCursor(isTex ? '\n\\newpage\n' : '\n<!-- pagebreak -->\n');
        break;
    }
  };

  const handleInsertAssetRef = (asset: DocumentAsset) => {
    if (project.activeMode === 'latex') {
      insertAtCursor(
        `\n\\begin{figure}[h]\n  \\centering\n  \\includegraphics[width=0.82\\textwidth]{${asset.id}}\n  \\caption{${asset.caption || asset.name}}\n\\end{figure}\n`
      );
    } else {
      insertAtCursor(`\n![${asset.caption || asset.name}](asset://${asset.id})\n`);
    }
  };

  const handleUploadNewImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) return;
    if (file.size > 10 * 1024 * 1024) return;

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      const safeId = file.name
        .toLowerCase()
        .replace(/[^a-z0-9._-]+/g, '_')
        .replace(/^_+|_+$/g, '') || `image_${Date.now()}.png`;
      const newAsset: DocumentAsset = {
        id: safeId,
        name: file.name,
        mimeType: file.type,
        dataUrl,
        caption: file.name.replace(/\.[^.]+$/, ''),
      };
      onAddAsset(newAsset);
      handleInsertAssetRef(newAsset);
    };
    reader.readAsDataURL(file);
  };

  const handleManualCompile = () => {
    setShowPreview(true);
    setCompileNonce((n) => n + 1);
    setCompiledAt(
      new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    );
  };

  const handleSave = () => {
    onSaveProject();
    setSavedFeedback(true);
    setTimeout(() => setSavedFeedback(false), 1800);
  };

  const handleDownloadSource = () => {
    const slug =
      project.metadata.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'template';
    if (project.activeMode === 'latex') {
      downloadTextFile(`${slug}.tex`, project.latexSource, 'application/x-tex;charset=utf-8');
    } else {
      downloadTextFile(`${slug}.md`, project.markdownSource, 'text/markdown;charset=utf-8');
    }
  };

  return (
    <div className="flex flex-col h-[calc(100vh-3.5rem)] bg-[#F8F9FA]">
      {/* Optional informational notice when local fallback ran */}
      {aiNotice && (
        <div className="px-6 py-2 bg-amber-50 border-b border-amber-200 flex items-center justify-between gap-4 text-xs text-amber-900">
          <span>{aiNotice}</span>
          <button
            type="button"
            onClick={onDismissAiNotice}
            className="text-amber-800 hover:text-amber-950 font-medium underline whitespace-nowrap"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Studio Sub-Toolbar */}
      <div className="bg-white border-b border-slate-200 px-4 lg:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
        {/* Left: Editable Title + Source Metadata */}
        <div className="flex items-center gap-3 min-w-0 flex-1 max-w-lg">
          <label htmlFor="doc-title-input" className="sr-only">
            Document title
          </label>
          <input
            id="doc-title-input"
            type="text"
            value={project.metadata.title}
            onChange={(e) => onChangeTitle(e.target.value)}
            className="text-sm font-semibold text-slate-900 bg-transparent border border-transparent hover:border-slate-200 focus:border-blue-500 focus:bg-white rounded px-2 py-1 min-w-[200px] flex-1 truncate focus:outline-none"
          />
          <span className="hidden 2xl:inline text-xs text-slate-400 whitespace-nowrap shrink-0 tabular-nums">
            {project.metadata.sourceFileName} · {project.assets.length}{' '}
            {project.assets.length === 1 ? 'image' : 'images'}
          </span>
        </div>

        {/* Center: Interactive Segmented Format Switcher (LaTeX | Markdown) */}
        <div
          role="tablist"
          aria-label="Document source format"
          className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={project.activeMode === 'latex'}
            onClick={() => onChangeMode('latex')}
            className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              project.activeMode === 'latex'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            LaTeX (.tex)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={project.activeMode === 'markdown'}
            onClick={() => onChangeMode('markdown')}
            className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              project.activeMode === 'markdown'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Markdown (.md)
          </button>
        </div>

        {/* Right: Compile / Toggle Preview Icon + Save & Export */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 bg-white hover:bg-slate-50 border border-slate-200 rounded-md transition-colors whitespace-nowrap"
          >
            {savedFeedback ? (
              <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
            ) : (
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{savedFeedback ? 'Saved' : 'Save'}</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadSource}
            aria-label={`Download ${project.activeMode === 'latex' ? 'LaTeX' : 'Markdown'} source file`}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 bg-white hover:bg-slate-50 border border-slate-200 rounded-md transition-colors whitespace-nowrap"
          >
            <FileCode2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{project.activeMode === 'latex' ? '.tex' : '.md'}</span>
          </button>

          <button
            type="button"
            onClick={handleManualCompile}
            aria-label="Recompile PDF preview"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 hover:text-blue-700 bg-white hover:bg-blue-50 border border-slate-200 rounded-md transition-colors whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Compile</span>
          </button>

          <button
            type="button"
            onClick={() => setShowPreview((prev) => !prev)}
            aria-label={showPreview ? 'Hide PDF preview pane' : 'Show PDF preview pane'}
            aria-pressed={showPreview}
            title={showPreview ? 'Hide PDF preview' : 'Show compiled PDF preview'}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
              showPreview
                ? 'bg-slate-900 text-white border-slate-900 hover:bg-slate-800'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {showPreview ? (
              <PanelRightClose className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <PanelRightOpen className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>PDF Preview</span>
          </button>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Left Pane: Source Editor + Formatting Strip + Extracted Assets */}
        <section
          aria-label="Document source editor"
          className={`flex flex-col min-h-0 bg-white border-r border-slate-200 ${
            showPreview ? 'w-full lg:w-1/2 h-1/2 lg:h-full' : 'w-full h-full'
          }`}
        >
          {/* Formatting Toolbar */}
          <div className="px-4 py-2 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between gap-2 overflow-x-auto shrink-0">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => handleFormatAction('heading')}
                aria-label="Insert section heading"
                title="Insert section heading"
                className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-white rounded transition-colors"
              >
                <Heading2 className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => handleFormatAction('bold')}
                aria-label="Bold text"
                title="Bold"
                className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-white rounded transition-colors"
              >
                <Bold className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => handleFormatAction('italic')}
                aria-label="Italic text"
                title="Italic"
                className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-white rounded transition-colors"
              >
                <Italic className="w-4 h-4" aria-hidden="true" />
              </button>
              <div className="w-px h-4 bg-slate-200 mx-1" aria-hidden="true" />
              <button
                type="button"
                onClick={() => handleFormatAction('list')}
                aria-label="Insert bullet list"
                title="Bullet list"
                className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-white rounded transition-colors"
              >
                <List className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => handleFormatAction('table')}
                aria-label="Insert table"
                title="Insert table"
                className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-white rounded transition-colors"
              >
                <Table2 className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => handleFormatAction('math')}
                aria-label="Insert math equation"
                title="Insert equation"
                className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-white rounded transition-colors"
              >
                <Sigma className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => handleFormatAction('pagebreak')}
                aria-label="Insert page break"
                title="Insert page break"
                className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-white rounded transition-colors"
              >
                <Scissors className="w-4 h-4" aria-hidden="true" />
              </button>
              <div className="w-px h-4 bg-slate-200 mx-1" aria-hidden="true" />
              <input
                ref={imageInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="sr-only"
                onChange={handleUploadNewImage}
              />
              <button
                type="button"
                onClick={() => imageInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 hover:text-blue-700 hover:bg-white rounded transition-colors whitespace-nowrap"
              >
                <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Add Image</span>
              </button>
            </div>

            <span className="text-[11px] text-slate-400 font-mono-code tabular-nums whitespace-nowrap shrink-0">
              {activeHighlight ? `Ln ${activeHighlight.startLine} · ` : ''}
              {lineCount} lines
            </span>
          </div>

          {/* Code Textarea with Synchronized Preview-Click Highlight Backdrop */}
          <div className="flex-1 min-h-0 flex overflow-hidden bg-white">
            <div
              ref={gutterRef}
              aria-hidden="true"
              className="hidden sm:block w-11 py-4 pr-2 text-right text-[12px] leading-[22px] text-slate-400 font-mono-code select-none bg-slate-50/50 border-r border-slate-100 overflow-hidden shrink-0"
            >
              {Array.from({ length: Math.min(Math.max(lineCount, 1), 600) }, (_, idx) => {
                const ln = idx + 1;
                const isHighlightedLine =
                  activeHighlight !== null &&
                  ln >= activeHighlight.startLine &&
                  ln <= activeHighlight.endLine;
                return (
                  <div
                    key={idx}
                    data-line-number={ln}
                    data-highlighted={isHighlightedLine ? 'true' : undefined}
                    className={`pr-0.5 h-[22px] leading-[22px] ${
                      isHighlightedLine ? 'bg-blue-100/90 text-blue-700 font-semibold rounded-l-xs' : ''
                    }`}
                  >
                    {ln}
                  </div>
                );
              })}
            </div>
            <div className="relative flex-1 min-h-0 overflow-hidden bg-white">
              <div
                ref={backdropRef}
                aria-hidden="true"
                className="code-editor font-mono-code pointer-events-none absolute inset-0 p-4 text-[13px] leading-[22px] whitespace-pre-wrap break-words overflow-y-scroll studio-scroll text-transparent select-none"
              >
                {activeHighlight && activeHighlight.endOffset > activeHighlight.startOffset ? (
                  <>
                    {activeSource.slice(0, activeHighlight.startOffset)}
                    <mark
                      ref={highlightMarkRef}
                      data-testid="source-locate-highlight"
                      className="bg-amber-200/85 text-transparent rounded-[2px] box-decoration-clone"
                    >
                      {activeSource.slice(activeHighlight.startOffset, activeHighlight.endOffset)}
                    </mark>
                    {activeSource.slice(activeHighlight.endOffset)}
                  </>
                ) : (
                  activeSource
                )}
                {'\n'}
              </div>
              <label htmlFor="source-code-textarea" className="sr-only">
                {project.activeMode === 'latex' ? 'LaTeX source code' : 'Markdown source code'}
              </label>
              <textarea
                ref={textareaRef}
                id="source-code-textarea"
                value={activeSource}
                onChange={(e) => {
                  if (activeHighlight) setActiveHighlight(null);
                  onChangeSource(project.activeMode, e.target.value);
                }}
                onMouseDown={() => {
                  if (activeHighlight) setActiveHighlight(null);
                }}
                onScroll={(e) => {
                  const st = e.currentTarget.scrollTop;
                  if (gutterRef.current) gutterRef.current.scrollTop = st;
                  if (backdropRef.current) backdropRef.current.scrollTop = st;
                }}
                spellCheck={false}
                onKeyDown={(e) => {
                  if (e.key === 'Tab') {
                    e.preventDefault();
                    insertAtCursor('  ');
                  }
                }}
                className="code-editor font-mono-code relative z-10 w-full h-full resize-none p-4 text-[13px] leading-[22px] text-slate-800 bg-transparent focus:outline-none overflow-y-scroll studio-scroll selection:bg-blue-200/65"
                placeholder={
                  project.activeMode === 'latex'
                    ? '\\documentclass[11pt]{article}...'
                    : '# Document Title...'
                }
              />
            </div>
          </div>

          {/* Preserved & Uploaded Image Assets Drawer */}
          <div className="border-t border-slate-200 bg-slate-50/70 shrink-0">
            <button
              type="button"
              onClick={() => setAssetsOpen((o) => !o)}
              aria-expanded={assetsOpen}
              className="w-full px-4 py-2 flex items-center justify-between text-xs font-medium text-slate-700 hover:text-slate-900"
            >
              <span className="tabular-nums">
                Preserved Figures &amp; Assets ({project.assets.length})
              </span>
              {assetsOpen ? (
                <ChevronDown className="w-4 h-4 text-slate-400" aria-hidden="true" />
              ) : (
                <ChevronUp className="w-4 h-4 text-slate-400" aria-hidden="true" />
              )}
            </button>

            {assetsOpen && (
              <div className="px-4 pb-3 pt-1">
                {project.assets.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No images in this document yet. Upload an image above to embed it into your template.
                  </p>
                ) : (
                  <div className="flex items-center gap-3 overflow-x-auto pb-1 studio-scroll">
                    {project.assets.map((asset) => (
                      <div
                        key={asset.id}
                        className="flex items-center gap-2.5 p-1.5 pr-3 bg-white border border-slate-200 rounded-lg shrink-0"
                      >
                        <img
                          src={asset.dataUrl}
                          alt={asset.name}
                          referrerPolicy="no-referrer"
                          className="w-11 h-9 object-cover rounded border border-slate-100 bg-slate-50"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-slate-800 font-mono-code truncate max-w-[140px]">
                            {asset.id}
                          </p>
                          <button
                            type="button"
                            onClick={() => handleInsertAssetRef(asset)}
                            className="text-[11px] font-medium text-blue-600 hover:text-blue-700 hover:underline"
                          >
                            Insert at cursor
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Right Pane: Compiled PDF Preview */}
        {showPreview && (
          <section
            aria-label="Compiled PDF preview"
            className="w-full lg:w-1/2 h-1/2 lg:h-full flex flex-col min-h-0 bg-[#EEF1F5]"
          >
            {/* Preview Controls Bar */}
            <div className="px-4 py-2 bg-white/95 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5 text-xs text-slate-500 tabular-nums min-w-0">
                <span className="font-medium text-slate-800 whitespace-nowrap">Compiled PDF</span>
                <span aria-hidden="true">·</span>
                <span className="whitespace-nowrap">Updated {compiledAt}</span>
                <span className="hidden xl:inline text-slate-400 truncate">
                  · Click any spot to jump to code
                </span>
              </div>

              <div className="flex items-center gap-2">
                {/* Paper size selector */}
                <div className="flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md">
                  <button
                    type="button"
                    onClick={() => onChangePaperSize('letter')}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors ${
                      project.metadata.paperSize === 'letter'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Letter
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangePaperSize('a4')}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors ${
                      project.metadata.paperSize === 'a4'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    A4
                  </button>
                </div>

                {/* Zoom controls */}
                <div className="flex items-center gap-1 border border-slate-200 rounded-md bg-white px-1 py-0.5">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(55, z - 10))}
                    aria-label="Zoom out preview"
                    className="p-0.5 text-slate-500 hover:text-slate-900"
                  >
                    <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <span className="text-[11px] font-mono-code text-slate-700 w-9 text-center tabular-nums">
                    {zoom}%
                  </span>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(130, z + 10))}
                    aria-label="Zoom in preview"
                    className="p-0.5 text-slate-500 hover:text-slate-900"
                  >
                    <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>

                {/* Export PDF */}
                <button
                  type="button"
                  disabled={isExportingPdf}
                  onClick={onExportPdf}
                  aria-label="Download compiled PDF"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 hover:text-blue-700 bg-white hover:bg-blue-50 border border-slate-200 rounded-md transition-colors whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">{isExportingPdf ? 'Exporting...' : 'PDF'}</span>
                </button>
              </div>
            </div>

            {/* Paginated Compiled Canvas */}
            <div key={compileNonce} className="flex-1 overflow-auto studio-scroll">
              <CompiledPdfPreview
                source={activeSource}
                mode={project.activeMode}
                assets={project.assets}
                paperSize={project.metadata.paperSize}
                zoom={zoom}
                tags={project.tags}
                activeLocateBlockId={activeHighlight?.blockId ?? null}
                interactionMode="locate"
                onLocateSource={handleLocateSource}
              />
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

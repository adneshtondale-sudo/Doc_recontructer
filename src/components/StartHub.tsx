import React, { useRef, useState } from 'react';
import {
  FileText,
  FileUp,
  FolderOpen,
  Plus,
  Trash2,
  AlertCircle,
  Loader2,
  ArrowRight,
} from 'lucide-react';
import type { DocumentProject, ExtractionProgress } from '../types/document';

interface StartHubProps {
  savedProjects: DocumentProject[];
  isProcessing: boolean;
  progress: ExtractionProgress | null;
  errorMessage: string | null;
  aiAvailable: boolean;
  onUploadFile: (file: File, useAi: boolean) => void;
  onLoadSampleProposal: () => void;
  onLoadSampleResearch: () => void;
  onStartFromScratch: () => void;
  onOpenSaved: (project: DocumentProject) => void;
  onDeleteSaved: (projectId: string) => void;
}

export function StartHub({
  savedProjects,
  isProcessing,
  progress,
  errorMessage,
  aiAvailable,
  onUploadFile,
  onLoadSampleProposal,
  onLoadSampleResearch,
  onStartFromScratch,
  onOpenSaved,
  onDeleteSaved,
}: StartHubProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [useAiReconstruction, setUseAiReconstruction] = useState(aiAvailable);
  const [userToggledAi, setUserToggledAi] = useState(false);

  React.useEffect(() => {
    if (!userToggledAi && aiAvailable) {
      setUseAiReconstruction(true);
    }
  }, [aiAvailable, userToggledAi]);

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0 || isProcessing) return;
    onUploadFile(files[0], useAiReconstruction);
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    handleFiles(e.dataTransfer.files);
  };

  return (
    <main className="max-w-6xl mx-auto px-6 py-7 md:py-9">
      {/* Editorial Intro */}
      <div className="max-w-2xl mb-7">
        <h1 className="text-3xl md:text-[34px] font-bold tracking-tight text-slate-900 leading-[1.15] [text-wrap:balance]">
          Convert existing documents into editable, tag-ready templates
        </h1>
        <p className="mt-2.5 text-[14.5px] leading-relaxed text-slate-600">
          Upload a PDF or Word file to break it down into lossless LaTeX and Markdown with preserved images and formatting, preview the compiled PDF live, then place reusable tags and bookmarks.
        </p>
      </div>

      {/* Two Starts Grid: Upload Template (primary focal anchor) + Create From Scratch */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Start 1: Upload Existing Template */}
        <section
          aria-labelledby="upload-start-heading"
          className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between"
        >
          <div>
            <div className="flex items-baseline justify-between gap-4 mb-2">
              <h2 id="upload-start-heading" className="text-lg font-semibold text-slate-900">
                01. Upload your template
              </h2>
              <span className="text-xs text-slate-500 whitespace-nowrap">
                PDF or Word (.docx)
              </span>
            </div>
            <p className="text-sm text-slate-600 mb-4">
              Extracts text hierarchy, tables, equations, and every embedded figure into synchronized LaTeX and Markdown.
            </p>

            {/* Dropzone */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                if (!isProcessing) setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={onDrop}
              className={`rounded-lg border border-dashed transition-colors p-6 text-center ${
                isDragging
                  ? 'border-blue-600 bg-blue-50/50'
                  : 'border-slate-300 bg-slate-50/60 hover:border-slate-400'
              }`}
            >
              <input
                ref={fileInputRef}
                id="template-file-upload"
                type="file"
                accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                className="sr-only"
                onChange={(e) => {
                  handleFiles(e.target.files);
                  e.target.value = '';
                }}
              />

              {isProcessing && progress ? (
                <div className="py-4 max-w-md mx-auto">
                  <Loader2 className="w-7 h-7 text-blue-600 animate-spin mx-auto mb-3" aria-hidden="true" />
                  <p className="text-sm font-medium text-slate-900">{progress.label}</p>
                  <div className="mt-3 h-1.5 w-full bg-slate-200 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-blue-600 transition-all duration-200"
                      style={{ width: `${progress.percent}%` }}
                    />
                  </div>
                  <p className="mt-2 text-xs text-slate-500 tabular-nums">{progress.percent}% complete</p>
                </div>
              ) : (
                <>
                  <FileUp className="w-8 h-8 text-slate-400 mx-auto mb-3" aria-hidden="true" />
                  <p className="text-sm font-medium text-slate-900">
                    Drop a PDF or Word file here
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Local browser parsing preserves figures and structure up to 20 MB
                  </p>
                  <div className="mt-5">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                    >
                      Choose PDF or DOCX File
                    </button>
                  </div>
                </>
              )}
            </div>

            {/* Optional AI high-fidelity layout reconstruction checkbox */}
            <div className="mt-4 flex items-start justify-between gap-4 pt-1">
              <label className="flex items-start gap-2.5 text-xs text-slate-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={useAiReconstruction}
                  onChange={(e) => {
                    setUserToggledAi(true);
                    setUseAiReconstruction(e.target.checked);
                  }}
                  disabled={isProcessing}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                <span>
                  <span className="font-medium text-slate-800">Enhance complex layouts with AI reconstruction</span>
                  <span className="block text-slate-500 mt-0.5">
                    {aiAvailable
                      ? 'Rebuilds multi-column PDFs and complex tables into cleaner LaTeX while keeping extracted original images.'
                      : 'Runs 100% locally in your browser by default; enable for server-assisted layout reconstruction when configured.'}
                  </span>
                </span>
              </label>
            </div>

            {errorMessage && (
              <div
                role="alert"
                className="mt-4 flex items-start gap-2.5 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800"
              >
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{errorMessage}</span>
              </div>
            )}
          </div>

          {/* Sample templates to test the complete upload workflow immediately */}
          <div className="mt-5 pt-5 border-t border-slate-200">
            <p className="text-xs font-medium text-slate-500 mb-2.5">
              Or try the full conversion workflow with a sample file
            </p>
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg bg-white">
              <div className="px-4 py-2.5 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 truncate">
                    Enterprise Document Automation Proposal
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    DOCX · 2 pages · 1 embedded diagram · pricing table &amp; equation
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isProcessing}
                  aria-label="Open sample: Enterprise Document Automation Proposal"
                  onClick={onLoadSampleProposal}
                  className="px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:text-blue-700 bg-slate-100 hover:bg-blue-50 rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-blue-600"
                >
                  Open Sample
                </button>
              </div>

              <div className="px-4 py-2.5 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 truncate">
                    Thermal Transfer Analysis in Compact Cavities
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    PDF · 2 pages · 1 scientific plot · PDE equations &amp; data table
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isProcessing}
                  aria-label="Open sample: Thermal Transfer Analysis in Compact Cavities"
                  onClick={onLoadSampleResearch}
                  className="px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:text-blue-700 bg-slate-100 hover:bg-blue-50 rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-blue-600"
                >
                  Open Sample
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Start 2: Create Your Own Template */}
        <section
          aria-labelledby="scratch-start-heading"
          className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between"
        >
          <div>
            <div className="flex items-baseline justify-between gap-4 mb-2">
              <h2 id="scratch-start-heading" className="text-lg font-semibold text-slate-900">
                02. Create your own template
              </h2>
              <span className="text-xs text-slate-500 whitespace-nowrap">
                LaTeX or Markdown
              </span>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed">
              Author a fresh document directly in the dual-mode LaTeX and Markdown studio with live paginated PDF compilation, image asset insertion, and interactive bookmark tagging.
            </p>

            <div className="mt-6 space-y-4">
              <div className="pb-3.5 border-b border-slate-100">
                <p className="text-sm font-medium text-slate-900">Dual-format source editing</p>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Switch smoothly between LaTeX and Markdown without losing sections, tables, math formulas, or figures.
                </p>
              </div>

              <div className="pb-3.5 border-b border-slate-100">
                <p className="text-sm font-medium text-slate-900">Live compiled PDF preview</p>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Inspect US Letter or A4 pagination side-by-side or toggle the preview pane on demand from the editor toolbar.
                </p>
              </div>

              <div>
                <p className="text-sm font-medium text-slate-900">Click or highlight to create tags</p>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Click any spot to drop a new placeholder tag, or highlight existing copy to turn it into a named template bookmark.
                </p>
              </div>
            </div>
          </div>

          <div className="mt-6 pt-5 border-t border-slate-200">
            <button
              type="button"
              disabled={isProcessing}
              onClick={onStartFromScratch}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-900 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Start Blank Template</span>
            </button>
          </div>
        </section>
      </div>

      {/* Saved Templates Library (localStorage) */}
      {savedProjects.length > 0 && (
        <section aria-labelledby="saved-templates-heading" className="mt-10">
          <div className="flex items-center justify-between mb-3">
            <h2 id="saved-templates-heading" className="text-sm font-semibold text-slate-900">
              Recent saved templates
            </h2>
            <span className="text-xs text-slate-500 tabular-nums">
              {savedProjects.length} {savedProjects.length === 1 ? 'template' : 'templates'} stored locally
            </span>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="divide-y divide-slate-100">
              {savedProjects.map((proj) => (
                <div
                  key={proj.id}
                  className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <FileText className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">
                        {proj.metadata.title}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                        {proj.metadata.sourceFileName} · {proj.assets.length}{' '}
                        {proj.assets.length === 1 ? 'image' : 'images'} · {proj.tags.length}{' '}
                        {proj.tags.length === 1 ? 'tag' : 'tags'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpenSaved(proj)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 hover:text-blue-700 bg-slate-100 hover:bg-blue-50 rounded-md transition-colors whitespace-nowrap"
                    >
                      <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Open</span>
                      <ArrowRight className="w-3 h-3" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteSaved(proj.id)}
                      aria-label={`Delete saved template '${proj.metadata.title}'`}
                      className="p-1.5 text-slate-400 hover:text-red-600 rounded-md transition-colors"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}
    </main>
  );
}

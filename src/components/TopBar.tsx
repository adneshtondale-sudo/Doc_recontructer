import { ArrowRight, Download } from 'lucide-react';
import type { WorkspaceStep } from '../types/document';

interface TopBarProps {
  step: WorkspaceStep;
  hasProject: boolean;
  isExportingPdf: boolean;
  onNavigate: (step: WorkspaceStep) => void;
  onExportPdf: () => void;
}

export function TopBar({
  step,
  hasProject,
  isExportingPdf,
  onNavigate,
  onExportPdf,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 h-14 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-8">
      {/* Zone 1: Single-element Brand wordmark */}
      <button
        type="button"
        onClick={() => onNavigate('start')}
        className="text-[17px] font-bold tracking-tight text-slate-900 hover:text-blue-600 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 rounded"
      >
        FolioTex
      </button>

      {/* Zone 2: Concise single-line step links */}
      <nav aria-label="Workspace workflow" className="hidden md:flex items-center gap-7 text-sm font-medium">
        <button
          type="button"
          onClick={() => onNavigate('start')}
          aria-current={step === 'start' ? 'page' : undefined}
          className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:text-blue-600 ${
            step === 'start'
              ? 'border-blue-600 text-slate-900'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          Start
        </button>

        <button
          type="button"
          disabled={!hasProject}
          onClick={() => hasProject && onNavigate('editor')}
          aria-current={step === 'editor' ? 'page' : undefined}
          className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:text-blue-600 ${
            step === 'editor'
              ? 'border-blue-600 text-slate-900'
              : hasProject
              ? 'border-transparent text-slate-500 hover:text-slate-900'
              : 'border-transparent text-slate-300 cursor-not-allowed'
          }`}
        >
          1. Document Editor
        </button>

        <button
          type="button"
          disabled={!hasProject}
          onClick={() => hasProject && onNavigate('tags')}
          aria-current={step === 'tags' ? 'page' : undefined}
          className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:text-blue-600 ${
            step === 'tags'
              ? 'border-blue-600 text-slate-900'
              : hasProject
              ? 'border-transparent text-slate-500 hover:text-slate-900'
              : 'border-transparent text-slate-300 cursor-not-allowed'
          }`}
        >
          2. Tags &amp; Bookmarks
        </button>
      </nav>

      {/* Zone 3: Single primary action */}
      <div className="flex items-center shrink-0">
        {step === 'editor' && hasProject && (
          <button
            type="button"
            onClick={() => onNavigate('tags')}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            <span>Continue to Tags</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}

        {step === 'tags' && hasProject && (
          <button
            type="button"
            disabled={isExportingPdf}
            onClick={onExportPdf}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{isExportingPdf ? 'Compiling PDF...' : 'Export PDF'}</span>
          </button>
        )}

        {step === 'start' && hasProject && (
          <button
            type="button"
            onClick={() => onNavigate('editor')}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
          >
            <span>Resume Editor</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}

        {step === 'start' && !hasProject && (
          <div className="w-24" aria-hidden="true" />
        )}
      </div>
    </header>
  );
}

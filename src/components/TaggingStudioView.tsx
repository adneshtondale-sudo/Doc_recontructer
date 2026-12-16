import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Crosshair,
  Download,
  Eye,
  FileCode2,
  FileJson,
  Highlighter,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
  Check,
} from 'lucide-react';
import type {
  DocumentProject,
  TagFieldType,
  TemplateTag,
} from '../types/document';
import {
  CompiledPdfPreview,
  type SpotClickPlacement,
  type TextHighlightSelection,
} from './CompiledPdfPreview';
import { sanitizeTagKey } from '../utils/documentEngine';
import { downloadTextFile } from '../utils/pdfExporter';

const FIELD_TYPES: { value: TagFieldType; label: string }[] = [
  { value: 'text', label: 'Text' },
  { value: 'date', label: 'Date' },
  { value: 'currency', label: 'Currency' },
  { value: 'number', label: 'Number' },
  { value: 'signature', label: 'Signature' },
  { value: 'image', label: 'Image' },
  { value: 'clause', label: 'Clause' },
];

type PendingAnchor =
  | {
      kind: 'highlight';
      selectedText: string;
      blockId: string;
      x: number;
      y: number;
    }
  | {
      kind: 'spot';
      blockId: string;
      blockAnchorText: string;
      relativeOffset: number;
      x: number;
      y: number;
    };

interface TaggingStudioViewProps {
  project: DocumentProject;
  isExportingPdf: boolean;
  onBackToEditor: () => void;
  onCreateHighlightBookmark: (params: {
    selectedText: string;
    label: string;
    key: string;
    type: TagFieldType;
    defaultValue: string;
    blockId: string;
  }) => { ok: boolean; error?: string };
  onCreateSpotTag: (params: {
    blockAnchorText: string;
    relativeOffset: number;
    label: string;
    key: string;
    type: TagFieldType;
    defaultValue: string;
    blockId: string;
  }) => { ok: boolean; error?: string };
  onUpdateTag: (
    tagId: string,
    updates: { label: string; key: string; type: TagFieldType; defaultValue: string }
  ) => void;
  onDeleteTag: (tagId: string, restoreOriginalText: boolean) => void;
  onExportPdf: (mergeValues?: Record<string, string>) => void;
}

export function TaggingStudioView({
  project,
  isExportingPdf,
  onBackToEditor,
  onCreateHighlightBookmark,
  onCreateSpotTag,
  onUpdateTag,
  onDeleteTag,
  onExportPdf,
}: TaggingStudioViewProps) {
  const [toolMode, setToolMode] = useState<'highlight' | 'spot'>('highlight');
  const [inspectorTab, setInspectorTab] = useState<'tags' | 'preview' | 'export'>('tags');
  const [zoom, setZoom] = useState(86);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTagKey, setActiveTagKey] = useState<string | null>(null);
  const [showMergedPreview, setShowMergedPreview] = useState(false);
  const [mergeValues, setMergeValues] = useState<Record<string, string>>({});

  // Pending creation popover state
  const [pendingAnchor, setPendingAnchor] = useState<PendingAnchor | null>(null);
  const [draftLabel, setDraftLabel] = useState('');
  const [draftKey, setDraftKey] = useState('');
  const [draftKeyTouched, setDraftKeyTouched] = useState(false);
  const [draftType, setDraftType] = useState<TagFieldType>('text');
  const [draftDefault, setDraftDefault] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Inline edit state inside inspector
  const [editingTagId, setEditingTagId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editKey, setEditKey] = useState('');
  const [editType, setEditType] = useState<TagFieldType>('text');
  const [editDefault, setEditDefault] = useState('');

  const activeSource =
    project.activeMode === 'latex' ? project.latexSource : project.markdownSource;

  const effectiveMergeValues = useMemo(() => {
    const out: Record<string, string> = {};
    for (const tag of project.tags) {
      out[tag.key] = mergeValues[tag.key] ?? tag.defaultValue ?? '';
    }
    return out;
  }, [project.tags, mergeValues]);

  const filteredTags = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return project.tags;
    return project.tags.filter(
      (t) =>
        t.label.toLowerCase().includes(q) ||
        t.key.toLowerCase().includes(q) ||
        t.originalText.toLowerCase().includes(q) ||
        t.type.toLowerCase().includes(q)
    );
  }, [project.tags, searchQuery]);

  const inferTypeFromText = (text: string): TagFieldType => {
    if (/^\$[\d,.]+/.test(text) || /USD|EUR|GBP/i.test(text)) return 'currency';
    if (/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|\d{1,2}\/\d{1,2}\/\d{2,4}|\d{4})/i.test(text) && text.length < 32)
      return 'date';
    if (/^[\d,.]+%?$/.test(text)) return 'number';
    return 'text';
  };

  const openCreatorForHighlight = (sel: TextHighlightSelection) => {
    const inferredType = inferTypeFromText(sel.selectedText);
    const suggestedLabel =
      inferredType === 'currency'
        ? 'Contract Amount'
        : inferredType === 'date'
        ? 'Effective Date'
        : sel.selectedText.length <= 24
        ? sel.selectedText
        : 'Bookmarked Field';

    setPendingAnchor({
      kind: 'highlight',
      selectedText: sel.selectedText,
      blockId: sel.blockId,
      x: sel.clientX,
      y: sel.clientY,
    });
    setDraftLabel(suggestedLabel);
    setDraftKey(sanitizeTagKey(suggestedLabel));
    setDraftKeyTouched(false);
    setDraftType(inferredType);
    setDraftDefault(sel.selectedText);
    setFormError(null);
  };

  const openCreatorForSpot = (spot: SpotClickPlacement) => {
    setPendingAnchor({
      kind: 'spot',
      blockId: spot.blockId,
      blockAnchorText: spot.blockAnchorText,
      relativeOffset: spot.relativeOffset,
      x: spot.clientX,
      y: spot.clientY,
    });
    setDraftLabel('');
    setDraftKey('');
    setDraftKeyTouched(false);
    setDraftType('text');
    setDraftDefault('');
    setFormError(null);
  };

  const openManualAppendCreator = () => {
    setPendingAnchor({
      kind: 'spot',
      blockId: 'document_end',
      blockAnchorText: '',
      relativeOffset: 0,
      x: 420,
      y: 220,
    });
    setDraftLabel('');
    setDraftKey('');
    setDraftKeyTouched(false);
    setDraftType('text');
    setDraftDefault('');
    setFormError(null);
  };

  const handleConfirmCreateTag = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingAnchor) return;

    const cleanLabel = draftLabel.trim();
    if (!cleanLabel) {
      setFormError('Enter a label for this tag or bookmark.');
      return;
    }

    const finalKey = sanitizeTagKey(draftKey || cleanLabel);
    if (project.tags.some((t) => t.key === finalKey)) {
      setFormError(`Tag key "{{${finalKey}}}" already exists. Choose a unique key.`);
      return;
    }

    if (pendingAnchor.kind === 'highlight') {
      const res = onCreateHighlightBookmark({
        selectedText: pendingAnchor.selectedText,
        label: cleanLabel,
        key: finalKey,
        type: draftType,
        defaultValue: draftDefault.trim(),
        blockId: pendingAnchor.blockId,
      });
      if (!res.ok) {
        setFormError(res.error || 'Could not locate selected text in document source.');
        return;
      }
      window.getSelection()?.removeAllRanges();
    } else {
      const res = onCreateSpotTag({
        blockAnchorText: pendingAnchor.blockAnchorText,
        relativeOffset: pendingAnchor.relativeOffset,
        label: cleanLabel,
        key: finalKey,
        type: draftType,
        defaultValue: draftDefault.trim(),
        blockId: pendingAnchor.blockId,
      });
      if (!res.ok) {
        setFormError(res.error || 'Could not insert tag at this location.');
        return;
      }
    }

    setActiveTagKey(finalKey);
    setPendingAnchor(null);
    setFormError(null);
  };

  const beginEditTag = (tag: TemplateTag) => {
    setEditingTagId(tag.id);
    setEditLabel(tag.label);
    setEditKey(tag.key);
    setEditType(tag.type);
    setEditDefault(tag.defaultValue);
  };

  const saveEditTag = (tagId: string) => {
    const cleanLabel = editLabel.trim();
    if (!cleanLabel) return;
    onUpdateTag(tagId, {
      label: cleanLabel,
      key: sanitizeTagKey(editKey || cleanLabel),
      type: editType,
      defaultValue: editDefault.trim(),
    });
    setEditingTagId(null);
  };

  const scrollToTag = (tagKey: string) => {
    setActiveTagKey(tagKey);
    const btn = document.querySelector(`button[data-tag-key="${CSS.escape(tagKey)}"]`);
    if (btn) {
      btn.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const handleExportSchemaJson = () => {
    const slug =
      project.metadata.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'template';
    const payload = {
      title: project.metadata.title,
      sourceFile: project.metadata.sourceFileName,
      paperSize: project.metadata.paperSize,
      tags: project.tags,
      assets: project.assets.map(({ id, name, mimeType, caption }) => ({
        id,
        name,
        mimeType,
        caption,
      })),
      latexSource: project.latexSource,
      markdownSource: project.markdownSource,
    };
    downloadTextFile(
      `${slug}-template-schema.json`,
      JSON.stringify(payload, null, 2),
      'application/json;charset=utf-8'
    );
  };

  const slug =
    project.metadata.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'template';

  // Clamp popover position safely inside viewport
  const popoverStyle: React.CSSProperties | undefined = pendingAnchor
    ? {
        position: 'fixed',
        left: `${Math.max(20, Math.min(pendingAnchor.x - 160, (typeof window !== 'undefined' ? window.innerWidth : 1200) - 380))}px`,
        top: `${Math.max(76, Math.min(pendingAnchor.y + 12, (typeof window !== 'undefined' ? window.innerHeight : 800) - 340))}px`,
        zIndex: 50,
      }
    : undefined;

  return (
    <div className="flex flex-col h-[calc(100vh-3.5rem)] bg-[#F8F9FA]">
      {/* Tagging Studio Sub-Toolbar */}
      <div className="bg-white border-b border-slate-200 px-4 lg:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
        {/* Left: Back to Editor */}
        <div className="flex items-center gap-4 min-w-0">
          <button
            type="button"
            onClick={onBackToEditor}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Back to Editor</span>
          </button>
          <span className="hidden sm:inline text-slate-300" aria-hidden="true">
            /
          </span>
          <span className="hidden sm:inline text-sm font-semibold text-slate-900 truncate max-w-[260px]">
            {project.metadata.title}
          </span>
        </div>

        {/* Center: Mode Switch — Highlight Existing Text vs Click Any Spot */}
        <div
          role="radiogroup"
          aria-label="Tag placement mode"
          className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg shrink-0"
        >
          <button
            type="button"
            role="radio"
            aria-checked={toolMode === 'highlight'}
            onClick={() => {
              setToolMode('highlight');
              setShowMergedPreview(false);
              setPendingAnchor(null);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              toolMode === 'highlight' && !showMergedPreview
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Highlighter className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Highlight Text to Bookmark</span>
          </button>

          <button
            type="button"
            role="radio"
            aria-checked={toolMode === 'spot'}
            onClick={() => {
              setToolMode('spot');
              setShowMergedPreview(false);
              setPendingAnchor(null);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              toolMode === 'spot' && !showMergedPreview
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Click Spot to Insert Tag</span>
          </button>
        </div>

        {/* Right: Preview Merge Toggle + Zoom */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            aria-pressed={showMergedPreview}
            onClick={() => {
              setShowMergedPreview((v) => !v);
              setPendingAnchor(null);
              if (!showMergedPreview) setInspectorTab('preview');
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
              showMergedPreview
                ? 'bg-blue-600 text-white border-blue-600 hover:bg-blue-700'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{showMergedPreview ? 'Viewing Merged Values' : 'Preview Filled Values'}</span>
          </button>

          <div className="hidden sm:flex items-center gap-1 border border-slate-200 rounded-md bg-white px-1 py-1">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(60, z - 10))}
              aria-label="Zoom out template"
              className="p-0.5 text-slate-500 hover:text-slate-900"
            >
              <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <span className="text-[11px] font-mono-code text-slate-700 w-9 text-center tabular-nums">
              {zoom}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(125, z + 10))}
              aria-label="Zoom in template"
              className="p-0.5 text-slate-500 hover:text-slate-900"
            >
              <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* Main Split: Interactive Document Canvas (left) + Tags Inspector Sidebar (right) */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Interactive Compiled Template Canvas */}
        <section
          aria-label="Interactive template document"
          className="flex-1 min-w-0 min-h-0 flex flex-col bg-[#EEF1F5]"
        >
          {/* Quiet contextual guidance bar */}
          <div className="px-6 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-4 text-xs text-slate-600 shrink-0">
            {showMergedPreview ? (
              <span>
                Showing live preview with filled tag values. Switch back to tagging mode to add or modify bookmarks.
              </span>
            ) : toolMode === 'highlight' ? (
              <span>
                Select any text inside the document below to convert it into a named template bookmark.
              </span>
            ) : (
              <span>
                Click anywhere inside a paragraph, heading, list item, or table cell to insert a new tag at that spot.
              </span>
            )}
            <span className="font-mono-code text-[11px] text-slate-500 whitespace-nowrap tabular-nums">
              {project.tags.length} {project.tags.length === 1 ? 'tag' : 'tags'}
            </span>
          </div>

          <div className="flex-1 overflow-auto studio-scroll">
            <CompiledPdfPreview
              source={activeSource}
              mode={project.activeMode}
              assets={project.assets}
              paperSize={project.metadata.paperSize}
              zoom={zoom}
              tags={project.tags}
              activeTagKey={activeTagKey}
              mergeValues={effectiveMergeValues}
              showMergedPreview={showMergedPreview}
              interactionMode={showMergedPreview ? 'readonly' : toolMode}
              onTextHighlighted={openCreatorForHighlight}
              onSpotClicked={openCreatorForSpot}
              onTagClicked={(key) => {
                setActiveTagKey(key);
                setInspectorTab('tags');
              }}
            />
          </div>
        </section>

        {/* Right Inspector Sidebar */}
        <aside
          aria-label="Tags and bookmarks inspector"
          className="w-full lg:w-[360px] shrink-0 bg-white border-t lg:border-t-0 lg:border-l border-slate-200 flex flex-col min-h-0 h-[42vh] lg:h-full"
        >
          {/* Inspector Tabs */}
          <div className="px-4 pt-3 pb-2 border-b border-slate-200 shrink-0">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setInspectorTab('tags')}
                className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  inspectorTab === 'tags'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Tags ({project.tags.length})
              </button>
              <button
                type="button"
                onClick={() => setInspectorTab('preview')}
                className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  inspectorTab === 'preview'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Test Fill
              </button>
              <button
                type="button"
                onClick={() => setInspectorTab('export')}
                className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  inspectorTab === 'export'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Export
              </button>
            </div>
          </div>

          {/* Tab 1: Tags & Bookmarks List */}
          {inspectorTab === 'tags' && (
            <div className="flex-1 min-h-0 flex flex-col">
              <div className="px-4 py-3 border-b border-slate-100 flex items-center gap-2 shrink-0">
                <div className="relative flex-1">
                  <Search
                    className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2"
                    aria-hidden="true"
                  />
                  <label htmlFor="tag-search-input" className="sr-only">
                    Filter tags and bookmarks
                  </label>
                  <input
                    id="tag-search-input"
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter tags..."
                    className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:bg-white focus:border-blue-500"
                  />
                </div>
                <button
                  type="button"
                  onClick={openManualAppendCreator}
                  aria-label="Add new tag"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Add Tag</span>
                </button>
              </div>

              <div className="flex-1 overflow-y-auto studio-scroll divide-y divide-slate-100">
                {project.tags.length === 0 ? (
                  <div className="px-6 py-12 text-center">
                    <Bookmark className="w-7 h-7 text-slate-300 mx-auto mb-3" aria-hidden="true" />
                    <p className="text-sm font-medium text-slate-800">No tags or bookmarks yet</p>
                    <p className="mt-1.5 text-xs text-slate-500 leading-relaxed">
                      Highlight text in the compiled document to bookmark it, or switch to{' '}
                      <span className="font-medium text-slate-700">Click Spot to Insert Tag</span>{' '}
                      and click anywhere on the page.
                    </p>
                  </div>
                ) : filteredTags.length === 0 ? (
                  <div className="px-6 py-10 text-center text-xs text-slate-500">
                    No tags match &ldquo;{searchQuery}&rdquo;.
                  </div>
                ) : (
                  filteredTags.map((tag) => {
                    const isEditing = editingTagId === tag.id;
                    const isActive = activeTagKey === tag.key;

                    if (isEditing) {
                      return (
                        <div key={tag.id} className="p-4 bg-slate-50 space-y-2.5">
                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 mb-1">
                              Label
                            </label>
                            <input
                              type="text"
                              value={editLabel}
                              onChange={(e) => setEditLabel(e.target.value)}
                              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:border-blue-500"
                            />
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                Key
                              </label>
                              <input
                                type="text"
                                value={editKey}
                                onChange={(e) => setEditKey(e.target.value)}
                                className="w-full px-2.5 py-1.5 text-xs font-mono-code bg-white border border-slate-300 rounded focus:outline-none focus:border-blue-500"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                Field Type
                              </label>
                              <select
                                value={editType}
                                onChange={(e) => setEditType(e.target.value as TagFieldType)}
                                className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:border-blue-500"
                              >
                                {FIELD_TYPES.map((ft) => (
                                  <option key={ft.value} value={ft.value}>
                                    {ft.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 mb-1">
                              Default Value
                            </label>
                            <input
                              type="text"
                              value={editDefault}
                              onChange={(e) => setEditDefault(e.target.value)}
                              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:border-blue-500"
                            />
                          </div>
                          <div className="flex items-center justify-end gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => setEditingTagId(null)}
                              className="px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => saveEditTag(tag.id)}
                              className="inline-flex items-center gap-1 px-3 py-1 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded"
                            >
                              <Check className="w-3 h-3" aria-hidden="true" />
                              <span>Save</span>
                            </button>
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div
                        key={tag.id}
                        className={`px-4 py-3 transition-colors ${
                          isActive ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => scrollToTag(tag.key)}
                            className="text-left min-w-0 flex-1"
                          >
                            <p className="text-sm font-medium text-slate-900 truncate">
                              {tag.label}
                            </p>
                            <p className="text-xs font-mono-code text-blue-700 mt-0.5 truncate">
                              {`{{${tag.key}}}`}
                            </p>
                          </button>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => beginEditTag(tag)}
                              aria-label={`Edit tag '${tag.label}'`}
                              className="p-1 text-slate-400 hover:text-slate-700 rounded"
                            >
                              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteTag(tag.id, tag.kind === 'highlight')}
                              aria-label={`Delete tag '${tag.label}'`}
                              className="p-1 text-slate-400 hover:text-red-600 rounded"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>

                        <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-slate-500">
                          <span className="capitalize">{tag.type}</span>
                          <span aria-hidden="true">·</span>
                          <span>{tag.kind === 'highlight' ? 'Bookmarked text' : 'Inserted spot'}</span>
                        </div>

                        {tag.originalText && (
                          <p className="mt-1.5 text-[11px] text-slate-500 truncate">
                            Original: &ldquo;{tag.originalText}&rdquo;
                          </p>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* Tab 2: Live Test Fill & Merge Preview */}
          {inspectorTab === 'preview' && (
            <div className="flex-1 overflow-y-auto studio-scroll p-4 space-y-4">
              <div className="pb-3 border-b border-slate-100">
                <p className="text-xs text-slate-600 leading-relaxed">
                  Enter sample values below to verify how your tagged template populates before exporting.
                </p>
                {!showMergedPreview && project.tags.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowMergedPreview(true)}
                    className="mt-2.5 text-xs font-semibold text-blue-600 hover:text-blue-700 underline"
                  >
                    Turn on live merged preview on document
                  </button>
                )}
              </div>

              {project.tags.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center">
                  Create at least one tag or bookmark first to test data merging.
                </p>
              ) : (
                project.tags.map((tag) => (
                  <div key={tag.id}>
                    <label
                      htmlFor={`merge_${tag.id}`}
                      className="flex items-baseline justify-between gap-2 text-xs font-medium text-slate-800 mb-1"
                    >
                      <span className="truncate">{tag.label}</span>
                      <span className="text-[11px] font-mono-code text-slate-400 shrink-0">
                        {`{{${tag.key}}}`}
                      </span>
                    </label>
                    <input
                      id={`merge_${tag.id}`}
                      type="text"
                      value={effectiveMergeValues[tag.key] ?? ''}
                      onChange={(e) => {
                        setMergeValues((prev) => ({ ...prev, [tag.key]: e.target.value }));
                        if (!showMergedPreview) setShowMergedPreview(true);
                      }}
                      placeholder={`Enter ${tag.label.toLowerCase()}...`}
                      className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-blue-500"
                    />
                  </div>
                ))
              )}
            </div>
          )}

          {/* Tab 3: Export Package */}
          {inspectorTab === 'export' && (
            <div className="flex-1 overflow-y-auto studio-scroll p-4 space-y-3">
              <p className="text-xs text-slate-600 leading-relaxed pb-2">
                Download your compiled PDF or export the tagged template source and field schema for downstream automation.
              </p>

              <button
                type="button"
                disabled={isExportingPdf}
                onClick={() => onExportPdf(showMergedPreview ? effectiveMergeValues : undefined)}
                className="w-full flex items-center justify-between px-4 py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold transition-colors"
              >
                <span className="flex items-center gap-2">
                  <Download className="w-4 h-4" aria-hidden="true" />
                  <span>
                    {showMergedPreview ? 'Download Merged PDF (.pdf)' : 'Download Template PDF (.pdf)'}
                  </span>
                </span>
              </button>

              <button
                type="button"
                onClick={() =>
                  downloadTextFile(`${slug}.tex`, project.latexSource, 'application/x-tex;charset=utf-8')
                }
                className="w-full flex items-center justify-between px-4 py-2.5 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-800 transition-colors"
              >
                <span className="flex items-center gap-2">
                  <FileCode2 className="w-4 h-4 text-slate-500" aria-hidden="true" />
                  <span>Tagged LaTeX Source (.tex)</span>
                </span>
              </button>

              <button
                type="button"
                onClick={() =>
                  downloadTextFile(`${slug}.md`, project.markdownSource, 'text/markdown;charset=utf-8')
                }
                className="w-full flex items-center justify-between px-4 py-2.5 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-800 transition-colors"
              >
                <span className="flex items-center gap-2">
                  <FileCode2 className="w-4 h-4 text-slate-500" aria-hidden="true" />
                  <span>Tagged Markdown Source (.md)</span>
                </span>
              </button>

              <button
                type="button"
                onClick={handleExportSchemaJson}
                className="w-full flex items-center justify-between px-4 py-2.5 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-800 transition-colors"
              >
                <span className="flex items-center gap-2">
                  <FileJson className="w-4 h-4 text-slate-500" aria-hidden="true" />
                  <span>Template &amp; Tags Schema (.json)</span>
                </span>
              </button>
            </div>
          )}
        </aside>
      </div>

      {/* Anchored Popover Form for Creating a Highlight Bookmark or Spot Tag */}
      {pendingAnchor && (
        <div
          role="dialog"
          aria-modal="false"
          aria-labelledby="tag-popover-title"
          style={popoverStyle}
          className="w-[340px] bg-white border border-slate-200 rounded-xl shadow-[0_12px_32px_rgba(15,23,42,0.14)] p-4"
        >
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
            <h3 id="tag-popover-title" className="text-xs font-semibold text-slate-900">
              {pendingAnchor.kind === 'highlight'
                ? 'Create Bookmark from Selection'
                : 'Insert Tag at Selected Spot'}
            </h3>
            <button
              type="button"
              onClick={() => setPendingAnchor(null)}
              aria-label="Close tag dialog"
              className="p-0.5 text-slate-400 hover:text-slate-700 rounded"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {pendingAnchor.kind === 'highlight' && (
            <div className="mt-2.5 px-2.5 py-1.5 bg-blue-50/70 border border-blue-100 rounded text-[11px] text-slate-700 truncate">
              Selected: <span className="font-medium text-slate-900">&ldquo;{pendingAnchor.selectedText}&rdquo;</span>
            </div>
          )}

          <form onSubmit={handleConfirmCreateTag} className="mt-3 space-y-3">
            <div>
              <label htmlFor="new-tag-label" className="block text-[11px] font-medium text-slate-700 mb-1">
                Bookmark / Tag Label
              </label>
              <input
                id="new-tag-label"
                type="text"
                autoFocus
                value={draftLabel}
                onChange={(e) => {
                  const val = e.target.value;
                  setDraftLabel(val);
                  if (!draftKeyTouched) {
                    setDraftKey(sanitizeTagKey(val));
                  }
                }}
                placeholder="e.g. Client Company"
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-blue-600"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="new-tag-key" className="block text-[11px] font-medium text-slate-700 mb-1">
                  Template Token
                </label>
                <input
                  id="new-tag-key"
                  type="text"
                  value={draftKey}
                  onChange={(e) => {
                    setDraftKey(e.target.value);
                    setDraftKeyTouched(true);
                  }}
                  placeholder="client_company"
                  className="w-full px-2.5 py-1.5 text-xs font-mono-code bg-white border border-slate-300 rounded-md focus:outline-none focus:border-blue-600"
                />
              </div>

              <div>
                <label htmlFor="new-tag-type" className="block text-[11px] font-medium text-slate-700 mb-1">
                  Field Type
                </label>
                <select
                  id="new-tag-type"
                  value={draftType}
                  onChange={(e) => setDraftType(e.target.value as TagFieldType)}
                  className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-blue-600"
                >
                  {FIELD_TYPES.map((ft) => (
                    <option key={ft.value} value={ft.value}>
                      {ft.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="new-tag-default" className="block text-[11px] font-medium text-slate-700 mb-1">
                Default / Sample Value (optional)
              </label>
              <input
                id="new-tag-default"
                type="text"
                value={draftDefault}
                onChange={(e) => setDraftDefault(e.target.value)}
                placeholder="Used when previewing filled values"
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-blue-600"
              />
            </div>

            {formError && (
              <p role="alert" className="text-[11px] text-red-600">
                {formError}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPendingAnchor(null)}
                className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 rounded-md"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors"
              >
                {pendingAnchor.kind === 'highlight' ? 'Create Bookmark' : 'Insert Tag'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

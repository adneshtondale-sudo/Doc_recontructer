import React, { useEffect, useMemo, useRef, useState } from 'react';
import katex from 'katex';
import { Image as ImageIcon } from 'lucide-react';
import type {
  DocBlock,
  DocumentAsset,
  InlineSegment,
  SourceMode,
  TableAlignment,
  TableCellAst,
  TemplateTag,
} from '../types/document';
import {
  detectDocumentFontStyle,
  mergeTemplateValues,
  paginateBlocks,
  parseDocumentToBlocks,
  type PreviewLocateTarget,
} from '../utils/documentEngine';

interface MathInlineProps {
  tex: string;
  displayMode?: boolean;
}

function MathRender({ tex, displayMode = false }: MathInlineProps) {
  const containerRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    try {
      katex.render(tex, el, {
        displayMode,
        throwOnError: false,
        strict: false,
        trust: false,
      });
    } catch {
      el.textContent = tex;
    }
  }, [tex, displayMode]);

  return (
    <span
      ref={containerRef}
      className={displayMode ? 'block my-3 overflow-x-auto text-center' : 'inline-block align-baseline'}
    />
  );
}

interface AssetFigureProps {
  asset?: DocumentAsset;
  assetId: string;
  caption?: string;
  widthPercent?: number;
  align?: 'left' | 'center' | 'right';
}

function AssetFigure({
  asset,
  assetId,
  caption,
  widthPercent = 82,
  align = 'center',
}: AssetFigureProps) {
  const [failed, setFailed] = useState(false);

  const alignClass =
    align === 'left' ? 'items-start' : align === 'right' ? 'items-end' : 'items-center';
  const justifyClass =
    align === 'left' ? 'justify-start' : align === 'right' ? 'justify-end' : 'justify-center';

  const isCompactLogo = widthPercent <= 48 && !caption;
  const isFullBanner = widthPercent >= 85 && !caption;

  return (
    <figure className={`${isFullBanner ? 'my-1.5' : isCompactLogo ? 'my-1.5' : 'my-4'} flex flex-col ${alignClass}`}>
      <div
        className={`w-full flex ${justifyClass}`}
        style={{ maxWidth: isFullBanner ? '100%' : `${Math.min(100, Math.max(12, widthPercent))}%` }}
      >
        {asset && !failed ? (
          <img
            src={asset.dataUrl}
            alt={caption || asset.name || assetId}
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
            className={`${
              isFullBanner
                ? 'w-full h-auto object-contain'
                : isCompactLogo
                ? 'max-h-24 w-auto max-w-full object-contain'
                : caption
                ? 'max-h-72 w-auto max-w-full rounded border border-slate-200 object-contain bg-white'
                : 'max-h-[340px] w-auto max-w-full object-contain'
            }`}
          />
        ) : (
          <div className="w-full py-6 px-4 rounded border border-dashed border-slate-300 bg-slate-50 flex flex-col items-center justify-center text-center">
            <ImageIcon className="w-6 h-6 text-slate-400 mb-2" aria-hidden="true" />
            <p className="text-xs font-medium text-slate-700 font-mono-code">{assetId}</p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Upload an asset with this filename in the Assets drawer to preview
            </p>
          </div>
        )}
      </div>
      {caption && (
        <figcaption className="mt-2 text-xs italic text-slate-600 text-center max-w-lg">
          {caption}
        </figcaption>
      )}
    </figure>
  );
}

export interface TextHighlightSelection {
  selectedText: string;
  blockId: string;
  clientX: number;
  clientY: number;
}

export interface SpotClickPlacement {
  blockId: string;
  blockAnchorText: string;
  relativeOffset: number;
  clientX: number;
  clientY: number;
}

interface CompiledPdfPreviewProps {
  source: string;
  mode: SourceMode;
  assets: DocumentAsset[];
  paperSize: 'letter' | 'a4';
  zoom: number;
  tags?: TemplateTag[];
  activeTagKey?: string | null;
  activeLocateBlockId?: string | null;
  mergeValues?: Record<string, string>;
  showMergedPreview?: boolean;
  interactionMode?: 'readonly' | 'locate' | 'highlight' | 'spot';
  onTextHighlighted?: (selection: TextHighlightSelection) => void;
  onSpotClicked?: (spot: SpotClickPlacement) => void;
  onLocateSource?: (target: PreviewLocateTarget) => void;
  onTagClicked?: (tagKey: string) => void;
}

function alignClassFor(align?: TableAlignment): string {
  if (align === 'right') return 'text-right';
  if (align === 'center') return 'text-center';
  return 'text-left';
}

function extractClickedPhraseAtPoint(e: React.MouseEvent): string | undefined {
  try {
    const docWithCaret = document as Document & {
      caretPositionFromPoint?: (x: number, y: number) => { offset: number; offsetNode: Node } | null;
      caretRangeFromPoint?: (x: number, y: number) => Range | null;
    };
    let text = '';
    let offset = 0;

    if (typeof docWithCaret.caretPositionFromPoint === 'function') {
      const pos = docWithCaret.caretPositionFromPoint(e.clientX, e.clientY);
      if (pos && pos.offsetNode.nodeType === Node.TEXT_NODE && pos.offsetNode.textContent) {
        text = pos.offsetNode.textContent;
        offset = pos.offset;
      }
    } else if (typeof docWithCaret.caretRangeFromPoint === 'function') {
      const range = docWithCaret.caretRangeFromPoint(e.clientX, e.clientY);
      if (range && range.startContainer.nodeType === Node.TEXT_NODE && range.startContainer.textContent) {
        text = range.startContainer.textContent;
        offset = range.startOffset;
      }
    }

    if (!text.trim()) return undefined;
    const clamped = Math.max(0, Math.min(offset, text.length));

    // Expand to a crisp 2-3 word phrase centered on the clicked character
    let start = clamped;
    let end = clamped;
    while (start > 0 && !/\s/.test(text[start - 1])) start--;
    while (end < text.length && !/\s/.test(text[end])) end++;

    // Include one neighboring word if available to disambiguate common short words
    let nextEnd = end;
    if (nextEnd < text.length) {
      while (nextEnd < text.length && /\s/.test(text[nextEnd])) nextEnd++;
      while (nextEnd < text.length && !/\s/.test(text[nextEnd])) nextEnd++;
    }
    if (nextEnd > end && nextEnd - start <= 36) {
      end = nextEnd;
    } else if (start > 0) {
      let prevStart = start;
      while (prevStart > 0 && /\s/.test(text[prevStart - 1])) prevStart--;
      while (prevStart > 0 && !/\s/.test(text[prevStart - 1])) prevStart--;
      if (end - prevStart <= 36) start = prevStart;
    }

    const phrase = text.slice(start, end).trim();
    return phrase.length >= 2 ? phrase : undefined;
  } catch {
    return undefined;
  }
}

export function CompiledPdfPreview({
  source,
  mode,
  assets,
  paperSize,
  zoom,
  tags = [],
  activeTagKey = null,
  activeLocateBlockId = null,
  mergeValues = {},
  showMergedPreview = false,
  interactionMode = 'readonly',
  onTextHighlighted,
  onSpotClicked,
  onLocateSource,
  onTagClicked,
}: CompiledPdfPreviewProps) {
  const effectiveSource = useMemo(() => {
    if (showMergedPreview) {
      return mergeTemplateValues(source, mergeValues);
    }
    return source;
  }, [source, mergeValues, showMergedPreview]);

  const fontStyle = useMemo(
    () => detectDocumentFontStyle(effectiveSource, mode),
    [effectiveSource, mode]
  );

  const blocks = useMemo(
    () => parseDocumentToBlocks(effectiveSource, mode),
    [effectiveSource, mode]
  );

  const pages = useMemo(
    () => paginateBlocks(blocks, paperSize),
    [blocks, paperSize]
  );

  const assetMap = useMemo(() => {
    const map = new Map<string, DocumentAsset>();
    for (const a of assets) {
      map.set(a.id, a);
      map.set(a.id.replace(/\.[^.]+$/, ''), a);
    }
    return map;
  }, [assets]);

  const tagMap = useMemo(() => {
    const map = new Map<string, TemplateTag>();
    for (const t of tags) {
      map.set(t.key, t);
    }
    return map;
  }, [tags]);

  const handleMouseUp = (e: React.MouseEvent, block: DocBlock) => {
    if (interactionMode !== 'highlight' || !onTextHighlighted) return;
    const selection = window.getSelection();
    const text = selection?.toString().trim() ?? '';
    if (text.length >= 1 && !text.includes('{{')) {
      const range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
      const rect = range?.getBoundingClientRect();
      onTextHighlighted({
        selectedText: text,
        blockId: block.id,
        clientX: rect ? rect.left + rect.width / 2 : e.clientX,
        clientY: rect ? rect.bottom : e.clientY,
      });
    }
  };

  const handleSpotClick = (e: React.MouseEvent, block: DocBlock, blockText: string) => {
    if (interactionMode !== 'spot' || !onSpotClicked) return;
    if ((e.target as HTMLElement).closest('button[data-tag-key]')) return;

    let offset = Math.floor(blockText.length / 2);
    try {
      const docWithCaret = document as Document & {
        caretPositionFromPoint?: (x: number, y: number) => { offset: number; offsetNode: Node } | null;
        caretRangeFromPoint?: (x: number, y: number) => Range | null;
      };
      if (typeof docWithCaret.caretPositionFromPoint === 'function') {
        const pos = docWithCaret.caretPositionFromPoint(e.clientX, e.clientY);
        if (pos && pos.offsetNode.textContent) {
          const idxInBlock = blockText.indexOf(pos.offsetNode.textContent);
          offset = idxInBlock >= 0 ? idxInBlock + pos.offset : pos.offset;
        }
      } else if (typeof docWithCaret.caretRangeFromPoint === 'function') {
        const range = docWithCaret.caretRangeFromPoint(e.clientX, e.clientY);
        if (range && range.startContainer.textContent) {
          const idxInBlock = blockText.indexOf(range.startContainer.textContent);
          offset = idxInBlock >= 0 ? idxInBlock + range.startOffset : range.startOffset;
        }
      }
    } catch {
      // Fallback cleanly
    }

    onSpotClicked({
      blockId: block.id,
      blockAnchorText: blockText,
      relativeOffset: Math.max(0, Math.min(offset, blockText.length)),
      clientX: e.clientX,
      clientY: e.clientY,
    });
  };

  const handleElementClick = (
    e: React.MouseEvent,
    block: DocBlock,
    options?: {
      clickedText?: string;
      rowHintTexts?: string[];
      assetId?: string;
      mathTex?: string;
    }
  ) => {
    if (interactionMode === 'spot') {
      if (options?.clickedText !== undefined) {
        handleSpotClick(e, block, options.clickedText);
      }
      return;
    }

    if (interactionMode !== 'locate' || !onLocateSource) return;
    if ((e.target as HTMLElement).closest('button[data-tag-key]')) return;

    // Do not interrupt if the user dragged to select/copy text
    const sel = window.getSelection()?.toString().trim();
    if (sel && sel.length > 0) return;

    const shouldExtractPhrase =
      (block.type === 'paragraph' ||
        block.type === 'quote' ||
        block.type === 'list' ||
        block.type === 'heading') &&
      (options?.clickedText?.length ?? 0) > 24;

    const clickedPhrase = shouldExtractPhrase ? extractClickedPhraseAtPoint(e) : undefined;

    onLocateSource({
      blockId: block.id,
      blockType: block.type,
      sourceLine: block.sourceLine,
      clickedText: options?.clickedText,
      clickedPhrase,
      rowHintTexts: options?.rowHintTexts,
      assetId: options?.assetId,
      mathTex: options?.mathTex,
    });
  };

  const renderSegments = (
    segments: InlineSegment[],
    keyPrefix: string,
    parentBlock?: DocBlock
  ): React.ReactNode =>
    segments.map((seg, idx) => {
      const k = `${keyPrefix}_${idx}`;
      switch (seg.type) {
        case 'text':
          return <React.Fragment key={k}>{seg.text}</React.Fragment>;
        case 'bold':
          return (
            <strong key={k} className="font-bold">
              {renderSegments(seg.children, k, parentBlock)}
            </strong>
          );
        case 'italic':
          return (
            <em key={k} className="italic">
              {renderSegments(seg.children, k, parentBlock)}
            </em>
          );
        case 'underline':
          return (
            <span key={k} className="underline underline-offset-2">
              {renderSegments(seg.children, k, parentBlock)}
            </span>
          );
        case 'color':
          return (
            <span key={k} style={{ color: seg.color }}>
              {renderSegments(seg.children, k, parentBlock)}
            </span>
          );
        case 'link':
          return (
            <span
              key={k}
              className="text-[#1155cc] underline decoration-[#1155cc]/80 underline-offset-2"
            >
              {renderSegments(seg.children, k, parentBlock)}
            </span>
          );
        case 'sized': {
          const sizedCls =
            seg.size === '2xl'
              ? 'text-[34px] leading-[1.15] tracking-[-0.01em]'
              : seg.size === 'xl'
              ? 'text-[21px] leading-tight'
              : seg.size === 'lg'
              ? 'text-[15.5px] leading-snug'
              : seg.size === 'xs'
              ? 'text-[10px] leading-snug'
              : 'text-[11.5px] leading-snug';
          return (
            <span key={k} className={sizedCls}>
              {renderSegments(seg.children, k, parentBlock)}
            </span>
          );
        }
        case 'line-break':
          return <br key={k} />;
        case 'image': {
          const inlineAsset =
            assetMap.get(seg.assetId) || assetMap.get(seg.assetId.replace(/\.[^.]+$/, ''));
          if (!inlineAsset) {
            return (
              <span key={k} className="inline-block text-[11px] font-mono-code text-slate-500 px-1 border border-dashed border-slate-300 rounded">
                {seg.assetId}
              </span>
            );
          }
          return (
            <img
              key={k}
              src={inlineAsset.dataUrl}
              alt={inlineAsset.name || seg.assetId}
              referrerPolicy="no-referrer"
              style={
                seg.widthPercent
                  ? {
                      width: `${Math.min(100, Math.max(22, seg.widthPercent))}%`,
                      maxWidth: '100%',
                      minWidth: seg.widthPercent <= 35 ? '48px' : undefined,
                    }
                  : undefined
              }
              className="inline-block max-h-20 h-auto object-contain align-middle"
            />
          );
        }
        case 'code':
          return (
            <code
              key={k}
              className="font-mono-code text-[0.86em] px-1 py-0.5 rounded bg-slate-100 text-slate-800"
            >
              {seg.text}
            </code>
          );
        case 'math':
          return <MathRender key={k} tex={seg.tex} />;
        case 'tag': {
          const meta = tagMap.get(seg.key);
          const isActive = activeTagKey === seg.key;
          return (
            <button
              key={k}
              type="button"
              data-tag-key={seg.key}
              onClick={(e) => {
                e.stopPropagation();
                if (interactionMode === 'locate' && onLocateSource && parentBlock) {
                  onLocateSource({
                    blockId: parentBlock.id,
                    blockType: parentBlock.type,
                    sourceLine: parentBlock.sourceLine,
                    tagKey: seg.key,
                  });
                } else {
                  onTagClicked?.(seg.key);
                }
              }}
              title={
                meta
                  ? `${meta.label} (${meta.type})${meta.originalText ? ` — bookmarked from "${meta.originalText}"` : ''}`
                  : `Template tag: ${seg.key}`
              }
              className={`inline-flex items-center font-mono-code text-[0.82em] leading-snug px-1.5 py-0.5 mx-0.5 rounded border align-baseline transition-colors cursor-pointer ${
                isActive
                  ? 'bg-blue-600 text-white border-blue-700 ring-2 ring-blue-200'
                  : 'bg-blue-50 text-blue-800 border-blue-200 hover:bg-blue-100'
              }`}
            >
              {`{{${seg.key}}}`}
            </button>
          );
        }
      }
    });

  const sheetWidthPx = paperSize === 'a4' ? 794 : 816;
  const sheetMinHeightPx = paperSize === 'a4' ? 1123 : 1056;
  const scale = zoom / 100;
  const isSans = fontStyle === 'sans';

  const blockHoverClass =
    interactionMode === 'spot'
      ? 'hover:bg-blue-50/60 hover:outline hover:outline-1 hover:outline-blue-300 rounded-sm cursor-crosshair transition-colors'
      : interactionMode === 'locate'
      ? 'hover:bg-blue-50/55 hover:outline hover:outline-1 hover:outline-blue-300/80 rounded-[2px] cursor-pointer transition-colors'
      : interactionMode === 'highlight'
      ? 'selection:bg-blue-200 selection:text-slate-950 cursor-text'
      : '';

  const locateActiveClass = (blockId: string) =>
    interactionMode === 'locate' && activeLocateBlockId === blockId
      ? 'bg-blue-50/45 outline outline-1 outline-blue-400/75 rounded-[2px]'
      : '';

  const renderBlock = (block: DocBlock): React.ReactNode => {
    switch (block.type) {
      case 'title-header':
        return (
          <header
            key={block.id}
            data-block-id={block.id}
            onMouseUp={(e) => handleMouseUp(e, block)}
            onClick={(e) => handleElementClick(e, block, { clickedText: block.title })}
            className={`text-center pb-5 mb-5 border-b border-slate-200 ${blockHoverClass} ${locateActiveClass(block.id)}`}
          >
            <h1 className="text-[26px] font-bold tracking-tight text-slate-950 [text-wrap:balance]">
              {block.title}
            </h1>
            {(block.author || block.date) && (
              <p className="mt-2 text-sm text-slate-600">
                {[block.author, block.date].filter(Boolean).join(' · ')}
              </p>
            )}
          </header>
        );

      case 'heading': {
        const cls =
          block.level === 1
            ? isSans
              ? 'text-[21px] font-normal text-slate-950 pt-2'
              : 'text-[19px] font-bold text-slate-950 pt-2 pb-1 border-b border-slate-100'
            : block.level === 2
            ? isSans
              ? 'text-[16px] font-normal text-slate-950 pt-1.5'
              : 'text-[16px] font-semibold text-slate-900 pt-1.5'
            : 'text-[13.5px] font-semibold text-slate-800 pt-1';
        const Tag = block.level === 1 ? 'h2' : block.level === 2 ? 'h3' : 'h4';
        return (
          <Tag
            key={block.id}
            data-block-id={block.id}
            onMouseUp={(e) => handleMouseUp(e, block)}
            onClick={(e) => handleElementClick(e, block, { clickedText: block.rawText })}
            className={`${cls} ${blockHoverClass} ${locateActiveClass(block.id)}`}
          >
            {renderSegments(block.segments, block.id, block)}
          </Tag>
        );
      }

      case 'paragraph': {
        const sizeClass =
          block.fontSize === 'xs'
            ? 'text-[10.5px] text-slate-700 leading-[1.42]'
            : block.fontSize === 'sm'
            ? 'text-[12px] text-slate-700 leading-[1.45]'
            : block.fontSize === '2xl'
            ? 'text-[34px] text-slate-950 leading-[1.16] tracking-[-0.01em]'
            : block.fontSize === 'xl'
            ? 'text-[21px] text-slate-950 leading-[1.28]'
            : block.fontSize === 'lg'
            ? 'text-[16.5px] text-slate-950 leading-[1.35]'
            : isSans
            ? 'text-[13px] text-slate-700 leading-[1.55]'
            : 'text-[14.5px] text-slate-800 leading-[1.68]';

        if (block.splitRight && block.splitRight.length > 0) {
          return (
            <div
              key={block.id}
              data-block-id={block.id}
              onMouseUp={(e) => handleMouseUp(e, block)}
              onClick={(e) => handleElementClick(e, block, { clickedText: block.rawText })}
              className={`flex items-baseline justify-between gap-4 ${sizeClass} ${blockHoverClass} ${locateActiveClass(block.id)}`}
            >
              <span>{renderSegments(block.segments, `${block.id}_l`, block)}</span>
              <span className="text-right tabular-nums">
                {renderSegments(block.splitRight, `${block.id}_r`, block)}
              </span>
            </div>
          );
        }

        return (
          <p
            key={block.id}
            data-block-id={block.id}
            onMouseUp={(e) => handleMouseUp(e, block)}
            onClick={(e) => handleElementClick(e, block, { clickedText: block.rawText })}
            className={`${sizeClass} ${
              block.align === 'center'
                ? 'text-center'
                : block.align === 'right'
                ? 'text-right'
                : 'text-left'
            } ${blockHoverClass} ${locateActiveClass(block.id)}`}
          >
            {renderSegments(block.segments, block.id, block)}
          </p>
        );
      }

      case 'quote':
        return (
          <blockquote
            key={block.id}
            data-block-id={block.id}
            onMouseUp={(e) => handleMouseUp(e, block)}
            onClick={(e) => handleElementClick(e, block, { clickedText: block.rawText })}
            className={`my-4 px-5 py-3.5 rounded bg-slate-50 border border-slate-200/80 text-[14px] italic text-slate-700 leading-relaxed ${blockHoverClass} ${locateActiveClass(block.id)}`}
          >
            {renderSegments(block.segments, block.id, block)}
          </blockquote>
        );

      case 'list': {
        const ListTag = block.ordered ? 'ol' : 'ul';
        return (
          <ListTag
            key={block.id}
            data-block-id={block.id}
            className={`my-2 pl-6 space-y-1 ${
              isSans ? 'text-[13px]' : 'text-[14.5px]'
            } text-slate-900 ${block.ordered ? 'list-decimal' : 'list-disc'}`}
          >
            {block.items.map((item, idx) => (
              <li
                key={`${block.id}_li_${idx}`}
                onMouseUp={(e) => handleMouseUp(e, block)}
                onClick={(e) => handleElementClick(e, block, { clickedText: item.rawText })}
                className={`leading-[1.5] ${blockHoverClass}`}
              >
                {renderSegments(item.segments, `${block.id}_li_${idx}`, block)}
              </li>
            ))}
          </ListTag>
        );
      }

      case 'box': {
        const borderStyleClass =
          block.style === 'dashed' ? 'border-2 border-dashed' : 'border border-solid';
        return (
          <div
            key={block.id}
            data-block-id={block.id}
            style={{
              borderColor: block.borderColor || '#396eba',
              backgroundColor: block.bgColor || '#ffffff',
            }}
            className={`${borderStyleClass} px-4 py-3.5 space-y-2.5`}
          >
            {block.children.map((child) => renderBlock(child))}
          </div>
        );
      }

      case 'columns': {
        const leftPct = Math.max(25, Math.min(75, block.leftWidthPercent ?? 60));
        const rightPct = 100 - leftPct - 4;
        return (
          <div
            key={block.id}
            data-block-id={block.id}
            className="flex items-start justify-between gap-5 my-2"
          >
            <div style={{ width: `${leftPct}%` }} className="space-y-2 [&_figure]:my-0 [&>h3]:pt-0">
              {block.left.map((child) => renderBlock(child))}
            </div>
            <div
              style={{
                width: `${rightPct}%`,
                borderColor: block.rightBoxed ? block.rightBorderColor || '#bcbcbc' : undefined,
              }}
              className={
                block.rightBoxed
                  ? 'border px-4 py-3.5 flex flex-col items-stretch justify-center space-y-1.5 bg-white [&_figure]:my-0'
                  : 'space-y-2 [&_figure]:my-0 [&>h3]:pt-0'
              }
            >
              {block.right.map((child) => renderBlock(child))}
            </div>
          </div>
        );
      }

      case 'table': {
        const isBorderless = Boolean(block.borderless);
        const isBordered = Boolean(block.bordered);
        const alignments = block.alignments ?? block.headers.map(() => 'left' as TableAlignment);
        const colWidths = block.columnWidths;
        const headerCells: TableCellAst[] =
          block.headerCells ??
          block.headers.map((segs, cIdx) => ({
            segments: segs,
            rawText: block.rawRows[0]?.[cIdx] ?? '',
            colSpan: 1,
            align: alignments[cIdx] ?? 'left',
          }));
        const bodyRows: TableCellAst[][] =
          block.bodyCells ??
          block.rows.map((row, rIdx) =>
            row.map((segs, cIdx) => ({
              segments: segs,
              rawText: block.rawRows[rIdx + 1]?.[cIdx] ?? '',
              colSpan: 1,
              align: alignments[cIdx] ?? 'left',
            }))
          );

        const renderColGroup = () =>
          colWidths && colWidths.some((w) => w !== undefined) ? (
            <colgroup>
              {colWidths.map((w, idx) => (
                <col key={`${block.id}_col_${idx}`} style={w ? { width: `${w}%` } : undefined} />
              ))}
            </colgroup>
          ) : null;

        const renderCellContent = (
          cell: (typeof headerCells)[number],
          keyPrefix: string
        ) => {
          if (cell.blocks && cell.blocks.length > 0) {
            return (
              <div className="space-y-1 [&>p]:mb-0.5 [&>ul]:my-0 [&>ol]:my-0 [&>ul]:pl-4 [&>ol]:pl-4 [&>ul]:space-y-0.5 [&>ol]:space-y-0.5 [&>div]:my-0.5 [&_table]:my-0.5 [&_td]:py-0.5 [&_td]:pr-2">
                {cell.blocks.map((child) => renderBlock(child))}
              </div>
            );
          }
          return renderSegments(cell.segments, keyPrefix, block);
        };

        if (isBorderless) {
          const allRows = [headerCells, ...bodyRows];
          return (
            <div key={block.id} data-block-id={block.id} className="my-1.5 overflow-x-auto">
              <table className={`w-full border-collapse ${isSans ? 'text-[12.5px]' : 'text-[13.5px]'}`}>
                {renderColGroup()}
                <tbody>
                  {allRows.map((row, rIdx) => {
                    const rowHints = row.map((c) => c.rawText).filter(Boolean);
                    return (
                      <tr key={`${block.id}_kv_${rIdx}`}>
                        {row.map((cell, cIdx) => (
                          <td
                            key={`${block.id}_kv_${rIdx}_${cIdx}`}
                            colSpan={cell.colSpan ?? 1}
                            rowSpan={cell.rowSpan ?? 1}
                            onMouseUp={(e) => handleMouseUp(e, block)}
                            onClick={(e) =>
                              handleElementClick(e, block, {
                                clickedText: cell.rawText,
                                rowHintTexts: rowHints,
                              })
                            }
                            className={`py-1 pr-3 align-top text-slate-800 tabular-nums ${alignClassFor(
                              cell.align ?? alignments[cIdx]
                            )} ${blockHoverClass}`}
                          >
                            {renderCellContent(cell, `${block.id}_kv_${rIdx}_${cIdx}`)}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          );
        }

        if (isBordered) {
          const allRows = [
            { cells: headerCells, meta: block.headerMeta },
            ...bodyRows.map((cells, idx) => ({ cells, meta: block.rowMeta?.[idx] })),
          ];
          const hasRowSpan = allRows.some((r) => r.cells.some((c) => (c.rowSpan ?? 1) > 1));
          return (
            <div key={block.id} data-block-id={block.id} className="my-3 overflow-x-auto">
              <table
                className={`w-full border-collapse border border-slate-800 ${
                  isSans ? 'text-[12.5px]' : 'text-[13.5px]'
                }`}
              >
                {renderColGroup()}
                <tbody>
                  {allRows.map(({ cells, meta }, rIdx) => {
                    const rowHints = cells.map((c) => c.rawText).filter(Boolean);
                    const rowBg = meta?.shaded ? 'bg-slate-50/70' : '';
                    const compactRow = hasRowSpan && rIdx < allRows.length - 1 ? 'h-px' : '';
                    return (
                      <tr key={`${block.id}_grid_${rIdx}`} className={`${rowBg} ${compactRow}`}>
                        {cells.map((cell, cIdx) => {
                          const hasTopBorder = (rIdx > 0 && Boolean(meta?.topRule)) || Boolean(cell.topRule);
                          return (
                            <td
                              key={`${block.id}_grid_${rIdx}_${cIdx}`}
                              colSpan={cell.colSpan ?? 1}
                              rowSpan={cell.rowSpan ?? 1}
                              onMouseUp={(e) => handleMouseUp(e, block)}
                              onClick={(e) =>
                                handleElementClick(e, block, {
                                  clickedText: cell.rawText,
                                  rowHintTexts: rowHints,
                                })
                              }
                              className={`py-2 px-2.5 align-top text-slate-900 border-r border-slate-800 ${
                                hasTopBorder ? 'border-t border-slate-800' : ''
                              } ${alignClassFor(cell.align ?? alignments[cIdx])} ${blockHoverClass}`}
                            >
                              {renderCellContent(cell, `${block.id}_grid_${rIdx}_${cIdx}`)}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          );
        }

        const headerHints = headerCells.map((c) => c.rawText).filter(Boolean);
        return (
          <div key={block.id} data-block-id={block.id} className="my-3 overflow-x-auto">
            <table className={`w-full border-collapse ${isSans ? 'text-[12.5px]' : 'text-[13.5px]'}`}>
              {renderColGroup()}
              <thead>
                <tr
                  className={`border-y border-slate-500 ${
                    block.headerMeta?.shaded ? 'bg-emerald-50/55' : 'bg-slate-50/80'
                  }`}
                >
                  {headerCells.map((cell, cIdx) => (
                    <th
                      key={`${block.id}_h_${cIdx}`}
                      colSpan={cell.colSpan ?? 1}
                      rowSpan={cell.rowSpan ?? 1}
                      onMouseUp={(e) => handleMouseUp(e, block)}
                      onClick={(e) =>
                        handleElementClick(e, block, {
                          clickedText: cell.rawText,
                          rowHintTexts: headerHints,
                        })
                      }
                      className={`py-1.5 px-2.5 font-semibold text-slate-900 ${alignClassFor(
                        cell.align ?? alignments[cIdx]
                      )} ${blockHoverClass}`}
                    >
                      {renderCellContent(cell, `${block.id}_h_${cIdx}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="border-b border-slate-400">
                {bodyRows.map((row, rIdx) => {
                  const meta = block.rowMeta?.[rIdx];
                  const rowBg = meta?.shaded ? 'bg-emerald-50/45' : '';
                  const rowTopBorder = meta?.topRule
                    ? 'border-t border-slate-700'
                    : rIdx > 0 && !meta?.isSubheader
                    ? 'border-t border-slate-100'
                    : '';
                  const rowHints = row.map((c) => c.rawText).filter(Boolean);
                  return (
                    <tr
                      key={`${block.id}_r_${rIdx}`}
                      className={`${rowBg} ${rowTopBorder}`}
                    >
                      {row.map((cell, cIdx) => (
                        <td
                          key={`${block.id}_r_${rIdx}_c_${cIdx}`}
                          colSpan={cell.colSpan ?? 1}
                          rowSpan={cell.rowSpan ?? 1}
                          onMouseUp={(e) => handleMouseUp(e, block)}
                          onClick={(e) =>
                            handleElementClick(e, block, {
                              clickedText: cell.rawText,
                              rowHintTexts: rowHints,
                            })
                          }
                          className={`${
                            meta?.isSubheader ? 'pt-2.5 pb-1 px-2.5 text-slate-950' : 'py-1.5 px-2.5 text-slate-800'
                          } ${cell.topRule ? 'border-t border-slate-700' : ''} align-top tabular-nums ${alignClassFor(
                            cell.align ?? alignments[cIdx]
                          )} ${blockHoverClass}`}
                        >
                          {renderCellContent(cell, `${block.id}_r_${rIdx}_c_${cIdx}`)}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        );
      }

      case 'figure': {
        const asset =
          assetMap.get(block.assetId) ||
          assetMap.get(block.assetId.replace(/\.[^.]+$/, ''));
        return (
          <div
            key={block.id}
            data-block-id={block.id}
            onClick={(e) =>
              handleElementClick(e, block, {
                assetId: block.assetId,
                clickedText: block.caption || block.assetId,
              })
            }
            className={`${blockHoverClass} ${locateActiveClass(block.id)}`}
          >
            <AssetFigure
              asset={asset}
              assetId={block.assetId}
              caption={block.caption}
              widthPercent={block.widthPercent}
              align={block.align}
            />
          </div>
        );
      }

      case 'math-block':
        return (
          <div
            key={block.id}
            data-block-id={block.id}
            onClick={(e) =>
              handleElementClick(e, block, {
                mathTex: block.tex,
                clickedText: block.tex,
              })
            }
            className={`my-4 py-2 ${blockHoverClass} ${locateActiveClass(block.id)}`}
          >
            <MathRender tex={block.tex} displayMode />
          </div>
        );

      case 'divider':
        return (
          <div
            key={block.id}
            data-block-id={block.id}
            onClick={(e) => handleElementClick(e, block)}
            className={`py-1.5 ${blockHoverClass} ${locateActiveClass(block.id)}`}
          >
            <hr className="border-slate-800/80" />
          </div>
        );

      default:
        return null;
    }
  };

  return (
    <div
      data-testid="compiled-pdf-preview"
      className="flex flex-col items-center gap-7 py-6 px-4 min-h-full"
    >
      {pages.map((pageBlocks, pageIdx) => {
        const cornerFigures = pageBlocks.filter(
          (b): b is Extract<DocBlock, { type: 'figure' }> =>
            b.type === 'figure' && b.placement === 'top-right-corner'
        );
        const bottomBanners = pageBlocks.filter(
          (b): b is Extract<DocBlock, { type: 'figure' }> =>
            b.type === 'figure' && b.placement === 'bottom-banner'
        );
        const flowBlocks = pageBlocks.filter(
          (b) =>
            !(
              b.type === 'figure' &&
              (b.placement === 'top-right-corner' || b.placement === 'bottom-banner')
            )
        );
        const hasDecorations = cornerFigures.length > 0 || bottomBanners.length > 0;

        return (
          <div
            key={`page_${pageIdx}`}
            style={{
              width: `${Math.round(sheetWidthPx * scale)}px`,
              minHeight: `${Math.round(sheetMinHeightPx * scale)}px`,
            }}
            className="relative shrink-0"
          >
            <article
              aria-label={`Compiled page ${pageIdx + 1} of ${pages.length}`}
              style={{
                width: `${sheetWidthPx}px`,
                minHeight: `${sheetMinHeightPx}px`,
                transform: `scale(${scale})`,
                transformOrigin: 'top left',
              }}
              className={`relative overflow-hidden ${
                isSans
                  ? hasDecorations
                    ? 'pdf-sheet-sans px-14 py-12'
                    : 'pdf-sheet-sans px-10 py-9'
                  : 'pdf-sheet px-16 py-16'
              } bg-white border border-slate-200/90 shadow-[0_2px_12px_rgba(15,23,42,0.06)] flex flex-col justify-between text-slate-900`}
            >
              {/* Top-right page-edge decorative graphics (e.g. brochure corner mosaic) */}
              {cornerFigures.map((fig) => {
                const asset =
                  assetMap.get(fig.assetId) || assetMap.get(fig.assetId.replace(/\.[^.]+$/, ''));
                if (!asset) return null;
                return (
                  <div
                    key={fig.id}
                    data-block-id={fig.id}
                    onClick={(e) =>
                      handleElementClick(e, fig, {
                        assetId: fig.assetId,
                        clickedText: fig.caption || fig.assetId,
                      })
                    }
                    style={{ width: `${Math.min(48, Math.max(12, fig.widthPercent ?? 28))}%` }}
                    className={`absolute top-0 right-0 z-0 ${blockHoverClass} ${locateActiveClass(fig.id)}`}
                  >
                    <img
                      src={asset.dataUrl}
                      alt={fig.caption || asset.name || fig.assetId}
                      referrerPolicy="no-referrer"
                      className="w-full h-auto block select-none"
                    />
                  </div>
                );
              })}

              <div
                className={`relative z-10 ${isSans ? 'space-y-3' : 'space-y-4'} ${
                  bottomBanners.length > 0 ? 'pb-28' : ''
                }`}
              >
                {flowBlocks.length === 0 && !hasDecorations ? (
                  <p className="text-sm italic text-slate-400 text-center py-20">
                    Start typing LaTeX or Markdown in the editor to compile your document.
                  </p>
                ) : (
                  flowBlocks.map((block) => renderBlock(block))
                )}
              </div>

              {/* Full-bleed bottom footer banner graphics */}
              {bottomBanners.map((fig) => {
                const asset =
                  assetMap.get(fig.assetId) || assetMap.get(fig.assetId.replace(/\.[^.]+$/, ''));
                if (!asset) return null;
                return (
                  <div
                    key={fig.id}
                    data-block-id={fig.id}
                    onClick={(e) =>
                      handleElementClick(e, fig, {
                        assetId: fig.assetId,
                        clickedText: fig.caption || fig.assetId,
                      })
                    }
                    className={`absolute bottom-0 left-0 right-0 z-0 w-full ${blockHoverClass} ${locateActiveClass(fig.id)}`}
                  >
                    <img
                      src={asset.dataUrl}
                      alt={fig.caption || asset.name || fig.assetId}
                      referrerPolicy="no-referrer"
                      className="w-full h-auto block select-none"
                    />
                  </div>
                );
              })}

              {/* Quiet print footer page number (suppressed when a custom page footer banner is present) */}
              {bottomBanners.length === 0 && (pages.length > 1 || !isSans) && (
                <footer className="relative z-10 pt-8 mt-6 flex items-center justify-between text-[11px] text-slate-400 tabular-nums font-sans">
                  <span>{paperSize === 'a4' ? 'A4' : 'US Letter'}</span>
                  <span>
                    Page {pageIdx + 1} of {pages.length}
                  </span>
                </footer>
              )}
            </article>
          </div>
        );
      })}
    </div>
  );
}

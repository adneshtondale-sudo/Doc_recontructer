import { jsPDF } from 'jspdf';
import type { DocumentAsset, DocumentProject } from '../types/document';
import {
  detectDocumentFontStyle,
  mergeTemplateValues,
  parseDocumentToBlocks,
  segmentsToPlainText,
} from './documentEngine';

async function loadImageAsDataUrl(url: string): Promise<{ dataUrl: string; format: 'PNG' | 'JPEG'; width: number; height: number } | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || 800;
        canvas.height = img.naturalHeight || 450;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
        resolve({ dataUrl, format: 'JPEG', width: canvas.width, height: canvas.height });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/**
 * Compiles the current DocumentProject into a real downloadable multi-page PDF file via jsPDF,
 * preserving font family, headings, paragraphs, split lines, lists, aligned/shaded/borderless tables,
 * horizontal dividers, and embedded images.
 */
export async function exportCompiledPdf(
  project: DocumentProject,
  mergeValues?: Record<string, string>
): Promise<void> {
  const rawSource =
    project.activeMode === 'latex' ? project.latexSource : project.markdownSource;
  const effectiveSource = mergeValues ? mergeTemplateValues(rawSource, mergeValues) : rawSource;
  const blocks = parseDocumentToBlocks(effectiveSource, project.activeMode);
  const fontFamily = detectDocumentFontStyle(effectiveSource, project.activeMode) === 'sans' ? 'helvetica' : 'times';
  const isSansCompact = fontFamily === 'helvetica';

  const isA4 = project.metadata.paperSize === 'a4';
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: isA4 ? 'a4' : 'letter',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = isSansCompact ? 40 : 56;
  const marginTop = isSansCompact ? 40 : 58;
  const marginBottom = isSansCompact ? 42 : 54;
  const contentWidth = pageWidth - marginX * 2;
  let y = marginTop;

  const assetMap = new Map<string, DocumentAsset>();
  for (const a of project.assets) {
    assetMap.set(a.id, a);
    assetMap.set(a.id.replace(/\.[^.]+$/, ''), a);
  }

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - marginBottom) {
      doc.addPage();
      y = marginTop;
    }
  };

  const parseHexRgb = (hex: string | undefined, fallback: [number, number, number]): [number, number, number] => {
    if (!hex) return fallback;
    const clean = hex.replace(/^#/, '');
    if (/^[0-9a-fA-F]{6}$/.test(clean)) {
      return [
        parseInt(clean.slice(0, 2), 16),
        parseInt(clean.slice(2, 4), 16),
        parseInt(clean.slice(4, 6), 16),
      ];
    }
    return fallback;
  };

  const renderBlocksInBounds = async (
    blockList: typeof blocks,
    leftX: number,
    availWidth: number
  ): Promise<void> => {
    for (const block of blockList) {
      switch (block.type) {
        case 'page-break': {
          doc.addPage();
          y = marginTop;
          break;
        }

        case 'divider': {
          ensureSpace(14);
          doc.setDrawColor(148, 163, 184);
          doc.setLineWidth(0.75);
          doc.line(leftX, y + 4, leftX + availWidth, y + 4);
          y += 14;
          break;
        }

        case 'title-header': {
          ensureSpace(84);
          doc.setFont(fontFamily, 'bold');
          doc.setFontSize(20);
          doc.setTextColor(15, 23, 42);
          const titleLines = doc.splitTextToSize(block.title, availWidth);
          doc.text(titleLines, leftX + availWidth / 2, y, { align: 'center' });
          y += titleLines.length * 24 + 4;

          const metaParts = [block.author, block.date].filter(Boolean);
          if (metaParts.length > 0) {
            doc.setFont(fontFamily, 'normal');
            doc.setFontSize(10.5);
            doc.setTextColor(71, 85, 105);
            doc.text(metaParts.join('  ·  '), leftX + availWidth / 2, y, { align: 'center' });
            y += 16;
          }
          doc.setDrawColor(226, 232, 240);
          doc.setLineWidth(0.75);
          doc.line(leftX, y, leftX + availWidth, y);
          y += 18;
          break;
        }

        case 'heading': {
          const size = block.level === 1 ? 14 : block.level === 2 ? 12 : 11;
          ensureSpace(size + 18);
          y += block.level === 1 ? 6 : 3;
          doc.setFont(fontFamily, 'bold');
          doc.setFontSize(size);
          doc.setTextColor(15, 23, 42);
          const lines = doc.splitTextToSize(block.rawText, availWidth);
          doc.text(lines, leftX, y);
          y += lines.length * (size + 4) + 5;
          break;
        }

        case 'paragraph': {
          const fontSize =
            block.fontSize === 'xs'
              ? 8
              : block.fontSize === 'sm'
              ? 8.8
              : block.fontSize === '2xl'
              ? 28
              : block.fontSize === 'xl'
              ? 16
              : block.fontSize === 'lg'
              ? 12.5
              : isSansCompact
              ? 9.5
              : 11;
          const isAllBold = block.segments.length > 0 && block.segments.every((s) => s.type === 'bold');
          doc.setFont(fontFamily, isAllBold ? 'bold' : 'normal');
          doc.setFontSize(fontSize);
          doc.setTextColor(30, 41, 59);

          if (block.splitRight && block.splitRight.length > 0) {
            ensureSpace(fontSize + 8);
            const leftText = segmentsToPlainText(block.segments);
            const rightText = segmentsToPlainText(block.splitRight);
            doc.text(leftText, leftX, y);
            doc.text(rightText, leftX + availWidth, y, { align: 'right' });
            y += fontSize + 7;
          } else {
            const lines = doc.splitTextToSize(block.rawText, availWidth);
            const lineH = fontSize * 1.38;
            ensureSpace(lines.length * lineH + 8);
            if (block.align === 'center') {
              doc.text(lines, leftX + availWidth / 2, y, { align: 'center' });
            } else if (block.align === 'right') {
              doc.text(lines, leftX + availWidth, y, { align: 'right' });
            } else {
              doc.text(lines, leftX, y);
            }
            y += lines.length * lineH + (isSansCompact ? 5 : 10);
          }
          break;
        }

        case 'box': {
          const pad = 12;
          const startY = y;
          y += pad;
          await renderBlocksInBounds(block.children, leftX + pad, availWidth - pad * 2);
          y += pad - 4;
          const [r, g, b] = parseHexRgb(block.borderColor, [57, 110, 186]);
          doc.setDrawColor(r, g, b);
          doc.setLineWidth(block.style === 'dashed' ? 1.5 : 0.85);
          if (block.style === 'dashed' && typeof doc.setLineDashPattern === 'function') {
            doc.setLineDashPattern([6, 5], 0);
          }
          doc.rect(leftX, startY, availWidth, Math.max(24, y - startY), 'S');
          if (typeof doc.setLineDashPattern === 'function') {
            doc.setLineDashPattern([], 0);
          }
          y += 10;
          break;
        }

        case 'columns': {
          const leftRatio = Math.max(0.35, Math.min(0.7, (block.leftWidthPercent ?? 60) / 100));
          const gap = 14;
          const leftW = availWidth * leftRatio;
          const rightW = availWidth - leftW - gap;
          const startY = y;
          await renderBlocksInBounds(block.left, leftX, leftW);
          const leftEndY = y;

          y = startY + (block.rightBoxed ? 8 : 0);
          const rightX = leftX + leftW + gap;
          await renderBlocksInBounds(block.right, rightX + (block.rightBoxed ? 8 : 0), rightW - (block.rightBoxed ? 16 : 0));
          const rightEndY = y + (block.rightBoxed ? 6 : 0);

          if (block.rightBoxed) {
            const [r, g, b] = parseHexRgb(block.rightBorderColor, [188, 188, 188]);
            doc.setDrawColor(r, g, b);
            doc.setLineWidth(0.75);
            doc.rect(rightX, startY - 4, rightW, Math.max(48, rightEndY - startY + 4), 'S');
          }
          y = Math.max(leftEndY, rightEndY) + 6;
          break;
        }

        case 'quote': {
          doc.setFont(fontFamily, 'italic');
          doc.setFontSize(10);
          doc.setTextColor(71, 85, 105);
          const lines = doc.splitTextToSize(block.rawText, availWidth - 28);
          ensureSpace(lines.length * 14 + 12);
          doc.setDrawColor(148, 163, 184);
          doc.setLineWidth(1.2);
          doc.line(leftX + 8, y - 8, leftX + 8, y + lines.length * 14 - 4);
          doc.text(lines, leftX + 20, y);
          y += lines.length * 14 + 10;
          break;
        }

        case 'list': {
          doc.setFont(fontFamily, 'normal');
          doc.setFontSize(isSansCompact ? 9.5 : 11);
          doc.setTextColor(30, 41, 59);
          for (let idx = 0; idx < block.items.length; idx++) {
            const prefix = block.ordered ? `${idx + 1}.` : '\u2022';
            const lines = doc.splitTextToSize(block.items[idx].rawText, availWidth - 22);
            ensureSpace(lines.length * 14 + 6);
            doc.text(prefix, leftX + 6, y);
            doc.text(lines, leftX + 22, y);
            y += lines.length * 14 + 4;
          }
          y += 6;
          break;
        }

        case 'table': {
          const colCount = Math.max(block.alignments?.length ?? 0, block.headers.length, 1);
          const alignments = block.alignments ?? Array.from({ length: colCount }, () => 'left' as const);
          const isBorderless = Boolean(block.borderless);
          const isBordered = Boolean(block.bordered);
          const fontSize = isSansCompact ? 8.8 : 9.5;
          const baseRowHeight = isBorderless ? 16 : 19;

          const explicitWidthSum = (block.columnWidths ?? []).reduce<number>((sum, w) => sum + (w ?? 0), 0);
          const colWidths =
            block.columnWidths && explicitWidthSum > 0
              ? Array.from({ length: colCount }, (_, idx) => {
                  const pct = block.columnWidths?.[idx] ?? 100 / colCount;
                  return availWidth * (pct / Math.max(explicitWidthSum, 100));
                })
              : !isBorderless && colCount === 4 && alignments[3] === 'right'
              ? [availWidth * 0.16, availWidth * 0.5, availWidth * 0.19, availWidth * 0.15]
              : Array.from({ length: colCount }, () => availWidth / colCount);

          const colOffsets: number[] = [];
          let accX = leftX;
          for (let c = 0; c < colCount; c++) {
            colOffsets.push(accX);
            accX += colWidths[c];
          }

          const tableStartY = y - 12;

          const drawTableRow = (
            cells: {
              segments: typeof block.headers[number];
              colSpan?: number;
              align?: 'left' | 'center' | 'right';
              topRule?: boolean;
            }[],
            opts: { shaded?: boolean; topBorder?: boolean; bottomBorder?: boolean; isHeader?: boolean }
          ) => {
            doc.setFontSize(fontSize);
            let maxLines = 1;
            const prepared = cells.map((cell, idx) => {
              const span = Math.max(1, cell.colSpan ?? 1);
              let spanW = 0;
              for (let s = 0; s < span && idx + s < colCount; s++) {
                spanW += colWidths[idx + s];
              }
              const plain = segmentsToPlainText(cell.segments);
              const wrapped = plain ? doc.splitTextToSize(plain, Math.max(24, spanW - 8)) : [];
              if (wrapped.length > maxLines) maxLines = wrapped.length;
              return { cell, span, spanW, wrapped };
            });

            const rowHeight = Math.max(baseRowHeight, maxLines * (fontSize + 3) + 6);
            ensureSpace(rowHeight + 4);
            if (opts.shaded) {
              doc.setFillColor(240, 253, 249);
              doc.rect(leftX, y - 12, availWidth, rowHeight, 'F');
            }
            if (opts.topBorder) {
              doc.setDrawColor(51, 65, 85);
              doc.setLineWidth(0.75);
              doc.line(leftX, y - 12, leftX + availWidth, y - 12);
            }

            let colCursor = 0;
            for (const { cell, span, spanW, wrapped } of prepared) {
              const cellLeft = colOffsets[colCursor] ?? leftX;
              if (cell.topRule && !opts.topBorder) {
                doc.setDrawColor(51, 65, 85);
                doc.setLineWidth(0.6);
                doc.line(cellLeft, y - 12, cellLeft + spanW, y - 12);
              }
              const align = cell.align ?? alignments[colCursor] ?? 'left';
              const isBold =
                opts.isHeader ||
                (cell.segments.length > 0 && cell.segments.every((seg) => seg.type === 'bold'));

              doc.setFont(fontFamily, isBold ? 'bold' : 'normal');
              doc.setFontSize(fontSize);
              doc.setTextColor(isBold ? 15 : 30, isBold ? 23 : 41, isBold ? 42 : 59);

              const drawX =
                align === 'right'
                  ? cellLeft + spanW - 4
                  : align === 'center'
                  ? cellLeft + spanW / 2
                  : cellLeft + 4;

              if (wrapped.length > 0) {
                doc.text(wrapped, drawX, y + 1, {
                  align: align === 'right' ? 'right' : align === 'center' ? 'center' : 'left',
                });
              }
              colCursor += span;
            }

            if (opts.bottomBorder) {
              doc.setDrawColor(isBordered ? 51 : 203, isBordered ? 65 : 213, isBordered ? 85 : 225);
              doc.setLineWidth(isBordered ? 0.75 : 0.5);
              doc.line(leftX, y + rowHeight - 12, leftX + availWidth, y + rowHeight - 12);
            }
            y += rowHeight;
          };

          const headerCells = block.headerCells ?? block.headers.map((h) => ({ segments: h }));
          drawTableRow(headerCells, {
            shaded: !isBorderless && !isBordered && (block.headerMeta?.shaded ?? true),
            topBorder: !isBorderless,
            bottomBorder: !isBorderless && !isBordered,
            isHeader: !isBorderless && !isBordered,
          });

          const bodyRows = block.bodyCells ?? block.rows.map((r) => r.map((c) => ({ segments: c })));

          bodyRows.forEach((rowCells, rIdx) => {
            const meta = block.rowMeta?.[rIdx];
            drawTableRow(rowCells, {
              shaded: !isBorderless && Boolean(meta?.shaded),
              topBorder: !isBorderless && Boolean(meta?.topRule),
              bottomBorder: !isBorderless && rIdx === bodyRows.length - 1,
              isHeader: false,
            });
          });

          if (isBordered) {
            const tableEndY = y - 12;
            doc.setDrawColor(51, 65, 85);
            doc.setLineWidth(0.75);
            doc.rect(leftX, tableStartY, availWidth, Math.max(16, tableEndY - tableStartY), 'S');
            for (let c = 1; c < colCount; c++) {
              doc.line(colOffsets[c], tableStartY, colOffsets[c], tableEndY);
            }
          }

          y += isBorderless ? 6 : 10;
          break;
        }

        case 'math-block': {
          ensureSpace(34);
          doc.setFillColor(248, 250, 252);
          doc.rect(leftX, y - 10, availWidth, 28, 'F');
          doc.setFont('courier', 'normal');
          doc.setFontSize(10);
          doc.setTextColor(15, 23, 42);
          doc.text(block.tex.slice(0, 88), leftX + availWidth / 2, y + 7, { align: 'center' });
          y += 32;
          break;
        }

        case 'figure': {
          const asset = assetMap.get(block.assetId) || assetMap.get(block.assetId.replace(/\.[^.]+$/, ''));
          if (asset) {
            const loaded = await loadImageAsDataUrl(asset.dataUrl);
            if (loaded) {
              const ratio = loaded.height / Math.max(loaded.width, 1);
              if (block.placement === 'top-right-corner') {
                const drawW = pageWidth * ((block.widthPercent ?? 28) / 100);
                const drawH = drawW * ratio;
                doc.addImage(loaded.dataUrl, loaded.format, pageWidth - drawW, 0, drawW, drawH);
                break;
              }
              if (block.placement === 'bottom-banner') {
                const drawW = pageWidth;
                const drawH = drawW * ratio;
                doc.addImage(loaded.dataUrl, loaded.format, 0, pageHeight - drawH, drawW, drawH);
                break;
              }
              const maxW = availWidth * ((block.widthPercent ?? 82) / 100);
              const drawW = Math.min(maxW, availWidth);
              const drawH = Math.min(260, drawW * ratio);
              ensureSpace(drawH + 14);
              const xOffset =
                block.align === 'left'
                  ? leftX
                  : block.align === 'right'
                  ? leftX + availWidth - drawW
                  : leftX + (availWidth - drawW) / 2;
              doc.addImage(loaded.dataUrl, loaded.format, xOffset, y, drawW, drawH);
              y += drawH + 8;
            }
          }
          if (block.caption) {
            doc.setFont(fontFamily, 'italic');
            doc.setFontSize(9);
            doc.setTextColor(100, 116, 139);
            doc.text(block.caption, leftX + availWidth / 2, y, { align: 'center' });
            y += 16;
          }
          break;
        }
      }
    }
  };

  await renderBlocksInBounds(blocks, marginX, contentWidth);

  // Add subtle page numbers in footer only on multi-page exports
  const totalPages = doc.getNumberOfPages();
  if (totalPages > 1) {
    for (let p = 1; p <= totalPages; p++) {
      doc.setPage(p);
      doc.setFont(fontFamily, 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(148, 163, 184);
      doc.text(`${p} / ${totalPages}`, pageWidth / 2, pageHeight - 22, { align: 'center' });
    }
  }

  const safeSlug = project.metadata.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'document';
  doc.save(`${safeSlug}.pdf`);
}

export function downloadTextFile(filename: string, content: string, mimeType = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

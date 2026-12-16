import { escapeLatexText } from './documentEngine';

export interface SpatialTextItem {
  str: string;
  x: number;
  y: number;
  width: number;
  fontSize: number;
  isBold: boolean;
  isItalic: boolean;
  color?: string;
  fontFamily?: 'sans' | 'serif' | 'mono';
}

export interface SpatialImageItem {
  assetId: string;
  x: number;
  yTop: number;
  yBottom: number;
  width: number;
  height: number;
  caption?: string;
}

export interface SpatialRuleItem {
  x: number;
  y: number;
  width: number;
  height: number;
  kind: 'rule' | 'shade';
}

export interface SpatialBoxItem {
  x: number;
  yBottom: number;
  yTop: number;
  width: number;
  height: number;
  style: 'dashed' | 'solid';
  borderColor: string;
}

export interface SpatialVerticalRule {
  x: number;
  yBottom: number;
  yTop: number;
  color: string;
}

export interface SpatialPageData {
  pageNumber: number;
  width: number;
  height: number;
  items: SpatialTextItem[];
  images: SpatialImageItem[];
  rules: SpatialRuleItem[];
  boxes?: SpatialBoxItem[];
  verticalRules?: SpatialVerticalRule[];
  preferSansSerif: boolean;
}

interface StyledRun {
  text: string;
  isBold: boolean;
  isItalic: boolean;
  color?: string;
  fontSize: number;
}

interface RowCell {
  x: number;
  rightX: number;
  text: string;
  fontSize: number;
  isBold: boolean;
  isItalic: boolean;
  runs: StyledRun[];
}

interface VisualRow {
  y: number;
  minX: number;
  maxRightX: number;
  maxFontSize: number;
  allBold: boolean;
  cells: RowCell[];
  hasShading: boolean;
  hasTopRule: boolean;
  hasBottomRule: boolean;
}

const NUMERIC_VALUE_REGEX = /^[-+$€£¥]?\s*\d{1,3}(?:,\d{3})*(?:\.\d+)?%?$/;

function formatStyledRunLatex(run: StyledRun): string {
  const raw = run.text;
  if (!raw) return '';
  const leadSpace = raw.match(/^\s+/)?.[0] ?? '';
  const trailSpace = raw.match(/\s+$/)?.[0] ?? '';
  const core = raw.trim();
  if (!core) return ' ';

  // Standalone bullet separator (common in resume contact headers)
  if (/^[•▪◦●]$/.test(core)) {
    return ' \\textbullet\\ ';
  }

  // Detect standalone or embedded URLs/emails (even when tightly adjacent to • in PDF text extraction)
  const linkTokenRegex = /(https?:\/\/[^\s•]+|[^\s@•]+@[^\s@•]+\.[^\s@•]{2,}|[•▪◦●])/gi;
  if (/(https?:\/\/[^\s•]+|[^\s@•]+@[^\s@•]+\.[^\s@•]{2,})/i.test(core)) {
    const pieces: string[] = [];
    let lastIdx = 0;
    let m: RegExpExecArray | null;
    while ((m = linkTokenRegex.exec(core)) !== null) {
      if (m.index > lastIdx) {
        const plain = core.slice(lastIdx, m.index).trim();
        if (plain) pieces.push(escapeLatexText(plain));
      }
      const tok = m[0];
      if (/^[•▪◦●]$/.test(tok)) {
        pieces.push('\\textbullet\\ ');
      } else if (/^https?:\/\//i.test(tok)) {
        pieces.push(`\\href{${tok}}{${escapeLatexText(tok)}}`);
      } else {
        pieces.push(`\\href{mailto:${tok}}{${escapeLatexText(tok)}}`);
      }
      lastIdx = m.index + tok.length;
    }
    if (lastIdx < core.length) {
      const tail = core.slice(lastIdx).trim();
      if (tail) pieces.push(escapeLatexText(tail));
    }
    const joined = pieces.join(' ').replace(/\s+/g, ' ').trim();
    return `${leadSpace ? ' ' : ''}${joined}${trailSpace ? ' ' : ''}`;
  }

  let out = escapeLatexText(core);
  if (run.isBold && run.isItalic) {
    out = `\\textbf{\\textit{${out}}}`;
  } else if (run.isBold) {
    out = `\\textbf{${out}}`;
  } else if (run.isItalic) {
    out = `\\textit{${out}}`;
  }

  if (run.color) {
    const hex = run.color.replace(/^#/, '').toUpperCase();
    if (/^[0-9A-F]{6}$/.test(hex) && hex !== '000000') {
      out = `\\textcolor[HTML]{${hex}}{${out}}`;
    }
  }

  return `${leadSpace ? ' ' : ''}${out}${trailSpace ? ' ' : ''}`;
}

function formatCellLatex(cell: {
  text: string;
  isBold: boolean;
  isItalic: boolean;
  runs?: StyledRun[];
}): string {
  if (cell.runs && cell.runs.length > 0) {
    const rendered = cell.runs.map(formatStyledRunLatex).join('');
    return rendered.trim();
  }
  const escaped = escapeLatexText(cell.text.trim());
  if (!escaped) return '';
  if (cell.isBold && cell.isItalic) return `\\textbf{\\textit{${escaped}}}`;
  if (cell.isBold) return `\\textbf{${escaped}}`;
  if (cell.isItalic) return `\\textit{${escaped}}`;
  return escaped;
}

function stripLeadingListPrefixFromRuns(runs: StyledRun[], pattern: RegExp): StyledRun[] {
  const copy = runs.map((r) => ({ ...r }));
  let remaining = copy.map((r) => r.text).join('');
  const m = remaining.match(pattern);
  if (!m) return copy;
  let toDrop = m[0].length;
  const out: StyledRun[] = [];
  for (const r of copy) {
    if (toDrop <= 0) {
      out.push(r);
    } else if (r.text.length <= toDrop) {
      toDrop -= r.text.length;
    } else {
      out.push({ ...r, text: r.text.slice(toDrop) });
      toDrop = 0;
    }
  }
  return out;
}

/**
 * Groups raw PDF text items into Y-rows sorted left-to-right, merging adjacent fragments
 * into the same RowCell (with styled runs) when their horizontal gap is normal word spacing.
 */
function buildVisualRows(
  items: SpatialTextItem[],
  rules: SpatialRuleItem[],
  pageWidth: number
): VisualRow[] {
  const sorted = [...items]
    .filter((i) => i.str.trim().length > 0)
    .sort((a, b) => b.y - a.y || a.x - b.x);

  const rawRows: { y: number; fontSize: number; items: SpatialTextItem[] }[] = [];

  for (const item of sorted) {
    const isTinySuperscript = item.str.trim() === '*' && item.fontSize <= 9;
    const tol = isTinySuperscript ? 5.2 : Math.max(3.2, item.fontSize * 0.45);
    const match = rawRows.find((r) => Math.abs(r.y - item.y) <= tol);
    if (match) {
      match.items.push(item);
      match.fontSize = Math.max(match.fontSize, item.fontSize);
    } else {
      rawRows.push({ y: item.y, fontSize: item.fontSize, items: [item] });
    }
  }

  rawRows.sort((a, b) => b.y - a.y);

  const rows: VisualRow[] = [];

  for (const rr of rawRows) {
    rr.items.sort((a, b) => a.x - b.x);
    const cells: RowCell[] = [];

    for (const item of rr.items) {
      const trimmedStr = item.str.trim();
      const itemRight = item.x + Math.max(item.width, trimmedStr.length * item.fontSize * 0.45);
      const prev = cells[cells.length - 1];
      const gap = prev ? item.x - prev.rightX : Infinity;
      const refFs = prev ? Math.max(prev.fontSize, item.fontSize) : item.fontSize;
      const maxWordGap = Math.max(5.2, refFs * 0.58);

      // Do not merge a standalone numbered list marker ("1.") into the item body if gap > 4.5pt;
      // the ordered-list extractor handles both split and merged markers cleanly.
      const prevIsNumberMarker = Boolean(prev && /^\d+\.$/.test(prev.text));
      const canMerge = prev && gap <= maxWordGap && !(prevIsNumberMarker && gap > 4.5);

      if (canMerge) {
        const startsWithPunct = /^[:.,;!?)\]]/.test(trimmedStr);
        const prevIsSuperscript = prev.text === '*';
        const needsSpace =
          !prevIsSuperscript &&
          !startsWithPunct &&
          (gap > Math.min(prev.fontSize, item.fontSize) * 0.13 ||
            (prev.text.endsWith(':') && gap >= 1.2) ||
            (item.str.startsWith(' ') && !prev.text.endsWith(' ')));
        const joiner = needsSpace ? ' ' : '';

        prev.text = `${prev.text}${joiner}${trimmedStr}`.replace(/\s+/g, ' ').trim();
        prev.rightX = Math.max(prev.rightX, itemRight);
        prev.fontSize = Math.max(prev.fontSize, item.fontSize);
        prev.isBold = prev.isBold && item.isBold;
        prev.isItalic = prev.isItalic && item.isItalic;

        const lastRun = prev.runs[prev.runs.length - 1];
        if (
          lastRun &&
          lastRun.isBold === item.isBold &&
          lastRun.isItalic === item.isItalic &&
          lastRun.color === item.color
        ) {
          lastRun.text = `${lastRun.text}${joiner}${trimmedStr}`;
          lastRun.fontSize = Math.max(lastRun.fontSize, item.fontSize);
        } else {
          if (joiner && lastRun && !lastRun.text.endsWith(' ')) {
            // Put separator space outside bold/color wrappers cleanly
            prev.runs.push({
              text: ' ',
              isBold: false,
              isItalic: false,
              fontSize: item.fontSize,
            });
          }
          prev.runs.push({
            text: trimmedStr,
            isBold: item.isBold,
            isItalic: item.isItalic,
            color: item.color,
            fontSize: item.fontSize,
          });
        }
      } else {
        cells.push({
          x: item.x,
          rightX: itemRight,
          text: trimmedStr,
          fontSize: item.fontSize,
          isBold: item.isBold,
          isItalic: item.isItalic,
          runs: [
            {
              text: trimmedStr,
              isBold: item.isBold,
              isItalic: item.isItalic,
              color: item.color,
              fontSize: item.fontSize,
            },
          ],
        });
      }
    }

    const rowTop = rr.y + rr.fontSize;
    const rowBottom = rr.y - 3;

    const hasShading = rules.some(
      (r) =>
        r.kind === 'shade' &&
        r.width >= pageWidth * 0.35 &&
        r.y <= rowTop + 3 &&
        r.y + r.height >= rowBottom - 3
    );

    const hasTopRule = rules.some(
      (r) =>
        r.kind === 'rule' &&
        r.width >= pageWidth * 0.3 &&
        r.y >= rr.y + rr.fontSize * 0.6 &&
        r.y <= rr.y + rr.fontSize * 1.9
    );

    const hasBottomRule = rules.some(
      (r) =>
        r.kind === 'rule' &&
        r.width >= pageWidth * 0.3 &&
        r.y <= rr.y &&
        r.y >= rr.y - Math.max(9, rr.fontSize * 1.1)
    );

    rows.push({
      y: rr.y,
      minX: Math.min(...cells.map((c) => c.x)),
      maxRightX: Math.max(...cells.map((c) => c.rightX)),
      maxFontSize: rr.fontSize,
      allBold: cells.every((c) => c.isBold),
      cells,
      hasShading,
      hasTopRule,
      hasBottomRule,
    });
  }

  return rows;
}

interface ColumnSlot {
  left: number;
  right: number;
  center: number;
  align: 'l' | 'c' | 'r';
}

function inferColumnSlots(rows: VisualRow[], pageWidth: number): ColumnSlot[] {
  const anchorRow =
    rows.find((r) => r.allBold && r.cells.length >= 3) ??
    rows.reduce((best, r) => (r.cells.length > best.cells.length ? r : best), rows[0]);

  if (!anchorRow || anchorRow.cells.length < 2) return [];

  const anchors: { xValues: number[]; rightValues: number[]; texts: string[] }[] = anchorRow.cells.map(
    (c) => ({
      xValues: [c.x],
      rightValues: [c.rightX],
      texts: [c.text],
    })
  );

  for (const row of rows) {
    if (row === anchorRow) continue;
    if (row.cells.length === 1 && row.cells[0].x < pageWidth * 0.2) continue;

    for (const cell of row.cells) {
      let bestCol = 0;
      let bestDist = Infinity;
      const cellIsNumeric = NUMERIC_VALUE_REGEX.test(cell.text);

      for (let c = 0; c < anchors.length; c++) {
        const avgLeft = anchors[c].xValues.reduce((s, v) => s + v, 0) / anchors[c].xValues.length;
        const avgRight = anchors[c].rightValues.reduce((s, v) => s + v, 0) / anchors[c].rightValues.length;
        const dist = cellIsNumeric
          ? Math.min(Math.abs(cell.rightX - avgRight), Math.abs(cell.x - avgLeft))
          : Math.abs(cell.x - avgLeft);

        if (dist < bestDist) {
          bestDist = dist;
          bestCol = c;
        }
      }

      if (bestDist < pageWidth * 0.14) {
        anchors[bestCol].xValues.push(cell.x);
        anchors[bestCol].rightValues.push(cell.rightX);
        anchors[bestCol].texts.push(cell.text);
      }
    }
  }

  return anchors.map((a, idx) => {
    const left = Math.min(...a.xValues);
    const right = Math.max(...a.rightValues);
    const numericCount = a.texts.filter((t) => NUMERIC_VALUE_REGEX.test(t)).length;
    const isLastCol = idx === anchors.length - 1;
    const rightSpread = Math.max(...a.rightValues) - Math.min(...a.rightValues);
    const leftSpread = Math.max(...a.xValues) - Math.min(...a.xValues);

    let align: 'l' | 'c' | 'r' = 'l';
    if (numericCount >= Math.max(1, Math.floor((a.texts.length - 1) * 0.6))) {
      align = 'r';
    } else if (isLastCol && a.rightValues.length >= 2 && rightSpread <= 8 && leftSpread > rightSpread + 6) {
      align = 'r';
    }

    return { left, right, center: (left + right) / 2, align };
  });
}

function mapRowToColumns(
  row: VisualRow,
  slots: ColumnSlot[],
  pageWidth: number,
  ruled: boolean
): {
  isFullWidthSubheader: boolean;
  cells: { text: string; isBold: boolean; isItalic: boolean; runs?: StyledRun[] }[];
} {
  if (
    ruled &&
    row.cells.length === 1 &&
    row.cells[0].x < Math.min(pageWidth * 0.18, slots[0].left + 20) &&
    (row.cells[0].isBold || row.maxFontSize <= 9)
  ) {
    return {
      isFullWidthSubheader: true,
      cells: [{ text: row.cells[0].text, isBold: true, isItalic: row.cells[0].isItalic }],
    };
  }

  const out: { text: string; isBold: boolean; isItalic: boolean; runs: StyledRun[] }[] = slots.map(() => ({
    text: '',
    isBold: false,
    isItalic: false,
    runs: [],
  }));

  for (const cell of row.cells) {
    let bestCol = 0;
    let bestScore = Infinity;
    const isNumeric = NUMERIC_VALUE_REGEX.test(cell.text);

    for (let c = 0; c < slots.length; c++) {
      const slot = slots[c];
      const nextSlot = slots[c + 1];
      const leftDist = Math.abs(cell.x - slot.left);
      const rightDist = Math.abs(cell.rightX - slot.right);

      const strictlyInsideCorridor =
        cell.x >= slot.left - 8 && (!nextSlot || cell.rightX <= nextSlot.left - 8);

      let score: number;
      if (isNumeric && slot.align === 'r' && rightDist <= 24) {
        score = rightDist * 0.4;
      } else if (strictlyInsideCorridor && slot.align !== 'r') {
        score = Math.min(leftDist * 0.45, 18 + leftDist * 0.12);
      } else {
        score = Math.min(leftDist, rightDist);
      }

      if (score < bestScore) {
        bestScore = score;
        bestCol = c;
      }
    }

    const existing = out[bestCol];
    if (existing.text) {
      existing.text = `${existing.text} ${cell.text}`.replace(/\s+/g, ' ').trim();
      existing.isBold = existing.isBold && cell.isBold;
      existing.runs.push(
        { text: ' ', isBold: false, isItalic: false, fontSize: cell.fontSize },
        ...cell.runs
      );
    } else {
      existing.text = cell.text;
      existing.isBold = cell.isBold;
      existing.isItalic = cell.isItalic;
      existing.runs = [...cell.runs];
    }
  }

  return { isFullWidthSubheader: false, cells: out };
}

function isFinancialOrDataTableHeader(row: VisualRow): boolean {
  if (row.cells.length < 3) return false;
  const keywordMatchers: [string, RegExp][] = [
    ['date', /\bdate\b/i],
    ['description', /\b(description|details?|particulars?|item|service|deliverable)\b/i],
    ['voucher', /\b(voucher|ref(?:erence)?|code|sku|invoice|id)\b/i],
    ['amount', /\b(amount|total|price|cost|fee|rate|balance|charge|payment|credit|debit|subtotal)\b/i],
    ['qty', /\b(qty|quantity|units?|hours?|count)\b/i],
    ['phase', /\b(phase|stage|milestone|metric|parameter|value)\b/i],
  ];
  const matchedFamilies = new Set<string>();
  for (const cell of row.cells) {
    for (const [family, regex] of keywordMatchers) {
      if (regex.test(cell.text)) {
        matchedFamilies.add(family);
      }
    }
  }
  if (matchedFamilies.size >= 2) return true;
  return (row.allBold || row.hasShading || row.hasTopRule) && matchedFamilies.size >= 1 && row.cells.length >= 3;
}

function emitLatexTable(
  rows: VisualRow[],
  pageWidth: number,
  options: { ruled: boolean }
): string {
  const slots = inferColumnSlots(rows, pageWidth);
  if (slots.length < 2) {
    return rows
      .map((r) => r.cells.map((c) => formatCellLatex(c)).join(' \\quad '))
      .join('\n\n');
  }

  const colSpec = slots.map((s) => s.align).join(' ');
  const lines: string[] = [`\\begin{tabular}{${colSpec}}`];

  const pushMidrule = () => {
    const last = lines[lines.length - 1]?.trim();
    if (last !== '\\midrule' && last !== '\\toprule') {
      lines.push('  \\midrule');
    }
  };

  if (options.ruled) {
    lines.push('  \\toprule');
  }

  rows.forEach((row, rIdx) => {
    const mapped = mapRowToColumns(row, slots, pageWidth, options.ruled);

    if (options.ruled && rIdx > 0 && row.hasTopRule) {
      pushMidrule();
    }

    const rowColorPrefix = options.ruled && (row.hasShading || rIdx === 0) ? '\\rowcolor{tableband} ' : '';

    if (mapped.isFullWidthSubheader && options.ruled) {
      lines.push(`  \\multicolumn{${slots.length}}{l}{${formatCellLatex(mapped.cells[0])}} \\\\`);
    } else {
      const cellsLatex = mapped.cells.map((c) => formatCellLatex(c)).join(' & ');
      lines.push(`  ${rowColorPrefix}${cellsLatex} \\\\`);
    }

    if (options.ruled && rIdx === 0) {
      pushMidrule();
    } else if (options.ruled && row.hasBottomRule && rIdx < rows.length - 1) {
      pushMidrule();
    }
  });

  if (options.ruled) {
    lines.push('  \\bottomrule');
  }
  lines.push('\\end{tabular}');

  return lines.join('\n');
}

function extractOrderedListItemLatex(row: VisualRow): string | null {
  if (row.cells.length >= 2 && /^\d+\.$/.test(row.cells[0].text.trim())) {
    return row.cells
      .slice(1)
      .map((c) => formatCellLatex(c))
      .join(' ')
      .trim();
  }
  if (row.cells.length === 1 && /^\d+\.\s+/.test(row.cells[0].text.trim())) {
    const strippedRuns = stripLeadingListPrefixFromRuns(row.cells[0].runs, /^\d+\.\s+/);
    return strippedRuns.map(formatStyledRunLatex).join('').trim();
  }
  return null;
}

function extractBulletListItemLatex(row: VisualRow): string | null {
  if (row.cells.length >= 2 && /^[•▪◦●\-*]$/.test(row.cells[0].text.trim())) {
    return row.cells
      .slice(1)
      .map((c) => formatCellLatex(c))
      .join(' ')
      .trim();
  }
  if (row.cells.length === 1 && /^[•▪◦●\-*]\s+/.test(row.cells[0].text.trim())) {
    const strippedRuns = stripLeadingListPrefixFromRuns(row.cells[0].runs, /^[•▪◦●\-*]\s+/);
    return strippedRuns.map(formatStyledRunLatex).join('').trim();
  }
  return null;
}

function formatStackedOrFlowingParagraph(
  paraRows: VisualRow[],
  pageWidth: number,
  bodyFontSize: number
): string {
  const parts: string[] = [];
  for (let k = 0; k < paraRows.length; k++) {
    const r = paraRows[k];
    const lineLatex = formatCellLatex(r.cells[0]);
    if (k === 0) {
      parts.push(lineLatex);
      continue;
    }
    const prev = paraRows[k - 1];
    const prevWidth = prev.maxRightX - prev.minX;
    const curWidth = r.maxRightX - r.minX;
    const prevIsShort = prevWidth < pageWidth * 0.45;
    const curIsShort = curWidth < pageWidth * 0.45;
    const styleChanged = prev.allBold !== r.allBold;
    if (prevIsShort && (curIsShort || styleChanged)) {
      parts.push(` \\\\\n${lineLatex}`);
    } else {
      parts.push(` ${lineLatex}`);
    }
  }

  const joined = parts.join('');
  const maxFs = Math.max(...paraRows.map((r) => r.maxFontSize));
  if (maxFs <= bodyFontSize * 0.84) {
    return `{\\footnotesize ${joined}}`;
  }
  return joined;
}

function isVisuallyCenteredRow(row: VisualRow, pageWidth: number): boolean {
  if (row.cells.length !== 1) return false;
  const leftMargin = row.minX;
  const rightMargin = pageWidth - row.maxRightX;
  if (leftMargin < 68 || rightMargin < 68) return false;
  return Math.abs(leftMargin - rightMargin) <= 22;
}

interface SideCardBand {
  box: SpatialBoxItem;
  rightItems: SpatialTextItem[];
  rightImages: SpatialImageItem[];
  emitted: boolean;
}

interface ImageColumnBand {
  img: SpatialImageItem;
  side: 'left-image' | 'right-image';
  textItems: SpatialTextItem[];
  yTop: number;
  yBottom: number;
  emitted: boolean;
}

function emitRegionLatex(options: {
  items: SpatialTextItem[];
  images: SpatialImageItem[];
  rules: SpatialRuleItem[];
  insetBoxes: SpatialBoxItem[];
  pageWidth: number;
  pageHeight: number;
  pageNumber: number;
  bodyFontSize: number;
  fallbackTitle: string;
  detectedTitleRef: { value: string };
  summaryLines: string[];
  allowEdgeDecorations?: boolean;
}): string[] {
  const {
    pageWidth,
    pageHeight,
    pageNumber,
    bodyFontSize,
    fallbackTitle,
    detectedTitleRef,
    summaryLines,
    allowEdgeDecorations = true,
  } = options;

  // Partition items & images belonging to right-side inset card boxes (e.g. dealer logo card)
  const sideBands: SideCardBand[] = [];
  const consumedItems = new Set<SpatialTextItem>();
  const consumedImages = new Set<SpatialImageItem>();

  // 1. Extract page-edge decorative graphics (top-right corner mosaic & full-bleed bottom footer banners)
  const topRightCornerImages: SpatialImageItem[] = [];
  const bottomBannerImages: SpatialImageItem[] = [];

  if (allowEdgeDecorations) {
    for (const img of options.images) {
      const isTopRightCorner =
        img.x + img.width >= pageWidth - 12 &&
        img.yTop >= pageHeight - 12 &&
        img.width <= pageWidth * 0.45 &&
        img.height <= pageHeight * 0.35;
      const isBottomBanner =
        img.width >= pageWidth * 0.9 &&
        img.yBottom <= 14 &&
        img.height <= pageHeight * 0.25;

      if (isTopRightCorner) {
        consumedImages.add(img);
        topRightCornerImages.push(img);
      } else if (isBottomBanner) {
        consumedImages.add(img);
        bottomBannerImages.push(img);
      }
    }
  }

  // 2. Partition inset right-side card boxes (e.g. dealer logo card inside coupon)
  for (const box of options.insetBoxes) {
    const rightItems = options.items.filter((it) => {
      const cx = it.x + it.width / 2;
      const cy = it.y + it.fontSize * 0.3;
      return (
        cx >= box.x - 4 &&
        cx <= box.x + box.width + 4 &&
        cy >= box.yBottom - 6 &&
        cy <= box.yTop + 6
      );
    });
    const rightImages = options.images.filter((img) => {
      if (consumedImages.has(img)) return false;
      const cx = img.x + img.width / 2;
      const cy = (img.yTop + img.yBottom) / 2;
      return (
        cx >= box.x - 6 &&
        cx <= box.x + box.width + 6 &&
        cy >= box.yBottom - 6 &&
        cy <= box.yTop + 6
      );
    });

    if (rightItems.length > 0 || rightImages.length > 0) {
      rightItems.forEach((it) => consumedItems.add(it));
      rightImages.forEach((img) => consumedImages.add(img));
      sideBands.push({ box, rightItems, rightImages, emitted: false });
    }
  }

  // 3. Detect side-by-side Image + Text 2-column bands (e.g. brochure product illustration beside text)
  const imageColumnBands: ImageColumnBand[] = [];
  for (const img of options.images) {
    if (consumedImages.has(img)) continue;
    if (img.width >= pageWidth * 0.58 || img.height < 60) continue;

    const overlapping = options.items.filter(
      (it) =>
        !consumedItems.has(it) &&
        it.y >= img.yBottom - 10 &&
        it.y <= img.yTop + 10
    );
    if (overlapping.length < 2) continue;

    const rightItems = overlapping.filter((it) => it.x >= img.x + img.width + 4);
    const leftItems = overlapping.filter((it) => it.x + it.width <= img.x - 4);
    const hasOverlapConflict = overlapping.some(
      (it) => it.x < img.x + img.width + 4 && it.x + it.width > img.x - 4
    );

    if (!hasOverlapConflict && rightItems.length >= 2 && leftItems.length === 0) {
      consumedImages.add(img);
      rightItems.forEach((it) => consumedItems.add(it));
      imageColumnBands.push({
        img,
        side: 'left-image',
        textItems: rightItems,
        yTop: Math.max(img.yTop, ...rightItems.map((it) => it.y + it.fontSize)),
        yBottom: Math.min(img.yBottom, ...rightItems.map((it) => it.y)),
        emitted: false,
      });
    } else if (!hasOverlapConflict && leftItems.length >= 2 && rightItems.length === 0) {
      consumedImages.add(img);
      leftItems.forEach((it) => consumedItems.add(it));
      imageColumnBands.push({
        img,
        side: 'right-image',
        textItems: leftItems,
        yTop: Math.max(img.yTop, ...leftItems.map((it) => it.y + it.fontSize)),
        yBottom: Math.min(img.yBottom, ...leftItems.map((it) => it.y)),
        emitted: false,
      });
    }
  }
  imageColumnBands.sort((a, b) => b.yTop - a.yTop);

  const mainItems = options.items.filter((it) => !consumedItems.has(it));
  const remainingImages = options.images
    .filter((img) => !consumedImages.has(img))
    .sort((a, b) => b.yTop - a.yTop);

  const rows = buildVisualRows(mainItems, options.rules, pageWidth);
  const dividerRules = options.rules
    .filter((r) => r.kind === 'rule' && r.width >= pageWidth * 0.55)
    .sort((a, b) => b.y - a.y);

  const chunks: string[] = [];

  for (const cornerImg of topRightCornerImages) {
    const ratio = Math.max(0.12, Math.min(0.45, cornerImg.width / pageWidth));
    chunks.push(
      [
        '\\begin{figure}[tr]',
        '  \\raggedleft',
        `  \\includegraphics[width=${ratio.toFixed(2)}\\textwidth]{${cornerImg.assetId}}`,
        '\\end{figure}',
      ].join('\n')
    );
    summaryLines.push(
      `[TOP-RIGHT CORNER IMAGE ${cornerImg.assetId}, width=${Math.round(ratio * 100)}%]`
    );
  }

  const flushImageBandsAbove = (targetY: number) => {
    for (const band of imageColumnBands) {
      if (band.emitted) continue;
      if (band.yBottom >= targetY - 12 || targetY < -1000) {
        band.emitted = true;
        const printableWidth = Math.max(240, pageWidth - 130);
        const rawImgShare = band.img.width / printableWidth;
        const imgShare = Math.max(0.32, Math.min(0.52, Math.round(rawImgShare * 100) / 100));
        const textShare = Math.round((0.96 - imgShare) * 100) / 100;

        const textMinX = Math.min(...band.textItems.map((it) => it.x));
        const textMaxX = Math.max(...band.textItems.map((it) => it.x + it.width));
        const textColWidth = Math.max(180, textMaxX - textMinX + 12);

        const textChunks = emitRegionLatex({
          items: band.textItems,
          images: [],
          rules: [],
          insetBoxes: [],
          pageWidth: textColWidth,
          pageHeight,
          pageNumber,
          bodyFontSize,
          fallbackTitle,
          detectedTitleRef,
          summaryLines,
          allowEdgeDecorations: false,
        });

        const imgBlock = `\\includegraphics[width=1.00\\textwidth]{${band.img.assetId}}`;
        const textBlock = textChunks.join('\n\n');

        if (band.side === 'left-image') {
          chunks.push(
            [
              `\\begin{minipage}[t]{${imgShare.toFixed(2)}\\textwidth}`,
              imgBlock,
              '\\end{minipage}\\hfill',
              `\\begin{minipage}[t]{${textShare.toFixed(2)}\\textwidth}`,
              textBlock,
              '\\end{minipage}',
            ].join('\n')
          );
        } else {
          chunks.push(
            [
              `\\begin{minipage}[t]{${textShare.toFixed(2)}\\textwidth}`,
              textBlock,
              '\\end{minipage}\\hfill',
              `\\begin{minipage}[t]{${imgShare.toFixed(2)}\\textwidth}`,
              imgBlock,
              '\\end{minipage}',
            ].join('\n')
          );
        }
        summaryLines.push(
          `[2-COLUMN IMAGE+TEXT BAND y=${Math.round(band.yTop)}..${Math.round(band.yBottom)}] IMAGE=${band.img.assetId} (${band.side}, ${Math.round(imgShare * 100)}%)`
        );
      }
    }
  };

  const flushImagesAbove = (targetY: number) => {
    flushImageBandsAbove(targetY);
    while (remainingImages.length > 0 && remainingImages[0].yBottom >= targetY - 6) {
      const img = remainingImages.shift()!;
      const rawRatio = img.width / pageWidth;
      const widthRatio = rawRatio >= 0.84 ? 1.0 : Math.max(0.14, Math.min(0.95, rawRatio));
      const centerOffset = Math.abs(img.x + img.width / 2 - pageWidth / 2);
      const alignCmd =
        rawRatio >= 0.84 || centerOffset < pageWidth * 0.14 ? '  \\centering' : '  \\raggedright';
      const figLines = [
        '\\begin{figure}[h]',
        alignCmd,
        `  \\includegraphics[width=${widthRatio.toFixed(2)}\\textwidth]{${img.assetId}}`,
      ];
      if (img.caption) {
        figLines.push(`  \\caption{${escapeLatexText(img.caption)}}`);
      }
      figLines.push('\\end{figure}');
      chunks.push(figLines.join('\n'));
      summaryLines.push(
        `[IMAGE ${img.assetId} at y=${Math.round(img.yTop)}..${Math.round(img.yBottom)}, width=${Math.round(widthRatio * 100)}%]`
      );
    }
  };

  const emitDividerIfBetween = (upperY: number, lowerY: number) => {
    const idx = dividerRules.findIndex((r) => r.y < upperY - 2 && r.y > lowerY + 2);
    if (idx !== -1) {
      dividerRules.splice(idx, 1);
      chunks.push('\\hrule');
      summaryLines.push('[HORIZONTAL RULE]');
    }
  };

  const emitSideCardColumns = (leftRows: VisualRow[], band: SideCardBand) => {
    band.emitted = true;
    // Build left column chunks (grouping address lines with \\ and keeping separated rows as paragraphs)
    const leftChunks: string[] = [];
    let li = 0;
    while (li < leftRows.length) {
      const group: VisualRow[] = [leftRows[li]];
      let lj = li + 1;
      while (lj < leftRows.length) {
        const prev = leftRows[lj - 1];
        const next = leftRows[lj];
        const gap = prev.y - next.y;
        const nextHasColonSplit = next.cells[0]?.text.includes(':');
        if (gap > Math.max(15.5, prev.maxFontSize * 1.42) || nextHasColonSplit) {
          break;
        }
        group.push(next);
        lj++;
      }
      leftChunks.push(formatStackedOrFlowingParagraph(group, pageWidth, bodyFontSize));
      li = lj;
    }

    // Build right column chunks (centered images + centered text inside framed card)
    const rightChunks: string[] = [];
    const sortedRightImgs = [...band.rightImages].sort((a, b) => b.yTop - a.yTop);
    for (const img of sortedRightImgs) {
      const relWidth = Math.max(0.18, Math.min(0.85, img.width / Math.max(band.box.width, 80)));
      rightChunks.push(
        `\\begin{center}\n\\includegraphics[width=${relWidth.toFixed(2)}\\textwidth]{${img.assetId}}\n\\end{center}`
      );
    }
    const rightRows = buildVisualRows(band.rightItems, [], band.box.width);
    for (const rr of rightRows) {
      const lineLatex = rr.cells.map((c) => formatCellLatex(c)).join(' ');
      rightChunks.push(`\\begin{center}\n${lineLatex}\n\\end{center}`);
    }

    const leftWidthRatio = Math.max(0.45, Math.min(0.66, (band.box.x - 24) / pageWidth));
    const rightWidthRatio = Math.max(0.26, Math.min(0.42, band.box.width / pageWidth + 0.04));
    const borderHex = band.box.borderColor || '#bcbcbc';

    chunks.push(
      [
        `\\begin{minipage}[t]{${leftWidthRatio.toFixed(2)}\\textwidth}`,
        leftChunks.join('\n\n'),
        '\\end{minipage}\\hfill',
        `\\fcolorbox{${borderHex}}{white}{\\begin{minipage}[t]{${rightWidthRatio.toFixed(2)}\\textwidth}`,
        rightChunks.join('\n'),
        '\\end{minipage}}',
      ].join('\n')
    );

    summaryLines.push(
      `[2-COLUMN CARD y=${Math.round(band.box.yTop)}..${Math.round(band.box.yBottom)}] LEFT: ${leftRows
        .map((r) => r.cells.map((c) => c.text).join(' '))
        .join(' / ')} | RIGHT BOX (${borderHex}): ${sortedRightImgs
        .map((i) => i.assetId)
        .join(', ')} ${rightRows.map((r) => r.cells.map((c) => c.text).join(' ')).join(' ')}`
    );
  };

  let i = 0;
  let prevRowY = pageHeight + 50;

  while (i < rows.length) {
    const row = rows[i];
    flushImagesAbove(row.y);
    if (prevRowY <= pageHeight) {
      emitDividerIfBetween(prevRowY, row.y);
    }

    // Check if this row falls inside an un-emitted side-card band!
    const matchingBand = sideBands.find(
      (b) =>
        !b.emitted &&
        row.y <= b.box.yTop + 12 &&
        row.y >= b.box.yBottom - 6 &&
        row.maxRightX < b.box.x + 12
    );

    if (matchingBand) {
      const leftRows: VisualRow[] = [row];
      let j = i + 1;
      while (j < rows.length) {
        const next = rows[j];
        if (
          next.y >= matchingBand.box.yBottom - 6 &&
          next.y <= matchingBand.box.yTop + 12 &&
          next.maxRightX < matchingBand.box.x + 12
        ) {
          leftRows.push(next);
          j++;
        } else {
          break;
        }
      }
      emitSideCardColumns(leftRows, matchingBand);
      prevRowY = leftRows[leftRows.length - 1].y;
      i = j;
      continue;
    }

    // Check for centered footer at very bottom of page
    const isBottomFooter =
      row.y < pageHeight * 0.12 &&
      row.cells.length === 1 &&
      Math.abs(row.minX + (row.maxRightX - row.minX) / 2 - pageWidth / 2) < pageWidth * 0.15;

    if (isBottomFooter) {
      chunks.push(`\\begin{center}\n\\small ${formatCellLatex(row.cells[0])}\n\\end{center}`);
      summaryLines.push(`[FOOTER y=${Math.round(row.y)}] ${row.cells[0].text}`);
      prevRowY = row.y;
      i++;
      continue;
    }

    // Check for centered top-of-page header & contact bar (e.g. Resume name + links)
    const isAtTopOfRegion =
      chunks.length === 0 || chunks.every((c) => c.startsWith('\\begin{figure}[tr]'));
    const isClearlyCenteredLead =
      (row.minX >= 90 && pageWidth - row.maxRightX >= 90) ||
      row.maxFontSize >= bodyFontSize * 1.25;
    if (
      isAtTopOfRegion &&
      isClearlyCenteredLead &&
      row.y > pageHeight * 0.65 &&
      isVisuallyCenteredRow(row, pageWidth)
    ) {
      const centeredRows: VisualRow[] = [row];
      let j = i + 1;
      while (j < rows.length) {
        const next = rows[j];
        const prev = rows[j - 1];
        const gap = prev.y - next.y;
        if (
          isVisuallyCenteredRow(next, pageWidth) &&
          gap <= Math.max(30, prev.maxFontSize * 2.2)
        ) {
          centeredRows.push(next);
          j++;
        } else {
          break;
        }
      }

      const centerLines = centeredRows.map((cr) => {
        const rawTxt = cr.cells[0].text.trim();
        const inner = formatCellLatex(cr.cells[0]);
        if (cr.maxFontSize >= bodyFontSize * 1.35) {
          if (pageNumber === 1 && detectedTitleRef.value === fallbackTitle && rawTxt.length < 100) {
            detectedTitleRef.value = rawTxt;
          }
          return `{\\Large ${inner}}`;
        }
        if (cr.maxFontSize <= bodyFontSize * 0.92) {
          return `{\\small ${inner}}`;
        }
        return inner;
      });

      chunks.push(`\\begin{center}\n${centerLines.join(' \\\\\n')}\n\\end{center}`);
      summaryLines.push(
        `[CENTERED HEADER y=${Math.round(row.y)}] ${centeredRows.map((r) => r.cells[0].text).join(' | ')}`
      );
      prevRowY = centeredRows[centeredRows.length - 1].y;
      i = j;
      continue;
    }

    // Check for ordered list (1. ..., 2. ..., 3. ...) BEFORE multi-column grid detection!
    const firstOrdItem = extractOrderedListItemLatex(row);
    if (firstOrdItem !== null) {
      const listItems: string[] = [`  \\item ${firstOrdItem}`];
      let j = i + 1;
      while (j < rows.length) {
        const next = rows[j];
        const nextOrd = extractOrderedListItemLatex(next);
        if (nextOrd !== null) {
          listItems.push(`  \\item ${nextOrd}`);
          j++;
        } else {
          break;
        }
      }
      chunks.push(`\\begin{enumerate}\n${listItems.join('\n')}\n\\end{enumerate}`);
      summaryLines.push(`[ORDERED LIST y=${Math.round(row.y)}] ${listItems.length} items`);
      prevRowY = rows[j - 1].y;
      i = j;
      continue;
    }

    // Check for bullet list
    const firstBulItem = extractBulletListItemLatex(row);
    if (firstBulItem !== null) {
      const listItems: string[] = [`  \\item ${firstBulItem}`];
      let j = i + 1;
      while (j < rows.length) {
        const nextBul = extractBulletListItemLatex(rows[j]);
        if (nextBul !== null) {
          listItems.push(`  \\item ${nextBul}`);
          j++;
        } else {
          break;
        }
      }
      chunks.push(`\\begin{itemize}\n${listItems.join('\n')}\n\\end{itemize}`);
      summaryLines.push(`[BULLET LIST y=${Math.round(row.y)}] ${listItems.length} items`);
      prevRowY = rows[j - 1].y;
      i = j;
      continue;
    }

    // Check if a ruled financial/data table starts here
    if (isFinancialOrDataTableHeader(row)) {
      const tableRows: VisualRow[] = [row];
      let j = i + 1;
      while (j < rows.length) {
        const next = rows[j];
        const prev = rows[j - 1];
        const gap = prev.y - next.y;
        if (next.y < pageHeight * 0.12 || gap > Math.max(36, bodyFontSize * 3.8)) break;
        if (next.maxFontSize >= bodyFontSize * 1.35 && next.cells.length === 1) break;
        tableRows.push(next);
        j++;
      }

      chunks.push(emitLatexTable(tableRows, pageWidth, { ruled: true }));
      for (const tr of tableRows) {
        summaryLines.push(
          `[TABLE ROW y=${Math.round(tr.y)}] ${tr.cells.map((c) => `${c.text} (x=${Math.round(c.x)})`).join(' | ')}`
        );
      }
      prevRowY = tableRows[tableRows.length - 1].y;
      i = j;
      continue;
    }

    // Check if a multi-column key-value grid starts here
    if (row.cells.length >= 2) {
      const gridRows: VisualRow[] = [row];
      let j = i + 1;
      while (j < rows.length) {
        const next = rows[j];
        const prev = rows[j - 1];
        const gap = prev.y - next.y;
        if (next.y < pageHeight * 0.12 || gap > Math.max(34, bodyFontSize * 3.6)) break;
        if (isFinancialOrDataTableHeader(next)) break;
        if (extractOrderedListItemLatex(next) !== null || extractBulletListItemLatex(next) !== null) break;
        const hasDividerBetween = dividerRules.some((r) => r.y < prev.y - 2 && r.y > next.y + 2);
        if (hasDividerBetween) break;

        const isIndentedContinuation =
          next.cells.length === 1 && next.minX > row.minX + 25 && next.maxRightX < pageWidth * 0.65;
        if (next.cells.length >= 2 || isIndentedContinuation) {
          gridRows.push(next);
          j++;
        } else {
          break;
        }
      }

      if (gridRows.length >= 2 || row.cells.length >= 3) {
        chunks.push(emitLatexTable(gridRows, pageWidth, { ruled: false }));
        for (const gr of gridRows) {
          summaryLines.push(
            `[GRID ROW y=${Math.round(gr.y)}] ${gr.cells.map((c) => `${c.text} (x=${Math.round(c.x)})`).join(' | ')}`
          );
        }
        prevRowY = gridRows[gridRows.length - 1].y;
        i = j;
        continue;
      } else {
        const [c1, c2] = row.cells;
        if (c2.x > pageWidth * 0.45) {
          chunks.push(`${formatCellLatex(c1)} \\hfill ${formatCellLatex(c2)}`);
        } else {
          chunks.push(emitLatexTable([row], pageWidth, { ruled: false }));
        }
        summaryLines.push(`[ROW y=${Math.round(row.y)}] ${c1.text} | ${c2.text}`);
        prevRowY = row.y;
        i++;
        continue;
      }
    }

    // Single-cell row: Hero Display Title, Large key-value/colored callout, Heading, or Paragraph
    const cell = row.cells[0];
    const txt = cell.text.trim();
    const hasChromaticRun = cell.runs.some((r) => Boolean(r.color));
    const isRichKeyValueLine =
      (cell.runs.length > 1 || txt.includes(':')) && (hasChromaticRun || txt.includes(':'));

    if (row.maxFontSize >= bodyFontSize * 2.4 && txt.length < 130) {
      if (pageNumber === 1 && detectedTitleRef.value === fallbackTitle) {
        detectedTitleRef.value = txt;
      }
      chunks.push(`{\\Huge ${formatCellLatex(cell)}}`);
      summaryLines.push(`[HERO TITLE y=${Math.round(row.y)}] ${txt}`);
      prevRowY = row.y;
      i++;
      continue;
    }

    if (row.maxFontSize >= bodyFontSize * 1.6 && txt.length < 130) {
      if (isRichKeyValueLine || hasChromaticRun) {
        chunks.push(`{\\Large ${formatCellLatex(cell)}}`);
        summaryLines.push(`[LARGE CALLOUT y=${Math.round(row.y)}] ${txt}`);
      } else {
        if (pageNumber === 1 && detectedTitleRef.value === fallbackTitle) {
          detectedTitleRef.value = txt;
        }
        chunks.push(`\\section*{${formatCellLatex(cell)}}`);
        summaryLines.push(`[H1 y=${Math.round(row.y)}] ${txt}`);
      }
      prevRowY = row.y;
      i++;
      continue;
    }

    if (row.maxFontSize >= bodyFontSize * 1.25 && txt.length < 130) {
      if (isRichKeyValueLine || hasChromaticRun) {
        chunks.push(`{\\large ${formatCellLatex(cell)}}`);
        summaryLines.push(`[CALLOUT y=${Math.round(row.y)}] ${txt}`);
      } else {
        chunks.push(`\\subsection*{${formatCellLatex(cell)}}`);
        summaryLines.push(`[H2 y=${Math.round(row.y)}] ${txt}`);
      }
      prevRowY = row.y;
      i++;
      continue;
    }

    // Collect consecutive single-cell body lines with small vertical gap into one paragraph
    const paraRows: VisualRow[] = [row];
    let j = i + 1;
    while (j < rows.length) {
      const next = rows[j];
      const prev = rows[j - 1];
      const gap = prev.y - next.y;
      const hasDiv = dividerRules.some((r) => r.y < prev.y - 2 && r.y > next.y + 2);
      const hasImgBetween = remainingImages.some(
        (img) => img.yBottom >= next.y - 6 && img.yTop <= prev.y + 6
      );
      const hasImgBandBetween = imageColumnBands.some(
        (b) => !b.emitted && b.yBottom >= next.y - 12 && b.yTop <= prev.y + 12
      );
      const hitsSideBand = sideBands.some(
        (b) => !b.emitted && next.y <= b.box.yTop + 12 && next.y >= b.box.yBottom - 6
      );
      const fontSizeJump = Math.abs(next.maxFontSize - prev.maxFontSize) > 1.4;
      const prevHasColor = prev.cells[0].runs.some((r) => Boolean(r.color));
      const nextHasColor = next.cells[0].runs.some((r) => Boolean(r.color));
      const prevIsSubheading =
        prev.allBold &&
        !next.allBold &&
        (prevHasColor || prev.maxRightX - prev.minX < pageWidth * 0.48);
      const nextIsSubheading = !prev.allBold && next.allBold && nextHasColor;
      const colorShiftOnShortLine =
        prevHasColor !== nextHasColor && prev.maxRightX - prev.minX < pageWidth * 0.55;

      if (
        next.cells.length !== 1 ||
        hasDiv ||
        hasImgBetween ||
        hasImgBandBetween ||
        hitsSideBand ||
        fontSizeJump ||
        prevIsSubheading ||
        nextIsSubheading ||
        colorShiftOnShortLine ||
        gap > Math.max(15, prev.maxFontSize * 1.88) ||
        next.maxFontSize >= bodyFontSize * 1.25 ||
        next.y < pageHeight * 0.12 ||
        extractOrderedListItemLatex(next) !== null ||
        extractBulletListItemLatex(next) !== null
      ) {
        break;
      }
      paraRows.push(next);
      j++;
    }

    chunks.push(formatStackedOrFlowingParagraph(paraRows, pageWidth, bodyFontSize));
    summaryLines.push(`[TEXT y=${Math.round(row.y)}] ${paraRows.map((r) => r.cells[0].text).join(' ')}`);
    prevRowY = rows[j - 1].y;
    i = j;
  }

  // Flush any remaining inline images & image-column bands below last text row
  flushImagesAbove(-9999);

  // Flush any un-emitted side cards if they had no left-column text
  for (const band of sideBands) {
    if (!band.emitted) {
      emitSideCardColumns([], band);
    }
  }

  // Emit full-bleed bottom footer banners anchored to the page bottom
  for (const bannerImg of bottomBannerImages) {
    chunks.push(
      [
        '\\begin{figure}[b!]',
        '  \\centering',
        `  \\includegraphics[width=1.00\\textwidth]{${bannerImg.assetId}}`,
        '\\end{figure}',
      ].join('\n')
    );
    summaryLines.push(`[BOTTOM FOOTER BANNER IMAGE ${bannerImg.assetId}, width=100%]`);
  }

  return chunks;
}

/**
 * Builds a clean bordered 2-column LaTeX table (with vertical divider, partial left-column \cline{1-1} rules,
 * \multirow right column, and optional row-aligned nested multi-column bullet grid) from a solid outer frame
 * that contains an interior vertical divider rule.
 */
function buildBorderedTwoColumnGridLatex(options: {
  outerFrame: SpatialBoxItem;
  splitRule: SpatialVerticalRule;
  insideItems: SpatialTextItem[];
  insideRules: SpatialRuleItem[];
  bodyFontSize: number;
  summaryLines: string[];
}): string {
  const { outerFrame, splitRule, insideItems, insideRules, bodyFontSize, summaryLines } = options;

  const leftRatioRaw = (splitRule.x - outerFrame.x) / Math.max(outerFrame.width, 1);
  const leftRatio = Math.max(0.22, Math.min(0.55, Math.round(leftRatioRaw * 100) / 100));
  const rightRatio = Math.round((1 - leftRatio) * 100) / 100;

  const leftWidth = Math.max(60, splitRule.x - outerFrame.x);
  const rightWidth = Math.max(100, outerFrame.x + outerFrame.width - splitRule.x);

  const leftItems = insideItems.filter((it) => it.x < splitRule.x - 3);
  const rightItems = insideItems.filter((it) => it.x >= splitRule.x - 3);

  // Horizontal divider rules restricted to the left column
  const leftDividers = insideRules
    .filter(
      (r) =>
        r.kind === 'rule' &&
        r.x < splitRule.x - 8 &&
        r.x + r.width <= splitRule.x + 14 &&
        r.width >= leftWidth * 0.55
    )
    .sort((a, b) => b.y - a.y);

  // Partition leftItems into vertical row buckets separated by leftDividers
  const leftRowBuckets: SpatialTextItem[][] = [];
  const boundaries = [outerFrame.yTop + 10, ...leftDividers.map((d) => d.y), outerFrame.yBottom - 10];
  for (let b = 0; b < boundaries.length - 1; b++) {
    const yHi = boundaries[b];
    const yLo = boundaries[b + 1];
    const bucket = leftItems.filter((it) => it.y <= yHi && it.y > yLo);
    leftRowBuckets.push(bucket);
  }
  while (leftRowBuckets.length > 1 && leftRowBuckets[leftRowBuckets.length - 1].length === 0) {
    leftRowBuckets.pop();
  }
  if (leftRowBuckets.length === 0) {
    leftRowBuckets.push(leftItems);
  }

  const leftRowLatex: string[] = leftRowBuckets.map((bucket) => {
    const lRows = buildVisualRows(bucket, [], leftWidth);
    if (lRows.length === 0) return '';
    return lRows
      .map((r) => {
        const txt = r.cells.map((c) => formatCellLatex(c)).join(' ');
        if (r.maxFontSize >= bodyFontSize * 1.15 && r.allBold) {
          return `{\\large ${txt}}`;
        }
        return txt;
      })
      .join(' \\\\ ');
  });

  // Format right column: detect multi-column bullet grid (e.g. 3-column coursework) vs stacked lines
  const bulletItems = rightItems.filter((it) => /^[•▪◦●](?:\s+|$)/.test(it.str.trim()));
  const colXs: number[] = [];
  for (const bi of [...bulletItems].sort((a, b) => a.x - b.x)) {
    const existing = colXs.find((cx) => Math.abs(cx - bi.x) <= 18);
    if (existing === undefined) {
      colXs.push(bi.x);
    }
  }
  colXs.sort((a, b) => a - b);

  let rightHeaderItems = rightItems;
  let nestedGridLatex = '';
  const summaryRightParts: string[] = [];

  if (colXs.length >= 2) {
    const gridTopY = Math.max(...bulletItems.map((b) => b.y)) + 8;
    rightHeaderItems = rightItems.filter((it) => it.y > gridTopY);
    const gridItems = rightItems.filter((it) => it.y <= gridTopY);

    // Build bullet entries per column
    interface BulletEntry {
      startY: number;
      latex: string;
      plain: string;
    }

    const colBullets: BulletEntry[][] = colXs.map((_, cIdx) => {
      const minX = cIdx === 0 ? splitRule.x - 4 : colXs[cIdx] - 10;
      const maxX =
        cIdx === colXs.length - 1 ? outerFrame.x + outerFrame.width + 8 : colXs[cIdx + 1] - 10;
      const colItems = gridItems.filter((it) => it.x >= minX && it.x < maxX);
      const colVisualRows = buildVisualRows(colItems, [], maxX - minX);

      const entries: BulletEntry[] = [];
      for (const vr of colVisualRows) {
        const bulText = extractBulletListItemLatex(vr);
        if (bulText !== null) {
          const plain = vr.cells
            .map((c) => c.text)
            .join(' ')
            .replace(/^[•▪◦●\-*]\s*/, '')
            .trim();
          entries.push({ startY: vr.y, latex: bulText, plain });
        } else if (entries.length > 0) {
          const contLatex = vr.cells.map((c) => formatCellLatex(c)).join(' ').trim();
          const contPlain = vr.cells.map((c) => c.text).join(' ').trim();
          if (contLatex) {
            entries[entries.length - 1].latex = `${entries[entries.length - 1].latex} ${contLatex}`;
            entries[entries.length - 1].plain = `${entries[entries.length - 1].plain} ${contPlain}`;
          }
        }
      }
      return entries;
    });

    // Align bullet entries across columns by Y-band so horizontally aligned rows stay aligned
    interface GridBand {
      anchorY: number;
      cells: (BulletEntry | null)[];
    }
    const bands: GridBand[] = [];
    const allTagged: { col: number; entry: BulletEntry }[] = [];
    colBullets.forEach((list, cIdx) => {
      for (const entry of list) {
        allTagged.push({ col: cIdx, entry });
      }
    });
    allTagged.sort((a, b) => b.entry.startY - a.entry.startY || a.col - b.col);

    for (const item of allTagged) {
      const band = bands.find(
        (b) => Math.abs(b.anchorY - item.entry.startY) <= 14 && b.cells[item.col] === null
      );
      if (band) {
        band.cells[item.col] = item.entry;
      } else {
        const cells = Array.from({ length: colXs.length }, () => null as BulletEntry | null);
        cells[item.col] = item.entry;
        bands.push({ anchorY: item.entry.startY, cells });
      }
    }
    bands.sort((a, b) => b.anchorY - a.anchorY);

    const colWidthShare = Math.floor((96 / colXs.length)) / 100;
    const nestedColSpec = colXs.map(() => `p{${colWidthShare.toFixed(2)}\\linewidth}`).join(' ');
    const nestedRows = bands.map((band) => {
      const cellsLatex = band.cells
        .map((entry) => (entry ? `\\begin{itemize}\\item ${entry.latex}\\end{itemize}` : ''))
        .join(' & ');
      return `  ${cellsLatex} \\\\`;
    });

    nestedGridLatex = [
      `\\begin{tabular}{${nestedColSpec}}`,
      ...nestedRows,
      '\\end{tabular}',
    ].join('\n');

    summaryRightParts.push(
      `[NESTED ${colXs.length}-COL BULLET GRID: ${bands
        .map((b) => b.cells.map((c) => c?.plain ?? '').join(' | '))
        .join(' ; ')}]`
    );
  }

  const rightHeaderRows = buildVisualRows(rightHeaderItems, [], rightWidth);
  const rightHeaderLatex = rightHeaderRows
    .map((r) => {
      const txt = r.cells.map((c) => formatCellLatex(c)).join(' ');
      if (r.maxFontSize >= bodyFontSize * 1.15 && r.allBold) {
        return `{\\large ${txt}}`;
      }
      return txt;
    })
    .join(' \\\\\n');

  if (rightHeaderRows.length > 0) {
    summaryRightParts.unshift(
      rightHeaderRows.map((r) => r.cells.map((c) => c.text).join(' ')).join(' / ')
    );
  }

  const rightContent = [rightHeaderLatex, nestedGridLatex].filter(Boolean).join('\n\n');
  const rowCount = leftRowLatex.length;

  const tableLines: string[] = [
    `\\begin{tabular}{|p{${leftRatio.toFixed(2)}\\textwidth}|p{${rightRatio.toFixed(2)}\\textwidth}|}`,
    '\\hline',
  ];

  if (rowCount === 1) {
    tableLines.push(`${leftRowLatex[0]} & ${rightContent} \\\\`);
  } else {
    tableLines.push(`${leftRowLatex[0]} & \\multirow{${rowCount}}{*}{${rightContent}} \\\\`);
    for (let r = 1; r < rowCount; r++) {
      tableLines.push('\\cline{1-1}');
      tableLines.push(`${leftRowLatex[r]} & \\\\`);
    }
  }
  tableLines.push('\\hline');
  tableLines.push('\\end{tabular}');

  summaryLines.push(
    `[BORDERED 2-COLUMN GRID (${Math.round(leftRatio * 100)}% / ${Math.round(
      rightRatio * 100
    )}%) | LEFT ROWS (with \\cline{1-1}): ${leftRowBuckets
      .map((b) => b.map((i) => i.str.trim()).join(' '))
      .join(' / ')} | RIGHT SPANNING COL: ${summaryRightParts.join(' ')}]`
  );

  return tableLines.join('\n');
}

/**
 * Converts spatially extracted PDF pages into high-fidelity LaTeX preserving:
 * - Outer dashed/solid coupon & form frames (\begin{tcolorbox})
 * - Bordered multi-column grid tables (\begin{tabular}{|p{...}|p{...}|} with \cline & \multirow)
 * - Inset right-hand framed cards (\begin{minipage} + \fcolorbox)
 * - Exact vertical placement & proportional width of banners/logos/figures
 * - Inline bold, italic, clickable links, and colored text runs (\textcolor[HTML]{...})
 * - Ordered & unordered lists, key-value multi-column header blocks, and ruled financial tables
 * - Horizontal rules, fine-print footnotes, and centered headers/footers
 */
export function buildLatexFromSpatialPages(
  pages: SpatialPageData[],
  fallbackTitle: string
): { latex: string; detectedTitle: string; spatialSummary: string } {
  const allFontSizes = pages.flatMap((p) => p.items.map((i) => i.fontSize));
  const sortedSizes = [...allFontSizes].sort((a, b) => a - b);
  const bodyFontSize = sortedSizes.length > 0 ? sortedSizes[Math.floor(sortedSizes.length * 0.45)] : 10;
  const preferSans = pages.some((p) => p.preferSansSerif);

  const detectedTitleRef = { value: fallbackTitle };
  const bodyChunks: string[] = [];
  const summaryLines: string[] = [];
  let usedTcolorbox = false;
  let usedMultirow = false;

  pages.forEach((page, pageIdx) => {
    if (pageIdx > 0) {
      bodyChunks.push('\\newpage');
    }

    summaryLines.push(
      `=== Page ${page.pageNumber} (${Math.round(page.width)}x${Math.round(page.height)}pt, ${
        page.preferSansSerif ? 'sans-serif' : 'serif'
      }) ===`
    );

    const boxes = page.boxes ?? [];
    const outerFrame = boxes.find(
      (b) => b.width >= page.width * 0.72 && b.height >= page.height * 0.25
    );
    const insetBoxes = boxes.filter(
      (b) =>
        b !== outerFrame &&
        b.x >= page.width * 0.44 &&
        b.width <= page.width * 0.48 &&
        b.height >= 28 &&
        b.height <= page.height * 0.35
    );

    if (outerFrame) {
      const aboveItems = page.items.filter((it) => it.y > outerFrame.yTop + 6);
      const insideItems = page.items.filter(
        (it) => it.y <= outerFrame.yTop + 6 && it.y >= outerFrame.yBottom - 6
      );
      const belowItems = page.items.filter((it) => it.y < outerFrame.yBottom - 6);

      const aboveImgs = page.images.filter((img) => (img.yTop + img.yBottom) / 2 > outerFrame.yTop + 6);
      const insideImgs = page.images.filter((img) => {
        const cy = (img.yTop + img.yBottom) / 2;
        return cy <= outerFrame.yTop + 6 && cy >= outerFrame.yBottom - 6;
      });
      const belowImgs = page.images.filter((img) => (img.yTop + img.yBottom) / 2 < outerFrame.yBottom - 6);

      const aboveRules = page.rules.filter((r) => r.y > outerFrame.yTop + 6);
      const insideRules = page.rules.filter(
        (r) => r.y <= outerFrame.yTop - 4 && r.y >= outerFrame.yBottom + 4
      );
      const belowRules = page.rules.filter((r) => r.y < outerFrame.yBottom - 6);

      if (aboveItems.length > 0 || aboveImgs.length > 0) {
        bodyChunks.push(
          ...emitRegionLatex({
            items: aboveItems,
            images: aboveImgs,
            rules: aboveRules,
            insetBoxes: [],
            pageWidth: page.width,
            pageHeight: page.height,
            pageNumber: page.pageNumber,
            bodyFontSize,
            fallbackTitle,
            detectedTitleRef,
            summaryLines,
          })
        );
      }

      // Check if a solid outer frame is split vertically into a bordered 2-column table (e.g. Resume grid)
      const splitRule =
        outerFrame.style === 'solid' && insideImgs.length === 0
          ? (page.verticalRules ?? []).find(
              (v) =>
                v.x > outerFrame.x + 55 &&
                v.x < outerFrame.x + outerFrame.width - 75 &&
                v.yBottom <= outerFrame.yBottom + 18 &&
                v.yTop >= outerFrame.yTop - 18
            )
          : undefined;

      if (splitRule) {
        usedMultirow = true;
        bodyChunks.push(
          buildBorderedTwoColumnGridLatex({
            outerFrame,
            splitRule,
            insideItems,
            insideRules,
            bodyFontSize,
            summaryLines,
          })
        );
      } else {
        usedTcolorbox = true;
        const innerChunks = emitRegionLatex({
          items: insideItems,
          images: insideImgs,
          rules: insideRules,
          insetBoxes,
          pageWidth: page.width,
          pageHeight: page.height,
          pageNumber: page.pageNumber,
          bodyFontSize,
          fallbackTitle,
          detectedTitleRef,
          summaryLines,
          allowEdgeDecorations: false,
        });

        const boxOpts = [
          `colframe=${outerFrame.borderColor}`,
          outerFrame.style === 'dashed' ? 'dashed' : 'solid',
        ].join(', ');
        bodyChunks.push(
          `\\begin{tcolorbox}[${boxOpts}]\n${innerChunks.join('\n\n')}\n\\end{tcolorbox}`
        );
        summaryLines.push(
          `[OUTER ${outerFrame.style.toUpperCase()} BOX ${outerFrame.borderColor} y=${Math.round(
            outerFrame.yBottom
          )}..${Math.round(outerFrame.yTop)}]`
        );
      }

      if (belowItems.length > 0 || belowImgs.length > 0) {
        bodyChunks.push(
          ...emitRegionLatex({
            items: belowItems,
            images: belowImgs,
            rules: belowRules,
            insetBoxes: [],
            pageWidth: page.width,
            pageHeight: page.height,
            pageNumber: page.pageNumber,
            bodyFontSize,
            fallbackTitle,
            detectedTitleRef,
            summaryLines,
          })
        );
      }
    } else {
      bodyChunks.push(
        ...emitRegionLatex({
          items: page.items,
          images: page.images,
          rules: page.rules,
          insetBoxes,
          pageWidth: page.width,
          pageHeight: page.height,
          pageNumber: page.pageNumber,
          bodyFontSize,
          fallbackTitle,
          detectedTitleRef,
          summaryLines,
        })
      );
    }
  });

  const preamble: string[] = [
    '\\documentclass[10pt]{article}',
    '\\usepackage[margin=0.65in]{geometry}',
    '\\usepackage{graphicx}',
    '\\usepackage{amsmath,amssymb}',
    '\\usepackage{booktabs}',
    '\\usepackage[table]{xcolor}',
    '\\usepackage{hyperref}',
  ];

  if (usedTcolorbox) {
    preamble.push('\\usepackage{tcolorbox}');
  }
  if (usedMultirow) {
    preamble.push('\\usepackage{multirow}');
  }
  if (preferSans) {
    preamble.push('\\renewcommand{\\familydefault}{\\sfdefault}');
  }

  const latex = `${preamble.join('\n')}\n\n\\begin{document}\n\n${bodyChunks.join(
    '\n\n'
  )}\n\n\\end{document}\n`;

  return {
    latex,
    detectedTitle: detectedTitleRef.value,
    spatialSummary: summaryLines.join('\n'),
  };
}

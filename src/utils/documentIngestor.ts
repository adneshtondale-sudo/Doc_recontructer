import JSZip from 'jszip';
import mammoth from 'mammoth';
import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type {
  DocumentAsset,
  DocumentProject,
  ExtractionProgress,
} from '../types/document';
import {
  escapeLatexText,
  latexToMarkdown,
  markdownToLatex,
} from './documentEngine';
import {
  buildLatexFromSpatialPages,
  type SpatialBoxItem,
  type SpatialImageItem,
  type SpatialPageData,
  type SpatialRuleItem,
  type SpatialTextItem,
  type SpatialVerticalRule,
} from './pdfSpatialParser';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

const SAFE_RASTER_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
]);

function normalizeImageMime(mime: string): string {
  const lower = mime.toLowerCase();
  if (lower === 'image/jpg') return 'image/jpeg';
  return SAFE_RASTER_MIMES.has(lower) ? lower : 'image/png';
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function multiplyMatrices(m1: number[], m2: number[]): number[] {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

/**
 * Converts extracted HTML (from mammoth DOCX conversion) into faithful Markdown,
 * preserving headings, bold/italic/underline, lists, tables, blockquotes, and embedded image references.
 */
function htmlElementToMarkdown(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return (node.textContent ?? '').replace(/\s+/g, ' ');
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return '';
  }

  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();
  const childrenMd = () => Array.from(el.childNodes).map(htmlElementToMarkdown).join('');

  switch (tag) {
    case 'h1':
      return `\n# ${childrenMd().trim()}\n\n`;
    case 'h2':
      return `\n## ${childrenMd().trim()}\n\n`;
    case 'h3':
    case 'h4':
    case 'h5':
    case 'h6':
      return `\n### ${childrenMd().trim()}\n\n`;
    case 'p': {
      const inner = childrenMd().trim();
      return inner ? `${inner}\n\n` : '';
    }
    case 'strong':
    case 'b': {
      const inner = childrenMd().trim();
      return inner ? `**${inner}**` : '';
    }
    case 'em':
    case 'i': {
      const inner = childrenMd().trim();
      return inner ? `*${inner}*` : '';
    }
    case 'u': {
      const inner = childrenMd().trim();
      return inner ? `*${inner}*` : '';
    }
    case 'code': {
      const inner = childrenMd().trim();
      return inner ? `\`${inner}\`` : '';
    }
    case 'blockquote': {
      const inner = childrenMd().trim();
      return inner ? `> ${inner.replace(/\n+/g, ' ')}\n\n` : '';
    }
    case 'ul': {
      const items = Array.from(el.children)
        .filter((c) => c.tagName.toLowerCase() === 'li')
        .map((li) => `- ${htmlElementToMarkdown(li).trim()}`)
        .filter((line) => line.length > 2);
      return items.length ? `${items.join('\n')}\n\n` : '';
    }
    case 'ol': {
      const items = Array.from(el.children)
        .filter((c) => c.tagName.toLowerCase() === 'li')
        .map((li, idx) => `${idx + 1}. ${htmlElementToMarkdown(li).trim()}`)
        .filter((line) => line.length > 3);
      return items.length ? `${items.join('\n')}\n\n` : '';
    }
    case 'li':
      return childrenMd().trim();
    case 'img': {
      const assetId = el.getAttribute('data-asset-id') || el.getAttribute('src')?.replace(/^asset:\/\//, '') || '';
      const alt = el.getAttribute('alt')?.trim() || `Figure ${assetId}`;
      return assetId ? `\n![${alt}](asset://${assetId})\n\n` : '';
    }
    case 'table': {
      const rows = Array.from(el.querySelectorAll('tr'));
      if (rows.length === 0) return '';
      const matrix = rows.map((tr) =>
        Array.from(tr.children).map((cell) =>
          htmlElementToMarkdown(cell).replace(/\n+/g, ' ').replace(/\|/g, '/').trim()
        )
      );
      const colCount = Math.max(...matrix.map((r) => r.length), 1);
      const normalized = matrix.map((r) => {
        const copy = [...r];
        while (copy.length < colCount) copy.push('');
        return copy;
      });
      const header = `| ${normalized[0].join(' | ')} |`;
      const sep = `| ${normalized[0].map(() => ':---').join(' | ')} |`;
      const body = normalized.slice(1).map((r) => `| ${r.join(' | ')} |`);
      return `\n${[header, sep, ...body].join('\n')}\n\n`;
    }
    case 'br':
      return ' ';
    default:
      return childrenMd();
  }
}

async function ingestDocxLocally(
  file: File,
  onProgress?: (p: ExtractionProgress) => void
): Promise<{
  title: string;
  markdown: string;
  latex: string;
  assets: DocumentAsset[];
  pageCountEstimate: number;
  spatialSummary: string;
}> {
  onProgress?.({ stage: 'reading', label: 'Unpacking Word document structure...', percent: 20 });
  const arrayBuffer = await file.arrayBuffer();
  const assets: DocumentAsset[] = [];
  let imgCounter = 0;

  onProgress?.({ stage: 'assets', label: 'Extracting embedded images and formatting...', percent: 48 });

  const result = await mammoth.convertToHtml(
    { arrayBuffer },
    {
      convertImage: mammoth.images.imgElement(async (image) => {
        const mime = normalizeImageMime(image.contentType || 'image/png');
        const base64 = await image.read('base64');
        const ext = mime.split('/')[1] || 'png';
        const assetId = `fig_${++imgCounter}.${ext}`;
        const dataUrl = `data:${mime};base64,${base64}`;
        assets.push({
          id: assetId,
          name: `Embedded Figure ${imgCounter}`,
          mimeType: mime,
          dataUrl,
          caption: `Figure ${imgCounter}`,
        });
        return {
          src: `asset://${assetId}`,
          'data-asset-id': assetId,
          alt: `Figure ${imgCounter}`,
        };
      }),
    }
  );

  try {
    const zip = await JSZip.loadAsync(arrayBuffer);
    const mediaEntries = Object.keys(zip.files).filter(
      (p) => p.startsWith('word/media/') && !zip.files[p].dir
    );
    if (assets.length === 0 && mediaEntries.length > 0) {
      for (const entryPath of mediaEntries) {
        const ext = (entryPath.split('.').pop() || 'png').toLowerCase();
        const mime = normalizeImageMime(ext === 'jpg' ? 'image/jpeg' : `image/${ext}`);
        if (!SAFE_RASTER_MIMES.has(mime)) continue;
        const b64 = await zip.files[entryPath].async('base64');
        const assetId = `fig_${++imgCounter}.${ext}`;
        assets.push({
          id: assetId,
          name: entryPath.replace('word/media/', ''),
          mimeType: mime,
          dataUrl: `data:${mime};base64,${b64}`,
          caption: `Extracted Image ${imgCounter}`,
        });
      }
    }
  } catch {
    // Non-fatal zip check
  }

  onProgress?.({ stage: 'formatting', label: 'Generating LaTeX and Markdown source...', percent: 76 });

  const parser = new DOMParser();
  const doc = parser.parseFromString(`<div>${result.value}</div>`, 'text/html');
  const root = doc.body.firstElementChild;
  const rawTitle = file.name.replace(/\.docx$/i, '').replace(/[_-]+/g, ' ');
  let mdBody = root ? htmlElementToMarkdown(root).replace(/\n{3,}/g, '\n\n').trim() : '';

  if (!mdBody) {
    mdBody = `# ${rawTitle}\n\n(No extractable text was detected in this Word document.)`;
  }

  for (const asset of assets) {
    if (!mdBody.includes(asset.id)) {
      mdBody += `\n\n![${asset.caption || asset.name}](asset://${asset.id})`;
    }
  }

  const frontmatter = `---\ntitle: "${rawTitle.replace(/"/g, '\\"')}"\ndate: "${new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}"\n---\n\n`;
  const markdown = frontmatter + mdBody + '\n';
  const latex = markdownToLatex(markdown);

  return {
    title: rawTitle,
    markdown,
    latex,
    assets,
    pageCountEstimate: Math.max(1, Math.ceil(mdBody.length / 2400)),
    spatialSummary: mdBody,
  };
}

function rgbToHex(rgb: [number, number, number]): string {
  const toByte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255))).toString(16).padStart(2, '0');
  return `#${toByte(rgb[0])}${toByte(rgb[1])}${toByte(rgb[2])}`;
}

function isNearBlackOrWhite(rgb: [number, number, number]): boolean {
  const [r, g, b] = rgb;
  const isDark = r < 0.14 && g < 0.14 && b < 0.14;
  const isWhite = r > 0.96 && g > 0.96 && b > 0.96;
  return isDark || isWhite;
}

function isChromaticColor(rgb: [number, number, number]): boolean {
  const [r, g, b] = rgb;
  const spread = Math.max(r, g, b) - Math.min(r, g, b);
  return spread > 0.08 && !isNearBlackOrWhite(rgb);
}

interface RawEdgeSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  dashed: boolean;
  orientation: 'h' | 'v';
}

/**
 * Merges collinear touching/overlapping horizontal or vertical edge segments (common in Word/Google Docs
 * exported tables where each cell draws its own border piece) into continuous full-span edges.
 */
function mergeCollinearEdges(edges: RawEdgeSegment[]): RawEdgeSegment[] {
  const merged: RawEdgeSegment[] = [];
  const groups = new Map<string, RawEdgeSegment[]>();

  for (const e of edges) {
    const key = `${e.orientation}|${e.color}|${e.dashed ? 'd' : 's'}`;
    const list = groups.get(key) ?? [];
    list.push(e);
    groups.set(key, list);
  }

  for (const list of groups.values()) {
    if (list.length === 0) continue;
    const isH = list[0].orientation === 'h';
    if (isH) {
      const sorted = [...list].sort((a, b) => a.y1 - b.y1 || a.x1 - b.x1);
      const clusters: RawEdgeSegment[] = [];
      for (const seg of sorted) {
        const match = clusters.find(
          (c) =>
            Math.abs((c.y1 + c.y2) / 2 - (seg.y1 + seg.y2) / 2) <= 2.5 &&
            seg.x1 <= c.x2 + 4.5 &&
            seg.x2 >= c.x1 - 4.5
        );
        if (match) {
          match.x1 = Math.min(match.x1, seg.x1);
          match.x2 = Math.max(match.x2, seg.x2);
          match.y1 = Math.min(match.y1, seg.y1);
          match.y2 = Math.max(match.y2, seg.y2);
        } else {
          clusters.push({ ...seg });
        }
      }
      merged.push(...clusters);
    } else {
      const sorted = [...list].sort((a, b) => a.x1 - b.x1 || a.y1 - b.y1);
      const clusters: RawEdgeSegment[] = [];
      for (const seg of sorted) {
        const match = clusters.find(
          (c) =>
            Math.abs((c.x1 + c.x2) / 2 - (seg.x1 + seg.x2) / 2) <= 2.5 &&
            seg.y1 <= c.y2 + 4.5 &&
            seg.y2 >= c.y1 - 4.5
        );
        if (match) {
          match.y1 = Math.min(match.y1, seg.y1);
          match.y2 = Math.max(match.y2, seg.y2);
          match.x1 = Math.min(match.x1, seg.x1);
          match.x2 = Math.max(match.x2, seg.x2);
        } else {
          clusters.push({ ...seg });
        }
      }
      merged.push(...clusters);
    }
  }

  return merged;
}

function assembleBoxesFromEdges(edges: RawEdgeSegment[]): SpatialBoxItem[] {
  const boxes: SpatialBoxItem[] = [];
  const byKey = new Map<string, RawEdgeSegment[]>();

  for (const e of edges) {
    const key = `${e.color}|${e.dashed ? 'd' : 's'}`;
    const list = byKey.get(key) ?? [];
    list.push(e);
    byKey.set(key, list);
  }

  for (const group of byKey.values()) {
    const horizontals = group.filter((e) => e.orientation === 'h' && e.x2 - e.x1 >= 60);
    const verticals = group.filter((e) => e.orientation === 'v' && e.y2 - e.y1 >= 28);
    if (horizontals.length < 2 || verticals.length < 2) continue;

    // Pair top/bottom horizontal edges that share similar X span and have matching left/right verticals
    for (let i = 0; i < horizontals.length; i++) {
      for (let j = i + 1; j < horizontals.length; j++) {
        const hA = horizontals[i];
        const hB = horizontals[j];
        if (Math.abs(hA.x1 - hB.x1) > 16 || Math.abs(hA.x2 - hB.x2) > 16) continue;
        const yBottom = Math.min(hA.y1, hB.y1);
        const yTop = Math.max(hA.y2, hB.y2);
        const height = yTop - yBottom;
        if (height < 28) continue;

        const leftX = Math.min(hA.x1, hB.x1);
        const rightX = Math.max(hA.x2, hB.x2);

        const leftV = verticals.find(
          (v) =>
            Math.abs(v.x1 - leftX) <= 16 &&
            Math.abs(v.y1 - yBottom) <= 16 &&
            Math.abs(v.y2 - yTop) <= 16
        );
        const rightV = verticals.find(
          (v) =>
            Math.abs(v.x1 - rightX) <= 16 &&
            Math.abs(v.y1 - yBottom) <= 16 &&
            Math.abs(v.y2 - yTop) <= 16
        );

        if (leftV && rightV) {
          const boxLeft = Math.min(leftX, leftV.x1);
          const boxRight = Math.max(rightX, rightV.x2);
          const already = boxes.some(
            (b) =>
              Math.abs(b.x - boxLeft) < 12 &&
              Math.abs(b.yBottom - yBottom) < 12 &&
              Math.abs(b.yTop - yTop) < 12
          );
          if (!already) {
            boxes.push({
              x: boxLeft,
              yBottom,
              yTop,
              width: boxRight - boxLeft,
              height,
              style: hA.dashed ? 'dashed' : 'solid',
              borderColor: hA.color,
            });
          }
        }
      }
    }
  }

  return boxes;
}

/**
 * Walks a PDF page's operator list with a CTM & graphics-state stack to extract:
 * 1. Every embedded raster image with its exact page position (x, yTop, yBottom, width, height)
 * 2. Horizontal rules and shaded table bands
 * 3. Dashed & solid rectangular frames/boxes (e.g. coupon borders, inset dealer cards)
 * 4. Non-black colored text runs (e.g. red discount percentages)
 */
async function extractGraphicsAndImagesFromPdfPage(
  page: pdfjsLib.PDFPageProxy,
  pageNumber: number,
  pageWidth: number,
  pageHeight: number,
  startIndex: number,
  renderFallback?: { canvas: HTMLCanvasElement; scale: number }
): Promise<{
  assets: DocumentAsset[];
  spatialImages: SpatialImageItem[];
  rules: SpatialRuleItem[];
  boxes: SpatialBoxItem[];
  verticalRules: SpatialVerticalRule[];
  coloredTextRuns: { text: string; color: string; x?: number; y?: number }[];
}> {
  const assets: DocumentAsset[] = [];
  const spatialImages: SpatialImageItem[] = [];
  const rawRules: SpatialRuleItem[] = [];
  const directBoxes: SpatialBoxItem[] = [];
  const rawEdges: RawEdgeSegment[] = [];
  const coloredTextRuns: { text: string; color: string; x?: number; y?: number }[] = [];
  const seenNames = new Set<string>();

  try {
    const opList = await page.getOperatorList();
    const { OPS } = pdfjsLib;

    interface GState {
      ctm: number[];
      fillRgb: [number, number, number];
      strokeRgb: [number, number, number];
      isDashed: boolean;
    }

    let state: GState = {
      ctm: [1, 0, 0, 1, 0, 0],
      fillRgb: [0, 0, 0],
      strokeRgb: [0, 0, 0],
      isDashed: false,
    };
    const stack: GState[] = [];

    const parseColorArgs = (colorArgs: unknown[]): [number, number, number] | null => {
      if (!colorArgs || colorArgs.length === 0) return null;
      const first = colorArgs[0];
      if (typeof first === 'string') {
        const hex = first.trim();
        if (/^#[0-9a-f]{6}$/i.test(hex)) {
          return [
            parseInt(hex.slice(1, 3), 16) / 255,
            parseInt(hex.slice(3, 5), 16) / 255,
            parseInt(hex.slice(5, 7), 16) / 255,
          ];
        }
        const rgbMatch = hex.match(/rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)/i);
        if (rgbMatch) {
          return [
            parseInt(rgbMatch[1], 10) / 255,
            parseInt(rgbMatch[2], 10) / 255,
            parseInt(rgbMatch[3], 10) / 255,
          ];
        }
        return null;
      }
      if (typeof first === 'number' && typeof colorArgs[1] === 'number' && typeof colorArgs[2] === 'number') {
        const r = first > 1 ? first / 255 : first;
        const g = colorArgs[1] > 1 ? colorArgs[1] / 255 : colorArgs[1];
        const b = colorArgs[2] > 1 ? colorArgs[2] / 255 : colorArgs[2];
        return [r, g, b];
      }
      return null;
    };

    const recordBox = (
      minX: number,
      minY: number,
      maxX: number,
      maxY: number,
      mode: 'stroke' | 'fill' | 'either'
    ) => {
      const ctm = state.ctm;
      const x1 = ctm[0] * minX + ctm[4];
      const x2 = ctm[0] * maxX + ctm[4];
      const y1 = ctm[3] * minY + ctm[5];
      const y2 = ctm[3] * maxY + ctm[5];
      const left = Math.min(x1, x2);
      const right = Math.max(x1, x2);
      const bottom = Math.min(y1, y2);
      const top = Math.max(y1, y2);
      const w = right - left;
      const h = top - bottom;

      const activeRgb = mode === 'stroke' ? state.strokeRgb : state.fillRgb;
      const activeHex = rgbToHex(activeRgb);
      const isWhite = activeRgb[0] > 0.97 && activeRgb[1] > 0.97 && activeRgb[2] > 0.97;

      // Full stroked rectangular frame directly (e.g. a single rect path)
      if (mode === 'stroke' && w >= 60 && h >= 28 && !isWhite) {
        directBoxes.push({
          x: left,
          yBottom: bottom,
          yTop: top,
          width: w,
          height: h,
          style: state.isDashed ? 'dashed' : 'solid',
          borderColor: activeHex,
        });
        return;
      }

      // Thin horizontal edge (possible rule OR top/bottom of a 4-edge box / table border piece)
      if (w >= 36 && h <= 4.5 && !isWhite) {
        rawEdges.push({
          x1: left,
          y1: bottom,
          x2: right,
          y2: top,
          color: activeHex,
          dashed: mode === 'stroke' && state.isDashed,
          orientation: 'h',
        });
        if (w >= pageWidth * 0.2 && !state.isDashed) {
          rawRules.push({ x: left, y: bottom, width: w, height: Math.max(h, 0.75), kind: 'rule' });
        }
        return;
      }

      // Thin vertical edge (left/right side of a 4-edge box or interior table column divider)
      if (h >= 14 && w <= 4.5 && !isWhite) {
        rawEdges.push({
          x1: left,
          y1: bottom,
          x2: right,
          y2: top,
          color: activeHex,
          dashed: mode === 'stroke' && state.isDashed,
          orientation: 'v',
        });
        return;
      }

      // Shaded table band
      if ((mode === 'fill' || mode === 'either') && w >= pageWidth * 0.35 && h >= 8 && h <= 32) {
        const [r, g, b] = state.fillRgb;
        const isPureWhite = r > 0.985 && g > 0.985 && b > 0.985;
        const isDarkFill = r < 0.15 && g < 0.15 && b < 0.15;
        if (!isPureWhite && !isDarkFill) {
          rawRules.push({ x: left, y: bottom, width: w, height: h, kind: 'shade' });
        }
      }
    };

    const recordRect = (rx: number, ry: number, rw: number, rh: number) => {
      recordBox(rx, ry, rx + rw, ry + rh, 'either');
    };

    const unwrapMatrix = (rawArgs: unknown): number[] | null => {
      if (!Array.isArray(rawArgs) || rawArgs.length === 0) return null;
      if (rawArgs.length >= 6 && typeof rawArgs[0] === 'number') {
        return rawArgs.slice(0, 6) as number[];
      }
      const first = rawArgs[0] as ArrayLike<number> | undefined;
      if (rawArgs.length === 1 && first && typeof first.length === 'number' && first.length >= 6) {
        return [first[0], first[1], first[2], first[3], first[4], first[5]];
      }
      return null;
    };

    let textMatrix: number[] = [1, 0, 0, 1, 0, 0];
    let lineMatrix: number[] = [1, 0, 0, 1, 0, 0];

    for (let i = 0; i < opList.fnArray.length; i++) {
      const fn = opList.fnArray[i];
      const args = opList.argsArray[i];

      if (fn === OPS.save) {
        stack.push({
          ctm: [...state.ctm],
          fillRgb: [...state.fillRgb] as [number, number, number],
          strokeRgb: [...state.strokeRgb] as [number, number, number],
          isDashed: state.isDashed,
        });
        continue;
      }
      if (fn === OPS.restore) {
        state = stack.pop() ?? {
          ctm: [1, 0, 0, 1, 0, 0],
          fillRgb: [0, 0, 0],
          strokeRgb: [0, 0, 0],
          isDashed: false,
        };
        continue;
      }
      if (fn === OPS.transform) {
        const mat = unwrapMatrix(args);
        if (mat) state.ctm = multiplyMatrices(state.ctm, mat);
        continue;
      }
      if (fn === OPS.beginText) {
        textMatrix = [1, 0, 0, 1, 0, 0];
        lineMatrix = [1, 0, 0, 1, 0, 0];
        continue;
      }
      if (fn === OPS.setTextMatrix) {
        const mat = unwrapMatrix(args);
        if (mat) {
          textMatrix = mat;
          lineMatrix = [...mat];
        }
        continue;
      }
      if (fn === OPS.moveText && Array.isArray(args) && args.length >= 2) {
        lineMatrix = multiplyMatrices(lineMatrix, [1, 0, 0, 1, args[0], args[1]]);
        textMatrix = [...lineMatrix];
        continue;
      }
      if (fn === OPS.setDash && Array.isArray(args)) {
        const dashPattern = args[0];
        state.isDashed = Array.isArray(dashPattern) && dashPattern.length > 0;
        continue;
      }
      if (fn === OPS.setFillRGBColor && Array.isArray(args)) {
        const parsed = parseColorArgs(args);
        if (parsed) state.fillRgb = parsed;
        continue;
      }
      if (fn === OPS.setStrokeRGBColor && Array.isArray(args)) {
        const parsed = parseColorArgs(args);
        if (parsed) state.strokeRgb = parsed;
        continue;
      }
      if (fn === OPS.setFillGray && Array.isArray(args) && typeof args[0] === 'number') {
        const g = args[0] > 1 ? args[0] / 255 : args[0];
        state.fillRgb = [g, g, g];
        continue;
      }
      if (fn === OPS.setStrokeGray && Array.isArray(args) && typeof args[0] === 'number') {
        const g = args[0] > 1 ? args[0] / 255 : args[0];
        state.strokeRgb = [g, g, g];
        continue;
      }
      if ((fn === OPS.showText || fn === OPS.showSpacedText) && Array.isArray(args?.[0])) {
        if (isChromaticColor(state.fillRgb)) {
          const glyphs = args[0] as Array<{ unicode?: string } | number>;
          const runText = glyphs
            .map((g) => (typeof g === 'object' && g && typeof g.unicode === 'string' ? g.unicode : ''))
            .join('')
            .trim();
          if (runText.length > 0) {
            const combined = multiplyMatrices(state.ctm, textMatrix);
            coloredTextRuns.push({
              text: runText,
              color: rgbToHex(state.fillRgb),
              x: combined[4],
              y: combined[5],
            });
          }
        }
        continue;
      }
      if (fn === OPS.rectangle && Array.isArray(args) && args.length >= 4) {
        recordRect(args[0], args[1], args[2], args[3]);
        continue;
      }
      if (fn === OPS.constructPath && Array.isArray(args) && args.length >= 2) {
        // pdfjs-dist v5/v6 format: [paintOp, [Float32Array...], Float32Array|number[] [minX, minY, maxX, maxY]]
        const bounds = args[2] as ArrayLike<number> | undefined;
        if (typeof args[0] === 'number' && bounds && typeof bounds.length === 'number' && bounds.length === 4) {
          const paintOp = args[0];
          const minX = bounds[0];
          const minY = bounds[1];
          const maxX = bounds[2];
          const maxY = bounds[3];
          if (paintOp === OPS.stroke || paintOp === OPS.closeStroke) {
            recordBox(minX, minY, maxX, maxY, 'stroke');
          } else if (
            paintOp === OPS.fill ||
            paintOp === OPS.eoFill ||
            paintOp === OPS.fillStroke ||
            paintOp === OPS.eoFillStroke ||
            paintOp === OPS.closeFillStroke ||
            paintOp === OPS.closeEOFillStroke
          ) {
            recordBox(minX, minY, maxX, maxY, 'fill');
          }
          continue;
        }

        // Legacy pdfjs format: [pathOps[], coords[]]
        if (Array.isArray(args[0]) && Array.isArray(args[1])) {
          const pathOps: number[] = args[0];
          const coords: number[] = args[1];
          let ci = 0;
          let lastX = 0;
          let lastY = 0;
          for (const pOp of pathOps) {
            if (pOp === OPS.moveTo) {
              lastX = coords[ci++];
              lastY = coords[ci++];
            } else if (pOp === OPS.lineTo) {
              const nx = coords[ci++];
              const ny = coords[ci++];
              if (Math.abs(ny - lastY) <= 1.5 && Math.abs(nx - lastX) > 10) {
                recordRect(Math.min(lastX, nx), lastY, Math.abs(nx - lastX), 1);
              }
              lastX = nx;
              lastY = ny;
            } else if (pOp === OPS.curveTo) {
              ci += 6;
            } else if (pOp === OPS.curveTo2 || pOp === OPS.curveTo3) {
              ci += 4;
            } else if (pOp === OPS.rectangle) {
              const rx = coords[ci++];
              const ry = coords[ci++];
              const rw = coords[ci++];
              const rh = coords[ci++];
              recordRect(rx, ry, rw, rh);
            }
          }
        }
        continue;
      }

      if (fn !== OPS.paintImageXObject && fn !== OPS.paintInlineImageXObject) continue;
      const arg = args?.[0];
      if (!arg) continue;

      if (typeof arg === 'string') {
        if (seenNames.has(arg)) continue;
        seenNames.add(arg);
      }

      try {
        const ctm = state.ctm;
        const drawW = Math.hypot(ctm[0], ctm[1]);
        const drawH = Math.hypot(ctm[2], ctm[3]);
        const imgX = Math.min(ctm[4], ctm[4] + ctm[0]);
        const yA = ctm[5];
        const yB = ctm[5] + ctm[3];
        const yTop = Math.max(yA, yB);
        const yBottom = Math.min(yA, yB);

        // Skip tiny 1px spacer/rule images
        if (drawW < 18 || drawH < 14) continue;

        let imgObj: { width: number; height: number; data?: Uint8ClampedArray; bitmap?: ImageBitmap } | null = null;
        if (typeof arg === 'string') {
          try {
            imgObj = page.objs.has(arg)
              ? page.objs.get(arg)
              : page.commonObjs.has(arg)
              ? page.commonObjs.get(arg)
              : null;
          } catch {
            imgObj = null;
          }
        } else if (typeof arg === 'object' && arg.width && arg.height) {
          imgObj = arg;
        }

        let finalCanvas: HTMLCanvasElement | null = null;
        let pixelW = 0;
        let pixelH = 0;

        // Primary path: read directly from pdf.js XObject bitmap/pixel buffer when still attached
        if (imgObj && imgObj.width >= 32 && imgObj.height >= 24) {
          try {
            const rawCanvas = document.createElement('canvas');
            rawCanvas.width = imgObj.width;
            rawCanvas.height = imgObj.height;
            const rawCtx = rawCanvas.getContext('2d');
            let drawn = false;
            if (rawCtx) {
              if (imgObj.bitmap && imgObj.bitmap.width > 0 && imgObj.bitmap.height > 0) {
                rawCtx.drawImage(imgObj.bitmap, 0, 0);
                drawn = true;
              } else if (imgObj.data) {
                const pixelCount = imgObj.width * imgObj.height;
                const rgba = new Uint8ClampedArray(pixelCount * 4);
                if (imgObj.data.length === pixelCount * 4) {
                  rgba.set(imgObj.data);
                  drawn = true;
                } else if (imgObj.data.length === pixelCount * 3) {
                  for (let p = 0, q = 0; p < imgObj.data.length; p += 3, q += 4) {
                    rgba[q] = imgObj.data[p];
                    rgba[q + 1] = imgObj.data[p + 1];
                    rgba[q + 2] = imgObj.data[p + 2];
                    rgba[q + 3] = 255;
                  }
                  drawn = true;
                } else if (imgObj.data.length === pixelCount) {
                  for (let p = 0, q = 0; p < imgObj.data.length; p++, q += 4) {
                    rgba[q] = imgObj.data[p];
                    rgba[q + 1] = imgObj.data[p];
                    rgba[q + 2] = imgObj.data[p];
                    rgba[q + 3] = 255;
                  }
                  drawn = true;
                }
                if (drawn) {
                  rawCtx.putImageData(new ImageData(rgba, imgObj.width, imgObj.height), 0, 0);
                }
              }
            }

            if (drawn) {
              const flipX = ctm[0] < 0;
              const flipY = ctm[3] < 0;
              if (flipX || flipY) {
                const flipped = document.createElement('canvas');
                flipped.width = imgObj.width;
                flipped.height = imgObj.height;
                const fCtx = flipped.getContext('2d');
                if (fCtx) {
                  fCtx.translate(flipX ? imgObj.width : 0, flipY ? imgObj.height : 0);
                  fCtx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
                  fCtx.drawImage(rawCanvas, 0, 0);
                  finalCanvas = flipped;
                }
              } else {
                finalCanvas = rawCanvas;
              }
              pixelW = imgObj.width;
              pixelH = imgObj.height;
            }
          } catch {
            // Fall through to rendered page canvas crop (e.g. detached ImageBitmap in pdfjs v5)
            finalCanvas = null;
          }
        }

        // Resilient fallback: crop exact CTM bounding box from the rendered high-res page canvas
        // This recovers page-local images whose ImageBitmaps pdf.js releases immediately after render,
        // and preserves any PDF clipping masks/transforms automatically.
        if (!finalCanvas && renderFallback && renderFallback.canvas.width > 0 && renderFallback.canvas.height > 0) {
          const { canvas: srcCanvas, scale: rScale } = renderFallback;
          const pdfLeft = Math.max(0, imgX);
          const pdfRight = Math.min(pageWidth, imgX + drawW);
          const pdfTop = Math.min(pageHeight, yTop);
          const pdfBottom = Math.max(0, yBottom);
          const sx = Math.max(0, Math.floor(pdfLeft * rScale));
          const sy = Math.max(0, Math.floor((pageHeight - pdfTop) * rScale));
          const sw = Math.min(srcCanvas.width - sx, Math.max(1, Math.ceil((pdfRight - pdfLeft) * rScale)));
          const sh = Math.min(srcCanvas.height - sy, Math.max(1, Math.ceil((pdfTop - pdfBottom) * rScale)));
          if (sw >= 24 && sh >= 20) {
            const cropCanvas = document.createElement('canvas');
            cropCanvas.width = sw;
            cropCanvas.height = sh;
            const cropCtx = cropCanvas.getContext('2d');
            if (cropCtx) {
              cropCtx.drawImage(srcCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
              finalCanvas = cropCanvas;
              pixelW = sw;
              pixelH = sh;
            }
          }
        }

        if (!finalCanvas) continue;

        const dataUrl = finalCanvas.toDataURL('image/png');
        const idx = startIndex + assets.length + 1;
        const assetId = `fig_p${pageNumber}_${idx}.png`;

        assets.push({
          id: assetId,
          name: `Page ${pageNumber} Figure ${idx}`,
          mimeType: 'image/png',
          dataUrl,
          width: pixelW || Math.round(drawW),
          height: pixelH || Math.round(drawH),
          pageNumber,
        });

        spatialImages.push({
          assetId,
          x: imgX,
          yTop,
          yBottom,
          width: drawW || pixelW,
          height: drawH || pixelH,
        });
      } catch {
        // Isolate per-image failures so remaining images on the page still extract
      }
    }
  } catch {
    // Best-effort embedded graphics extraction
  }

  const mergedEdges = mergeCollinearEdges(rawEdges);
  const assembledBoxes = [...directBoxes, ...assembleBoxesFromEdges(mergedEdges)];
  const verticalRules: SpatialVerticalRule[] = mergedEdges
    .filter((e) => e.orientation === 'v' && e.y2 - e.y1 >= 40)
    .map((e) => ({
      x: (e.x1 + e.x2) / 2,
      yBottom: e.y1,
      yTop: e.y2,
      color: e.color,
    }));

  // Filter out horizontal rules that belong to a detected box's top/bottom border
  const rules = rawRules.filter((r) => {
    if (r.kind !== 'rule') return true;
    const isBoxBorder = assembledBoxes.some(
      (b) =>
        (Math.abs(r.y - b.yTop) <= 6 || Math.abs(r.y - b.yBottom) <= 6) &&
        r.x >= b.x - 16 &&
        r.x + r.width <= b.x + b.width + 16
    );
    return !isBoxBorder;
  });

  return { assets, spatialImages, rules, boxes: assembledBoxes, verticalRules, coloredTextRuns };
}

/**
 * Inspects rendered PDF font objects via page.commonObjs to determine true bold/italic flags.
 */
function inspectPdfFontStyle(
  page: pdfjsLib.PDFPageProxy,
  fontName: string
): { isBold: boolean; isItalic: boolean } {
  let realName = fontName;
  let objBold = false;
  let objItalic = false;

  try {
    if (page.commonObjs.has(fontName)) {
      const fontObj = page.commonObjs.get(fontName) as {
        name?: string;
        bold?: boolean;
        black?: boolean;
        italic?: boolean;
      } | null;
      if (fontObj) {
        if (fontObj.name) realName = `${fontName} ${fontObj.name}`;
        objBold = Boolean(fontObj.bold || fontObj.black);
        objItalic = Boolean(fontObj.italic);
      }
    }
  } catch {
    // Fallback to fontName heuristics
  }

  const lower = realName.toLowerCase();
  const isBold =
    objBold ||
    lower.includes('bold') ||
    lower.includes('black') ||
    lower.includes('heavy') ||
    lower.includes('semibold') ||
    lower.includes('demi') ||
    /[+-]b\b/.test(lower);
  const isItalic =
    objItalic || lower.includes('italic') || lower.includes('oblique');

  return { isBold, isItalic };
}

/**
 * Extracts 2D spatial layout (columns, tables, key-value grids, rules, bold/italic fonts,
 * and positioned embedded images) from a PDF locally in the browser using pdf.js.
 */
async function ingestPdfLocally(
  file: File,
  onProgress?: (p: ExtractionProgress) => void
): Promise<{
  title: string;
  markdown: string;
  latex: string;
  assets: DocumentAsset[];
  pageCountEstimate: number;
  base64: string;
  spatialSummary: string;
  assetDetails: {
    id: string;
    width: number;
    height: number;
    widthPercent: number;
    yPosition: string;
  }[];
}> {
  onProgress?.({ stage: 'reading', label: 'Reading PDF pages, tables, and font metadata...', percent: 18 });
  const arrayBuffer = await file.arrayBuffer();
  const base64 = arrayBufferToBase64(arrayBuffer);

  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(arrayBuffer),
    fontExtraProperties: true,
  });
  const pdf = await loadingTask.promise;
  const pageCount = pdf.numPages;

  const assets: DocumentAsset[] = [];
  const spatialPages: SpatialPageData[] = [];
  const assetDetails: {
    id: string;
    width: number;
    height: number;
    widthPercent: number;
    yPosition: string;
  }[] = [];

  for (let p = 1; p <= pageCount; p++) {
    onProgress?.({
      stage: 'assets',
      label: `Analyzing page ${p} of ${pageCount} layout & embedded images...`,
      percent: 20 + Math.round((p / pageCount) * 45),
    });

    const page = await pdf.getPage(p);
    const viewport = page.getViewport({ scale: 1.0 });

    // Render to high-res offscreen canvas so pdf.js hydrates fonts/objects and provides a crisp crop fallback
    const renderScale = Math.min(
      2.0,
      1600 / Math.max(viewport.width, 1),
      2200 / Math.max(viewport.height, 1)
    );
    const renderViewport = page.getViewport({ scale: renderScale });
    const scratchCanvas = document.createElement('canvas');
    scratchCanvas.width = Math.round(renderViewport.width);
    scratchCanvas.height = Math.round(renderViewport.height);
    const scratchCtx = scratchCanvas.getContext('2d');
    if (scratchCtx) {
      try {
        await page.render({ canvasContext: scratchCtx, viewport: renderViewport, canvas: scratchCanvas }).promise;
      } catch {
        // Non-fatal render hydration error
      }
    }

    const {
      assets: pageAssets,
      spatialImages,
      rules,
      boxes,
      verticalRules,
      coloredTextRuns,
    } = await extractGraphicsAndImagesFromPdfPage(
      page,
      p,
      viewport.width,
      viewport.height,
      assets.length,
      scratchCtx ? { canvas: scratchCanvas, scale: renderScale } : undefined
    );
    assets.push(...pageAssets);

    for (const si of spatialImages) {
      const matchedAsset = pageAssets.find((a) => a.id === si.assetId);
      const yMid = (si.yTop + si.yBottom) / 2;
      const isTopRightCorner =
        si.x + si.width >= viewport.width - 12 &&
        si.yTop >= viewport.height - 12 &&
        si.width <= viewport.width * 0.45 &&
        si.height <= viewport.height * 0.35;
      const isBottomBanner =
        si.width >= viewport.width * 0.9 &&
        si.yBottom <= 14 &&
        si.height <= viewport.height * 0.25;
      const role = isTopRightCorner
        ? 'top-right corner decoration'
        : isBottomBanner
        ? 'bottom page footer banner'
        : si.width < viewport.width * 0.5 && si.x < viewport.width * 0.25
        ? 'left-column illustration'
        : yMid > viewport.height * 0.72
        ? 'top'
        : yMid > viewport.height * 0.4
        ? 'middle'
        : 'bottom';
      assetDetails.push({
        id: si.assetId,
        width: matchedAsset?.width ?? Math.round(si.width),
        height: matchedAsset?.height ?? Math.round(si.height),
        widthPercent: Math.round((si.width / viewport.width) * 100),
        yPosition: `page ${p} ${role} (x=${Math.round(si.x)}, y=${Math.round(si.yBottom)}..${Math.round(si.yTop)})`,
      });
    }

    const textContent = await page.getTextContent();
    const styleValues = Object.values(textContent.styles ?? {});
    const sansCount = styleValues.filter((s) =>
      (s.fontFamily || '').toLowerCase().includes('sans')
    ).length;
    const preferSansSerif = sansCount >= Math.max(1, Math.ceil(styleValues.length * 0.5));

    const fontCache = new Map<string, { isBold: boolean; isItalic: boolean }>();
    const rawItems = textContent.items.filter(
      (item): item is Extract<(typeof textContent.items)[number], { str: string }> =>
        'str' in item && typeof item.str === 'string' && item.str.trim().length > 0
    );

    const remainingColorRuns = [...coloredTextRuns];

    const spatialItems: SpatialTextItem[] = rawItems.map((item) => {
      let fStyle = fontCache.get(item.fontName);
      if (!fStyle) {
        fStyle = inspectPdfFontStyle(page, item.fontName);
        fontCache.set(item.fontName, fStyle);
      }
      const fontSize = Math.round(Math.hypot(item.transform[0], item.transform[1]) * 10) / 10 || 10;
      const itemX = item.transform[4];
      const itemY = item.transform[5];
      const itemW = item.width || item.str.length * fontSize * 0.48;
      const trimmedStr = item.str.trim();
      let color: string | undefined;
      // 1. Prefer exact text + matching baseline/x position
      let cIdx = remainingColorRuns.findIndex(
        (r) =>
          r.text === trimmedStr &&
          (r.y === undefined ||
            (Math.abs(r.y - itemY) <= 6 && (r.x === undefined || Math.abs(r.x - itemX) <= 24)))
      );
      // 2. Fallback for multi-character exact runs when coordinates differ slightly
      if (cIdx === -1 && trimmedStr.length >= 2) {
        cIdx = remainingColorRuns.findIndex(
          (r) =>
            r.text === trimmedStr &&
            (r.y === undefined || Number.isNaN(r.y) || Math.abs(r.y - itemY) <= 14)
        );
      }
      if (cIdx !== -1) {
        color = remainingColorRuns[cIdx].color;
        remainingColorRuns.splice(cIdx, 1);
      } else {
        // 3. Coordinate-accurate match for glyph-by-glyph or word-by-word showText PDFs (e.g. Google Docs)
        const spanMatches = coloredTextRuns.filter(
          (r) =>
            r.x !== undefined &&
            r.y !== undefined &&
            !Number.isNaN(r.x) &&
            !Number.isNaN(r.y) &&
            Math.abs(r.y - itemY) <= 4.5 &&
            r.x >= itemX - 5 &&
            r.x <= itemX + Math.max(itemW, 6) + 6 &&
            trimmedStr.includes(r.text)
        );
        if (spanMatches.length > 0) {
          spanMatches.sort(
            (a, b) =>
              Math.abs((a.y ?? 0) - itemY) +
              Math.abs((a.x ?? 0) - itemX) * 0.25 -
              (Math.abs((b.y ?? 0) - itemY) + Math.abs((b.x ?? 0) - itemX) * 0.25)
          );
          color = spanMatches[0].color;
        }
      }

      return {
        str: item.str,
        x: itemX,
        y: itemY,
        width: itemW,
        fontSize,
        isBold: fStyle.isBold,
        isItalic: fStyle.isItalic,
        color,
      };
    });

    // If a PDF page is a pure scan with almost no text and no XObjects, preserve the page visually
    if (spatialItems.length < 2 && spatialImages.length === 0 && scratchCtx) {
      const scanUrl = scratchCanvas.toDataURL('image/png');
      const scanAsset: DocumentAsset = {
        id: `page_${p}_scan.png`,
        name: `Page ${p} Visual Capture`,
        mimeType: 'image/png',
        dataUrl: scanUrl,
        width: scratchCanvas.width,
        height: scratchCanvas.height,
        pageNumber: p,
        caption: `Page ${p} original visual layout`,
      };
      assets.push(scanAsset);
      spatialImages.push({
        assetId: scanAsset.id,
        x: 0,
        yTop: viewport.height,
        yBottom: 0,
        width: viewport.width * 0.9,
        height: viewport.height * 0.9,
        caption: scanAsset.caption,
      });
    }

    spatialPages.push({
      pageNumber: p,
      width: viewport.width,
      height: viewport.height,
      items: spatialItems,
      images: spatialImages,
      rules,
      boxes,
      verticalRules,
      preferSansSerif,
    });
  }

  onProgress?.({ stage: 'formatting', label: 'Reconstructing tables, columns, and LaTeX source...', percent: 76 });

  const fallbackTitle = file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ');
  const { latex, detectedTitle, spatialSummary } = buildLatexFromSpatialPages(
    spatialPages,
    fallbackTitle
  );
  const markdown = latexToMarkdown(latex);

  return {
    title: detectedTitle,
    markdown,
    latex,
    assets,
    pageCountEstimate: pageCount,
    base64,
    spatialSummary,
    assetDetails,
  };
}

/**
 * Full document ingestion entry point:
 * 1. Extracts 2D layout, tables, formatting & ALL embedded images locally in the browser
 * 2. Optionally calls server-side /api/convert-document for Gemini multimodal layout reconstruction
 */
export async function ingestUploadedDocument(
  file: File,
  options: { useAiReconstruction: boolean; onProgress?: (p: ExtractionProgress) => void }
): Promise<{ project: DocumentProject; aiNote?: string }> {
  const lower = file.name.toLowerCase();
  const isPdf = lower.endsWith('.pdf') || file.type === 'application/pdf';
  const isDocx =
    lower.endsWith('.docx') ||
    file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

  if (!isPdf && !isDocx) {
    throw new Error('Please upload a PDF (.pdf) or Word (.docx) document.');
  }

  if (file.size > 20 * 1024 * 1024) {
    throw new Error('File exceeds the 20 MB maximum size limit.');
  }

  let title = file.name.replace(/\.[^.]+$/, '');
  let markdown = '';
  let latex = '';
  let assets: DocumentAsset[] = [];
  let pageCountEstimate = 1;
  let pdfBase64: string | undefined;
  let spatialSummary = '';
  let assetDetails: {
    id: string;
    width: number;
    height: number;
    widthPercent: number;
    yPosition: string;
  }[] = [];

  if (isDocx) {
    const res = await ingestDocxLocally(file, options.onProgress);
    title = res.title;
    markdown = res.markdown;
    latex = res.latex;
    assets = res.assets;
    pageCountEstimate = res.pageCountEstimate;
    spatialSummary = res.spatialSummary;
  } else {
    const res = await ingestPdfLocally(file, options.onProgress);
    title = res.title;
    markdown = res.markdown;
    latex = res.latex;
    assets = res.assets;
    pageCountEstimate = res.pageCountEstimate;
    pdfBase64 = res.base64;
    spatialSummary = res.spatialSummary;
    assetDetails = res.assetDetails;
  }

  let author = '';
  let date = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  let aiNote: string | undefined;

  if (options.useAiReconstruction) {
    options.onProgress?.({
      stage: 'enhancing',
      label: 'Refining tables, columns, and typography with AI...',
      percent: 88,
    });
    try {
      const resp = await fetch('/api/convert-document', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: file.name,
          mimeType: isPdf
            ? 'application/pdf'
            : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          fileBase64: isPdf ? pdfBase64 : undefined,
          extractedText: spatialSummary || markdown,
          assetIds: assets.map((a) => a.id),
          assetDetails,
        }),
      });

      const payload = (await resp.json()) as {
        title?: string;
        author?: string;
        date?: string;
        latex?: string;
        markdown?: string;
        error?: string;
      };

      if (resp.ok && payload.latex && payload.markdown) {
        title = payload.title || title;
        author = payload.author || author;
        date = payload.date || date;
        latex = payload.latex;
        markdown = payload.markdown;
      } else {
        aiNote = payload.error || 'Used local spatial browser extraction (AI refinement unavailable).';
      }
    } catch {
      aiNote = 'Used local spatial browser extraction (network unavailable for AI refinement).';
    }
  }

  if (!latex.trim() && markdown.trim()) latex = markdownToLatex(markdown);
  if (!markdown.trim() && latex.trim()) markdown = latexToMarkdown(latex);

  if (!latex.trim()) {
    latex = `\\documentclass[11pt]{article}\n\\title{${escapeLatexText(title)}}\n\\begin{document}\n\\maketitle\n\n\\end{document}\n`;
    markdown = latexToMarkdown(latex);
  }

  options.onProgress?.({ stage: 'done', label: 'Document ready in editor', percent: 100 });

  const project: DocumentProject = {
    id: `doc_${Date.now()}`,
    metadata: {
      title,
      author,
      date,
      sourceFileName: file.name,
      sourceFileType: isPdf ? 'pdf' : 'docx',
      pageCountEstimate,
      paperSize: 'letter',
      updatedAt: new Date().toISOString(),
    },
    activeMode: 'latex',
    latexSource: latex,
    markdownSource: markdown,
    assets,
    tags: [],
  };

  return { project, aiNote };
}

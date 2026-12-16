import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MAX_BASE64_BYTES = 20 * 1024 * 1024; // 20 MB cap
const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
  'text/html',
]);

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '26mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      aiAvailable: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
    });
  });

  /**
   * Server-side multimodal document reconstruction using Gemini (with automatic fallback on high-demand 503/429).
   * Preserves extracted image asset IDs while reconstructing high-fidelity LaTeX and Markdown.
   */
  app.post('/api/convert-document', async (req, res) => {
    try {
      const { filename, mimeType, fileBase64, extractedText, assetIds, assetDetails } = req.body ?? {};

      if (typeof filename !== 'string' || filename.trim().length === 0 || filename.length > 255) {
        res.status(400).json({ error: 'A valid filename is required.' });
        return;
      }

      if (typeof mimeType !== 'string' || !ALLOWED_MIME_TYPES.has(mimeType)) {
        res.status(400).json({ error: 'Unsupported document type. Upload a PDF or Word (.docx) file.' });
        return;
      }

      if (fileBase64 !== undefined && typeof fileBase64 !== 'string') {
        res.status(400).json({ error: 'Invalid file payload.' });
        return;
      }

      if (typeof fileBase64 === 'string' && Buffer.byteLength(fileBase64, 'utf8') > MAX_BASE64_BYTES * 1.4) {
        res.status(413).json({ error: 'File exceeds the 20 MB upload limit.' });
        return;
      }

      const safeAssetIds: string[] = Array.isArray(assetIds)
        ? assetIds.filter((id): id is string => typeof id === 'string' && /^[a-zA-Z0-9._-]+$/.test(id)).slice(0, 40)
        : [];

      const safeAssetDetails = Array.isArray(assetDetails)
        ? assetDetails
            .filter(
              (d): d is { id: string; width: number; height: number; widthPercent: number; yPosition: string } =>
                Boolean(d && typeof d.id === 'string' && /^[a-zA-Z0-9._-]+$/.test(d.id))
            )
            .slice(0, 40)
        : [];

      const safeExtractedText = typeof extractedText === 'string' ? extractedText.slice(0, 80000) : '';

      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error: 'Used local browser extraction (AI reconstruction is not configured).',
        });
        return;
      }

      const assetListDesc =
        safeAssetDetails.length > 0
          ? safeAssetDetails
              .map(
                (a) =>
                  `- ${a.id} (${a.width}x${a.height}px, spans ~${a.widthPercent}% of page width, position: ${a.yPosition})`
              )
              .join('\n')
          : safeAssetIds.join(', ');

      const assetInstruction =
        safeAssetIds.length > 0
          ? `The original document contains these extracted image assets:\n${assetListDesc}
You MUST preserve and embed EVERY relevant image on its exact page, at its EXACT visual position and relative width from the original document (match each asset ID by its page, pixel dimensions, and position — NEVER swap a wide banner with a small logo or corner graphic, NEVER omit an embedded graphic/decoration/illustration/footer banner, and include \\caption{...} ONLY if the original document actually has a caption):
- Top-right decorative corner graphics (flush with the top-right corner of a page, ~12-40% width):
\\begin{figure}[tr]
  \\raggedleft
  \\includegraphics[width=0.29\\textwidth]{ASSET_ID}
\\end{figure}
  (In Markdown: \`![](asset://ASSET_ID){width=29% pos=top-right}\`)
- Full-bleed bottom page footer banners (flush along the bottom edge of a page, ~95-100% width):
\\begin{figure}[b!]
  \\centering
  \\includegraphics[width=1.00\\textwidth]{ASSET_ID}
\\end{figure}
  (In Markdown: \`![](asset://ASSET_ID){width=100% pos=bottom-banner}\`)
- Inline full-width banners (~85-100% width inside content flow):
\\begin{figure}[h]
  \\centering
  \\includegraphics[width=1.00\\textwidth]{ASSET_ID}
\\end{figure}
- Side-by-side illustration + text (e.g. a product image on the left with headings and paragraphs on the right): wrap in paired \\begin{minipage}[t]{0.42\\textwidth} ... \\end{minipage}\\hfill\\begin{minipage}[t]{0.54\\textwidth} ... \\end{minipage} (and in Markdown: \`:::columns[42]\` ... \`:::right\` ... \`:::\`).
- Small logos inside a right-hand boxed card: place inside the right \\begin{minipage} using \\begin{center}\\includegraphics[width=0.25\\textwidth]{ASSET_ID}\\end{center}.
- In Markdown, embed inline images using: ![](asset://ASSET_ID){width=100%} (or matching width%).`
          : 'If no embedded image assets were provided, do not invent fake image URLs.';

      const promptText = `You are a precision document typesetting engineer reconstructing a real-world PDF or Word document ("${filename.replace(/["\r\n]/g, '')}") into BOTH faithful LaTeX source code and equivalent Markdown source code.

${assetInstruction}

CRITICAL LAYOUT, BOX, COLOR & TABLE RULES:
1. Inspect the visual layout carefully. If the document is a brochure, flyer, coupon, voucher, business form, hotel folio, invoice, receipt, or statement WITHOUT an academic paper title block, DO NOT invent \\title/\\maketitle — start directly with the document's actual top elements. Preserve multi-page boundaries with \\newpage (LaTeX) / <!-- pagebreak --> (Markdown), placing each page's top-right corner graphic at the start of that page and its bottom footer banner at the end of that page.
2. If the original document uses clean sans-serif typography, include \\renewcommand{\\familydefault}{\\sfdefault} in the LaTeX preamble and \`font: sans\` in the Markdown frontmatter.
3. OUTER DASHED OR SOLID FRAMES (coupons, vouchers, bordered forms):
   - Wrap ONLY the content inside the border in \\begin{tcolorbox}[colframe=#HEXCOLOR, dashed] ... \\end{tcolorbox} (or \`solid\`). Place any footnotes, helpline numbers, or legal disclaimers that sit BELOW the border AFTER \\end{tcolorbox}!
   - In Markdown, wrap the same inner content in \`:::box[dashed #HEXCOLOR]\` ... \`:::\`.
4. SIDE-BY-SIDE 2-COLUMN SECTIONS, BROCHURE IMAGE+TEXT COLUMNS & BORDERED LOGO CARDS:
   - For unboxed side-by-side brochure layouts (e.g. product illustration on the left + heading/paragraphs on the right), use paired unboxed minipages:
     \\begin{minipage}[t]{0.42\\textwidth}
     \\includegraphics[width=1.00\\textwidth]{ILLUSTRATION_ASSET_ID}
     \\end{minipage}\\hfill
     \\begin{minipage}[t]{0.54\\textwidth}
     \\subsection*{Heading}
     Paragraph text...

     \\textcolor[HTML]{E01B84}{\\textbf{Subheading}}

     Second paragraph...
     \\end{minipage}
   - For dealer address on left + bordered logo/name box on right, use \\fcolorbox{#bcbcbc}{white}{\\begin{minipage}[t]{0.36\\textwidth} ... \\end{minipage}} (Markdown: \`:::columns[58]\` ... \`:::right[boxed #bcbcbc]\` ... \`:::\`).
5. COLORED TEXT & DISPLAY/CALLOUT SIZES:
   - ALWAYS preserve colored text using \\textcolor[HTML]{HEX6}{...} in LaTeX (e.g. \\textcolor[HTML]{283592}{Product Brochure}, \\textcolor[HTML]{E01B84}{September 04, 20XX}, \\textcolor[HTML]{6D64E8}{\\textbf{Your Company}}, \\textcolor[HTML]{FF0000}{\\textbf{15\\%}}) and \`[text]{color=#hex6}\` in Markdown! Prefer \\textcolor[HTML]{HEX6}{...} over bare \\color{...}.
   - Preserve huge hero display titles (~28-40pt, like "Product Brochure") using \`{\\Huge \\textcolor[HTML]{HEX6}{Title}}\`.
   - Preserve large brand headers or callout rows (like "Your Company" or Member Discount / Expiration Date) using \`{\\Large ...}\` or \`{\\large ...}\` with exact inline \\textbf{...} and regular text (NOT \\section*). Use \\section*{...} for major black section headings (like "Product Overview", "Details") and \\subsection*{...} for secondary headings (like "Lorem ipsum", "Dolor sit").
   - Preserve small legal disclaimers/fine print using \`{\\footnotesize ...}\`.
6. ORDERED & UNORDERED LISTS:
   - Use \\begin{enumerate} ... \\item \\textbf{Lead} rest... \\end{enumerate} for numbered steps (1., 2., 3.) and \\begin{itemize} for bullets. NEVER collapse numbered steps into a single paragraph!
7. TABLES, KEY-VALUE GRIDS & BORDERED MULTI-COLUMN RESUMES/FORMS:
   - Preserve multi-column key-value headers as borderless \\begin{tabular}{l l l l} (no \\toprule/\\hline).
   - Preserve EVERY financial/data table with exact right-aligned numeric columns (\\begin{tabular}{l l l r}), \\toprule, \\midrule, \\bottomrule, \\rowcolor{tableband} on shaded rows, and \\multicolumn{N}{l}{\\textbf{Section}} for section subheaders.
   - For BORDERED 2-COLUMN GRIDS (such as boxed resumes or forms with outer borders, a continuous vertical column divider, and horizontal dividers inside only one column):
     * Use \\begin{tabular}{|p{0.33\\textwidth}|p{0.67\\textwidth}|} (matching the visual column proportions) with \\hline at top and bottom.
     * Use \\cline{1-1} ONLY where a horizontal line stops at the vertical column divider, and use \\multirow{N}{*}{...} when the right column spans vertically beside multiple stacked rows in the left column (leaving the covered right-column cells empty on subsequent rows: \`\\textbf{Period 6} & \\\\\`).
     * For multi-column bulleted lists inside a cell (e.g. a 3-column coursework grid), nest a clean borderless \\begin{tabular}{p{0.31\\linewidth} p{0.31\\linewidth} p{0.31\\linewidth}} with \\begin{itemize}\\item ...\\end{itemize} cells aligned row-by-row.
   - For centered top-of-page names/headers above contact links, use:
     \\begin{center}
     {\\Large \\textbf{Full Name}} \\\\
     {\\small \\href{mailto:email@example.com}{email@example.com} \\textbullet\\ (555)-123-4567 \\textbullet\\ \\href{https://...}{https://...}}
     \\end{center}
8. Preserve horizontal dividers (\\hrule / ---), centered bottom footers (\\begin{center}\\small ... \\end{center}), and every single character, number, date, phone number, address, and URL verbatim without summarizing or dropping lines.
9. Return strict JSON matching the requested schema.

${safeExtractedText ? `Reference 2D spatial extraction from the PDF:\n---\n${safeExtractedText}\n---` : ''}`;

      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

      // Attach PDF directly for multimodal visual layout understanding
      if (mimeType === 'application/pdf' && typeof fileBase64 === 'string' && fileBase64.length > 0) {
        parts.push({
          inlineData: {
            mimeType: 'application/pdf',
            data: fileBase64,
          },
        });
      }
      parts.push({ text: promptText });

      const requestConfig = {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING, description: 'Document title' },
            author: { type: Type.STRING, description: 'Document author or organization' },
            date: { type: Type.STRING, description: 'Document date if present' },
            latex: { type: Type.STRING, description: 'Complete compilable LaTeX document source' },
            markdown: { type: Type.STRING, description: 'Equivalent complete Markdown document source' },
          },
          required: ['title', 'latex', 'markdown'],
        },
      };

      const candidateModels = ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'];
      let response: Awaited<ReturnType<typeof ai.models.generateContent>> | null = null;
      let lastError: unknown = null;

      for (const modelName of candidateModels) {
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const modelConfig =
              modelName === 'gemini-4-hydrogen'
                ? { ...requestConfig, thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                : requestConfig;
            response = await ai.models.generateContent({
              model: modelName,
              contents: { parts },
              config: modelConfig,
            });
            if (response?.text?.trim()) break;
          } catch (modelErr) {
            lastError = modelErr;
            const msg = modelErr instanceof Error ? modelErr.message : String(modelErr);
            const isTransient = /503|429|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded|not found|404/i.test(msg);
            const isRetryableBusy = /503|429|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded/i.test(msg);
            if (isRetryableBusy && attempt === 0) {
              await new Promise((resolve) => setTimeout(resolve, 1000));
              continue;
            }
            console.warn(
              `[/api/convert-document] model ${modelName} failed (${isTransient ? 'trying fallback' : 'fatal'}):`,
              msg.slice(0, 220)
            );
            if (!isTransient) {
              response = null;
              break;
            }
            break;
          }
        }
        if (response?.text?.trim()) break;
        const lastMsg = lastError instanceof Error ? lastError.message : String(lastError ?? '');
        if (lastMsg && !/503|429|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded|not found|404/i.test(lastMsg)) {
          break;
        }
      }

      if (!response || !response.text?.trim()) {
        throw lastError ?? new Error('AI reconstruction service is temporarily busy.');
      }

      const rawJson = response.text
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
      const parsed = JSON.parse(rawJson) as {
        title?: string;
        author?: string;
        date?: string;
        latex?: string;
        markdown?: string;
      };

      res.json({
        title: parsed.title || filename.replace(/\.[^.]+$/, ''),
        author: parsed.author || '',
        date: parsed.date || '',
        latex: parsed.latex || '',
        markdown: parsed.markdown || '',
      });
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Document conversion failed.';
      console.error('[/api/convert-document] error:', rawMsg);
      const isAuthErr = /PERMISSION_DENIED|API_KEY_INVALID|403|401/i.test(rawMsg);
      const isBusy = /503|429|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded/i.test(rawMsg);
      const friendlyMessage = isAuthErr
        ? 'AI refinement could not authenticate — check your Gemini API key in Settings > Secrets. Used local spatial layout extraction instead.'
        : isBusy
        ? 'AI refinement is temporarily experiencing high demand — used local spatial layout extraction instead.'
        : 'AI refinement was unavailable for this file — used local spatial layout extraction instead.';
      res.status(503).json({ error: friendlyMessage });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(__dirname, 'dist');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FolioTex server listening on http://localhost:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

import type {
  DocBlock,
  InlineSegment,
  SourceMode,
  TableAlignment,
  TableCellAst,
  TableRowMeta,
} from '../types/document';

export function sanitizeTagKey(input: string): string {
  const cleaned = input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return cleaned || 'custom_tag';
}

export function extractTagKeysFromSource(source: string): string[] {
  const seen = new Set<string>();
  const regex = /\{\{([a-zA-Z0-9_.-]+)\}\}/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(source)) !== null) {
    seen.add(match[1]);
  }
  return Array.from(seen);
}

export function mergeTemplateValues(source: string, values: Record<string, string>): string {
  return source.replace(/\{\{([a-zA-Z0-9_.-]+)\}\}/g, (full, key: string) => {
    const val = values[key];
    return val !== undefined && val !== '' ? val : full;
  });
}

export function detectDocumentFontStyle(source: string, mode: SourceMode): 'sans' | 'serif' {
  if (mode === 'latex') {
    return /\\sfdefault|\\usepackage\{helvet\}|\\usepackage\{sansmath\}/.test(source)
      ? 'sans'
      : 'serif';
  }
  return /^---\s*\n[\s\S]*?^font\s*:\s*["']?sans["']?/m.test(source) ? 'sans' : 'serif';
}

export function unescapeLatexText(text: string): string {
  return text
    .replace(/\\textbullet\b\s*/g, '\u2022 ')
    .replace(/\\bullet\b\s*/g, '\u2022 ')
    .replace(/\\textemdash\b/g, '\u2014')
    .replace(/\\textendash\b/g, '\u2013')
    .replace(/\\&/g, '&')
    .replace(/\\%/g, '%')
    .replace(/\\\$/g, '$')
    .replace(/\\_/g, '_')
    .replace(/\\#/g, '#')
    .replace(/\\\{/g, '{')
    .replace(/\\\}/g, '}')
    .replace(/\\quad\b/g, '  ')
    .replace(/\\qquad\b/g, '    ')
    .replace(/~/g, ' ')
    .replace(/---/g, '\u2014')
    .replace(/--/g, '\u2013');
}

export function escapeLatexText(text: string): string {
  const placeholders: string[] = [];
  const tokenized = text.replace(/\{\{[a-zA-Z0-9_.-]+\}\}/g, (m) => {
    const idx = placeholders.length;
    placeholders.push(m);
    return `\u0000TAG${idx}\u0000`;
  });

  const escaped = tokenized
    .replace(/\\/g, '\\textbackslash{}')
    .replace(/([&%$#_{}])/g, '\\$1');

  return escaped.replace(/\u0000TAG(\d+)\u0000/g, (_m, idx) => placeholders[Number(idx)] ?? '');
}

function findMatchingBrace(input: string, openIdx: number): number {
  let depth = 0;
  for (let i = openIdx; i < input.length; i++) {
    if (input[i] === '\\' && i + 1 < input.length) {
      i++;
      continue;
    }
    if (input[i] === '{') depth++;
    else if (input[i] === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function parseColumnWidthPercent(rawWidth: string): number | undefined {
  const s = rawWidth.trim();
  const rel = s.match(/([0-9.]+)\s*\\(?:textwidth|linewidth|columnwidth|hsize)/);
  if (rel) {
    const pct = Math.round(Number(rel[1]) * 100);
    return Number.isFinite(pct) && pct > 0 ? Math.max(8, Math.min(95, pct)) : undefined;
  }
  const inches = s.match(/([0-9.]+)\s*in\b/);
  if (inches) {
    const pct = Math.round((Number(inches[1]) / 6.8) * 100);
    return Number.isFinite(pct) && pct > 0 ? Math.max(8, Math.min(95, pct)) : undefined;
  }
  const cm = s.match(/([0-9.]+)\s*cm\b/);
  if (cm) {
    const pct = Math.round((Number(cm[1]) / 17.2) * 100);
    return Number.isFinite(pct) && pct > 0 ? Math.max(8, Math.min(95, pct)) : undefined;
  }
  const pt = s.match(/([0-9.]+)\s*pt\b/);
  if (pt) {
    const pct = Math.round((Number(pt[1]) / 490) * 100);
    return Number.isFinite(pct) && pct > 0 ? Math.max(8, Math.min(95, pct)) : undefined;
  }
  return undefined;
}

function parseLatexColumnSpec(spec: string): {
  alignments: TableAlignment[];
  columnWidths: (number | undefined)[];
  bordered: boolean;
} {
  const alignments: TableAlignment[] = [];
  const columnWidths: (number | undefined)[] = [];
  let xCount = 0;
  let explicitSum = 0;
  let bordered = false;
  let pendingAlign: TableAlignment | null = null;
  let i = 0;

  while (i < spec.length) {
    const ch = spec[i];
    if (ch === '|') {
      bordered = true;
      i++;
    } else if (ch === 'l') {
      alignments.push(pendingAlign ?? 'left');
      columnWidths.push(undefined);
      pendingAlign = null;
      i++;
    } else if (ch === 'c') {
      alignments.push(pendingAlign ?? 'center');
      columnWidths.push(undefined);
      pendingAlign = null;
      i++;
    } else if (ch === 'r') {
      alignments.push(pendingAlign ?? 'right');
      columnWidths.push(undefined);
      pendingAlign = null;
      i++;
    } else if (ch === 'X') {
      alignments.push(pendingAlign ?? 'left');
      columnWidths.push(-1); // mark as flexible X column
      xCount++;
      pendingAlign = null;
      i++;
    } else if (ch === 'p' || ch === 'm' || ch === 'b') {
      const braceIdx = spec.indexOf('{', i + 1);
      let wPct: number | undefined;
      if (braceIdx !== -1) {
        const end = findMatchingBrace(spec, braceIdx);
        if (end !== -1) {
          wPct = parseColumnWidthPercent(spec.slice(braceIdx + 1, end));
          i = end + 1;
        } else {
          i++;
        }
      } else {
        i++;
      }
      if (wPct !== undefined) explicitSum += wPct;
      alignments.push(pendingAlign ?? 'left');
      columnWidths.push(wPct);
      pendingAlign = null;
    } else if (ch === '@' || ch === '>' || ch === '<') {
      const braceIdx = spec.indexOf('{', i + 1);
      if (braceIdx !== -1) {
        const end = findMatchingBrace(spec, braceIdx);
        if (end !== -1) {
          if (ch === '>') {
            const mod = spec.slice(braceIdx + 1, end);
            if (/\\raggedleft\b/.test(mod)) pendingAlign = 'right';
            else if (/\\centering\b/.test(mod)) pendingAlign = 'center';
            else if (/\\raggedright\b/.test(mod)) pendingAlign = 'left';
          }
          i = end + 1;
        } else {
          i++;
        }
      } else {
        i++;
      }
    } else {
      i++;
    }
  }

  if (xCount > 0) {
    const remaining = Math.max(20, 100 - explicitSum);
    const perX = Math.round(remaining / xCount);
    for (let idx = 0; idx < columnWidths.length; idx++) {
      if (columnWidths[idx] === -1) columnWidths[idx] = perX;
    }
  }

  return { alignments, columnWidths, bordered };
}

/**
 * Parses LaTeX tabular column specs like "{|l l >{\raggedleft}X r|}" into TableAlignment[].
 */
export function parseLatexColumnAlignments(spec: string): TableAlignment[] {
  return parseLatexColumnSpec(spec).alignments;
}

function sanitizeSafeUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (/^(https?:\/\/|mailto:)/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

const NAMED_SAFE_COLORS: Record<string, string> = {
  red: '#dc2626',
  crimson: '#b91c1c',
  magenta: '#e01b84',
  pink: '#db2777',
  blue: '#2563eb',
  navy: '#1e3a8a',
  royalblue: '#396eba',
  indigo: '#4338ca',
  violet: '#6d28d9',
  cyan: '#0891b2',
  green: '#15803d',
  emerald: '#047857',
  olive: '#4d7c0f',
  lime: '#65a30d',
  orange: '#ea580c',
  amber: '#d97706',
  yellow: '#ca8a04',
  brown: '#92400e',
  purple: '#7e22ce',
  teal: '#0f766e',
  gray: '#64748b',
  grey: '#64748b',
  lightgray: '#bcbcbc',
  darkgray: '#334155',
  black: '#0f172a',
  white: '#ffffff',
};

export function resolveSafeColor(
  rawColor: string | undefined,
  colorMap?: Record<string, string>
): string | undefined {
  if (!rawColor) return undefined;
  const trimmed = rawColor.trim();
  if (!trimmed) return undefined;

  if (colorMap) {
    const mapped = colorMap[trimmed] ?? colorMap[trimmed.toLowerCase()];
    if (mapped) return mapped;
  }

  const withoutHash = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed;
  if (/^[0-9a-fA-F]{6}$/.test(withoutHash)) {
    return `#${withoutHash.toLowerCase()}`;
  }
  if (/^[0-9a-fA-F]{3}$/.test(withoutHash) && trimmed.startsWith('#')) {
    return `#${withoutHash.toLowerCase()}`;
  }

  // Handle LaTeX color mix syntax like "blue!70!black" or "gray!40" by taking base color
  const baseName = trimmed.split('!')[0].trim().toLowerCase();
  if (colorMap && colorMap[baseName]) {
    return colorMap[baseName];
  }
  return NAMED_SAFE_COLORS[baseName];
}

function extractLatexColorDefinitions(source: string): Record<string, string> {
  const map: Record<string, string> = {};
  const htmlRegex = /\\definecolor\{([^}]+)\}\{HTML\}\{([0-9a-fA-F]{6})\}/g;
  let m: RegExpExecArray | null;
  while ((m = htmlRegex.exec(source)) !== null) {
    const hex = `#${m[2].toLowerCase()}`;
    map[m[1].trim()] = hex;
    map[m[1].trim().toLowerCase()] = hex;
  }
  const rgbRegex = /\\definecolor\{([^}]+)\}\{RGB\}\{\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\}/g;
  while ((m = rgbRegex.exec(source)) !== null) {
    const toHex = (v: string) => Math.max(0, Math.min(255, Number(v) || 0)).toString(16).padStart(2, '0');
    const hex = `#${toHex(m[2])}${toHex(m[3])}${toHex(m[4])}`;
    map[m[1].trim()] = hex;
    map[m[1].trim().toLowerCase()] = hex;
  }
  return map;
}

export function parseInlineSegments(
  input: string,
  mode: SourceMode,
  colorMap?: Record<string, string>
): InlineSegment[] {
  const segments: InlineSegment[] = [];
  let i = 0;
  let buffer = '';

  const flushBuffer = () => {
    if (buffer.length > 0) {
      segments.push({
        type: 'text',
        text: mode === 'latex' ? unescapeLatexText(buffer) : buffer,
      });
      buffer = '';
    }
  };

  while (i < input.length) {
    // 1. Template tag: {{key}}
    if (input[i] === '{' && input[i + 1] === '{') {
      const end = input.indexOf('}}', i + 2);
      if (end !== -1) {
        const key = input.slice(i + 2, end).trim();
        if (/^[a-zA-Z0-9_.-]+$/.test(key)) {
          flushBuffer();
          segments.push({ type: 'tag', key, raw: input.slice(i, end + 2) });
          i = end + 2;
          continue;
        }
      }
    }

    // 2. Inline math: $...$ (not escaped \$ and not $$)
    if (input[i] === '$' && input[i + 1] !== '$' && (i === 0 || input[i - 1] !== '\\')) {
      let end = i + 1;
      while (end < input.length) {
        if (input[end] === '$' && input[end - 1] !== '\\') break;
        end++;
      }
      if (end < input.length && end > i + 1) {
        flushBuffer();
        segments.push({ type: 'math', tex: input.slice(i + 1, end).trim() });
        i = end + 1;
        continue;
      }
    }

    if (mode === 'latex') {
      if (input[i] === '\\' && i + 1 < input.length && /[&%$#_{}~]/.test(input[i + 1])) {
        buffer += input.slice(i, i + 2);
        i += 2;
        continue;
      }

      // Brace-scoped size/style/color group like {\Large ...}, {\bfseries ...}, {\color{magenta}...}, {\color[HTML]{E01B84}...}
      if (input[i] === '{' && input[i + 1] === '\\') {
        const closeBrace = findMatchingBrace(input, i);
        if (closeBrace !== -1) {
          const inner = input.slice(i + 1, closeBrace);
          const scopedCmd = inner.match(
            /^\\(?:(color)(?:\[([^\]]*)\])?\{([^}]*)\}\s*|(bfseries|itshape|small|footnotesize|scriptsize|normalsize|large|Large|LARGE|huge|Huge|centering|raggedright|raggedleft)\b\s*)/
          );
          if (scopedCmd) {
            flushBuffer();
            const rest = inner.slice(scopedCmd[0].length);
            if (scopedCmd[1] === 'color') {
              const model = (scopedCmd[2] || '').trim().toUpperCase();
              const rawColorArg = scopedCmd[3].trim();
              const safeColor =
                model === 'HTML'
                  ? resolveSafeColor(`#${rawColorArg.replace(/^#/, '')}`, colorMap)
                  : resolveSafeColor(rawColorArg, colorMap);
              const children = parseInlineSegments(rest, 'latex', colorMap);
              if (safeColor) {
                segments.push({ type: 'color', color: safeColor, children });
              } else {
                segments.push(...children);
              }
            } else {
              const cmdName = scopedCmd[4];
              if (cmdName === 'bfseries') {
                segments.push({ type: 'bold', children: parseInlineSegments(rest, 'latex', colorMap) });
              } else if (cmdName === 'itshape') {
                segments.push({ type: 'italic', children: parseInlineSegments(rest, 'latex', colorMap) });
              } else if (cmdName === 'LARGE' || cmdName === 'huge' || cmdName === 'Huge') {
                segments.push({
                  type: 'sized',
                  size: '2xl',
                  children: parseInlineSegments(rest, 'latex', colorMap),
                });
              } else if (cmdName === 'Large') {
                segments.push({
                  type: 'sized',
                  size: 'xl',
                  children: parseInlineSegments(rest, 'latex', colorMap),
                });
              } else if (cmdName === 'large') {
                segments.push({
                  type: 'sized',
                  size: 'lg',
                  children: parseInlineSegments(rest, 'latex', colorMap),
                });
              } else if (cmdName === 'small') {
                segments.push({
                  type: 'sized',
                  size: 'sm',
                  children: parseInlineSegments(rest, 'latex', colorMap),
                });
              } else if (cmdName === 'footnotesize' || cmdName === 'scriptsize') {
                segments.push({
                  type: 'sized',
                  size: 'xs',
                  children: parseInlineSegments(rest, 'latex', colorMap),
                });
              } else {
                segments.push(...parseInlineSegments(rest, 'latex', colorMap));
              }
            }
            i = closeBrace + 1;
            continue;
          }
        }
      }

      if (input[i] === '\\') {
        // Inline \includegraphics[...]{assetId}
        const imgMatch = input.slice(i).match(/^\\includegraphics(?:\[([^\]]*)\])?\{([^}]+)\}/);
        if (imgMatch) {
          flushBuffer();
          const widthMatch = imgMatch[1]?.match(/width\s*=\s*([0-9.]+)\\(?:textwidth|linewidth)/);
          const widthPercent = widthMatch ? Math.round(Number(widthMatch[1]) * 100) : undefined;
          segments.push({
            type: 'image',
            assetId: imgMatch[2].trim(),
            widthPercent,
          });
          i += imgMatch[0].length;
          continue;
        }

        // \textcolor[HTML]{FF0000}{inner} or \textcolor{red}{inner}
        const tcMatch = input.slice(i).match(/^\\textcolor(?:\[([^\]]*)\])?\s*\{/);
        if (tcMatch) {
          const model = (tcMatch[1] || '').trim().toUpperCase();
          const open1 = i + tcMatch[0].length - 1;
          const close1 = findMatchingBrace(input, open1);
          if (close1 !== -1) {
            const rawColorArg = input.slice(open1 + 1, close1).trim();
            const nextOpen = input.indexOf('{', close1 + 1);
            if (nextOpen !== -1 && input.slice(close1 + 1, nextOpen).trim() === '') {
              const close2 = findMatchingBrace(input, nextOpen);
              if (close2 !== -1) {
                flushBuffer();
                const inner = input.slice(nextOpen + 1, close2);
                const resolved =
                  model === 'HTML'
                    ? resolveSafeColor(`#${rawColorArg.replace(/^#/, '')}`, colorMap)
                    : resolveSafeColor(rawColorArg, colorMap);
                const children = parseInlineSegments(inner, 'latex', colorMap);
                if (resolved) {
                  segments.push({ type: 'color', color: resolved, children });
                } else {
                  segments.push(...children);
                }
                i = close2 + 1;
                continue;
              }
            }
          }
        }

        // Standalone \color[HTML]{HEX} or \color{magenta} applying to the rest of the current scope
        const colorDeclMatch = input.slice(i).match(/^\\color(?:\[([^\]]*)\])?\s*\{([^}]*)\}\s*/);
        if (colorDeclMatch) {
          flushBuffer();
          const model = (colorDeclMatch[1] || '').trim().toUpperCase();
          const rawColorArg = colorDeclMatch[2].trim();
          const resolved =
            model === 'HTML'
              ? resolveSafeColor(`#${rawColorArg.replace(/^#/, '')}`, colorMap)
              : resolveSafeColor(rawColorArg, colorMap);
          const rest = input.slice(i + colorDeclMatch[0].length);
          const children = parseInlineSegments(rest, 'latex', colorMap);
          if (resolved) {
            segments.push({ type: 'color', color: resolved, children });
          } else {
            segments.push(...children);
          }
          i = input.length;
          continue;
        }

        // \href{url}{inner}
        const hrefMatch = input.slice(i).match(/^\\href\s*\{/);
        if (hrefMatch) {
          const open1 = i + hrefMatch[0].length - 1;
          const close1 = findMatchingBrace(input, open1);
          if (close1 !== -1) {
            const rawUrl = input.slice(open1 + 1, close1).trim();
            const nextOpen = input.indexOf('{', close1 + 1);
            if (nextOpen !== -1 && input.slice(close1 + 1, nextOpen).trim() === '') {
              const close2 = findMatchingBrace(input, nextOpen);
              if (close2 !== -1) {
                flushBuffer();
                const inner = input.slice(nextOpen + 1, close2);
                const children = parseInlineSegments(inner, 'latex', colorMap);
                const safeUrl = sanitizeSafeUrl(rawUrl);
                if (safeUrl) {
                  segments.push({ type: 'link', url: safeUrl, children });
                } else {
                  segments.push(...children);
                }
                i = close2 + 1;
                continue;
              }
            }
          }
        }

        // \textbullet or \bullet
        const bulletMatch = input.slice(i).match(/^\\(?:textbullet|bullet)\b(?:\{\}|\\\s+)?\s*/);
        if (bulletMatch) {
          buffer += '\u2022 ';
          i += bulletMatch[0].length;
          continue;
        }

        // Single-arg formatting commands
        const cmdMatch = input.slice(i).match(/^\\(textbf|textit|emph|underline|texttt|url|text|textsuperscript)\s*\{/);
        if (cmdMatch) {
          const cmd = cmdMatch[1];
          const openIdx = i + cmdMatch[0].length - 1;
          const closeIdx = findMatchingBrace(input, openIdx);
          if (closeIdx !== -1) {
            flushBuffer();
            const inner = input.slice(openIdx + 1, closeIdx);
            if (cmd === 'textbf') {
              segments.push({ type: 'bold', children: parseInlineSegments(inner, 'latex', colorMap) });
            } else if (cmd === 'textit' || cmd === 'emph') {
              segments.push({ type: 'italic', children: parseInlineSegments(inner, 'latex', colorMap) });
            } else if (cmd === 'underline') {
              segments.push({ type: 'underline', children: parseInlineSegments(inner, 'latex', colorMap) });
            } else if (cmd === 'texttt') {
              segments.push({ type: 'code', text: unescapeLatexText(inner) });
            } else if (cmd === 'url') {
              const safeUrl = sanitizeSafeUrl(inner);
              if (safeUrl) {
                segments.push({ type: 'link', url: safeUrl, children: [{ type: 'text', text: inner }] });
              } else {
                segments.push({ type: 'text', text: inner });
              }
            } else {
              segments.push(...parseInlineSegments(inner, 'latex', colorMap));
            }
            i = closeIdx + 1;
            continue;
          }
        }

        // Line break \\ or \\[4pt]
        const lbMatch = input.slice(i).match(/^\\\\(?:\[[^\]]*\])?\s*/);
        if (lbMatch) {
          flushBuffer();
          segments.push({ type: 'line-break' });
          i += lbMatch[0].length;
          continue;
        }

        // Strip harmless inline LaTeX spacing/size/style directives cleanly
        const spaceCmd = input.slice(i).match(/^\\(vspace|hspace)\*?\s*\{[^}]*\}\s*/);
        if (spaceCmd) {
          i += spaceCmd[0].length;
          continue;
        }

        const simpleCmd = input
          .slice(i)
          .match(
            /^\\(noindent|centering|raggedright|raggedleft|newline|linebreak|small|footnotesize|scriptsize|normalsize|large|Large|LARGE|huge|Huge|bfseries|itshape|mdseries|par|medskip|bigskip|smallskip)\b\s*/
          );
        if (simpleCmd) {
          if (simpleCmd[1] === 'newline' || simpleCmd[1] === 'linebreak') {
            flushBuffer();
            segments.push({ type: 'line-break' });
          }
          i += simpleCmd[0].length;
          continue;
        }

        // LaTeX control space (\ ), thin/medium spaces (\,, \;, \:), and negative space (\!)
        if (input[i + 1] === ' ' || input[i + 1] === ',' || input[i + 1] === ';' || input[i + 1] === ':') {
          buffer += ' ';
          i += 2;
          continue;
        }
        if (input[i + 1] === '!') {
          i += 2;
          continue;
        }
      }
    } else {
      // Markdown inline syntax
      // Colored span: [text]{color=#ff0000} OR Markdown link: [label](url)
      if (input[i] === '[') {
        const closeBracket = input.indexOf(']', i + 1);
        if (closeBracket !== -1 && input.slice(closeBracket + 1).startsWith('{color=')) {
          const closeBrace = input.indexOf('}', closeBracket + 8);
          if (closeBrace !== -1) {
            const colorVal = resolveSafeColor(input.slice(closeBracket + 8, closeBrace));
            const inner = input.slice(i + 1, closeBracket);
            flushBuffer();
            const children = parseInlineSegments(inner, 'markdown');
            if (colorVal) {
              segments.push({ type: 'color', color: colorVal, children });
            } else {
              segments.push(...children);
            }
            i = closeBrace + 1;
            continue;
          }
        }
        if (closeBracket !== -1 && input[closeBracket + 1] === '(') {
          const closeParen = input.indexOf(')', closeBracket + 2);
          if (closeParen !== -1) {
            const rawUrl = input.slice(closeBracket + 2, closeParen).trim();
            const safeUrl = sanitizeSafeUrl(rawUrl);
            if (safeUrl) {
              const inner = input.slice(i + 1, closeBracket);
              flushBuffer();
              segments.push({
                type: 'link',
                url: safeUrl,
                children: parseInlineSegments(inner, 'markdown'),
              });
              i = closeParen + 1;
              continue;
            }
          }
        }
      }

      // Inline image: ![alt](asset://id){width=25%}
      if (input[i] === '!' && input[i + 1] === '[') {
        const mdImg = input.slice(i).match(/^!\[[^\]]*\]\(([^)]+)\)(?:\{width=(\d+)%\})?/);
        if (mdImg) {
          flushBuffer();
          segments.push({
            type: 'image',
            assetId: mdImg[1].trim().replace(/^asset:\/\//, ''),
            widthPercent: mdImg[2] ? Number(mdImg[2]) : undefined,
          });
          i += mdImg[0].length;
          continue;
        }
      }

      // Explicit line break via <br> or <br/> or trailing double-space + newline
      const brMatch = input.slice(i).match(/^(?:<br\s*\/?>|  \n)/i);
      if (brMatch) {
        flushBuffer();
        segments.push({ type: 'line-break' });
        i += brMatch[0].length;
        continue;
      }

      if (input[i] === '*' && input[i + 1] === '*') {
        const end = input.indexOf('**', i + 2);
        if (end !== -1) {
          flushBuffer();
          segments.push({
            type: 'bold',
            children: parseInlineSegments(input.slice(i + 2, end), 'markdown'),
          });
          i = end + 2;
          continue;
        }
      }

      if (input[i] === '*' && input[i + 1] !== '*') {
        const end = input.indexOf('*', i + 1);
        if (end !== -1 && end > i + 1) {
          flushBuffer();
          segments.push({
            type: 'italic',
            children: parseInlineSegments(input.slice(i + 1, end), 'markdown'),
          });
          i = end + 1;
          continue;
        }
      }

      if (input[i] === '`') {
        const end = input.indexOf('`', i + 1);
        if (end !== -1 && end > i + 1) {
          flushBuffer();
          segments.push({ type: 'code', text: input.slice(i + 1, end) });
          i = end + 1;
          continue;
        }
      }
    }

    buffer += input[i];
    i++;
  }

  flushBuffer();
  return segments;
}

export function segmentsToPlainText(segments: InlineSegment[]): string {
  return segments
    .map((seg) => {
      switch (seg.type) {
        case 'text':
          return seg.text;
        case 'code':
          return seg.text;
        case 'math':
          return `$${seg.tex}$`;
        case 'tag':
          return `{{${seg.key}}}`;
        case 'line-break':
          return '\n';
        case 'image':
          return '';
        case 'bold':
        case 'italic':
        case 'underline':
        case 'color':
        case 'link':
        case 'sized':
          return segmentsToPlainText(seg.children);
      }
    })
    .join('');
}

function segmentsToMarkdown(segments: InlineSegment[]): string {
  return segments
    .map((seg) => {
      switch (seg.type) {
        case 'text':
          return seg.text;
        case 'code':
          return `\`${seg.text}\``;
        case 'math':
          return `$${seg.tex}$`;
        case 'tag':
          return `{{${seg.key}}}`;
        case 'line-break':
          return '  \n';
        case 'image': {
          const widthAttr = seg.widthPercent ? `{width=${seg.widthPercent}%}` : '';
          return `![](asset://${seg.assetId})${widthAttr}`;
        }
        case 'bold':
          return `**${segmentsToMarkdown(seg.children)}**`;
        case 'italic':
          return `*${segmentsToMarkdown(seg.children)}*`;
        case 'underline':
          return `*${segmentsToMarkdown(seg.children)}*`;
        case 'color':
          return `[${segmentsToMarkdown(seg.children)}]{color=${seg.color}}`;
        case 'link':
          return `[${segmentsToMarkdown(seg.children)}](${seg.url})`;
        case 'sized':
          return segmentsToMarkdown(seg.children);
      }
    })
    .join('');
}

function segmentsToLatex(segments: InlineSegment[]): string {
  return segments
    .map((seg) => {
      switch (seg.type) {
        case 'text':
          return escapeLatexText(seg.text);
        case 'code':
          return `\\texttt{${escapeLatexText(seg.text)}}`;
        case 'math':
          return `$${seg.tex}$`;
        case 'tag':
          return `{{${seg.key}}}`;
        case 'line-break':
          return ' \\\\ ';
        case 'image': {
          const widthOpt = seg.widthPercent
            ? `[width=${(seg.widthPercent / 100).toFixed(2)}\\textwidth]`
            : '';
          return `\\includegraphics${widthOpt}{${seg.assetId}}`;
        }
        case 'bold':
          return `\\textbf{${segmentsToLatex(seg.children)}}`;
        case 'italic':
          return `\\textit{${segmentsToLatex(seg.children)}}`;
        case 'underline':
          return `\\underline{${segmentsToLatex(seg.children)}}`;
        case 'color': {
          const hex = seg.color.replace(/^#/, '').toUpperCase();
          if (/^[0-9A-F]{6}$/.test(hex)) {
            return `\\textcolor[HTML]{${hex}}{${segmentsToLatex(seg.children)}}`;
          }
          return `\\textcolor{${seg.color}}{${segmentsToLatex(seg.children)}}`;
        }
        case 'link':
          return `\\href{${seg.url}}{${segmentsToLatex(seg.children)}}`;
        case 'sized': {
          const cmd =
            seg.size === '2xl'
              ? '\\Huge '
              : seg.size === 'xl'
              ? '\\Large '
              : seg.size === 'lg'
              ? '\\large '
              : seg.size === 'xs'
              ? '\\footnotesize '
              : '\\small ';
          return `{${cmd}${segmentsToLatex(seg.children)}}`;
        }
      }
    })
    .join('');
}

function extractLatexMetaCommand(source: string, command: string): string {
  const regex = new RegExp(`\\\\${command}\\s*\\{`);
  const match = regex.exec(source);
  if (!match) return '';
  const openIdx = match.index + match[0].length - 1;
  const closeIdx = findMatchingBrace(source, openIdx);
  if (closeIdx === -1) return '';
  return unescapeLatexText(source.slice(openIdx + 1, closeIdx).trim());
}

function extractBraceGroup(input: string, startIdx: number): { content: string; nextIdx: number } | null {
  let idx = startIdx;
  while (idx < input.length && /\s/.test(input[idx])) idx++;
  if (input[idx] !== '{') return null;
  const closeIdx = findMatchingBrace(input, idx);
  if (closeIdx === -1) return null;
  return {
    content: input.slice(idx + 1, closeIdx),
    nextIdx: closeIdx + 1,
  };
}

function skipOptionalBracket(input: string, startIdx: number): number {
  let idx = startIdx;
  while (idx < input.length && /\s/.test(input[idx])) idx++;
  if (input[idx] !== '[') return startIdx;
  const closeIdx = input.indexOf(']', idx + 1);
  return closeIdx !== -1 ? closeIdx + 1 : startIdx;
}

/**
 * Splits a LaTeX tabular body into rows on depth-0 \\ (or \tabularnewline),
 * preserving nested {braces} and nested \begin{...}...\end{...} environments intact.
 */
function splitLatexTableRows(body: string): string[] {
  const rows: string[] = [];
  let braceDepth = 0;
  let envDepth = 0;
  let start = 0;
  let i = 0;

  while (i < body.length) {
    if (body[i] === '%' && (i === 0 || body[i - 1] !== '\\')) {
      const nl = body.indexOf('\n', i);
      if (nl === -1) break;
      i = nl + 1;
      continue;
    }

    if (body.startsWith('\\begin{', i)) {
      envDepth++;
      const endBrace = body.indexOf('}', i + 7);
      i = endBrace !== -1 ? endBrace + 1 : i + 7;
      continue;
    }
    if (body.startsWith('\\end{', i)) {
      envDepth = Math.max(0, envDepth - 1);
      const endBrace = body.indexOf('}', i + 5);
      i = endBrace !== -1 ? endBrace + 1 : i + 5;
      continue;
    }

    if (body[i] === '\\' && body[i + 1] === '\\' && braceDepth === 0 && envDepth === 0) {
      rows.push(body.slice(start, i));
      let next = i + 2;
      if (body[next] === '*') next++;
      const wsNext = next;
      while (next < body.length && (body[next] === ' ' || body[next] === '\t')) next++;
      if (body[next] === '[') {
        const closeBr = body.indexOf(']', next + 1);
        next = closeBr !== -1 ? closeBr + 1 : wsNext;
      } else {
        next = wsNext;
      }
      start = next;
      i = next;
      continue;
    }

    if (body.startsWith('\\tabularnewline', i) && braceDepth === 0 && envDepth === 0) {
      rows.push(body.slice(start, i));
      i += '\\tabularnewline'.length;
      start = i;
      continue;
    }

    if (body[i] === '\\' && i + 1 < body.length) {
      i += 2;
      continue;
    }

    if (body[i] === '{') braceDepth++;
    else if (body[i] === '}') braceDepth = Math.max(0, braceDepth - 1);
    i++;
  }

  if (start < body.length) {
    rows.push(body.slice(start));
  }
  return rows;
}

/**
 * Splits a LaTeX table row into cells on depth-0 unescaped &,
 * preserving nested {braces} and nested \begin{...}...\end{...} environments intact.
 */
function splitLatexTableCells(row: string): string[] {
  const cells: string[] = [];
  let braceDepth = 0;
  let envDepth = 0;
  let start = 0;
  let i = 0;

  while (i < row.length) {
    if (row.startsWith('\\begin{', i)) {
      envDepth++;
      const endBrace = row.indexOf('}', i + 7);
      i = endBrace !== -1 ? endBrace + 1 : i + 7;
      continue;
    }
    if (row.startsWith('\\end{', i)) {
      envDepth = Math.max(0, envDepth - 1);
      const endBrace = row.indexOf('}', i + 5);
      i = endBrace !== -1 ? endBrace + 1 : i + 5;
      continue;
    }

    if (row[i] === '&' && braceDepth === 0 && envDepth === 0) {
      cells.push(row.slice(start, i));
      start = i + 1;
      i++;
      continue;
    }

    if (row[i] === '\\' && i + 1 < row.length) {
      i += 2;
      continue;
    }

    if (row[i] === '{') braceDepth++;
    else if (row[i] === '}') braceDepth = Math.max(0, braceDepth - 1);
    i++;
  }

  cells.push(row.slice(start));
  return cells;
}

function blocksToPlainText(blocks: DocBlock[]): string {
  return blocks
    .map((b) => {
      switch (b.type) {
        case 'paragraph':
        case 'heading':
        case 'quote':
          return b.rawText;
        case 'list':
          return b.items.map((it) => it.rawText).join(' ');
        case 'table':
          return b.rawRows.map((r) => r.join(' ')).join(' ');
        case 'box':
          return blocksToPlainText(b.children);
        case 'columns':
          return `${blocksToPlainText(b.left)} ${blocksToPlainText(b.right)}`.trim();
        default:
          return '';
      }
    })
    .filter(Boolean)
    .join(' ');
}

/**
 * Parses a single LaTeX table cell, handling \multicolumn, \multirow,
 * and nested block environments (\begin{itemize}, \begin{tabularx}, \begin{tabular}, \begin{minipage}).
 */
function parseLatexTableCell(
  rawCell: string,
  defaultAlign: TableAlignment,
  lineNum: number,
  nextId: () => string,
  colorMap?: Record<string, string>
): TableCellAst {
  let content = rawCell.trim();
  let colSpan = 1;
  let rowSpan = 1;
  let align = defaultAlign;

  // Unwrap \multicolumn{N}{alignSpec}{content}
  const mcMatch = content.match(/^\\multicolumn\b/);
  if (mcMatch) {
    const countGrp = extractBraceGroup(content, mcMatch[0].length);
    const alignGrp = countGrp ? extractBraceGroup(content, countGrp.nextIdx) : null;
    const contentGrp = alignGrp ? extractBraceGroup(content, alignGrp.nextIdx) : null;
    if (countGrp && alignGrp && contentGrp) {
      colSpan = Math.max(1, Number(countGrp.content.trim()) || 1);
      const mcAligns = parseLatexColumnAlignments(alignGrp.content);
      align = mcAligns[0] ?? defaultAlign;
      content = contentGrp.content.trim();
    }
  }

  // Unwrap \multirow{N}{width}{content}
  const mrMatch = content.match(/^\\multirow\b/);
  if (mrMatch) {
    let cursor = skipOptionalBracket(content, mrMatch[0].length);
    const countGrp = extractBraceGroup(content, cursor);
    if (countGrp) {
      cursor = skipOptionalBracket(content, countGrp.nextIdx);
      const widthGrp = extractBraceGroup(content, cursor);
      if (widthGrp) {
        cursor = skipOptionalBracket(content, widthGrp.nextIdx);
        const contentGrp = extractBraceGroup(content, cursor);
        if (contentGrp) {
          rowSpan = Math.max(1, Math.round(Math.abs(Number(countGrp.content.trim()) || 1)));
          content = contentGrp.content.trim();
        }
      }
    }
  }

  // If cell contains nested block environments (lists, nested tables, minipages), parse recursively into DocBlock[]
  const hasNestedEnv =
    /\\begin\{(?:itemize|enumerate|tabular\*?|tabularx|longtable|minipage|center|tcolorbox)\}/.test(content);
  if (hasNestedEnv) {
    const normalized = content
      .replace(/\\par\b/g, '\n\n')
      .replace(
        /([^\n])(\\begin\{(?:itemize|enumerate|tabular\*?|tabularx|longtable|minipage|center|tcolorbox)\})/g,
        '$1\n$2'
      )
      .replace(
        /(\\end\{(?:itemize|enumerate|tabular\*?|tabularx|longtable|minipage|center|tcolorbox)\})([^\n])/g,
        '$1\n$2'
      );

    const childBlocks = parseLatexBodyLines(
      normalized.split('\n'),
      Math.max(0, lineNum - 1),
      colorMap ?? {},
      nextId
    );
    if (childBlocks.length > 0) {
      const plain = blocksToPlainText(childBlocks);
      return {
        segments: [{ type: 'text', text: plain }],
        blocks: childBlocks,
        rawText: plain,
        colSpan,
        rowSpan: rowSpan > 1 ? rowSpan : undefined,
        align,
      };
    }
  }

  const segments = parseInlineSegments(content, 'latex', colorMap);
  return {
    segments,
    rawText: segmentsToPlainText(segments),
    colSpan,
    rowSpan: rowSpan > 1 ? rowSpan : undefined,
    align,
  };
}

/**
 * Parses a LaTeX tabular/tabular* /tabularx/longtable body preserving alignments, column widths,
 * vertical borders (|), \multicolumn, \multirow, \cline{a-b}, \rowcolor shading, and nested cell environments.
 */
function parseLatexTableEnvironment(
  envName: string,
  envContent: string,
  lineNum: number,
  nextId: () => string,
  colorMap?: Record<string, string>
): DocBlock | null {
  let tabularBody = envContent;
  let colSpecStr = '';

  const extractTabularArgs = (targetEnv: string, src: string): { colSpec: string; body: string } => {
    let cursor = skipOptionalBracket(src, 0);
    if (targetEnv === 'tabularx' || targetEnv === 'tabular*') {
      const widthGrp = extractBraceGroup(src, cursor);
      if (widthGrp) cursor = skipOptionalBracket(src, widthGrp.nextIdx);
    }
    const specGrp = extractBraceGroup(src, cursor);
    if (specGrp) {
      return { colSpec: specGrp.content, body: src.slice(specGrp.nextIdx) };
    }
    return { colSpec: '', body: src };
  };

  if (envName === 'table') {
    const innerBegin = envContent.match(/\\begin\{(tabular\*?|tabularx|longtable)\}/);
    if (innerBegin && innerBegin.index !== undefined) {
      const innerEnv = innerBegin[1];
      const innerStart = innerBegin.index + innerBegin[0].length;
      const innerEnd = envContent.lastIndexOf(`\\end{${innerEnv}}`);
      const innerSlice = innerEnd > innerStart ? envContent.slice(innerStart, innerEnd) : envContent.slice(innerStart);
      const extracted = extractTabularArgs(innerEnv, innerSlice);
      colSpecStr = extracted.colSpec;
      tabularBody = extracted.body;
    }
  } else {
    const extracted = extractTabularArgs(envName, tabularBody);
    colSpecStr = extracted.colSpec;
    tabularBody = extracted.body;
  }

  const { alignments, columnWidths, bordered } = parseLatexColumnSpec(colSpecStr);
  const hasExplicitRules = bordered || /\\(toprule|midrule|bottomrule|hline|cline)\b/.test(tabularBody);
  const borderless = !hasExplicitRules;

  // Split into rows on depth-0 \\ (never splitting inside nested tabularx / itemize / braces!)
  const rawSegments = splitLatexTableRows(tabularBody);

  interface ParsedRow {
    cells: TableCellAst[];
    meta: TableRowMeta;
  }

  const parsedRows: ParsedRow[] = [];
  const activeRowSpans: number[] = [];

  for (const rawSeg of rawSegments) {
    let seg = rawSeg.trim();
    if (!seg) continue;

    // Extract leading rule directives BEFORE the row content
    const leadingPrefixMatch = seg.match(
      /^((?:\s*(?:\\(?:toprule|midrule|bottomrule|hline|centering|endhead|endfirsthead|endfoot|endlastfoot)\b|\\cline\{[^}]*\}|\\rowcolor(?:\[[^\]]*\])?\{[^}]*\}|%[^\n]*\n))*)/
    );
    const leadingPrefix = leadingPrefixMatch?.[1] ?? '';

    // Check if the segment is trailing-only rule lines (e.g. final \bottomrule or \hline)
    const strippedRules = seg
      .replace(/\\(toprule|midrule|bottomrule|hline|centering|endhead|endfirsthead|endfoot|endlastfoot)\b/g, '')
      .replace(/\\cline\{[^}]*\}/g, '')
      .replace(/\\rowcolor(?:\[[^\]]*\])?\{[^}]*\}/g, '')
      .trim();

    if (!strippedRules) continue;

    const fullTopRule = /\\(midrule|hline)\b/.test(leadingPrefix) && parsedRows.length > 0;
    const shaded = /\\rowcolor(?:\[[^\]]*\])?\{[^}]*\}/.test(leadingPrefix);

    // Parse \cline{a-b} 1-indexed partial rules
    const clineRanges: Array<[number, number]> = [];
    const clineRegex = /\\cline\{\s*(\d+)\s*-\s*(\d+)\s*\}/g;
    let cm: RegExpExecArray | null;
    while ((cm = clineRegex.exec(leadingPrefix)) !== null) {
      clineRanges.push([Number(cm[1]), Number(cm[2])]);
    }

    seg = seg.slice(leadingPrefix.length).trim();
    seg = seg
      .replace(/(?:\s*\\(toprule|midrule|bottomrule|hline)\b|\s*\\cline\{[^}]*\})+\s*$/g, '')
      .trim();

    if (!seg) continue;

    const rawCells = splitLatexTableCells(seg);
    let colCursor = 0;
    const cells: TableCellAst[] = [];

    for (const rc of rawCells) {
      const defaultAlign = alignments[colCursor] ?? 'left';
      const isCoveredByRowSpan = (activeRowSpans[colCursor] ?? 0) > 0;

      // Skip empty placeholder cell covered by an active \multirow from an earlier row
      if (isCoveredByRowSpan && rc.trim() === '') {
        activeRowSpans[colCursor] = Math.max(0, activeRowSpans[colCursor] - 1);
        colCursor++;
        continue;
      }

      const cell = parseLatexTableCell(rc, defaultAlign, lineNum, nextId, colorMap);

      // Apply per-cell topRule from \cline{a-b} (1-indexed)
      if (parsedRows.length > 0 && clineRanges.length > 0) {
        const col1 = colCursor + 1;
        const colEnd1 = colCursor + (cell.colSpan ?? 1);
        if (clineRanges.some(([a, b]) => col1 >= a && colEnd1 <= b)) {
          cell.topRule = true;
        }
      }

      for (let s = 0; s < (cell.colSpan ?? 1); s++) {
        const cIdx = colCursor + s;
        if (cell.rowSpan && cell.rowSpan > 1) {
          activeRowSpans[cIdx] = cell.rowSpan - 1;
        } else if ((activeRowSpans[cIdx] ?? 0) > 0) {
          activeRowSpans[cIdx] = Math.max(0, activeRowSpans[cIdx] - 1);
        }
      }

      cells.push(cell);
      colCursor += cell.colSpan ?? 1;
    }

    if (cells.length === 0) continue;

    const isSubheader =
      !bordered && cells.length === 1 && (cells[0].colSpan ?? 1) > 1;

    parsedRows.push({
      cells,
      meta: { shaded, topRule: fullTopRule, isSubheader },
    });
  }

  if (parsedRows.length === 0) return null;

  const colCount = Math.max(
    alignments.length,
    ...parsedRows.map((r) => r.cells.reduce((acc, c) => acc + (c.colSpan ?? 1), 0)),
    1
  );
  const normalizedAligns: TableAlignment[] = Array.from(
    { length: colCount },
    (_, idx) => alignments[idx] ?? 'left'
  );
  const hasExplicitWidths = columnWidths.some((w) => w !== undefined);
  const normalizedWidths = hasExplicitWidths
    ? Array.from({ length: colCount }, (_, idx) => columnWidths[idx])
    : undefined;

  const headerRow = parsedRows[0];
  const bodyRows = parsedRows.slice(1);

  const expandRowToFlatSegments = (row: ParsedRow): InlineSegment[][] => {
    const flat: InlineSegment[][] = [];
    for (const c of row.cells) {
      flat.push(c.segments);
      for (let s = 1; s < (c.colSpan ?? 1); s++) flat.push([]);
    }
    while (flat.length < colCount) flat.push([]);
    return flat;
  };

  return {
    id: nextId(),
    type: 'table',
    headers: expandRowToFlatSegments(headerRow),
    rows: bodyRows.map(expandRowToFlatSegments),
    rawRows: parsedRows.map((r) => r.cells.map((c) => c.rawText)),
    alignments: normalizedAligns,
    columnWidths: normalizedWidths,
    borderless,
    bordered,
    headerCells: headerRow.cells,
    bodyCells: bodyRows.map((r) => r.cells),
    headerMeta: headerRow.meta,
    rowMeta: bodyRows.map((r) => r.meta),
    sourceLine: lineNum,
  };
}

function parseLatexWidthPercent(argText: string, fallback = 50): number {
  const m = argText.match(/([0-9.]+)\s*\\(?:textwidth|linewidth)/);
  if (m) {
    return Math.max(15, Math.min(85, Math.round(Number(m[1]) * 100)));
  }
  return fallback;
}

function parseBoxOptions(
  rawOpts: string,
  colorMap: Record<string, string>
): { style: 'dashed' | 'solid' | 'shaded'; borderColor?: string; bgColor?: string } {
  const lower = rawOpts.toLowerCase();
  const isDashed = lower.includes('dashed');
  const frameMatch = rawOpts.match(/(?:colframe|linecolor)\s*=\s*([^,\]]+)/i);
  const backMatch = rawOpts.match(/(?:colback|backgroundcolor)\s*=\s*([^,\]]+)/i);
  const borderColor = resolveSafeColor(frameMatch?.[1]?.trim(), colorMap);
  const bgColor = resolveSafeColor(backMatch?.[1]?.trim(), colorMap);
  const style: 'dashed' | 'solid' | 'shaded' = isDashed
    ? 'dashed'
    : bgColor && bgColor !== '#ffffff'
    ? 'shaded'
    : 'solid';
  return { style, borderColor, bgColor };
}

/**
 * Recursively parses a slice of LaTeX body lines into DocBlocks while preserving exact 1-indexed sourceLine numbers.
 */
function parseLatexBodyLines(
  lines: string[],
  baseLineOffset: number,
  colorMap: Record<string, string>,
  nextId: () => string,
  meta?: { title: string; author: string; date: string; onEmitTitle: () => void }
): DocBlock[] {
  const blocks: DocBlock[] = [];
  let i = 0;

  const isBlockStart = (trimmed: string): boolean => {
    return (
      trimmed === '' ||
      trimmed.startsWith('%') ||
      trimmed.startsWith('\\section') ||
      trimmed.startsWith('\\subsection') ||
      trimmed.startsWith('\\subsubsection') ||
      trimmed.startsWith('\\maketitle') ||
      trimmed.startsWith('\\begin{') ||
      /^\\noindent\s*\\begin\{/.test(trimmed) ||
      /^\\(?:fbox|fcolorbox)\s*(?:\{[^}]*\})*\{?\s*\\begin\{minipage\}/.test(trimmed) ||
      trimmed.startsWith('\\includegraphics') ||
      trimmed.startsWith('\\newpage') ||
      trimmed.startsWith('\\pagebreak') ||
      trimmed.startsWith('\\hrule') ||
      /^\\noindent\s*\\rule/.test(trimmed) ||
      trimmed.startsWith('\\rule{') ||
      trimmed.startsWith('$$') ||
      trimmed.startsWith('\\[') ||
      trimmed === '\\hfill' ||
      /^\\(?:vspace\*?|vfill|medskip|bigskip|smallskip|par)\b/.test(trimmed)
    );
  };

  const collectEnvBlock = (
    envName: string,
    startLineIdx: number,
    firstRemainder: string
  ): { innerLines: string[]; innerBaseOffset: number; nextIdx: number; trailingAfterEnd: string } => {
    const endTag = `\\end{${envName}}`;
    const innerLines: string[] = [];

    if (firstRemainder.includes(endTag)) {
      const endPos = firstRemainder.indexOf(endTag);
      innerLines.push(firstRemainder.slice(0, endPos));
      return {
        innerLines,
        innerBaseOffset: baseLineOffset + startLineIdx,
        nextIdx: startLineIdx + 1,
        trailingAfterEnd: firstRemainder.slice(endPos + endTag.length),
      };
    }

    let innerBaseOffset = baseLineOffset + startLineIdx + 1;
    if (firstRemainder.trim()) {
      innerLines.push(firstRemainder);
      innerBaseOffset = baseLineOffset + startLineIdx;
    }

    let cursor = startLineIdx + 1;
    let depth = 1;
    let trailingAfterEnd = '';
    const beginTag = `\\begin{${envName}}`;
    while (cursor < lines.length && depth > 0) {
      const cur = lines[cursor];
      let scanPos = 0;
      let closedAt = -1;
      while (scanPos < cur.length) {
        const nextBegin = cur.indexOf(beginTag, scanPos);
        const nextEnd = cur.indexOf(endTag, scanPos);
        if (nextBegin === -1 && nextEnd === -1) break;
        if (nextEnd !== -1 && (nextBegin === -1 || nextEnd < nextBegin)) {
          depth--;
          if (depth === 0) {
            closedAt = nextEnd;
            break;
          }
          scanPos = nextEnd + endTag.length;
        } else {
          depth++;
          scanPos = nextBegin + beginTag.length;
        }
      }
      if (closedAt !== -1) {
        const before = cur.slice(0, closedAt);
        trailingAfterEnd = cur.slice(closedAt + endTag.length);
        if (before.trim()) innerLines.push(before);
        cursor++;
        break;
      }
      innerLines.push(cur);
      cursor++;
    }

    return { innerLines, innerBaseOffset, nextIdx: cursor, trailingAfterEnd };
  };

  const stripMinipageHeader = (
    rawLines: string[]
  ): { widthPercent: number; contentLines: string[]; trimmedLeadingLine: boolean } => {
    if (rawLines.length === 0) return { widthPercent: 50, contentLines: [], trimmedLeadingLine: false };
    let first = rawLines[0];
    let widthPercent = 50;
    let cursor = skipOptionalBracket(first, 0);
    const wGrp = extractBraceGroup(first, cursor);
    if (wGrp) {
      widthPercent = parseLatexWidthPercent(wGrp.content, 50);
      first = first.slice(wGrp.nextIdx);
    }
    if (first.trim()) {
      return { widthPercent, contentLines: [first, ...rawLines.slice(1)], trimmedLeadingLine: false };
    }
    return { widthPercent, contentLines: rawLines.slice(1), trimmedLeadingLine: true };
  };

  let scopeCentered = false;

  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();
    const lineNum = baseLineOffset + i + 1;

    if (!trimmed || trimmed.startsWith('%') || trimmed === '\\hfill' || trimmed === '}') {
      i++;
      continue;
    }

    if (trimmed === '\\centering') {
      scopeCentered = true;
      i++;
      continue;
    }

    if (
      /^\\(title|author|date|documentclass|usepackage|geometry|pagestyle|thispagestyle|vspace\*?|vfill|medskip|bigskip|smallskip|definecolor|renewcommand|setlength|fboxsep|fboxrule)\b/.test(
        trimmed
      )
    ) {
      i++;
      continue;
    }

    if (trimmed.startsWith('\\maketitle')) {
      if (meta && meta.title) {
        blocks.push({
          id: nextId(),
          type: 'title-header',
          title: meta.title,
          author: meta.author || undefined,
          date:
            meta.date && meta.date !== '\\today'
              ? meta.date
              : meta.date === '\\today'
              ? new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
              : undefined,
          sourceLine: lineNum,
        });
        meta.onEmitTitle();
      }
      i++;
      continue;
    }

    if (trimmed === '\\newpage' || trimmed === '\\pagebreak' || trimmed === '\\clearpage') {
      blocks.push({ id: nextId(), type: 'page-break', sourceLine: lineNum });
      i++;
      continue;
    }

    if (
      trimmed.startsWith('\\hrule') ||
      /^\\noindent\s*\\rule/.test(trimmed) ||
      trimmed.startsWith('\\rule{')
    ) {
      blocks.push({ id: nextId(), type: 'divider', sourceLine: lineNum });
      i++;
      continue;
    }

    // Headings
    const secMatch = trimmed.match(/^\\(section|subsection|subsubsection)\*?\s*\{/);
    if (secMatch) {
      const openIdx = secMatch[0].length - 1;
      const closeIdx = findMatchingBrace(trimmed, openIdx);
      const headingRaw = closeIdx !== -1 ? trimmed.slice(openIdx + 1, closeIdx) : trimmed.slice(openIdx + 1);
      const level = secMatch[1] === 'section' ? 1 : secMatch[1] === 'subsection' ? 2 : 3;
      const segments = parseInlineSegments(headingRaw.trim(), 'latex', colorMap);
      blocks.push({
        id: nextId(),
        type: 'heading',
        level,
        segments,
        rawText: segmentsToPlainText(segments),
        sourceLine: lineNum,
      });
      i++;
      continue;
    }

    // Display Math
    if (trimmed.startsWith('$$') || trimmed.startsWith('\\[')) {
      const isBracket = trimmed.startsWith('\\[');
      const endToken = isBracket ? '\\]' : '$$';
      let collected = trimmed.slice(2);
      if (collected.includes(endToken)) {
        const tex = collected.slice(0, collected.indexOf(endToken)).trim();
        blocks.push({ id: nextId(), type: 'math-block', tex, sourceLine: lineNum });
        i++;
        continue;
      }
      i++;
      while (i < lines.length && !lines[i].includes(endToken)) {
        collected += '\n' + lines[i];
        i++;
      }
      if (i < lines.length) {
        collected += '\n' + lines[i].slice(0, lines[i].indexOf(endToken));
        i++;
      }
      blocks.push({ id: nextId(), type: 'math-block', tex: collected.trim(), sourceLine: lineNum });
      continue;
    }

    // Standalone \includegraphics (possibly preceded by \centering)
    const standaloneImg = trimmed.match(/^(?:\\centering\s*)?\\includegraphics(?:\[([^\]]*)\])?\{([^}]+)\}/);
    if (standaloneImg) {
      const widthMatch = standaloneImg[1]?.match(/width\s*=\s*([0-9.]+)\\(?:textwidth|linewidth)/);
      const widthPercent = widthMatch ? Math.round(Number(widthMatch[1]) * 100) : 80;
      blocks.push({
        id: nextId(),
        type: 'figure',
        assetId: standaloneImg[2].trim(),
        widthPercent,
        align: 'center',
        sourceLine: lineNum,
      });
      i++;
      continue;
    }

    // \fbox{\begin{minipage}...} or \fcolorbox{border}{bg}{\begin{minipage}...} standalone
    const standaloneFboxMatch = trimmed.match(
      /^(?:\\noindent\s*)?\\(fbox|fcolorbox)(?:\{([^}]*)\}\{([^}]*)\})?\{\s*\\begin\{minipage\}/
    );
    if (standaloneFboxMatch) {
      const borderColor =
        standaloneFboxMatch[1] === 'fcolorbox'
          ? resolveSafeColor(standaloneFboxMatch[2], colorMap)
          : '#bcbcbc';
      const bgColor =
        standaloneFboxMatch[1] === 'fcolorbox'
          ? resolveSafeColor(standaloneFboxMatch[3], colorMap)
          : undefined;
      const firstRem = trimmed.slice(standaloneFboxMatch[0].length);
      const collected = collectEnvBlock('minipage', i, firstRem);
      const stripped = stripMinipageHeader(collected.innerLines);
      const childOffset = collected.innerBaseOffset + (stripped.trimmedLeadingLine ? 1 : 0);
      const children = parseLatexBodyLines(stripped.contentLines, childOffset, colorMap, nextId);
      blocks.push({
        id: nextId(),
        type: 'box',
        style: 'solid',
        borderColor: borderColor ?? '#bcbcbc',
        bgColor,
        children,
        sourceLine: lineNum,
      });
      i = collected.nextIdx;
      continue;
    }

    // LaTeX Environments (with optional leading \noindent)
    const envMatch = trimmed.match(/^(?:\\noindent\s*)?\\begin\{([a-zA-Z*]+)\}/);
    if (envMatch) {
      const envName = envMatch[1];
      const firstRemainder = trimmed.slice(envMatch[0].length);
      const collected = collectEnvBlock(envName, i, firstRemainder);
      i = collected.nextIdx;

      // Container box environments: tcolorbox, mdframed, framed
      if (envName === 'tcolorbox' || envName === 'mdframed' || envName === 'framed') {
        let boxRawLines = [...collected.innerLines];
        let innerOffset = collected.innerBaseOffset;
        let optsStr = '';
        if (boxRawLines.length > 0 && boxRawLines[0].trimStart().startsWith('[')) {
          const joined = boxRawLines.join('\n');
          const openBr = joined.indexOf('[');
          const closeBr = joined.indexOf(']', openBr + 1);
          if (closeBr !== -1) {
            optsStr = joined.slice(openBr + 1, closeBr);
            const consumedNewlines = joined.slice(0, closeBr + 1).split('\n').length - 1;
            const after = joined.slice(closeBr + 1);
            const afterLines = after.split('\n');
            if (afterLines[0]?.trim() === '') {
              boxRawLines = afterLines.slice(1);
              innerOffset += consumedNewlines + 1;
            } else {
              boxRawLines = afterLines;
              innerOffset += consumedNewlines;
            }
          }
        }
        const { style, borderColor, bgColor } = parseBoxOptions(optsStr, colorMap);
        const children = parseLatexBodyLines(boxRawLines, innerOffset, colorMap, nextId);
        blocks.push({
          id: nextId(),
          type: 'box',
          style,
          borderColor,
          bgColor,
          children,
          sourceLine: lineNum,
        });
        continue;
      }

      // Paired \begin{minipage} ... \end{minipage} [optional \hfill] [\fbox{\begin{minipage}...} | \begin{minipage}...]
      if (envName === 'minipage') {
        const leftStripped = stripMinipageHeader(collected.innerLines);
        const leftOffset = collected.innerBaseOffset + (leftStripped.trimmedLeadingLine ? 1 : 0);
        const leftBlocks = parseLatexBodyLines(leftStripped.contentLines, leftOffset, colorMap, nextId);

        // First check trailing text on the same line as \end{minipage}, then look ahead to next non-empty line
        const trailingTrim = collected.trailingAfterEnd.trim();
        const rightBoxedRe =
          /^(?:\\hfill\s*)?\\(fbox|fcolorbox)(?:\{([^}]*)\}\{([^}]*)\})?\{\s*\\begin\{minipage\}/;
        const rightPlainRe = /^(?:\\hfill\s*)?\\begin\{minipage\}/;

        let lookIdx = i;
        let rightCandidate = '';
        if (trailingTrim && (rightBoxedRe.test(trailingTrim) || rightPlainRe.test(trailingTrim))) {
          lookIdx = Math.max(0, i - 1);
          rightCandidate = trailingTrim;
        } else {
          while (
            lookIdx < lines.length &&
            (lines[lookIdx].trim() === '' ||
              lines[lookIdx].trim() === '\\hfill' ||
              lines[lookIdx].trim().startsWith('%'))
          ) {
            lookIdx++;
          }
          rightCandidate = lines[lookIdx]?.trim() ?? '';
        }

        const rightBoxedMatch = rightCandidate.match(rightBoxedRe);
        const rightPlainMatch = rightCandidate.match(rightPlainRe);

        if (rightBoxedMatch || rightPlainMatch) {
          const rightMatchStr = rightBoxedMatch ? rightBoxedMatch[0] : rightPlainMatch![0];
          const rightRem = rightCandidate.slice(rightMatchStr.length);
          const rightCollected = collectEnvBlock('minipage', lookIdx, rightRem);
          const rightStripped = stripMinipageHeader(rightCollected.innerLines);
          const rightOffset =
            rightCollected.innerBaseOffset + (rightStripped.trimmedLeadingLine ? 1 : 0);
          const rightBlocks = parseLatexBodyLines(rightStripped.contentLines, rightOffset, colorMap, nextId);
          const rightBoxed = Boolean(rightBoxedMatch);
          const rightBorderColor =
            rightBoxedMatch?.[1] === 'fcolorbox'
              ? resolveSafeColor(rightBoxedMatch[2], colorMap)
              : rightBoxed
              ? '#bcbcbc'
              : undefined;

          blocks.push({
            id: nextId(),
            type: 'columns',
            left: leftBlocks,
            right: rightBlocks,
            leftWidthPercent: leftStripped.widthPercent,
            rightBoxed,
            rightBorderColor,
            sourceLine: lineNum,
          });
          i = rightCollected.nextIdx;
        } else {
          blocks.push(...leftBlocks);
        }
        continue;
      }

      const envContent = collected.innerLines.join('\n').trim();

      if (envName === 'itemize' || envName === 'enumerate') {
        const listBody = envContent.replace(/^\s*\[[^\]]*\]\s*/, '');
        const items = listBody
          .split(/\\item\b/)
          .map((item) => item.trim())
          .filter(Boolean)
          .map((item) => {
            const segments = parseInlineSegments(item.replace(/\s+/g, ' '), 'latex', colorMap);
            return { segments, rawText: segmentsToPlainText(segments) };
          });
        if (items.length > 0) {
          blocks.push({
            id: nextId(),
            type: 'list',
            ordered: envName === 'enumerate',
            items,
            sourceLine: lineNum,
          });
        }
      } else if (envName === 'quote' || envName === 'quotation') {
        const cleanQuote = envContent.replace(/\s+/g, ' ').trim();
        const segments = parseInlineSegments(cleanQuote, 'latex', colorMap);
        blocks.push({
          id: nextId(),
          type: 'quote',
          segments,
          rawText: segmentsToPlainText(segments),
          sourceLine: lineNum,
        });
      } else if (
        envName === 'equation' ||
        envName === 'equation*' ||
        envName === 'align' ||
        envName === 'align*'
      ) {
        blocks.push({
          id: nextId(),
          type: 'math-block',
          tex: envContent,
          sourceLine: lineNum,
        });
      } else if (envName === 'figure') {
        const floatPosMatch = envContent.match(/^\s*\[([^\]]*)\]/);
        const floatPos = floatPosMatch?.[1]?.trim().toLowerCase() ?? '';
        const imgMatch = envContent.match(/\\includegraphics(?:\[([^\]]*)\])?\{([^}]+)\}/);
        const capMatch = envContent.match(/\\caption\s*\{/);
        let caption: string | undefined;
        if (capMatch && capMatch.index !== undefined) {
          const openIdx = capMatch.index + capMatch[0].length - 1;
          const closeIdx = findMatchingBrace(envContent, openIdx);
          if (closeIdx !== -1) {
            caption = unescapeLatexText(envContent.slice(openIdx + 1, closeIdx).trim());
          }
        }
        const align: 'left' | 'center' | 'right' = /\\raggedright\b/.test(envContent)
          ? 'left'
          : /\\raggedleft\b/.test(envContent) || floatPos === 'tr'
          ? 'right'
          : 'center';

        if (imgMatch) {
          const widthMatch = imgMatch[1]?.match(/width\s*=\s*([0-9.]+)\\(?:textwidth|linewidth)/);
          const widthPercent = widthMatch ? Math.round(Number(widthMatch[1]) * 100) : 82;
          const placement: 'inline' | 'top-right-corner' | 'bottom-banner' | undefined =
            floatPos === 'tr'
              ? 'top-right-corner'
              : (floatPos === 'b!' || floatPos === 'b') && widthPercent >= 90
              ? 'bottom-banner'
              : undefined;
          blocks.push({
            id: nextId(),
            type: 'figure',
            assetId: imgMatch[2].trim(),
            caption,
            widthPercent,
            align,
            placement,
            sourceLine: lineNum,
          });
        }
      } else if (
        envName === 'tabular' ||
        envName === 'tabular*' ||
        envName === 'tabularx' ||
        envName === 'longtable' ||
        envName === 'table'
      ) {
        const tableBlock = parseLatexTableEnvironment(envName, envContent, lineNum, nextId, colorMap);
        if (tableBlock) blocks.push(tableBlock);
      } else if (envName === 'center' || envName === 'flushleft' || envName === 'flushright') {
        const align: 'left' | 'center' | 'right' =
          envName === 'flushleft' ? 'left' : envName === 'flushright' ? 'right' : 'center';
        const imgInCenter = envContent.match(/^\\includegraphics(?:\[([^\]]*)\])?\{([^}]+)\}$/);
        if (imgInCenter) {
          const widthMatch = imgInCenter[1]?.match(/width\s*=\s*([0-9.]+)\\(?:textwidth|linewidth)/);
          const widthPercent = widthMatch ? Math.round(Number(widthMatch[1]) * 100) : 50;
          blocks.push({
            id: nextId(),
            type: 'figure',
            assetId: imgInCenter[2].trim(),
            widthPercent,
            align,
            sourceLine: lineNum,
          });
        } else {
          const hasBraceScopedSize = /\{\\(?:Large|LARGE|large|small|footnotesize|scriptsize|huge|Huge)\b/.test(
            envContent
          );
          const fontSize: 'xs' | 'sm' | 'base' | 'lg' | 'xl' | '2xl' = hasBraceScopedSize
            ? 'base'
            : /^\\(scriptsize|footnotesize)\b/.test(envContent.trim())
            ? 'xs'
            : /^\\small\b/.test(envContent.trim())
            ? 'sm'
            : /^\\(LARGE|huge|Huge)\b/.test(envContent.trim())
            ? '2xl'
            : /^\\Large\b/.test(envContent.trim())
            ? 'xl'
            : /^\\large\b/.test(envContent.trim())
            ? 'lg'
            : 'base';
          const cleanText = envContent.replace(/\s+/g, ' ').trim();
          if (cleanText) {
            const segments = parseInlineSegments(cleanText, 'latex', colorMap);
            blocks.push({
              id: nextId(),
              type: 'paragraph',
              segments,
              rawText: segmentsToPlainText(segments),
              align,
              fontSize,
              sourceLine: lineNum,
            });
          }
        }
      }
      continue;
    }

    // Standard Paragraph (including \hfill split left/right lines & \\ line breaks)
    const paraLines: string[] = [trimmed];
    i++;
    while (i < lines.length) {
      const nextTrimmed = lines[i].trim();
      if (isBlockStart(nextTrimmed)) break;
      paraLines.push(nextTrimmed);
      i++;
    }
    const paraText = paraLines.join(' ').trim();
    if (paraText) {
      const align: 'left' | 'center' | 'right' | undefined = /^\\centering\b/.test(paraText)
        ? 'center'
        : /^\\raggedleft\b/.test(paraText)
        ? 'right'
        : scopeCentered
        ? 'center'
        : undefined;

      let effectiveParaText = paraText;
      let fontSize: 'xs' | 'sm' | 'base' | 'lg' | 'xl' | '2xl' = 'base';

      // Check if the entire paragraph is wrapped in a single brace-scoped size group, e.g. {\Large ...} or {\Huge ...}
      if (effectiveParaText.startsWith('{') && findMatchingBrace(effectiveParaText, 0) === effectiveParaText.length - 1) {
        const unwrapped = effectiveParaText.slice(1, -1).trim();
        const leadingSize = unwrapped.match(/^\\(scriptsize|footnotesize|small|large|Large|LARGE|huge|Huge)\b\s*/);
        if (leadingSize) {
          const macro = leadingSize[1];
          fontSize =
            macro === 'scriptsize' || macro === 'footnotesize'
              ? 'xs'
              : macro === 'small'
              ? 'sm'
              : macro === 'large'
              ? 'lg'
              : macro === 'Large'
              ? 'xl'
              : '2xl';
          effectiveParaText = unwrapped.slice(leadingSize[0].length).trim();
        }
      } else {
        const leadingSize = effectiveParaText.match(/^\\(scriptsize|footnotesize|small|large|Large|LARGE|huge|Huge)\b\s*/);
        if (leadingSize) {
          const macro = leadingSize[1];
          fontSize =
            macro === 'scriptsize' || macro === 'footnotesize'
              ? 'xs'
              : macro === 'small'
              ? 'sm'
              : macro === 'large'
              ? 'lg'
              : macro === 'Large'
              ? 'xl'
              : '2xl';
          effectiveParaText = effectiveParaText.slice(leadingSize[0].length).trim();
        }
      }

      if (effectiveParaText.includes('\\hfill')) {
        const [leftPart, ...rest] = effectiveParaText.split('\\hfill');
        const rightPart = rest.join(' ').trim();
        const leftSegs = parseInlineSegments(leftPart.trim(), 'latex', colorMap);
        const rightSegs = parseInlineSegments(rightPart, 'latex', colorMap);
        blocks.push({
          id: nextId(),
          type: 'paragraph',
          segments: leftSegs,
          splitRight: rightSegs,
          rawText: `${segmentsToPlainText(leftSegs)} ${segmentsToPlainText(rightSegs)}`.trim(),
          fontSize,
          sourceLine: lineNum,
        });
      } else {
        const segments = parseInlineSegments(effectiveParaText, 'latex', colorMap);
        if (segments.length > 0) {
          blocks.push({
            id: nextId(),
            type: 'paragraph',
            segments,
            rawText: segmentsToPlainText(segments),
            align,
            fontSize,
            sourceLine: lineNum,
          });
        }
      }
    }
  }

  return blocks;
}

/**
 * Parses LaTeX source into a structured AST of DocBlocks.
 */
export function parseLatexToBlocks(source: string): DocBlock[] {
  let blockCounter = 0;
  const nextId = () => `blk_${++blockCounter}`;

  const colorMap = extractLatexColorDefinitions(source);
  const title = extractLatexMetaCommand(source, 'title');
  const author = extractLatexMetaCommand(source, 'author');
  const date = extractLatexMetaCommand(source, 'date');

  const beginDoc = source.indexOf('\\begin{document}');
  const endDoc = source.lastIndexOf('\\end{document}');
  let body = source;
  let baseLineOffset = 0;

  if (beginDoc !== -1) {
    baseLineOffset = source.slice(0, beginDoc).split('\n').length - 1;
    const bodyStart = beginDoc + '\\begin{document}'.length;
    body = endDoc !== -1 && endDoc > bodyStart ? source.slice(bodyStart, endDoc) : source.slice(bodyStart);
  }

  let emittedTitle = false;
  const blocks = parseLatexBodyLines(
    body.split('\n'),
    baseLineOffset,
    colorMap,
    nextId,
    {
      title,
      author,
      date,
      onEmitTitle: () => {
        emittedTitle = true;
      },
    }
  );

  if (title && !emittedTitle) {
    blocks.unshift({
      id: nextId(),
      type: 'title-header',
      title,
      author: author || undefined,
      date: date || undefined,
      sourceLine: 1,
    });
  }

  return blocks;
}

/**
 * Parses Markdown source into the exact same DocBlock[] AST, preserving GFM column alignments.
 */
function parseMarkdownBodyLines(
  lines: string[],
  baseLineOffset: number,
  nextId: () => string
): DocBlock[] {
  const blocks: DocBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const trimmed = lines[i].trim();
    const lineNum = baseLineOffset + i + 1;

    if (!trimmed) {
      i++;
      continue;
    }

    // Container box: :::box[dashed #396eba] ... :::
    const boxStartMatch = trimmed.match(/^:::box(?:\[([^\]]*)\])?$/i);
    if (boxStartMatch) {
      const opts = boxStartMatch[1] ?? '';
      const isDashed = /dashed/i.test(opts);
      const colorToken = opts.match(/#[0-9a-fA-F]{3,6}/)?.[0];
      const innerStart = i + 1;
      i++;
      let depth = 1;
      const innerLines: string[] = [];
      while (i < lines.length && depth > 0) {
        const cur = lines[i].trim();
        if (/^:::(?:box|columns)\b/i.test(cur)) {
          depth++;
          innerLines.push(lines[i]);
        } else if (cur === ':::') {
          depth--;
          if (depth > 0) innerLines.push(lines[i]);
        } else {
          innerLines.push(lines[i]);
        }
        i++;
      }
      blocks.push({
        id: nextId(),
        type: 'box',
        style: isDashed ? 'dashed' : 'solid',
        borderColor: resolveSafeColor(colorToken),
        children: parseMarkdownBodyLines(innerLines, baseLineOffset + innerStart, nextId),
        sourceLine: lineNum,
      });
      continue;
    }

    // Side-by-side 2-column card: :::columns[60] ... :::right[boxed #bcbcbc] ... :::
    const colStartMatch = trimmed.match(/^:::columns(?:\[(\d+)\])?$/i);
    if (colStartMatch) {
      const leftWidthPercent = colStartMatch[1] ? Number(colStartMatch[1]) : 60;
      const leftStart = i + 1;
      i++;
      const leftLines: string[] = [];
      const rightLines: string[] = [];
      let inRight = false;
      let rightStart = i;
      let rightBoxed = false;
      let rightBorderColor: string | undefined;

      while (i < lines.length) {
        const cur = lines[i].trim();
        const rightSplit = cur.match(/^:::right(?:\[([^\]]*)\])?$/i);
        if (rightSplit) {
          inRight = true;
          rightStart = i + 1;
          const rOpts = rightSplit[1] ?? '';
          rightBoxed = /boxed/i.test(rOpts);
          rightBorderColor = resolveSafeColor(rOpts.match(/#[0-9a-fA-F]{3,6}/)?.[0]);
          i++;
          continue;
        }
        if (cur === ':::') {
          i++;
          break;
        }
        if (inRight) rightLines.push(lines[i]);
        else leftLines.push(lines[i]);
        i++;
      }

      blocks.push({
        id: nextId(),
        type: 'columns',
        left: parseMarkdownBodyLines(leftLines, baseLineOffset + leftStart, nextId),
        right: parseMarkdownBodyLines(rightLines, baseLineOffset + rightStart, nextId),
        leftWidthPercent,
        rightBoxed,
        rightBorderColor,
        sourceLine: lineNum,
      });
      continue;
    }

    if (trimmed === '<!-- pagebreak -->' || trimmed === '\\newpage') {
      blocks.push({ id: nextId(), type: 'page-break', sourceLine: lineNum });
      i++;
      continue;
    }

    if (/^([-*_]){3,}$/.test(trimmed)) {
      blocks.push({ id: nextId(), type: 'divider', sourceLine: lineNum });
      i++;
      continue;
    }

    const hMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (hMatch) {
      const level = hMatch[1].length as 1 | 2 | 3;
      const segments = parseInlineSegments(hMatch[2].trim(), 'markdown');
      blocks.push({
        id: nextId(),
        type: 'heading',
        level,
        segments,
        rawText: segmentsToPlainText(segments),
        sourceLine: lineNum,
      });
      i++;
      continue;
    }

    if (trimmed.startsWith('$$')) {
      let collected = trimmed.slice(2);
      if (collected.includes('$$')) {
        const tex = collected.slice(0, collected.indexOf('$$')).trim();
        blocks.push({ id: nextId(), type: 'math-block', tex, sourceLine: lineNum });
        i++;
        continue;
      }
      i++;
      while (i < lines.length && !lines[i].includes('$$')) {
        collected += '\n' + lines[i];
        i++;
      }
      if (i < lines.length) {
        collected += '\n' + lines[i].slice(0, lines[i].indexOf('$$'));
        i++;
      }
      blocks.push({ id: nextId(), type: 'math-block', tex: collected.trim(), sourceLine: lineNum });
      continue;
    }

    const imgMatch = trimmed.match(/^!\[([^\]]*)\]\(([^)]+)\)(?:\{([^}]*)\})?$/);
    if (imgMatch) {
      const caption = imgMatch[1].trim() || undefined;
      const rawSrc = imgMatch[2].trim();
      const assetId = rawSrc.replace(/^asset:\/\//, '');
      const attrs = imgMatch[3] ?? '';
      const widthMatch = attrs.match(/width\s*=\s*(\d+)%/);
      const widthPercent = widthMatch ? Number(widthMatch[1]) : 82;
      const posMatch = attrs.match(/pos\s*=\s*(top-right|bottom-banner)/i);
      const placement: 'inline' | 'top-right-corner' | 'bottom-banner' | undefined =
        posMatch?.[1]?.toLowerCase() === 'top-right'
          ? 'top-right-corner'
          : posMatch?.[1]?.toLowerCase() === 'bottom-banner'
          ? 'bottom-banner'
          : undefined;
      blocks.push({
        id: nextId(),
        type: 'figure',
        assetId,
        caption,
        widthPercent,
        align: placement === 'top-right-corner' ? 'right' : 'center',
        placement,
        sourceLine: lineNum,
      });
      i++;
      continue;
    }

    if (trimmed.startsWith('>')) {
      const qLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        qLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      const segments = parseInlineSegments(qLines.join(' ').trim(), 'markdown');
      blocks.push({
        id: nextId(),
        type: 'quote',
        segments,
        rawText: segmentsToPlainText(segments),
        sourceLine: lineNum,
      });
      continue;
    }

    // GFM Table with column alignment detection (:---, :---:, ---:)
    if (
      trimmed.startsWith('|') &&
      i + 1 < lines.length &&
      /^\|?[\s:-]+\|[\s|:-]+$/.test(lines[i + 1].trim())
    ) {
      const parsePipeRow = (row: string) =>
        row
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());

      const headerCellsRaw = parsePipeRow(trimmed);
      const sepCellsRaw = parsePipeRow(lines[i + 1]);
      const alignments: TableAlignment[] = sepCellsRaw.map((cell) => {
        const c = cell.trim();
        if (c.startsWith(':') && c.endsWith(':')) return 'center';
        if (c.endsWith(':')) return 'right';
        return 'left';
      });

      i += 2;
      const bodyRowsRaw: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        bodyRowsRaw.push(parsePipeRow(lines[i]));
        i++;
      }
      const headers = headerCellsRaw.map((c) => parseInlineSegments(c, 'markdown'));
      const rows = bodyRowsRaw.map((r) => r.map((c) => parseInlineSegments(c, 'markdown')));

      const headerCells: TableCellAst[] = headers.map((segs, cIdx) => ({
        segments: segs,
        rawText: segmentsToPlainText(segs),
        colSpan: 1,
        align: alignments[cIdx] ?? 'left',
      }));
      const bodyCells: TableCellAst[][] = rows.map((row) =>
        row.map((segs, cIdx) => ({
          segments: segs,
          rawText: segmentsToPlainText(segs),
          colSpan: 1,
          align: alignments[cIdx] ?? 'left',
        }))
      );

      blocks.push({
        id: nextId(),
        type: 'table',
        headers,
        rows,
        rawRows: [headerCellsRaw, ...bodyRowsRaw],
        alignments,
        borderless: false,
        headerCells,
        bodyCells,
        sourceLine: lineNum,
      });
      continue;
    }

    const ulMatch = trimmed.match(/^[-*+]\s+(.+)$/);
    const olMatch = trimmed.match(/^\d+\.\s+(.+)$/);
    if (ulMatch || olMatch) {
      const ordered = Boolean(olMatch);
      const items: { segments: InlineSegment[]; rawText: string }[] = [];
      while (i < lines.length) {
        const cur = lines[i].trim();
        const m = ordered ? cur.match(/^\d+\.\s+(.+)$/) : cur.match(/^[-*+]\s+(.+)$/);
        if (!m) break;
        const segments = parseInlineSegments(m[1].trim(), 'markdown');
        items.push({ segments, rawText: segmentsToPlainText(segments) });
        i++;
      }
      blocks.push({ id: nextId(), type: 'list', ordered, items, sourceLine: lineNum });
      continue;
    }

    const paraLines: string[] = [lines[i]];
    i++;
    while (i < lines.length) {
      const next = lines[i].trim();
      if (
        !next ||
        next.startsWith('#') ||
        next.startsWith('>') ||
        next.startsWith('$$') ||
        next.startsWith('|') ||
        next.startsWith(':::') ||
        /^!\[/.test(next) ||
        /^[-*+]\s+/.test(next) ||
        /^\d+\.\s+/.test(next) ||
        /^([-*_]){3,}$/.test(next) ||
        next === '<!-- pagebreak -->'
      ) {
        break;
      }
      paraLines.push(lines[i]);
      i++;
    }
    // Preserve explicit Markdown hard line breaks ("  \n") while joining soft-wrapped lines with a space
    const joined = paraLines
      .map((line, idx) => {
        if (idx === paraLines.length - 1) return line.trim();
        return /  $/.test(line) ? `${line.trimEnd()}  \n` : `${line.trim()} `;
      })
      .join('')
      .trim();
    const segments = parseInlineSegments(joined, 'markdown');
    blocks.push({
      id: nextId(),
      type: 'paragraph',
      segments,
      rawText: segmentsToPlainText(segments),
      sourceLine: lineNum,
    });
  }

  return blocks;
}

/**
 * Parses Markdown source into the exact same DocBlock[] AST, preserving GFM column alignments and containers.
 */
export function parseMarkdownToBlocks(source: string): DocBlock[] {
  const blocks: DocBlock[] = [];
  let blockCounter = 0;
  const nextId = () => `blk_${++blockCounter}`;

  const lines = source.split('\n');
  let startIdx = 0;

  if (lines[0]?.trim() === '---') {
    let endIdx = -1;
    for (let k = 1; k < Math.min(lines.length, 15); k++) {
      if (lines[k].trim() === '---') {
        endIdx = k;
        break;
      }
    }
    if (endIdx !== -1) {
      let title = '';
      let author = '';
      let date = '';
      for (let k = 1; k < endIdx; k++) {
        const m = lines[k].match(/^(title|author|date)\s*:\s*(.+)$/i);
        if (m) {
          const val = m[2].trim().replace(/^["']|["']$/g, '');
          if (m[1].toLowerCase() === 'title') title = val;
          if (m[1].toLowerCase() === 'author') author = val;
          if (m[1].toLowerCase() === 'date') date = val;
        }
      }
      if (title) {
        blocks.push({
          id: nextId(),
          type: 'title-header',
          title,
          author: author || undefined,
          date: date || undefined,
          sourceLine: 1,
        });
      }
      startIdx = endIdx + 1;
    }
  }

  blocks.push(...parseMarkdownBodyLines(lines.slice(startIdx), startIdx, nextId));
  return blocks;
}

export function parseDocumentToBlocks(source: string, mode: SourceMode): DocBlock[] {
  return mode === 'latex' ? parseLatexToBlocks(source) : parseMarkdownToBlocks(source);
}

/**
 * Converts a DocBlock AST into clean Markdown preserving GFM column alignments and font metadata.
 */
function serializeBlocksToMarkdownBody(blocks: DocBlock[]): string[] {
  const out: string[] = [];
  for (const block of blocks) {
    switch (block.type) {
      case 'title-header':
        break;
      case 'heading':
        out.push(`${'#'.repeat(block.level)} ${segmentsToMarkdown(block.segments)}`);
        break;
      case 'paragraph':
        if (block.splitRight && block.splitRight.length > 0) {
          out.push(`${segmentsToMarkdown(block.segments)} — ${segmentsToMarkdown(block.splitRight)}`);
        } else {
          out.push(segmentsToMarkdown(block.segments));
        }
        break;
      case 'list':
        out.push(
          block.items
            .map((item, idx) =>
              block.ordered
                ? `${idx + 1}. ${segmentsToMarkdown(item.segments)}`
                : `- ${segmentsToMarkdown(item.segments)}`
            )
            .join('\n')
        );
        break;
      case 'table': {
        const colCount = Math.max(block.headers.length, 1);
        const aligns = block.alignments ?? Array(colCount).fill('left');
        const headerLine = `| ${block.headers.map((h) => segmentsToMarkdown(h)).join(' | ')} |`;
        const sepLine = `| ${Array.from({ length: colCount }, (_, idx) => {
          const a = aligns[idx] ?? 'left';
          return a === 'right' ? '---:' : a === 'center' ? ':---:' : ':---';
        }).join(' | ')} |`;
        const rowLines = block.rows.map(
          (row) => `| ${row.map((c) => segmentsToMarkdown(c)).join(' | ')} |`
        );
        out.push([headerLine, sepLine, ...rowLines].join('\n'));
        break;
      }
      case 'figure': {
        const attrTokens: string[] = [];
        if (block.widthPercent && block.widthPercent !== 82) {
          attrTokens.push(`width=${block.widthPercent}%`);
        }
        if (block.placement === 'top-right-corner') {
          attrTokens.push('pos=top-right');
        } else if (block.placement === 'bottom-banner') {
          attrTokens.push('pos=bottom-banner');
        }
        const attrStr = attrTokens.length > 0 ? `{${attrTokens.join(' ')}}` : '';
        out.push(`![${block.caption || ''}](asset://${block.assetId})${attrStr}`);
        break;
      }
      case 'box': {
        const attrParts: string[] = [block.style];
        if (block.borderColor) attrParts.push(block.borderColor);
        const inner = serializeBlocksToMarkdownBody(block.children).join('\n\n');
        out.push(`:::box[${attrParts.join(' ')}]\n${inner}\n:::`);
        break;
      }
      case 'columns': {
        const leftBody = serializeBlocksToMarkdownBody(block.left).join('\n\n');
        const rightBody = serializeBlocksToMarkdownBody(block.right).join('\n\n');
        const rightOpts = [
          block.rightBoxed ? 'boxed' : '',
          block.rightBorderColor ?? '',
        ]
          .filter(Boolean)
          .join(' ');
        const rightHeader = rightOpts ? `:::right[${rightOpts}]` : ':::right';
        out.push(
          `:::columns[${block.leftWidthPercent ?? 60}]\n${leftBody}\n${rightHeader}\n${rightBody}\n:::`
        );
        break;
      }
      case 'math-block':
        out.push(`$$\n${block.tex}\n$$`);
        break;
      case 'quote':
        out.push(`> ${segmentsToMarkdown(block.segments)}`);
        break;
      case 'divider':
        out.push('---');
        break;
      case 'page-break':
        out.push('<!-- pagebreak -->');
        break;
    }
  }
  return out;
}

export function blocksToMarkdown(blocks: DocBlock[], fontStyle: 'sans' | 'serif' = 'serif'): string {
  const out: string[] = [];
  const titleBlock = blocks.find((b) => b.type === 'title-header');

  if (titleBlock && titleBlock.type === 'title-header') {
    const fm: string[] = ['---', `title: "${titleBlock.title.replace(/"/g, '\\"')}"`];
    if (titleBlock.author) fm.push(`author: "${titleBlock.author.replace(/"/g, '\\"')}"`);
    if (titleBlock.date) fm.push(`date: "${titleBlock.date.replace(/"/g, '\\"')}"`);
    if (fontStyle === 'sans') fm.push('font: sans');
    fm.push('---');
    out.push(fm.join('\n'));
  } else if (fontStyle === 'sans') {
    out.push('---\nfont: sans\n---');
  }

  out.push(...serializeBlocksToMarkdownBody(blocks));
  return out.join('\n\n') + '\n';
}

/**
 * Converts a DocBlock AST into compilable LaTeX preserving alignments, rules, and font family.
 */
function serializeBlocksToLatexBody(blocks: DocBlock[]): string[] {
  const lines: string[] = [];
  for (const block of blocks) {
    switch (block.type) {
      case 'title-header':
        break;
      case 'heading': {
        const cmd = block.level === 1 ? 'section' : block.level === 2 ? 'subsection' : 'subsubsection';
        lines.push(`\\${cmd}{${segmentsToLatex(block.segments)}}`);
        lines.push('');
        break;
      }
      case 'paragraph': {
        const sizePrefix =
          block.fontSize === '2xl'
            ? '\\Huge '
            : block.fontSize === 'xl'
            ? '\\Large '
            : block.fontSize === 'lg'
            ? '\\large '
            : block.fontSize === 'xs'
            ? '\\footnotesize '
            : block.fontSize === 'sm'
            ? '\\small '
            : '';
        if (block.splitRight && block.splitRight.length > 0) {
          lines.push(`${sizePrefix}${segmentsToLatex(block.segments)} \\hfill ${segmentsToLatex(block.splitRight)}`);
        } else if (block.align === 'center') {
          lines.push('\\begin{center}');
          lines.push(`${sizePrefix}${segmentsToLatex(block.segments)}`);
          lines.push('\\end{center}');
        } else if (sizePrefix) {
          lines.push(`{${sizePrefix}${segmentsToLatex(block.segments)}}`);
        } else {
          lines.push(segmentsToLatex(block.segments));
        }
        lines.push('');
        break;
      }
      case 'list': {
        const env = block.ordered ? 'enumerate' : 'itemize';
        lines.push(`\\begin{${env}}`);
        for (const item of block.items) {
          lines.push(`  \\item ${segmentsToLatex(item.segments)}`);
        }
        lines.push(`\\end{${env}}`);
        lines.push('');
        break;
      }
      case 'table': {
        const colSpec = (block.alignments ?? block.headers.map(() => 'left'))
          .map((a) => (a === 'right' ? 'r' : a === 'center' ? 'c' : 'l'))
          .join(' ');
        lines.push(`\\begin{tabular}{${colSpec}}`);
        if (!block.borderless) lines.push('  \\toprule');
        lines.push(`  ${block.headers.map((h) => segmentsToLatex(h)).join(' & ')} \\\\`);
        if (!block.borderless) lines.push('  \\midrule');
        block.rows.forEach((row, rIdx) => {
          if (block.rowMeta?.[rIdx]?.topRule) lines.push('  \\midrule');
          const prefix = block.rowMeta?.[rIdx]?.shaded ? '\\rowcolor{tableband} ' : '';
          lines.push(`  ${prefix}${row.map((c) => segmentsToLatex(c)).join(' & ')} \\\\`);
        });
        if (!block.borderless) lines.push('  \\bottomrule');
        lines.push('\\end{tabular}');
        lines.push('');
        break;
      }
      case 'figure': {
        const widthRatio = ((block.widthPercent ?? 82) / 100).toFixed(2);
        const floatOpt =
          block.placement === 'top-right-corner'
            ? '[tr]'
            : block.placement === 'bottom-banner'
            ? '[b!]'
            : '[h]';
        lines.push(`\\begin{figure}${floatOpt}`);
        lines.push(
          block.placement === 'top-right-corner' || block.align === 'right'
            ? '  \\raggedleft'
            : block.align === 'left'
            ? '  \\raggedright'
            : '  \\centering'
        );
        lines.push(`  \\includegraphics[width=${widthRatio}\\textwidth]{${block.assetId}}`);
        if (block.caption) {
          lines.push(`  \\caption{${escapeLatexText(block.caption)}}`);
        }
        lines.push('\\end{figure}');
        lines.push('');
        break;
      }
      case 'box': {
        const opts: string[] = [];
        if (block.borderColor) opts.push(`colframe=${block.borderColor}`);
        if (block.bgColor) opts.push(`colback=${block.bgColor}`);
        if (block.style === 'dashed') opts.push('dashed');
        lines.push(`\\begin{tcolorbox}[${opts.join(', ')}]`);
        lines.push(...serializeBlocksToLatexBody(block.children));
        lines.push('\\end{tcolorbox}');
        lines.push('');
        break;
      }
      case 'columns': {
        const leftRatio = ((block.leftWidthPercent ?? 60) / 100).toFixed(2);
        const rightRatio = ((100 - (block.leftWidthPercent ?? 60) - 6) / 100).toFixed(2);
        lines.push(`\\begin{minipage}[t]{${leftRatio}\\textwidth}`);
        lines.push(...serializeBlocksToLatexBody(block.left));
        lines.push('\\end{minipage}\\hfill');
        const rightOpen = block.rightBoxed
          ? block.rightBorderColor
            ? `\\fcolorbox{${block.rightBorderColor}}{white}{\\begin{minipage}[t]{${rightRatio}\\textwidth}`
            : `\\fbox{\\begin{minipage}[t]{${rightRatio}\\textwidth}`
          : `\\begin{minipage}[t]{${rightRatio}\\textwidth}`;
        const rightClose = block.rightBoxed ? '\\end{minipage}}' : '\\end{minipage}';
        lines.push(rightOpen);
        lines.push(...serializeBlocksToLatexBody(block.right));
        lines.push(rightClose);
        lines.push('');
        break;
      }
      case 'math-block':
        lines.push('\\begin{equation}');
        lines.push(block.tex);
        lines.push('\\end{equation}');
        lines.push('');
        break;
      case 'quote':
        lines.push('\\begin{quote}');
        lines.push(segmentsToLatex(block.segments));
        lines.push('\\end{quote}');
        lines.push('');
        break;
      case 'divider':
        lines.push('\\hrule');
        lines.push('');
        break;
      case 'page-break':
        lines.push('\\newpage');
        lines.push('');
        break;
    }
  }
  return lines;
}

export function blocksToLatex(blocks: DocBlock[], fontStyle: 'sans' | 'serif' = 'serif'): string {
  const titleBlock = blocks.find((b) => b.type === 'title-header');
  const lines: string[] = [
    fontStyle === 'sans' ? '\\documentclass[10pt]{article}' : '\\documentclass[11pt]{article}',
    fontStyle === 'sans'
      ? '\\usepackage[margin=0.65in]{geometry}'
      : '\\usepackage[margin=1in]{geometry}',
    '\\usepackage{graphicx}',
    '\\usepackage{amsmath,amssymb}',
    '\\usepackage{booktabs}',
    '\\usepackage[table]{xcolor}',
  ];

  if (fontStyle === 'sans') {
    lines.push('\\renewcommand{\\familydefault}{\\sfdefault}');
  }
  lines.push('');

  if (titleBlock && titleBlock.type === 'title-header') {
    lines.push(`\\title{${escapeLatexText(titleBlock.title)}}`);
    if (titleBlock.author) lines.push(`\\author{${escapeLatexText(titleBlock.author)}}`);
    if (titleBlock.date) lines.push(`\\date{${escapeLatexText(titleBlock.date)}}`);
    lines.push('');
  }

  lines.push('\\begin{document}');
  if (titleBlock) {
    lines.push('\\maketitle');
    lines.push('');
  }

  lines.push(...serializeBlocksToLatexBody(blocks));
  lines.push('\\end{document}');
  return lines.join('\n') + '\n';
}

export function latexToMarkdown(latex: string): string {
  const fontStyle = detectDocumentFontStyle(latex, 'latex');
  return blocksToMarkdown(parseLatexToBlocks(latex), fontStyle);
}

export function markdownToLatex(markdown: string): string {
  const fontStyle = detectDocumentFontStyle(markdown, 'markdown');
  return blocksToLatex(parseMarkdownToBlocks(markdown), fontStyle);
}

export function applyHighlightBookmark(
  source: string,
  selectedText: string,
  tagKey: string
): { updatedSource: string; matched: boolean; matchedText: string } {
  const cleanSelection = selectedText.trim();
  if (!cleanSelection) {
    return { updatedSource: source, matched: false, matchedText: '' };
  }

  const token = `{{${sanitizeTagKey(tagKey)}}}`;

  const latexEscaped = escapeLatexText(cleanSelection);
  if (latexEscaped !== cleanSelection) {
    const escIdx = source.indexOf(latexEscaped);
    if (escIdx !== -1) {
      return {
        updatedSource: source.slice(0, escIdx) + token + source.slice(escIdx + latexEscaped.length),
        matched: true,
        matchedText: cleanSelection,
      };
    }
  }

  const directIdx = source.indexOf(cleanSelection);
  if (directIdx !== -1) {
    return {
      updatedSource: source.slice(0, directIdx) + token + source.slice(directIdx + cleanSelection.length),
      matched: true,
      matchedText: cleanSelection,
    };
  }

  const pattern = cleanSelection
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\s+/g, '\\s+');
  const regex = new RegExp(pattern);
  const match = regex.exec(source);
  if (match && match.index !== undefined) {
    return {
      updatedSource: source.slice(0, match.index) + token + source.slice(match.index + match[0].length),
      matched: true,
      matchedText: match[0],
    };
  }

  return { updatedSource: source, matched: false, matchedText: cleanSelection };
}

export function insertSpotTagInSource(
  source: string,
  blockAnchorText: string,
  relativeOffset: number,
  tagKey: string
): { updatedSource: string; inserted: boolean } {
  const token = `{{${sanitizeTagKey(tagKey)}}}`;
  const trimmedAnchor = blockAnchorText.trim();

  if (trimmedAnchor.length > 0) {
    const snippet = trimmedAnchor.slice(0, Math.min(36, trimmedAnchor.length));
    let blockStart = source.indexOf(snippet);
    if (blockStart === -1) {
      blockStart = source.indexOf(escapeLatexText(snippet));
    }
    if (blockStart !== -1) {
      const clampedOffset = Math.max(0, Math.min(relativeOffset, trimmedAnchor.length));
      let insertPos = Math.min(source.length, blockStart + clampedOffset);

      if (
        insertPos > blockStart &&
        insertPos < source.length &&
        /[a-zA-Z0-9]/.test(source[insertPos - 1]) &&
        /[a-zA-Z0-9]/.test(source[insertPos])
      ) {
        let forward = insertPos;
        while (forward < source.length && /[a-zA-Z0-9'-]/.test(source[forward])) {
          forward++;
        }
        let backward = insertPos;
        while (backward > blockStart && /[a-zA-Z0-9'-]/.test(source[backward - 1])) {
          backward--;
        }
        insertPos = forward - insertPos <= insertPos - backward ? forward : backward;
      }

      const before = source.slice(0, insertPos);
      const after = source.slice(insertPos);
      const needsLeadingSpace = before.length > 0 && !/[\s{([]$/.test(before);
      const needsTrailingSpace = after.length > 0 && !/^[\s}.,;:!?)\]]/.test(after);
      const insertion = `${needsLeadingSpace ? ' ' : ''}${token}${needsTrailingSpace ? ' ' : ''}`;
      return {
        updatedSource: before + insertion + after,
        inserted: true,
      };
    }
  }

  const endDocIdx = source.lastIndexOf('\\end{document}');
  if (endDocIdx !== -1) {
    return {
      updatedSource: `${source.slice(0, endDocIdx)}\n${token}\n\n${source.slice(endDocIdx)}`,
      inserted: true,
    };
  }

  return {
    updatedSource: `${source.trimEnd()}\n\n${token}\n`,
    inserted: true,
  };
}

export function renameTagInSource(source: string, oldKey: string, newKey: string): string {
  const safeOld = oldKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const safeNew = sanitizeTagKey(newKey);
  return source.replace(new RegExp(`\\{\\{${safeOld}\\}\\}`, 'g'), `{{${safeNew}}}`);
}

export function removeTagFromSource(source: string, key: string, restoreText = ''): string {
  const safeKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return source.replace(new RegExp(`\\{\\{${safeKey}\\}\\}`, 'g'), restoreText);
}

export function paginateBlocks(blocks: DocBlock[], paperSize: 'letter' | 'a4'): DocBlock[][] {
  const maxPageWeight = paperSize === 'a4' ? 148 : 138;
  const pages: DocBlock[][] = [];
  let currentPage: DocBlock[] = [];
  let currentWeight = 0;

  const estimateWeight = (block: DocBlock): number => {
    switch (block.type) {
      case 'title-header':
        return 17;
      case 'heading':
        return block.level === 1 ? 9 : 7;
      case 'paragraph':
        return Math.max(4.5, Math.ceil(block.rawText.length / 95) * 3.2 + 2);
      case 'quote':
        return Math.max(7, Math.ceil(block.rawText.length / 80) * 3.8 + 4);
      case 'list':
        return block.items.reduce(
          (acc, item) => acc + Math.max(3.6, Math.ceil(item.rawText.length / 82) * 3.2),
          3.5
        );
      case 'table':
        return (block.borderless ? 4 : 7) + block.rows.length * (block.borderless ? 3.2 : 3.8);
      case 'figure':
        if (block.placement === 'top-right-corner' || block.placement === 'bottom-banner') {
          return 0;
        }
        return block.widthPercent && block.widthPercent <= 45
          ? 14
          : block.widthPercent && block.widthPercent >= 85 && !block.caption
          ? 15
          : 34;
      case 'box':
        return (
          block.children.reduce((acc, child) => acc + estimateWeight(child), 0) + 4
        );
      case 'columns': {
        const leftW = block.left.reduce((acc, c) => acc + estimateWeight(c), 0);
        const rightW = block.right.reduce((acc, c) => acc + estimateWeight(c), 0);
        return Math.max(leftW, rightW, 12);
      }
      case 'math-block':
        return 12;
      case 'divider':
        return 2;
      case 'page-break':
        return 999;
    }
  };

  for (const block of blocks) {
    if (block.type === 'page-break') {
      if (currentPage.length > 0) {
        pages.push(currentPage);
        currentPage = [];
        currentWeight = 0;
      }
      continue;
    }

    const w = estimateWeight(block);
    if (currentPage.length > 0 && currentWeight + w > maxPageWeight) {
      pages.push(currentPage);
      currentPage = [block];
      currentWeight = w;
    } else {
      currentPage.push(block);
      currentWeight += w;
    }
  }

  if (currentPage.length > 0 || pages.length === 0) {
    pages.push(currentPage);
  }

  return pages;
}

export interface PreviewLocateTarget {
  blockId: string;
  blockType: DocBlock['type'];
  sourceLine: number;
  clickedText?: string;
  clickedPhrase?: string;
  rowHintTexts?: string[];
  assetId?: string;
  mathTex?: string;
  tagKey?: string;
}

export interface SourceLocateResult {
  startOffset: number;
  endOffset: number;
  startLine: number;
  endLine: number;
}

interface IndexedLine {
  lineNum: number;
  start: number;
  end: number;
  text: string;
}

function buildIndexedLines(source: string): IndexedLine[] {
  const rawLines = source.split('\n');
  const indexed: IndexedLine[] = [];
  let cursor = 0;
  for (let i = 0; i < rawLines.length; i++) {
    const text = rawLines[i];
    indexed.push({
      lineNum: i + 1,
      start: cursor,
      end: cursor + text.length,
      text,
    });
    cursor += text.length + 1;
  }
  return indexed;
}

function findInSegment(
  haystack: string,
  needle: string,
  mode: SourceMode
): { start: number; end: number } | null {
  const clean = needle.trim();
  if (!clean) return null;

  const candidates: string[] = [];
  if (mode === 'latex') {
    candidates.push(escapeLatexText(clean));
  }
  if (!candidates.includes(clean)) {
    candidates.push(clean);
  }

  for (const cand of candidates) {
    const idx = haystack.indexOf(cand);
    if (idx !== -1) {
      return { start: idx, end: idx + cand.length };
    }
  }

  // Case-insensitive exact fallback
  const lowerHaystack = haystack.toLowerCase();
  for (const cand of candidates) {
    const idx = lowerHaystack.indexOf(cand.toLowerCase());
    if (idx !== -1) {
      return { start: idx, end: idx + cand.length };
    }
  }

  // Flexible whitespace / inline formatting regex fallback (e.g. words separated by \textbf{...} or **)
  const words = clean
    .split(/\s+/)
    .map((w) => w.replace(/^[,.;:()[\]]+|[,.;:()[\]]+$/g, ''))
    .filter((w) => w.length >= 2)
    .slice(0, 6);

  if (words.length >= 2) {
    const escWords = words.map((w) =>
      (mode === 'latex' ? escapeLatexText(w) : w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    );
    const flexPattern = new RegExp(escWords.join('[\\s\\S]{0,28}?'), 'i');
    const match = flexPattern.exec(haystack);
    if (match && match.index !== undefined) {
      return { start: match.index, end: match.index + match[0].length };
    }
  }

  // Single longest distinctive word fallback
  const longestWord = [...words].sort((a, b) => b.length - a.length)[0];
  if (longestWord && longestWord.length >= 3) {
    const cand = mode === 'latex' ? escapeLatexText(longestWord) : longestWord;
    const idx = lowerHaystack.indexOf(cand.toLowerCase());
    if (idx !== -1) {
      return { start: idx, end: idx + cand.length };
    }
  }

  return null;
}

/**
 * Resolves a click on any rendered block, table cell, list item, figure, equation, or tag
 * inside the compiled PDF preview to the exact character range and line span in LaTeX or Markdown source.
 */
export function findSourceRangeForPreviewClick(
  source: string,
  mode: SourceMode,
  target: PreviewLocateTarget
): SourceLocateResult {
  const lines = buildIndexedLines(source);
  if (lines.length === 0) {
    return { startOffset: 0, endOffset: 0, startLine: 1, endLine: 1 };
  }

  const offsetToLine = (offset: number): number => {
    const clamped = Math.max(0, Math.min(offset, source.length));
    for (let i = 0; i < lines.length; i++) {
      if (clamped <= lines[i].end) return lines[i].lineNum;
    }
    return lines[lines.length - 1].lineNum;
  };

  const makeRange = (startOffset: number, endOffset: number): SourceLocateResult => {
    const s = Math.max(0, Math.min(startOffset, source.length));
    const e = Math.max(s, Math.min(endOffset, source.length));
    return {
      startOffset: s,
      endOffset: e,
      startLine: offsetToLine(s),
      endLine: offsetToLine(Math.max(s, e - 1)),
    };
  };

  const trimmedLineRange = (lineIdx: number): SourceLocateResult => {
    const line = lines[Math.max(0, Math.min(lineIdx, lines.length - 1))];
    const leadingWs = line.text.length - line.text.trimStart().length;
    const trimmedLen = line.text.trim().length;
    if (trimmedLen === 0) {
      return makeRange(line.start, line.end);
    }
    return makeRange(line.start + leadingWs, line.start + leadingWs + trimmedLen);
  };

  const startIdx = Math.max(0, Math.min(lines.length - 1, target.sourceLine - 1));

  // 1. Title header lives in preamble (\title{...}) or YAML frontmatter (title: ...)
  if (target.blockType === 'title-header') {
    if (mode === 'latex') {
      const m = /\\title\s*\{/.exec(source);
      if (m && m.index !== undefined) {
        const openIdx = m.index + m[0].length - 1;
        const closeIdx = findMatchingBrace(source, openIdx);
        return makeRange(m.index, closeIdx !== -1 ? closeIdx + 1 : m.index + m[0].length);
      }
    } else {
      for (let i = 0; i < Math.min(lines.length, 15); i++) {
        if (/^title\s*:/i.test(lines[i].text.trim())) {
          return trimmedLineRange(i);
        }
      }
    }
  }

  // Determine the ending line index of the clicked block
  let endIdx = startIdx;
  if (target.blockType === 'table') {
    if (mode === 'latex') {
      for (let i = startIdx; i < Math.min(lines.length, startIdx + 120); i++) {
        endIdx = i;
        if (/\\end\{(?:tabular\*?|tabularx|longtable|table)\}/.test(lines[i].text)) break;
      }
    } else {
      for (let i = startIdx; i < Math.min(lines.length, startIdx + 120); i++) {
        if (i > startIdx && !lines[i].text.trim().startsWith('|')) break;
        endIdx = i;
      }
    }
  } else if (target.blockType === 'list') {
    if (mode === 'latex') {
      for (let i = startIdx; i < Math.min(lines.length, startIdx + 80); i++) {
        endIdx = i;
        if (/\\end\{(?:itemize|enumerate)\}/.test(lines[i].text)) break;
      }
    } else {
      for (let i = startIdx; i < Math.min(lines.length, startIdx + 80); i++) {
        const t = lines[i].text.trim();
        if (i > startIdx && !/^([-*+]|\d+\.)\s+/.test(t)) break;
        endIdx = i;
      }
    }
  } else if (target.blockType === 'figure') {
    if (mode === 'latex') {
      for (let i = startIdx; i < Math.min(lines.length, startIdx + 15); i++) {
        endIdx = i;
        if (/\\end\{(?:figure|center|flushleft|flushright)\}/.test(lines[i].text)) break;
      }
    } else {
      endIdx = startIdx;
    }
  } else if (target.blockType === 'math-block') {
    for (let i = startIdx; i < Math.min(lines.length, startIdx + 25); i++) {
      endIdx = i;
      if (
        i > startIdx &&
        (/\\end\{(?:equation\*?|align\*?)\}/.test(lines[i].text) ||
          lines[i].text.includes('\\]') ||
          lines[i].text.trim().endsWith('$$'))
      ) {
        break;
      }
    }
  } else {
    for (let i = startIdx; i < Math.min(lines.length, startIdx + 25); i++) {
      if (i > startIdx && lines[i].text.trim() === '') break;
      endIdx = i;
    }
  }

  const windowStartOffset = lines[startIdx].start;
  const windowEndOffset = lines[endIdx].end;
  const windowText = source.slice(windowStartOffset, windowEndOffset);

  // 2. Clicked a {{tag}} chip directly
  if (target.tagKey) {
    const token = `{{${target.tagKey}}}`;
    const idxInWin = windowText.indexOf(token);
    if (idxInWin !== -1) {
      return makeRange(windowStartOffset + idxInWin, windowStartOffset + idxInWin + token.length);
    }
    const globalIdx = source.indexOf(token);
    if (globalIdx !== -1) {
      return makeRange(globalIdx, globalIdx + token.length);
    }
  }

  // 3. Clicked a figure/image
  if (target.blockType === 'figure' && target.assetId) {
    for (let i = startIdx; i <= endIdx; i++) {
      if (lines[i].text.includes(target.assetId)) {
        return trimmedLineRange(i);
      }
    }
    const globalAssetIdx = source.indexOf(target.assetId);
    if (globalAssetIdx !== -1) {
      const lineIdx = offsetToLine(globalAssetIdx) - 1;
      return trimmedLineRange(lineIdx);
    }
  }

  // 4. Clicked a math equation block
  if (target.blockType === 'math-block' && target.mathTex) {
    const firstMathLine = target.mathTex.split('\n')[0]?.trim() ?? '';
    if (firstMathLine) {
      const idxInWin = windowText.indexOf(firstMathLine);
      if (idxInWin !== -1) {
        return makeRange(
          windowStartOffset + idxInWin,
          windowStartOffset + idxInWin + firstMathLine.length
        );
      }
    }
    return trimmedLineRange(startIdx);
  }

  // 5. Clicked a table cell: disambiguate row first using rowHintTexts so duplicate values (e.g. "144.00") hit the exact row
  if (target.blockType === 'table') {
    const hints = (target.rowHintTexts ?? []).map((h) => h.trim()).filter(Boolean);
    let bestLineIdx = -1;
    let bestScore = 0;

    if (hints.length > 0) {
      for (let i = startIdx; i <= endIdx; i++) {
        const lineText = lines[i].text;
        let score = 0;
        for (const h of hints) {
          if (findInSegment(lineText, h, mode)) {
            score += Math.min(h.length, 20);
          }
        }
        if (score > bestScore) {
          bestScore = score;
          bestLineIdx = i;
        }
      }
    }

    if (bestLineIdx !== -1) {
      const rowLine = lines[bestLineIdx];
      if (target.clickedPhrase) {
        const phraseMatch = findInSegment(rowLine.text, target.clickedPhrase, mode);
        if (phraseMatch) {
          return makeRange(rowLine.start + phraseMatch.start, rowLine.start + phraseMatch.end);
        }
      }
      if (target.clickedText) {
        const cellMatch = findInSegment(rowLine.text, target.clickedText, mode);
        if (cellMatch) {
          return makeRange(rowLine.start + cellMatch.start, rowLine.start + cellMatch.end);
        }
      }
      return trimmedLineRange(bestLineIdx);
    }
  }

  // 6. Phrase / text search inside the block window (paragraphs, headings, list items, quotes, or table fallback)
  if (target.clickedPhrase) {
    const phraseMatch = findInSegment(windowText, target.clickedPhrase, mode);
    if (phraseMatch) {
      return makeRange(windowStartOffset + phraseMatch.start, windowStartOffset + phraseMatch.end);
    }
  }

  if (target.clickedText) {
    const textMatch = findInSegment(windowText, target.clickedText, mode);
    if (textMatch) {
      return makeRange(windowStartOffset + textMatch.start, windowStartOffset + textMatch.end);
    }
  }

  // 7. Fallback to the exact starting source line of the block
  return trimmedLineRange(startIdx);
}


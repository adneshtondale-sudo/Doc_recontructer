import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseLatexToBlocks,
  parseMarkdownToBlocks,
  latexToMarkdown,
  markdownToLatex,
  applyHighlightBookmark,
  insertSpotTagInSource,
  renameTagInSource,
  removeTagFromSource,
  extractTagKeysFromSource,
  mergeTemplateValues,
  sanitizeTagKey,
  paginateBlocks,
} from './documentEngine';

test('parseLatexToBlocks parses title, headings, formatting, lists, tables, figures, and math', () => {
  const latex = `\\documentclass[11pt]{article}
\\title{Quarterly Architecture Proposal}
\\author{Northwind Systems}
\\date{May 2026}
\\begin{document}
\\maketitle

\\section{Executive Summary}
This proposal covers \\textbf{Phase One} deliverables for {{client_name}} valued at \\$48,500.

\\begin{itemize}
  \\item Automated PDF extraction with \\textit{lossless assets}
  \\item Live LaTeX typesetting
\\end{itemize}

\\begin{tabular}{l r}
  \\toprule
  Milestone & Amount \\\\
  \\midrule
  Discovery & \\$12,500 \\\\
  Delivery & \\$36,000 \\\\
  \\bottomrule
\\end{tabular}

\\begin{figure}[h]
  \\centering
  \\includegraphics[width=0.80\\textwidth]{fig_1}
  \\caption{System topology diagram}
\\end{figure}

\\begin{equation}
E = mc^2
\\end{equation}
\\end{document}`;

  const blocks = parseLatexToBlocks(latex);
  assert.equal(blocks[0].type, 'title-header');
  if (blocks[0].type === 'title-header') {
    assert.equal(blocks[0].title, 'Quarterly Architecture Proposal');
    assert.equal(blocks[0].author, 'Northwind Systems');
  }

  const heading = blocks.find((b) => b.type === 'heading');
  assert.ok(heading && heading.type === 'heading');
  assert.equal(heading.level, 1);
  assert.equal(heading.rawText, 'Executive Summary');

  const para = blocks.find((b) => b.type === 'paragraph');
  assert.ok(para && para.type === 'paragraph');
  assert.ok(para.segments.some((s) => s.type === 'tag' && s.key === 'client_name'));
  assert.ok(para.rawText.includes('$48,500'));

  const list = blocks.find((b) => b.type === 'list');
  assert.ok(list && list.type === 'list');
  assert.equal(list.items.length, 2);

  const table = blocks.find((b) => b.type === 'table');
  assert.ok(table && table.type === 'table');
  assert.equal(table.headers.length, 2);
  assert.equal(table.rows.length, 2);

  const fig = blocks.find((b) => b.type === 'figure');
  assert.ok(fig && fig.type === 'figure');
  assert.equal(fig.assetId, 'fig_1');
  assert.equal(fig.caption, 'System topology diagram');

  const math = blocks.find((b) => b.type === 'math-block');
  assert.ok(math && math.type === 'math-block');
  assert.equal(math.tex, 'E = mc^2');
});

test('bidirectional LaTeX <-> Markdown conversion preserves headings, images, tables, and tags', () => {
  const md = `---
title: "Service Agreement"
author: "Meridian Legal"
---

# Scope of Work

Prepared for **{{client_company}}** starting on {{start_date}}.

| Item | Rate |
| --- | --- |
| Advisory | $250/hr |

![Signed header crest](asset://logo_1)
`;

  const tex = markdownToLatex(md);
  assert.ok(tex.includes('\\title{Service Agreement}'));
  assert.ok(tex.includes('\\section{Scope of Work}'));
  assert.ok(tex.includes('\\textbf{{{client_company}}}'));
  assert.ok(tex.includes('\\includegraphics[width=0.82\\textwidth]{logo_1}'));
  assert.ok(tex.includes('\\caption{Signed header crest}'));

  const roundTripMd = latexToMarkdown(tex);
  assert.ok(roundTripMd.includes('# Scope of Work'));
  assert.ok(roundTripMd.includes('{{client_company}}'));
  assert.ok(roundTripMd.includes('![Signed header crest](asset://logo_1)'));
});

test('applyHighlightBookmark handles plain text and LaTeX-escaped currency amounts', () => {
  const latex = `The total contract value is \\$48,500 payable by Acme Corp.`;
  const res1 = applyHighlightBookmark(latex, '$48,500', 'Total Amount');
  assert.equal(res1.matched, true);
  assert.ok(res1.updatedSource.includes('{{total_amount}}'));

  const res2 = applyHighlightBookmark(res1.updatedSource, 'Acme Corp', 'client_name');
  assert.equal(res2.matched, true);
  assert.equal(res2.updatedSource, 'The total contract value is {{total_amount}} payable by {{client_name}}.');
});

test('insertSpotTagInSource, renameTagInSource, removeTagFromSource, and mergeTemplateValues work end-to-end', () => {
  const md = `# Overview\n\nPrepared for the board of directors.\n`;
  const inserted = insertSpotTagInSource(md, 'Prepared for the board of directors.', 12, 'Recipient Name');
  assert.equal(inserted.inserted, true);
  assert.ok(inserted.updatedSource.includes('{{recipient_name}}'));

  const renamed = renameTagInSource(inserted.updatedSource, 'recipient_name', 'board_chair');
  assert.deepEqual(extractTagKeysFromSource(renamed), ['board_chair']);

  const merged = mergeTemplateValues(renamed, { board_chair: 'Elena Vance' });
  assert.ok(merged.includes('Elena Vance'));

  const removed = removeTagFromSource(renamed, 'board_chair', '');
  assert.deepEqual(extractTagKeysFromSource(removed), []);
  assert.equal(sanitizeTagKey('  Effective Date (2026)! '), 'effective_date_2026');
});

test('paginateBlocks honors explicit page breaks', () => {
  const md = `# Page One\n\nFirst paragraph.\n\n<!-- pagebreak -->\n\n# Page Two\n\nSecond paragraph.\n`;
  const blocks = parseMarkdownToBlocks(md);
  const pages = paginateBlocks(blocks, 'letter');
  assert.equal(pages.length, 2);
});

test('insertSpotTagInSource snaps mid-word clicks to word boundary', () => {
  const text = 'Extracting every figure into an indexed asset library.';
  // Offset 43 lands inside "asset" ("asse|t")
  const res = insertSpotTagInSource(text, text, 43, 'Deployment Region');
  assert.equal(res.inserted, true);
  assert.ok(!res.updatedSource.includes('asse '));
  assert.ok(res.updatedSource.includes('asset {{deployment_region}} library.'));
});

test('parseLatexToBlocks preserves table column alignments, multicolumn, rowcolor, midrule, and borderless grids', () => {
  const tex = `\\documentclass[10pt]{article}
\\renewcommand{\\familydefault}{\\sfdefault}
\\begin{document}
\\begin{tabular}{l l l r}
  \\toprule
  \\rowcolor{tableband} \\textbf{Trans Date} & \\textbf{Description} & \\textbf{Voucher} & \\textbf{Amount} \\\\
  \\midrule
  \\multicolumn{4}{l}{\\textbf{Charges}} \\\\
  10/15/2025 & Transient Room & twr-604 & 144.00 \\\\
  \\midrule
  & Total Charges & & 326.88 \\\\
  \\bottomrule
\\end{tabular}

\\begin{tabular}{l l}
  \\textbf{Guest Name} & Adnesh Tondale \\\\
  \\textbf{Room} & 604 \\\\
\\end{tabular}
\\end{document}`;

  const blocks = parseLatexToBlocks(tex);
  assert.equal(blocks.length, 2);
  const ruled = blocks[0];
  assert.equal(ruled.type, 'table');
  if (ruled.type === 'table') {
    assert.deepEqual(ruled.alignments, ['left', 'left', 'left', 'right']);
    assert.equal(ruled.borderless, false);
    assert.equal(ruled.headerMeta?.shaded, true);
    assert.equal(ruled.bodyCells?.[0]?.[0]?.colSpan, 4);
    assert.equal(ruled.rowMeta?.[2]?.topRule, true);
  }
  const grid = blocks[1];
  assert.equal(grid.type, 'table');
  if (grid.type === 'table') {
    assert.equal(grid.borderless, true);
  }
});

test('parseLatexToBlocks handles tabular*, nested @{...} specs, \\noindent\\begin{tabular}, and \\vfill', () => {
  const tex = `\\documentclass[10pt]{article}
\\begin{document}
\\noindent\\begin{tabular}{@{} l @{\\hspace{2.5em}} l @{}}
  \\textbf{Send to} & \\textbf{Adnesh Sanjeev Tondale} \\\\
  \\textbf{Phone} & 510-427-3134 \\\\[1.2em]
\\end{tabular}

\\begin{tabular*}{\\linewidth}{@{\\extracolsep{\\fill}} l l l l l r @{}}
  \\toprule
  \\rowcolor{tableband} \\textbf{Trans Date} & \\textbf{Description} & & & \\textbf{Voucher} & \\textbf{Amount} \\\\
  \\multicolumn{6}{@{}l}{\\textbf{Charges}} \\\\
  \\rowcolor{tableband} 10/15/2025 & Transient Room & Best Available Rate & & twr-604 & 144.00 \\\\
  \\midrule
  & Total Charges & & & & 326.88 \\\\
  \\bottomrule
\\end{tabular*}
\\vfill
\\end{document}`;

  const blocks = parseLatexToBlocks(tex);
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].type, 'table');
  assert.equal(blocks[1].type, 'table');
  if (blocks[0].type === 'table') {
    assert.equal(blocks[0].borderless, true);
    assert.deepEqual(blocks[0].alignments, ['left', 'left']);
  }
  if (blocks[1].type === 'table') {
    assert.equal(blocks[1].borderless, false);
    assert.deepEqual(blocks[1].alignments, ['left', 'left', 'left', 'left', 'left', 'right']);
    assert.equal(blocks[1].bodyCells?.[0]?.[0]?.colSpan, 6);
    assert.equal(blocks[1].bodyCells?.[0]?.[0]?.rawText, 'Charges');
    assert.equal(blocks[1].rowMeta?.[2]?.topRule, true);
  }
});

test('findSourceRangeForPreviewClick resolves exact lines and snippets in LaTeX and Markdown', async () => {
  const { findSourceRangeForPreviewClick } = await import('./documentEngine');

  const tex = [
    '\\documentclass[10pt]{article}',
    '\\title{Folio Statement}',
    '\\begin{document}',
    '\\begin{figure}[h]',
    '  \\centering',
    '  \\includegraphics[width=0.33\\textwidth]{fig_p1_1.png}',
    '\\end{figure}',
    '',
    'Reservation Number {{reservation_id}}',
    '',
    '\\begin{tabular}{l l l r}',
    '  \\toprule',
    '  \\textbf{Trans Date} & \\textbf{Description} & \\textbf{Voucher} & \\textbf{Amount} \\\\',
    '  10/15/2025 & Transient Room & twr-604 & 144.00 \\\\',
    '  10/16/2025 & Transient Room & twr-604 & 144.00 \\\\',
    '  & Total Charges & & 326.88 \\\\',
    '  \\bottomrule',
    '\\end{tabular}',
    '\\end{document}',
  ].join('\n');

  const blocks = parseLatexToBlocks(tex);
  const figBlock = blocks.find((b) => b.type === 'figure')!;
  const paraBlock = blocks.find((b) => b.type === 'paragraph')!;
  const tableBlock = blocks.find((b) => b.type === 'table')!;

  // 1. Clicking logo highlights the \includegraphics line (line 6)
  const figRes = findSourceRangeForPreviewClick(tex, 'latex', {
    blockId: figBlock.id,
    blockType: 'figure',
    sourceLine: figBlock.sourceLine,
    assetId: 'fig_p1_1.png',
  });
  assert.equal(figRes.startLine, 6);
  assert.ok(tex.slice(figRes.startOffset, figRes.endOffset).includes('fig_p1_1.png'));

  // 2. Clicking a {{tag}} chip highlights the exact tag token on line 9
  const tagRes = findSourceRangeForPreviewClick(tex, 'latex', {
    blockId: paraBlock.id,
    blockType: 'paragraph',
    sourceLine: paraBlock.sourceLine,
    tagKey: 'reservation_id',
  });
  assert.equal(tagRes.startLine, 9);
  assert.equal(tex.slice(tagRes.startOffset, tagRes.endOffset), '{{reservation_id}}');

  // 3. Clicking "144.00" on the SECOND row (10/16/2025) highlights line 15, NOT line 14!
  const row2Res = findSourceRangeForPreviewClick(tex, 'latex', {
    blockId: tableBlock.id,
    blockType: 'table',
    sourceLine: tableBlock.sourceLine,
    clickedText: '144.00',
    rowHintTexts: ['10/16/2025', 'Transient Room', 'twr-604', '144.00'],
  });
  assert.equal(row2Res.startLine, 15);
  assert.equal(tex.slice(row2Res.startOffset, row2Res.endOffset), '144.00');

  // 4. Markdown table and paragraph click resolution
  const md = [
    '---',
    'title: "Quarterly Brief"',
    '---',
    '',
    '## Pricing Summary',
    '',
    'This agreement covers **enterprise automation** and custom template exports.',
    '',
    '| Item | Cost |',
    '| :--- | ---: |',
    '| Setup Fee | $1,200 |',
    '| Annual License | $4,800 |',
  ].join('\n');

  const mdBlocks = parseMarkdownToBlocks(md);
  const mdPara = mdBlocks.find((b) => b.type === 'paragraph')!;
  const mdTable = mdBlocks.find((b) => b.type === 'table')!;

  const mdParaRes = findSourceRangeForPreviewClick(md, 'markdown', {
    blockId: mdPara.id,
    blockType: 'paragraph',
    sourceLine: mdPara.sourceLine,
    clickedText: mdPara.type === 'paragraph' ? mdPara.rawText : '',
    clickedPhrase: 'enterprise automation',
  });
  assert.equal(mdParaRes.startLine, 7);
  assert.equal(md.slice(mdParaRes.startOffset, mdParaRes.endOffset), 'enterprise automation');

  const mdTableRes = findSourceRangeForPreviewClick(md, 'markdown', {
    blockId: mdTable.id,
    blockType: 'table',
    sourceLine: mdTable.sourceLine,
    clickedText: '$4,800',
    rowHintTexts: ['Annual License', '$4,800'],
  });
  assert.equal(mdTableRes.startLine, 12);
  assert.equal(md.slice(mdTableRes.startOffset, mdTableRes.endOffset), '$4,800');
});

test('parseLatexToBlocks & Markdown round-trip preserve dashed boxes, 2-column cards, red textcolor, line breaks, and nested click-to-source', async () => {
  const { findSourceRangeForPreviewClick } = await import('./documentEngine');

  const tex = [
    '\\documentclass[10pt]{article}',
    '\\renewcommand{\\familydefault}{\\sfdefault}',
    '\\begin{document}',
    '\\begin{tcolorbox}[colframe=#396eba, dashed]',
    '\\begin{figure}[h]',
    '  \\centering',
    '  \\includegraphics[width=1.00\\textwidth]{fig_p1_2.png}',
    '\\end{figure}',
    '',
    '\\noindent\\begin{minipage}[t]{0.60\\textwidth}',
    '\\textbf{Hayward Honda} \\\\',
    '25715 Mission Blvd \\\\',
    'Hayward, CA 94544',
    '',
    '\\textbf{Phone Number:} (510) 582-1300',
    '\\end{minipage}\\hfill\\fcolorbox{#bcbcbc}{white}{\\begin{minipage}[t]{0.34\\textwidth}',
    '\\centering',
    '\\includegraphics[width=0.14\\textwidth]{fig_p1_1.png} \\\\',
    '\\textbf{Hayward Honda}',
    '\\end{minipage}}',
    '',
    '{\\Large \\textbf{Member Discount:} \\textcolor[HTML]{FF0000}{\\textbf{15\\%}}}',
    '',
    '{\\large \\textbf{Expiration Date:} 11/3/2025}',
    '',
    '\\begin{enumerate}',
    '  \\item \\textbf{Contact} the participating service center above.',
    '  \\item \\textbf{Present} the authorization number.',
    '\\end{enumerate}',
    '\\end{tcolorbox}',
    '',
    '{\\footnotesize *15\\% Discount only applies to participating service centers.}',
    '\\end{document}',
  ].join('\n');

  const blocks = parseLatexToBlocks(tex);
  assert.equal(blocks.length, 2, 'Expected outer dashed box and below-box disclaimer');

  const box = blocks[0];
  assert.equal(box.type, 'box');
  if (box.type === 'box') {
    assert.equal(box.style, 'dashed');
    assert.equal(box.borderColor, '#396eba');

    // Hero banner inside box
    assert.equal(box.children[0].type, 'figure');

    // 2-column section with right boxed card
    const cols = box.children.find((c) => c.type === 'columns');
    assert.ok(cols && cols.type === 'columns');
    assert.equal(cols.rightBoxed, true);
    assert.equal(cols.rightBorderColor, '#bcbcbc');
    assert.ok(cols.left[0].type === 'paragraph');
    if (cols.left[0].type === 'paragraph') {
      assert.ok(cols.left[0].segments.some((s) => s.type === 'line-break'));
    }

    // Large red 15% callout
    const discountPara = box.children.find(
      (c) => c.type === 'paragraph' && c.rawText.includes('Member Discount:')
    );
    assert.ok(discountPara && discountPara.type === 'paragraph');
    assert.equal(discountPara.fontSize, 'xl');
    const redSeg = discountPara.segments.find((s) => s.type === 'color');
    assert.ok(redSeg && redSeg.type === 'color');
    assert.equal(redSeg.color.toLowerCase(), '#ff0000');
    assert.ok(
      redSeg.children.some(
        (c) => c.type === 'bold' && c.children.some((g) => g.type === 'text' && g.text === '15%')
      ),
      `Expected bold 15% inside red color segment, got: ${JSON.stringify(redSeg.children)}`
    );

    // Ordered list
    const list = box.children.find((c) => c.type === 'list');
    assert.ok(list && list.type === 'list');
    assert.equal(list.ordered, true);
    assert.equal(list.items.length, 2);

    // Click-to-source resolves exact nested line inside the tcolorbox!
    const clickRes = findSourceRangeForPreviewClick(tex, 'latex', {
      blockId: discountPara.id,
      blockType: 'paragraph',
      sourceLine: discountPara.sourceLine,
      clickedText: discountPara.rawText,
      clickedPhrase: '15%',
    });
    assert.equal(clickRes.startLine, 22);
    assert.ok(tex.slice(clickRes.startOffset, clickRes.endOffset).includes('15'));
  }

  // Disclaimer outside box has xs font size
  const disclaimer = blocks[1];
  assert.equal(disclaimer.type, 'paragraph');
  if (disclaimer.type === 'paragraph') {
    assert.equal(disclaimer.fontSize, 'xs');
  }

  // Bidirectional LaTeX -> Markdown -> Blocks round-trip preserves box, columns, color, and list
  const md = latexToMarkdown(tex);
  assert.ok(md.includes(':::box[dashed #396eba]'), `Expected :::box in:\n${md}`);
  assert.ok(md.includes(':::columns['), `Expected :::columns in:\n${md}`);
  assert.ok(md.includes(':::right[boxed #bcbcbc]'), `Expected :::right[boxed] in:\n${md}`);
  assert.ok(md.includes('[**15%**]{color=#ff0000}'), `Expected colored span in:\n${md}`);

  const mdBlocks = parseMarkdownToBlocks(md);
  assert.equal(mdBlocks[0].type, 'box');
  if (mdBlocks[0].type === 'box') {
    assert.equal(mdBlocks[0].style, 'dashed');
    assert.ok(mdBlocks[0].children.some((c) => c.type === 'columns' && c.rightBoxed));
    const mdDiscount = mdBlocks[0].children.find(
      (c) => c.type === 'paragraph' && c.rawText.includes('Member Discount:')
    );
    assert.ok(mdDiscount && mdDiscount.type === 'paragraph');
    assert.ok(mdDiscount.segments.some((s) => s.type === 'color' && s.color === '#ff0000'));
  }

  // Entire 1-page coupon paginates cleanly onto 1 page
  const pages = paginateBlocks(blocks, 'letter');
  assert.equal(pages.length, 1);
});

test('parseLatexToBlocks parses bordered 2-column resume grids with \\cline, \\multirow, nested tabularx/itemize, \\href, and inline sizes', () => {
  const tex = [
    '\\documentclass[10pt]{article}',
    '\\usepackage{hyperref}',
    '\\usepackage{multirow}',
    '\\usepackage{tabularx}',
    '\\renewcommand{\\familydefault}{\\sfdefault}',
    '\\begin{document}',
    '\\begin{center}',
    '{\\Large \\textbf{Adnesh Tondale}} \\\\',
    '{\\small \\href{mailto:atondale@scu.edu}{atondale@scu.edu} \\textbullet\\ (510)-427-3134 \\textbullet\\ \\href{https://www.linkedin.com/in/adnesh-tondale-9707b1252/}{https://www.linkedin.com/in/adnesh-tondale-9707b1252/} \\textbullet\\ \\href{https://github.com/Adnesh747}{https://github.com/Adnesh747}}',
    '\\end{center}',
    '',
    '\\begin{tabular}{|p{0.33\\textwidth}|p{0.67\\textwidth}|}',
    '\\hline',
    '\\textbf{Adnesh Tondale} & \\multirow{3}{*}{\\textbf{Education} \\\\',
    "Bachelor's in science, Mechanical Engineering. Minoring in Business Analytics \\\\",
    'August 2020 -- June 2024 \\\\',
    'Santa Clara University \\\\',
    '\\textbf{Relevant Coursework} (* will be completed by summer 2023)',
    '',
    '\\begin{tabularx}{\\linewidth}{@{}X X X@{}}',
    '\\begin{itemize}[leftmargin=*, nosep, topsep=0pt] \\item Graphical Comm in Design \\item Materials \\& Manufacture Process \\end{itemize} & \\begin{itemize}[leftmargin=*, nosep, topsep=0pt] \\item Mechanics I: Statics \\item Thermodynamics I \\end{itemize} & \\begin{itemize}[leftmargin=*, nosep, topsep=0pt] \\item Electric Circuits I \\item Mech III: Strength of Materials \\end{itemize}',
    '\\end{tabularx}} \\\\',
    '\\cline{1-1}',
    '\\textbf{Period 6} & \\\\',
    '\\cline{1-1}',
    '2026 & \\\\',
    '\\hline',
    '\\end{tabular}',
    '\\end{document}',
  ].join('\n');

  const blocks = parseLatexToBlocks(tex);
  assert.equal(blocks.length, 2, 'Expected centered header paragraph and bordered 2-column table');

  // 1. Centered header has inline sized Large name + small clickable links
  const header = blocks[0];
  assert.equal(header.type, 'paragraph');
  if (header.type === 'paragraph') {
    assert.equal(header.align, 'center');
    assert.equal(header.fontSize, 'base', 'Mixed-size center block should keep inline sizes rather than forcing whole block to xl');
    const xlSeg = header.segments.find((s) => s.type === 'sized' && s.size === 'xl');
    assert.ok(xlSeg, 'Expected inline xl sized segment for Adnesh Tondale');
    const smSeg = header.segments.find((s) => s.type === 'sized' && s.size === 'sm');
    assert.ok(smSeg && smSeg.type === 'sized');
    assert.ok(
      smSeg.children.some((c) => c.type === 'link' && c.url === 'mailto:atondale@scu.edu'),
      'Expected mailto link inside contact line'
    );
    assert.ok(
      smSeg.children.some((c) => c.type === 'link' && c.url === 'https://github.com/Adnesh747'),
      'Expected GitHub https link inside contact line'
    );
    assert.ok(header.rawText.includes('•'), 'Expected \\textbullet to decode to bullet character');
    assert.ok(!header.rawText.includes('\\'), `Expected no stray backslash in header: ${header.rawText}`);
  }

  // 2. Outer bordered table stays 2 columns with widths [33, 67], rowSpan=3, and \cline{1-1} topRule
  const tbl = blocks[1];
  assert.equal(tbl.type, 'table');
  if (tbl.type === 'table') {
    assert.equal(tbl.bordered, true);
    assert.equal(tbl.borderless, false);
    assert.equal(tbl.alignments?.length, 2, 'Outer table must stay 2 columns and NOT split on nested tabularx &');
    assert.deepEqual(tbl.columnWidths, [33, 67]);

    assert.equal(tbl.headerCells?.length, 2);
    assert.equal(tbl.headerCells?.[0].rawText, 'Adnesh Tondale');
    const rightCell = tbl.headerCells?.[1];
    assert.ok(rightCell);
    assert.equal(rightCell.rowSpan, 3);
    assert.ok(rightCell.blocks && rightCell.blocks.length >= 2, 'Right cell should contain nested paragraph + nested table');

    // No raw LaTeX environment syntax leaked anywhere in rightCell plain text
    assert.ok(!rightCell.rawText.includes('\\begin{'), `Raw \\begin leaked: ${rightCell.rawText}`);
    assert.ok(!rightCell.rawText.includes('\\item'), `Raw \\item leaked: ${rightCell.rawText}`);
    assert.ok(rightCell.rawText.includes('Graphical Comm in Design'));
    assert.ok(rightCell.rawText.includes('Mechanics I: Statics'));
    assert.ok(rightCell.rawText.includes('Electric Circuits I'));

    // Nested 3-column table has 3 cells each containing a list block
    const nestedTable = rightCell.blocks?.find((b) => b.type === 'table');
    assert.ok(nestedTable && nestedTable.type === 'table');
    assert.equal(nestedTable.borderless, true);
    assert.equal(nestedTable.headerCells?.length, 3);
    for (const c of nestedTable.headerCells ?? []) {
      const nestedList = c.blocks?.find((b) => b.type === 'list');
      assert.ok(nestedList && nestedList.type === 'list' && nestedList.items.length === 2);
    }

    // Body rows have Period 6 and 2026 in col 1 with cell.topRule=true (from \cline{1-1}) and covered col 2 skipped
    assert.equal(tbl.bodyCells?.length, 2);
    assert.equal(tbl.bodyCells?.[0].length, 1);
    assert.equal(tbl.bodyCells?.[0][0].rawText, 'Period 6');
    assert.equal(tbl.bodyCells?.[0][0].topRule, true);
    assert.equal(tbl.bodyCells?.[1].length, 1);
    assert.equal(tbl.bodyCells?.[1][0].rawText, '2026');
    assert.equal(tbl.bodyCells?.[1][0].topRule, true);
  }
});

test('parseLatexToBlocks & Markdown round-trip handle {\\color{magenta}...}, {\\Huge ...}, [tr] top-right corners, and [b!] bottom banners', () => {
  const tex = [
    '\\documentclass[10pt]{article}',
    '\\renewcommand{\\familydefault}{\\sfdefault}',
    '\\begin{document}',
    '\\begin{figure}[tr]',
    '  \\raggedleft',
    '  \\includegraphics[width=0.29\\textwidth]{img_p0_1.png}',
    '\\end{figure}',
    '',
    '{\\Large \\textcolor[HTML]{6D64E8}{\\textbf{Your Company}}}',
    '',
    '{\\Huge \\textcolor[HTML]{283592}{Product Brochure}}',
    '',
    '{\\color{magenta}September 04, 20XX}',
    '',
    '{\\color[HTML]{E01B84}\\textbf{Lorem ipsum}}',
    '',
    '\\begin{figure}[b!]',
    '  \\centering',
    '  \\includegraphics[width=1.00\\textwidth]{img_p0_3.png}',
    '\\end{figure}',
    '\\end{document}',
  ].join('\n');

  const blocks = parseLatexToBlocks(tex);

  // 1. Top-right corner graphic parsed with placement='top-right-corner'
  const corner = blocks.find((b) => b.type === 'figure' && b.assetId === 'img_p0_1.png');
  assert.ok(corner && corner.type === 'figure');
  assert.equal(corner.placement, 'top-right-corner');
  assert.equal(corner.widthPercent, 29);

  // 2. Hero title parsed as 2xl + navy color
  const hero = blocks.find((b) => b.type === 'paragraph' && b.rawText === 'Product Brochure');
  assert.ok(hero && hero.type === 'paragraph');
  assert.equal(hero.fontSize, '2xl');
  assert.ok(hero.segments.some((s) => s.type === 'color' && s.color === '#283592'));

  // 3. {\color{magenta}September 04, 20XX} parses cleanly without leaking raw LaTeX
  const datePara = blocks.find((b) => b.type === 'paragraph' && b.rawText === 'September 04, 20XX');
  assert.ok(datePara && datePara.type === 'paragraph', 'Expected clean date text without raw \\color leak');
  assert.ok(datePara.segments.some((s) => s.type === 'color' && s.color === '#e01b84'));

  // 4. {\color[HTML]{E01B84}\textbf{Lorem ipsum}} parses color + bold
  const subPara = blocks.find((b) => b.type === 'paragraph' && b.rawText === 'Lorem ipsum');
  assert.ok(subPara && subPara.type === 'paragraph');
  assert.ok(subPara.segments.some((s) => s.type === 'color' && s.color === '#e01b84'));

  // 5. Full-bleed bottom footer banner parsed with placement='bottom-banner'
  const banner = blocks.find((b) => b.type === 'figure' && b.assetId === 'img_p0_3.png');
  assert.ok(banner && banner.type === 'figure');
  assert.equal(banner.placement, 'bottom-banner');

  // 6. Edge decorations carry 0 pagination weight (stay on page 1)
  const pages = paginateBlocks(blocks, 'letter');
  assert.equal(pages.length, 1);

  // 7. Markdown round-trip preserves pos=top-right and pos=bottom-banner
  const md = latexToMarkdown(tex);
  assert.ok(md.includes('![](asset://img_p0_1.png){width=29% pos=top-right}'), `Expected pos=top-right in:\n${md}`);
  assert.ok(md.includes('![](asset://img_p0_3.png){width=100% pos=bottom-banner}'), `Expected pos=bottom-banner in:\n${md}`);

  const mdBlocks = parseMarkdownToBlocks(md);
  const mdCorner = mdBlocks.find((b) => b.type === 'figure' && b.assetId === 'img_p0_1.png');
  const mdBanner = mdBlocks.find((b) => b.type === 'figure' && b.assetId === 'img_p0_3.png');
  assert.ok(mdCorner && mdCorner.type === 'figure' && mdCorner.placement === 'top-right-corner');
  assert.ok(mdBanner && mdBanner.type === 'figure' && mdBanner.placement === 'bottom-banner');
});




import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLatexFromSpatialPages, type SpatialPageData } from './pdfSpatialParser';

test('buildLatexFromSpatialPages reconstructs hotel folio with top logo, key-value header, ruled right-aligned table, and footer', () => {
  const folioPage: SpatialPageData = {
    pageNumber: 1,
    width: 612,
    height: 792,
    preferSansSerif: true,
    images: [
      {
        assetId: 'fig_p1_1.png',
        x: 205.7,
        yTop: 765.9,
        yBottom: 691.5,
        width: 201.7,
        height: 74.4,
      },
    ],
    rules: [
      { x: 18, y: 545, width: 572, height: 1, kind: 'rule' },
      { x: 18, y: 522, width: 572, height: 14, kind: 'shade' },
      { x: 96, y: 460, width: 494, height: 1, kind: 'rule' },
      { x: 96, y: 423, width: 494, height: 1, kind: 'rule' },
    ],
    items: [
      { str: 'Reservation Number 9363', x: 21, y: 676, width: 105, fontSize: 9, isBold: false, isItalic: false },
      { str: 'Send to', x: 22, y: 658, width: 33, fontSize: 9, isBold: true, isItalic: false },
      { str: 'Adnesh Sanjeev Tondale', x: 80, y: 657, width: 107, fontSize: 9, isBold: true, isItalic: false },
      { str: 'Phone', x: 22, y: 609, width: 28, fontSize: 9, isBold: true, isItalic: false },
      { str: '510-427-3134', x: 80, y: 608, width: 56, fontSize: 9, isBold: false, isItalic: false },
      { str: 'Guest Name', x: 21, y: 588, width: 53, fontSize: 9, isBold: true, isItalic: false },
      { str: 'Adnesh Sanjeev Tondale', x: 81, y: 587, width: 101, fontSize: 9, isBold: false, isItalic: false },
      { str: 'Arrival Date', x: 334, y: 588, width: 51, fontSize: 9, isBold: true, isItalic: false },
      { str: 'Departure Date', x: 446, y: 588, width: 65, fontSize: 9, isBold: true, isItalic: false },
      { str: '10/15/2025', x: 334, y: 575, width: 45, fontSize: 9, isBold: false, isItalic: false },
      { str: '10/17/2025', x: 446, y: 574, width: 45, fontSize: 9, isBold: false, isItalic: false },
      { str: 'Room Information', x: 334, y: 550, width: 77, fontSize: 9, isBold: true, isItalic: false },
      { str: '604 - Deluxe Tower 2 Queens', x: 445, y: 550, width: 120, fontSize: 9, isBold: false, isItalic: false },
      { str: 'Folio Number 13005', x: 20, y: 537, width: 82, fontSize: 9, isBold: false, isItalic: false },
      { str: 'Trans Date', x: 27, y: 526, width: 47, fontSize: 9, isBold: true, isItalic: false },
      { str: 'Description', x: 97, y: 525, width: 50, fontSize: 9, isBold: true, isItalic: false },
      { str: 'Voucher', x: 461, y: 525, width: 36, fontSize: 9, isBold: true, isItalic: false },
      { str: 'Amount', x: 553, y: 525, width: 34, fontSize: 9, isBold: true, isItalic: false },
      { str: 'Charges', x: 18, y: 515, width: 36, fontSize: 8, isBold: true, isItalic: false },
      { str: '10/15/2025', x: 32, y: 503, width: 45, fontSize: 9, isBold: false, isItalic: false },
      { str: 'Transient Room', x: 97, y: 503, width: 64, fontSize: 9, isBold: false, isItalic: false },
      { str: 'Best Available Rate', x: 249, y: 503, width: 79, fontSize: 9, isBold: false, isItalic: false },
      { str: 'twr-604', x: 461, y: 503, width: 30, fontSize: 9, isBold: false, isItalic: false },
      { str: '144.00', x: 560, y: 503, width: 28, fontSize: 9, isBold: false, isItalic: false },
      { str: 'County Tax Rooms Subtotal', x: 97, y: 480, width: 113, fontSize: 9, isBold: false, isItalic: false },
      { str: '19.30', x: 565, y: 479, width: 23, fontSize: 9, isBold: false, isItalic: false },
      { str: 'Total Charges', x: 97, y: 453, width: 57, fontSize: 9, isBold: false, isItalic: false },
      { str: '326.88', x: 560, y: 452, width: 28, fontSize: 9, isBold: false, isItalic: false },
      { str: 'Payments', x: 18, y: 442, width: 44, fontSize: 8, isBold: true, isItalic: false },
      { str: '10/17/2025', x: 32, y: 429, width: 45, fontSize: 9, isBold: false, isItalic: false },
      { str: 'VISA', x: 97, y: 429, width: 21, fontSize: 9, isBold: false, isItalic: false },
      { str: '############6690', x: 249, y: 429, width: 80, fontSize: 9, isBold: false, isItalic: false },
      { str: '0000010346', x: 461, y: 429, width: 50, fontSize: 9, isBold: false, isItalic: false },
      { str: '-326.88', x: 557, y: 429, width: 31, fontSize: 9, isBold: false, isItalic: false },
      { str: 'Balance Due:', x: 450, y: 404, width: 57, fontSize: 9, isBold: true, isItalic: false },
      { str: '0.00', x: 570, y: 403, width: 18, fontSize: 9, isBold: true, isItalic: false },
      {
        str: '12684 W Gila Bend Hwy, Casa Grande, AZ 85193 US | Phone: 5208366444 | https://www.franciscogrande.com/',
        x: 76,
        y: 28,
        width: 451,
        fontSize: 9,
        isBold: false,
        isItalic: false,
      },
    ],
  };

  const { latex } = buildLatexFromSpatialPages([folioPage], 'Folio 13005');

  // 1. Logo must appear BEFORE Reservation Number 9363 (at the top of the document!)
  const logoIdx = latex.indexOf('fig_p1_1.png');
  const resIdx = latex.indexOf('Reservation Number 9363');
  assert.ok(logoIdx !== -1 && resIdx !== -1 && logoIdx < resIdx, 'Logo should precede Reservation Number');

  // 2. Sans-serif family directive preserved
  assert.ok(latex.includes('\\renewcommand{\\familydefault}{\\sfdefault}'));

  // 3. Financial table detected with right-aligned Amount column (l l l r)
  assert.ok(latex.includes('\\begin{tabular}{l l l r}'), `Expected tabular {l l l r} in:\n${latex}`);
  assert.ok(latex.includes('\\textbf{Trans Date} & \\textbf{Description} & \\textbf{Voucher} & \\textbf{Amount}'));
  assert.ok(latex.includes('\\multicolumn{4}{l}{\\textbf{Charges}}'));
  assert.ok(latex.includes('10/15/2025 & Transient Room Best Available Rate & twr-604 & 144.00'));
  assert.ok(latex.includes('& County Tax Rooms Subtotal &  & 19.30'));
  assert.ok(latex.includes('\\textbf{Balance Due:} & \\textbf{0.00}'));

  // 4. Centered footer at bottom
  assert.ok(latex.includes('\\begin{center}\n\\small 12684 W Gila Bend Hwy'));
});

test('buildLatexFromSpatialPages reconstructs Costco Auto Program coupon with dashed box, hero banners, 2-column dealer card, red 15%, and ordered steps', () => {
  const couponPage: SpatialPageData = {
    pageNumber: 1,
    width: 612,
    height: 792,
    preferSansSerif: true,
    boxes: [
      {
        x: 25.6,
        yBottom: 306.0,
        yTop: 735.6,
        width: 567.2,
        height: 429.6,
        style: 'dashed',
        borderColor: '#396eba',
      },
      {
        x: 393.2,
        yBottom: 521.6,
        yTop: 588.8,
        width: 192.0,
        height: 67.2,
        style: 'solid',
        borderColor: '#bcbcbc',
      },
    ],
    images: [
      {
        assetId: 'fig_p1_2.png',
        x: 29.2,
        yTop: 732.0,
        yBottom: 612.0,
        width: 560.0,
        height: 120.0,
      },
      {
        assetId: 'fig_p1_1.png',
        x: 471.6,
        yTop: 580.0,
        yBottom: 552.0,
        width: 36.0,
        height: 28.0,
      },
      {
        assetId: 'fig_p1_3.png',
        x: 29.2,
        yTop: 459.2,
        yBottom: 429.6,
        width: 556.0,
        height: 29.6,
      },
    ],
    rules: [],
    items: [
      { str: 'Hayward Honda', x: 33.2, y: 586.8, width: 82.0, fontSize: 11.2, isBold: true, isItalic: false },
      { str: '25715 Mission Blvd', x: 33.2, y: 568.4, width: 97.6, fontSize: 11.2, isBold: false, isItalic: false },
      { str: 'Hayward, CA 94544', x: 33.2, y: 555.6, width: 100.1, fontSize: 11.2, isBold: false, isItalic: false },
      { str: 'Hayward Honda', x: 446.8, y: 538.0, width: 85.6, fontSize: 11.2, isBold: true, isItalic: false },
      { str: 'Phone Number:', x: 33.2, y: 538.0, width: 83.2, fontSize: 11.2, isBold: true, isItalic: false },
      { str: ' (510) 582-1300', x: 116.4, y: 538.0, width: 79.0, fontSize: 11.2, isBold: false, isItalic: false },
      { str: 'Member Discount:', x: 33.2, y: 511.6, width: 152.0, fontSize: 18.0, isBold: true, isItalic: false },
      { str: ' 15%', x: 189.0, y: 511.6, width: 42.0, fontSize: 20.0, isBold: true, isItalic: false, color: '#ff0000' },
      { str: 'Expiration Date:', x: 33.2, y: 488.4, width: 108.0, fontSize: 14.0, isBold: true, isItalic: false },
      { str: ' 11/3/2025', x: 143.0, y: 488.4, width: 65.0, fontSize: 14.0, isBold: false, isItalic: false },
      { str: 'Authorization Number:', x: 33.2, y: 467.6, width: 146.0, fontSize: 14.0, isBold: true, isItalic: false },
      { str: ' 07575-739537-14-122', x: 181.0, y: 467.6, width: 142.0, fontSize: 14.0, isBold: false, isItalic: false },
      { str: '1. ', x: 39.0, y: 408.0, width: 12.0, fontSize: 11.2, isBold: false, isItalic: false },
      { str: 'Contact', x: 54.0, y: 408.0, width: 42.0, fontSize: 11.2, isBold: true, isItalic: false },
      { str: ' the participating service center above.', x: 96.0, y: 408.0, width: 192.0, fontSize: 11.2, isBold: false, isItalic: false },
      { str: '2. ', x: 39.0, y: 392.0, width: 12.0, fontSize: 11.2, isBold: false, isItalic: false },
      { str: 'Present', x: 54.0, y: 392.0, width: 42.0, fontSize: 11.2, isBold: true, isItalic: false },
      { str: ' the authorization number and your Costco membership card when you authorize service.', x: 96.0, y: 392.0, width: 430.0, fontSize: 11.2, isBold: false, isItalic: false },
      { str: '3. ', x: 39.0, y: 376.0, width: 12.0, fontSize: 11.2, isBold: false, isItalic: false },
      { str: 'Save', x: 54.0, y: 376.0, width: 28.0, fontSize: 11.2, isBold: true, isItalic: false },
      { str: ' on parts, service and accessories.', x: 82.0, y: 376.0, width: 170.0, fontSize: 11.2, isBold: false, isItalic: false },
      { str: 'For service centers:', x: 37.2, y: 334.8, width: 106.0, fontSize: 11.2, isBold: true, isItalic: false },
      { str: ' When the member pays for service, please identify this as a Costco discount in your', x: 143.5, y: 334.8, width: 410.0, fontSize: 11.2, isBold: false, isItalic: false },
      { str: 'management system.', x: 37.2, y: 320.4, width: 108.0, fontSize: 11.2, isBold: false, isItalic: false },
      { str: 'If you have a question or concern, please contact a Member Advocate at ', x: 34.0, y: 285.2, width: 326.0, fontSize: 10.0, isBold: false, isItalic: false },
      { str: '1-800-556-4730', x: 361.0, y: 285.2, width: 72.0, fontSize: 10.0, isBold: true, isItalic: false },
      { str: '.', x: 433.0, y: 285.2, width: 3.0, fontSize: 10.0, isBold: false, isItalic: false },
      { str: '*15% Discount only applies to work done at participating service centers, not Costco Tire Centers.', x: 34.0, y: 266.8, width: 460.0, fontSize: 9.0, isBold: false, isItalic: false },
    ],
  };

  const { latex } = buildLatexFromSpatialPages([couponPage], 'Costco Auto Program');

  // 1. Outer blue dashed frame wraps the coupon content
  assert.ok(latex.includes('\\begin{tcolorbox}[colframe=#396eba, dashed]'), `Expected outer dashed tcolorbox in:\n${latex}`);
  const endBoxIdx = latex.indexOf('\\end{tcolorbox}');
  assert.ok(endBoxIdx > 0, 'Expected closing \\end{tcolorbox}');

  // 2. Top hero banner inside box, before dealer info
  const heroIdx = latex.indexOf('fig_p1_2.png');
  const dealerIdx = latex.indexOf('25715 Mission Blvd');
  assert.ok(heroIdx > 0 && dealerIdx > heroIdx && heroIdx < endBoxIdx, 'Hero banner should be at top inside dashed box');

  // 3. Two-column dealer section with right bordered card containing Honda logo
  assert.ok(latex.includes('\\fcolorbox{#bcbcbc}{white}{\\begin{minipage}'), `Expected right bordered dealer box in:\n${latex}`);
  assert.ok(latex.includes('fig_p1_1.png'), 'Expected Honda logo inside right card');
  assert.ok(latex.includes('25715 Mission Blvd \\\\'), 'Address lines should stay stacked with \\\\');

  // 4. Red bold 15% callout
  assert.ok(latex.includes('\\textcolor[HTML]{FF0000}{\\textbf{15\\%}}'), `Expected red bold 15% in:\n${latex}`);

  // 5. Next steps banner followed by real enumerate list
  const nextStepsIdx = latex.indexOf('fig_p1_3.png');
  const enumIdx = latex.indexOf('\\begin{enumerate}');
  assert.ok(nextStepsIdx > 0 && enumIdx > nextStepsIdx, 'Next steps banner should precede enumerate list');
  assert.ok(latex.includes('\\item \\textbf{Contact} the participating service center above.'));

  // 6. For service centers inside box, Member Advocate & fine print outside box
  const serviceIdx = latex.indexOf('For service centers:');
  const advocateIdx = latex.indexOf('Member Advocate');
  const finePrintIdx = latex.indexOf('Discount only applies');
  assert.ok(serviceIdx > 0 && serviceIdx < endBoxIdx, 'For service centers should be inside dashed box');
  assert.ok(advocateIdx > endBoxIdx && finePrintIdx > advocateIdx, 'Member Advocate and fine print should be outside dashed box');
});

test('buildLatexFromSpatialPages reconstructs bordered 2-column resume grid with centered header, \\cline{1-1}, \\multirow, and 3-column coursework bullets', () => {
  const resumePage: SpatialPageData = {
    pageNumber: 1,
    width: 612,
    height: 792,
    preferSansSerif: true,
    boxes: [
      {
        x: 54.0,
        yBottom: 395.4,
        yTop: 682.5,
        width: 504.2,
        height: 287.1,
        style: 'solid',
        borderColor: '#000000',
      },
    ],
    verticalRules: [
      { x: 54.0, yBottom: 395.9, yTop: 682.0, color: '#000000' },
      { x: 222.2, yBottom: 395.9, yTop: 682.0, color: '#000000' },
      { x: 557.9, yBottom: 395.9, yTop: 682.0, color: '#000000' },
    ],
    rules: [
      { x: 54.5, y: 651.7, width: 167.4, height: 0.75, kind: 'rule' },
      { x: 54.5, y: 621.5, width: 167.4, height: 0.75, kind: 'rule' },
    ],
    images: [],
    items: [
      // Centered top header & links
      { str: 'Adnesh Tondale', x: 260, y: 758, width: 92, fontSize: 16, isBold: true, isItalic: false },
      { str: 'atondale@scu.edu', x: 96, y: 742, width: 65, fontSize: 9, isBold: false, isItalic: false, color: '#1155cc' },
      { str: ' • (510)-427-3134 • ', x: 161, y: 742, width: 68, fontSize: 9, isBold: false, isItalic: false },
      { str: 'https://www.linkedin.com/in/adnesh-tondale-9707b1252/', x: 229, y: 742, width: 185, fontSize: 9, isBold: false, isItalic: false, color: '#1155cc' },
      { str: ' • ', x: 414, y: 742, width: 10, fontSize: 9, isBold: false, isItalic: false },
      { str: 'https://github.com/Adnesh747', x: 424, y: 742, width: 92, fontSize: 9, isBold: false, isItalic: false, color: '#1155cc' },

      // Left column rows
      { str: 'Adnesh Tondale', x: 60, y: 656, width: 80, fontSize: 12, isBold: true, isItalic: false },
      { str: 'Period 6', x: 60, y: 626, width: 45, fontSize: 12, isBold: true, isItalic: false },
      { str: '2026', x: 60, y: 610, width: 22, fontSize: 10, isBold: false, isItalic: false },

      // Right column education & coursework header
      { str: 'Education', x: 228, y: 656, width: 52, fontSize: 12, isBold: true, isItalic: false },
      { str: "Bachelor's in science, Mechanical Engineering. Minoring in Business Analytics", x: 228, y: 641, width: 270, fontSize: 10, isBold: false, isItalic: false },
      { str: 'August 2020 – June 2024', x: 228, y: 626, width: 100, fontSize: 10, isBold: false, isItalic: false },
      { str: 'Santa Clara University', x: 228, y: 610, width: 85, fontSize: 10, isBold: false, isItalic: false },
      { str: 'Relevant Coursework', x: 228, y: 593, width: 102, fontSize: 12, isBold: true, isItalic: false },
      { str: ' (* will be completed by summer 2023)', x: 332, y: 593, width: 125, fontSize: 9, isBold: false, isItalic: false },

      // 3-column coursework bullets (rows 1 & 2)
      { str: '•', x: 251, y: 577, width: 5, fontSize: 10, isBold: false, isItalic: false },
      { str: 'Graphical Comm', x: 269, y: 577, width: 60, fontSize: 10, isBold: false, isItalic: false },
      { str: 'in Design', x: 269, y: 563, width: 38, fontSize: 10, isBold: false, isItalic: false },
      { str: '•', x: 360, y: 577, width: 5, fontSize: 10, isBold: false, isItalic: false },
      { str: 'Mechanics I:', x: 378, y: 577, width: 50, fontSize: 10, isBold: false, isItalic: false },
      { str: 'Statics', x: 378, y: 563, width: 28, fontSize: 10, isBold: false, isItalic: false },
      { str: '•', x: 468, y: 577, width: 5, fontSize: 10, isBold: false, isItalic: false },
      { str: 'Electric Circuits', x: 486, y: 577, width: 62, fontSize: 10, isBold: false, isItalic: false },
      { str: 'I', x: 486, y: 563, width: 4, fontSize: 10, isBold: false, isItalic: false },

      { str: '•', x: 251, y: 547, width: 5, fontSize: 10, isBold: false, isItalic: false },
      { str: 'Fluid Mechanics*', x: 269, y: 547, width: 68, fontSize: 10, isBold: false, isItalic: false },
      { str: '•', x: 360, y: 547, width: 5, fontSize: 10, isBold: false, isItalic: false },
      { str: 'Heat Transfer*', x: 378, y: 547, width: 58, fontSize: 10, isBold: false, isItalic: false },
      { str: '•', x: 468, y: 547, width: 5, fontSize: 10, isBold: false, isItalic: false },
      { str: 'Dynamics', x: 486, y: 547, width: 38, fontSize: 10, isBold: false, isItalic: false },
    ],
  };

  const { latex, detectedTitle } = buildLatexFromSpatialPages([resumePage], 'Resume');
  assert.equal(detectedTitle, 'Adnesh Tondale');

  // 1. Centered header with Large bold name and clickable href links
  assert.ok(latex.includes('\\begin{center}\n{\\Large \\textbf{Adnesh Tondale}} \\\\'), `Expected centered Large name in:\n${latex}`);
  assert.ok(latex.includes('\\href{mailto:atondale@scu.edu}{atondale@scu.edu}'), `Expected mailto href in:\n${latex}`);
  assert.ok(latex.includes('\\href{https://github.com/Adnesh747}{https://github.com/Adnesh747}'));

  // 2. Bordered 2-column grid table with |p{0.33\textwidth}|p{0.67\textwidth}|, \hline, \cline{1-1}, \multirow
  assert.ok(latex.includes('\\begin{tabular}{|p{0.33\\textwidth}|p{0.67\\textwidth}|}'), `Expected bordered 2-col table in:\n${latex}`);
  assert.ok(latex.includes('\\multirow{3}{*}'));
  assert.ok(latex.includes('\\cline{1-1}\n{\\large \\textbf{Period 6}} & \\\\'));
  assert.ok(latex.includes('\\cline{1-1}\n2026 & \\\\'));

  // 3. Nested 3-column coursework bullet grid aligned row by row
  assert.ok(latex.includes('\\begin{itemize}\\item Graphical Comm in Design\\end{itemize} & \\begin{itemize}\\item Mechanics I: Statics\\end{itemize} & \\begin{itemize}\\item Electric Circuits I\\end{itemize}'));
  assert.ok(latex.includes('\\begin{itemize}\\item Fluid Mechanics*\\end{itemize} & \\begin{itemize}\\item Heat Transfer*\\end{itemize} & \\begin{itemize}\\item Dynamics\\end{itemize}'));
});

test('buildLatexFromSpatialPages reconstructs 2-page Product Brochure with corner mosaics, hero title, side-by-side illustration+text, and bottom footer banners', () => {
  const brochurePage1: SpatialPageData = {
    pageNumber: 1,
    width: 612,
    height: 792,
    preferSansSerif: true,
    rules: [],
    images: [
      { assetId: 'fig_p1_1.png', x: 432.8, yTop: 792, yBottom: 612, width: 180, height: 180 },
      { assetId: 'fig_p1_2.png', x: 72, yTop: 449.3, yBottom: 229.5, width: 192.7, height: 219.8 },
      { assetId: 'fig_p1_3.png', x: -0.8, yTop: 83.3, yBottom: -0.8, width: 613.5, height: 84 },
    ],
    items: [
      { str: 'Your Company', x: 72, y: 718.5, width: 132, fontSize: 20, isBold: true, isItalic: false, color: '#6d64e8' },
      { str: '123 Your Street', x: 72, y: 695.2, width: 69, fontSize: 10, isBold: false, isItalic: false },
      { str: 'Your City, ST 12345', x: 72, y: 682.9, width: 88, fontSize: 10, isBold: false, isItalic: false },
      { str: '(123) 456 - 7890', x: 72, y: 670.5, width: 74, fontSize: 10, isBold: false, isItalic: false },
      { str: 'Product Brochure', x: 72, y: 616.5, width: 263, fontSize: 34, isBold: false, isItalic: false, color: '#283592' },
      { str: 'September 04, 20XX', x: 72, y: 587.6, width: 100, fontSize: 11, isBold: false, isItalic: false, color: '#e01b84' },
      { str: 'Product Overview', x: 72, y: 535.4, width: 163, fontSize: 21, isBold: false, isItalic: false },
      { str: 'Lorem ipsum dolor sit amet, consectetuer adipiscing elit, sed diam nonummy nibh euismod', x: 72, y: 509.1, width: 444, fontSize: 11, isBold: false, isItalic: false },
      { str: 'tincidunt ut laoreet dolore magna aliquam erat volutpat.', x: 72, y: 490.9, width: 280, fontSize: 11, isBold: false, isItalic: false },
      // Right column beside smartphone image
      { str: 'Lorem ipsum', x: 282.8, y: 438.1, width: 93, fontSize: 16, isBold: false, isItalic: false },
      { str: 'Nam liber tempor cum soluta nobis eleifend option', x: 282.8, y: 413.8, width: 247, fontSize: 11, isBold: false, isItalic: false },
      { str: 'congue nihil imperdiet doming id quod mazim.', x: 282.8, y: 395.6, width: 230, fontSize: 11, isBold: false, isItalic: false },
      { str: 'Lorem ipsum', x: 282.8, y: 309.2, width: 70, fontSize: 12, isBold: true, isItalic: false, color: '#e01b84' },
      { str: 'Duis autem vel eum iriure dolor in hendrerit in', x: 282.8, y: 285.9, width: 222, fontSize: 11, isBold: false, isItalic: false },
      { str: 'vulputate velit esse molestie consequat.', x: 282.8, y: 267.7, width: 205, fontSize: 11, isBold: false, isItalic: false },
      // Below smartphone
      { str: 'Dolor sit', x: 72, y: 195.9, width: 60, fontSize: 16, isBold: false, isItalic: false },
      { str: 'Lorem ipsum dolor sit amet, consectetuer adipiscing elit.', x: 72, y: 171.6, width: 320, fontSize: 11, isBold: false, isItalic: false },
    ],
  };

  const brochurePage2: SpatialPageData = {
    pageNumber: 2,
    width: 612,
    height: 792,
    preferSansSerif: true,
    rules: [],
    images: [
      { assetId: 'fig_p2_1.png', x: 522.8, yTop: 792, yBottom: 702, width: 90, height: 90 },
      { assetId: 'fig_p2_2.png', x: -0.8, yTop: 84, yBottom: 0, width: 613.5, height: 84 },
    ],
    items: [
      { str: '2', x: 71.3, y: 735.2, width: 6.7, fontSize: 12, isBold: false, isItalic: false, color: '#e01b84' },
      { str: 'Details', x: 71.3, y: 677.3, width: 64.3, fontSize: 21, isBold: false, isItalic: false },
      { str: 'Nam liber tempor cum soluta nobis eleifend option congue nihil imperdiet doming id quod', x: 71.3, y: 651.4, width: 436.8, fontSize: 11, isBold: false, isItalic: false },
      { str: 'mazim placerat facer possim assum. Typi non habent claritatem insitam; est usus legentis in iis', x: 71.3, y: 632.9, width: 465.4, fontSize: 11, isBold: false, isItalic: false },
      { str: 'consequat.', x: 71.3, y: 614.2, width: 54.4, fontSize: 11, isBold: false, isItalic: false },
      { str: 'Lorem ipsum dolor sit amet, consectetuer adipiscing elit, sed diam nonummy nibh euismod', x: 71.3, y: 585.4, width: 443.9, fontSize: 11, isBold: false, isItalic: false },
      { str: 'tincidunt ut laoreet dolore magna aliquam erat volutpat.', x: 71.3, y: 566.9, width: 280.0, fontSize: 11, isBold: false, isItalic: false },
    ],
  };

  const { latex, detectedTitle } = buildLatexFromSpatialPages([brochurePage1, brochurePage2], 'Brochure');

  assert.equal(detectedTitle, 'Product Brochure');
  // Page 1 top-right corner & bottom banner
  assert.ok(latex.includes('\\begin{figure}[tr]\n  \\raggedleft\n  \\includegraphics[width=0.29\\textwidth]{fig_p1_1.png}\n\\end{figure}'), `Expected p1 corner graphic in:\n${latex}`);
  assert.ok(latex.includes('\\begin{figure}[b!]\n  \\centering\n  \\includegraphics[width=1.00\\textwidth]{fig_p1_3.png}\n\\end{figure}'), `Expected p1 bottom banner in:\n${latex}`);
  // Colored brand header, hero title, date, and magenta subheading
  assert.ok(latex.includes('{\\Large \\textcolor[HTML]{6D64E8}{\\textbf{Your Company}}}'), `Expected colored Your Company in:\n${latex}`);
  assert.ok(latex.includes('{\\Huge \\textcolor[HTML]{283592}{Product Brochure}}'), `Expected Huge navy Product Brochure in:\n${latex}`);
  assert.ok(latex.includes('\\textcolor[HTML]{E01B84}{September 04, 20XX}'), `Expected magenta date in:\n${latex}`);
  assert.ok(latex.includes('\\section*{Product Overview}'), `Expected Product Overview section in:\n${latex}`);
  // 1.5-spaced lines flow into one unified paragraph
  assert.ok(
    latex.includes('nibh euismod tincidunt ut laoreet dolore magna aliquam erat volutpat.'),
    `Expected unified 1.5-spaced overview paragraph in:\n${latex}`
  );
  // Side-by-side smartphone + right text column minipages
  assert.ok(latex.includes('\\begin{minipage}[t]{0.40\\textwidth}\n\\includegraphics[width=1.00\\textwidth]{fig_p1_2.png}\n\\end{minipage}\\hfill'), `Expected left smartphone minipage in:\n${latex}`);
  assert.ok(latex.includes('\\subsection*{Lorem ipsum}'), `Expected right-col Lorem ipsum heading in:\n${latex}`);
  assert.ok(latex.includes('\\textcolor[HTML]{E01B84}{\\textbf{Lorem ipsum}}'), `Expected magenta bold Lorem ipsum subhead in:\n${latex}`);
  assert.ok(latex.includes('\\subsection*{Dolor sit}'), `Expected Dolor sit heading in:\n${latex}`);
  // Page 2 corner, magenta page number, Details, two left-aligned unified paragraphs, and bottom banner
  assert.ok(latex.includes('\\newpage'));
  assert.ok(latex.includes('\\begin{figure}[tr]\n  \\raggedleft\n  \\includegraphics[width=0.15\\textwidth]{fig_p2_1.png}\n\\end{figure}'));
  assert.ok(latex.includes('\\textcolor[HTML]{E01B84}{2}'));
  assert.ok(latex.includes('\\section*{Details}'));
  assert.ok(!latex.includes('\\begin{center}'), `Page 2 1-inch body paragraphs should NOT be centered:\n${latex}`);
  assert.ok(
    latex.includes('doming id quod mazim placerat facer possim assum.'),
    `Expected Page 2 1.5-spaced paragraph 1 to stay unified:\n${latex}`
  );
  assert.ok(
    latex.includes('consequat.\n\nLorem ipsum dolor sit amet'),
    `Expected 28.8pt gap to separate Page 2 paragraph 1 and paragraph 2:\n${latex}`
  );
  assert.ok(latex.includes('\\begin{figure}[b!]\n  \\centering\n  \\includegraphics[width=1.00\\textwidth]{fig_p2_2.png}\n\\end{figure}'));
});


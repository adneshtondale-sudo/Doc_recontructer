import type { DocumentProject } from '../types/document';
import { latexToMarkdown } from './documentEngine';

const PROPOSAL_FIG_URL = '/src/assets/images/proposal_architecture_figure_1796997894797.jpg';
const THERMAL_FIG_URL = '/src/assets/images/research_thermal_chart_1796997896354.jpg';

const PROPOSAL_LATEX = `\\documentclass[11pt]{article}
\\usepackage[margin=1in]{geometry}
\\usepackage{graphicx}
\\usepackage{amsmath,amssymb}
\\usepackage{booktabs}

\\title{Enterprise Document Automation Proposal}
\\author{Meridian Advisory Group}
\\date{October 14, 2026}

\\begin{document}
\\maketitle

\\section{Executive Summary}
This statement of work outlines the architecture, implementation schedule, and commercial terms for \\textbf{Northstar Logistics Corp.} to modernize its contract and specification pipeline. The engagement spans 12 weeks starting on October 20, 2026, with a fixed total investment of \\$48,500.

\\begin{quote}
All legacy PDF and Word templates will be converted into lossless LaTeX and Markdown source artifacts with embedded figures, deterministic typography, and reusable data bookmarks.
\\end{quote}

\\section{System Architecture}
The ingestion pipeline parses incoming client files into structured document primitives while extracting every raster figure into an indexed asset library. Figure 1 illustrates the end-to-end flow from intake to compiled output.

\\begin{figure}[h]
  \\centering
  \\includegraphics[width=0.92\\textwidth]{fig_architecture.jpg}
  \\caption{Figure 1: Document ingestion, transformation, and approval pipeline.}
\\end{figure}

\\section{Deliverables and Pricing Schedule}
Payments are structured across three delivery milestones. Each milestone requires written sign-off from the designated Executive Sponsor, \\textit{Elena Vance}, prior to invoicing.

\\begin{tabular}{l l r}
  \\toprule
  Phase & Primary Deliverable & Fee \\\\
  \\midrule
  Phase 1: Discovery & Template audit and schema specification & \\$12,500 \\\\
  Phase 2: Conversion & Automated PDF and DOCX typesetting engine & \\$24,000 \\\\
  Phase 3: Rollout & Tag bookmarking studio and team onboarding & \\$12,000 \\\\
  \\bottomrule
\\end{tabular}

\\subsection{Acceptance Criteria}
\\begin{itemize}
  \\item Preserves original headings, tables, mathematical notation, and embedded images.
  \\item Supports real-time LaTeX and Markdown editing with synchronized PDF preview.
  \\item Exports tagged templates ready for automated downstream document generation.
\\end{itemize}

\\subsection{Throughput Estimate}
Expected document compilation latency follows the linear batching model:
\\begin{equation}
T_{\\text{total}} = t_0 + \\sum_{i=1}^{n} \\left( \\alpha \\cdot p_i + \\beta \\cdot a_i \\right)
\\end{equation}
where $p_i$ denotes page count and $a_i$ denotes the number of high-resolution embedded figures per template.

\\end{document}
`;

const RESEARCH_LATEX = `\\documentclass[11pt]{article}
\\usepackage[margin=1in]{geometry}
\\usepackage{graphicx}
\\usepackage{amsmath,amssymb}
\\usepackage{booktabs}

\\title{Thermal Transfer Analysis in Compact Enclosure Cavities}
\\author{Dr. Henrik Lindqvist, Applied Physics Division}
\\date{September 2026}

\\begin{document}
\\maketitle

\\section{Abstract}
We evaluate steady-state and transient heat dissipation across sealed aluminum enclosures subjected to asymmetric boundary flux $Q_{\\text{in}}$. Measurements across four aspect ratios ($M \\in \\{2, 4, 8, 12\\}$) confirm rapid convergence within $\\tau \\le 3.5$ seconds for high-aspect geometries.

\\section{Experimental Results}
Figure 1 summarizes the normalized response curves and the corresponding two-dimensional temperature contour map inside the test cavity held at boundary temperature $T_c = 275\\text{ K}$.

\\begin{figure}[h]
  \\centering
  \\includegraphics[width=0.90\\textwidth]{fig_thermal.jpg}
  \\caption{Figure 1: Normalized response over varying aspect ratios and 2D cavity contour distribution.}
\\end{figure}

\\section{Governing Equation}
The dimensionless thermal diffusion balance across the interior domain $\\Omega$ is expressed as:
\\begin{equation}
\\frac{\\partial \\theta}{\\partial \\tau} = \\nabla \\cdot \\left( \\kappa(\\theta) \\nabla \\theta \\right) + \\frac{Q_{\\text{in}}}{\\rho c_p \\Delta T}
\\end{equation}

\\section{Measured Telemetry Summary}
\\begin{tabular}{l r r r}
  \\toprule
  Configuration & Peak Temp (K) & Settling Time (s) & Flux Margin \\\\
  \\midrule
  Ref. M = 12 & 398.2 & 2.4 & 14.2\\% \\\\
  Case M = 8 & 404.6 & 2.9 & 11.8\\% \\\\
  Case M = 4 & 419.1 & 4.1 & 8.4\\% \\\\
  \\bottomrule
\\end{tabular}

\\end{document}
`;

const SCRATCH_LATEX = `\\documentclass[11pt]{article}
\\usepackage[margin=1in]{geometry}
\\usepackage{graphicx}
\\usepackage{amsmath,amssymb}
\\usepackage{booktabs}

\\title{Untitled Document Template}
\\author{Your Organization}
\\date{October 2026}

\\begin{document}
\\maketitle

\\section{Overview}
Begin drafting your document template in LaTeX or switch to Markdown at any time. Everything you type compiles into the live PDF preview on the right.

\\section{Key Terms}
\\begin{itemize}
  \\item Edit formatting directly or use the toolbar above.
  \\item Upload images into the Assets drawer to embed them with \\texttt{\\includegraphics}.
  \\item Continue to \\textbf{Tags and Bookmarks} to highlight text or click any spot to insert reusable template fields.
\\end{itemize}

\\begin{tabular}{l r}
  \\toprule
  Item & Value \\\\
  \\midrule
  Primary Allocation & \\$10,000 \\\\
  Contingency Reserve & \\$2,500 \\\\
  \\bottomrule
\\end{tabular}

\\end{document}
`;

export function createSampleProposalProject(): DocumentProject {
  return {
    id: 'sample_proposal_docx',
    metadata: {
      title: 'Enterprise Document Automation Proposal',
      author: 'Meridian Advisory Group',
      date: 'October 14, 2026',
      sourceFileName: 'Meridian_Automation_Proposal.docx',
      sourceFileType: 'docx',
      pageCountEstimate: 2,
      paperSize: 'letter',
      updatedAt: new Date().toISOString(),
    },
    activeMode: 'latex',
    latexSource: PROPOSAL_LATEX,
    markdownSource: latexToMarkdown(PROPOSAL_LATEX),
    assets: [
      {
        id: 'fig_architecture.jpg',
        name: 'Pipeline Architecture Diagram',
        mimeType: 'image/jpeg',
        dataUrl: PROPOSAL_FIG_URL,
        caption: 'Figure 1: Document ingestion, transformation, and approval pipeline.',
      },
    ],
    tags: [],
  };
}

export function createSampleResearchProject(): DocumentProject {
  return {
    id: 'sample_research_pdf',
    metadata: {
      title: 'Thermal Transfer Analysis in Compact Enclosure Cavities',
      author: 'Dr. Henrik Lindqvist, Applied Physics Division',
      date: 'September 2026',
      sourceFileName: 'Lindqvist_Thermal_Cavity_2026.pdf',
      sourceFileType: 'pdf',
      pageCountEstimate: 2,
      paperSize: 'a4',
      updatedAt: new Date().toISOString(),
    },
    activeMode: 'latex',
    latexSource: RESEARCH_LATEX,
    markdownSource: latexToMarkdown(RESEARCH_LATEX),
    assets: [
      {
        id: 'fig_thermal.jpg',
        name: 'Thermal Contour & Response Plot',
        mimeType: 'image/jpeg',
        dataUrl: THERMAL_FIG_URL,
        caption: 'Figure 1: Normalized response over varying aspect ratios and 2D cavity contour distribution.',
      },
    ],
    tags: [],
  };
}

export function createScratchProject(): DocumentProject {
  return {
    id: `scratch_${Date.now()}`,
    metadata: {
      title: 'Untitled Document Template',
      author: 'Your Organization',
      date: new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
      sourceFileName: 'Untitled_Template.tex',
      sourceFileType: 'scratch',
      pageCountEstimate: 1,
      paperSize: 'letter',
      updatedAt: new Date().toISOString(),
    },
    activeMode: 'latex',
    latexSource: SCRATCH_LATEX,
    markdownSource: latexToMarkdown(SCRATCH_LATEX),
    assets: [],
    tags: [],
  };
}

const STORAGE_KEY = 'foliotex_saved_templates_v1';

export function loadSavedProjects(): DocumentProject[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveProjectToStorage(project: DocumentProject): DocumentProject[] {
  try {
    const existing = loadSavedProjects().filter((p) => p.id !== project.id);
    const updatedProject: DocumentProject = {
      ...project,
      metadata: {
        ...project.metadata,
        updatedAt: new Date().toISOString(),
      },
    };
    const next = [updatedProject, ...existing].slice(0, 8);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    return next;
  } catch {
    return loadSavedProjects();
  }
}

export function deleteProjectFromStorage(projectId: string): DocumentProject[] {
  try {
    const next = loadSavedProjects().filter((p) => p.id !== projectId);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    return next;
  } catch {
    return [];
  }
}

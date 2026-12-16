export type SourceMode = 'latex' | 'markdown';

export type WorkspaceStep = 'start' | 'editor' | 'tags';

export type TagFieldType = 'text' | 'date' | 'currency' | 'number' | 'signature' | 'image' | 'clause';

export type TagPlacementKind = 'highlight' | 'spot';

export interface DocumentAsset {
  id: string;
  name: string;
  mimeType: string;
  dataUrl: string;
  width?: number;
  height?: number;
  pageNumber?: number;
  caption?: string;
}

export interface TemplateTag {
  id: string;
  key: string; // e.g., "client_name" -> rendered as {{client_name}}
  label: string; // Human-readable label, e.g., "Client Name"
  type: TagFieldType;
  kind: TagPlacementKind; // 'highlight' = bookmarked existing text, 'spot' = clicked insertion spot
  originalText: string; // For highlight bookmarks, the original highlighted text; for spot tags, empty or placeholder
  defaultValue: string;
  description?: string;
  blockId?: string;
  createdAt: string;
}

export interface DocumentMetadata {
  title: string;
  author: string;
  date: string;
  sourceFileName: string;
  sourceFileType: 'pdf' | 'docx' | 'scratch';
  pageCountEstimate: number;
  paperSize: 'letter' | 'a4';
  updatedAt: string;
}

export interface DocumentProject {
  id: string;
  metadata: DocumentMetadata;
  activeMode: SourceMode;
  latexSource: string;
  markdownSource: string;
  assets: DocumentAsset[];
  tags: TemplateTag[];
}

export type InlineSegment =
  | { type: 'text'; text: string }
  | { type: 'bold'; children: InlineSegment[] }
  | { type: 'italic'; children: InlineSegment[] }
  | { type: 'underline'; children: InlineSegment[] }
  | { type: 'color'; color: string; children: InlineSegment[] }
  | { type: 'link'; url: string; children: InlineSegment[] }
  | { type: 'sized'; size: 'xs' | 'sm' | 'lg' | 'xl' | '2xl'; children: InlineSegment[] }
  | { type: 'image'; assetId: string; widthPercent?: number }
  | { type: 'line-break' }
  | { type: 'code'; text: string }
  | { type: 'math'; tex: string }
  | { type: 'tag'; key: string; raw: string };

export type TableAlignment = 'left' | 'center' | 'right';

export interface TableCellAst {
  segments: InlineSegment[];
  blocks?: DocBlock[];
  rawText: string;
  colSpan?: number;
  rowSpan?: number;
  align?: TableAlignment;
  topRule?: boolean;
  bottomRule?: boolean;
}

export interface TableRowMeta {
  shaded?: boolean;
  topRule?: boolean;
  bottomRule?: boolean;
  isSubheader?: boolean;
}

export type DocBlock =
  | { id: string; type: 'title-header'; title: string; author?: string; date?: string; sourceLine: number }
  | { id: string; type: 'heading'; level: 1 | 2 | 3; segments: InlineSegment[]; rawText: string; sourceLine: number }
  | {
      id: string;
      type: 'paragraph';
      segments: InlineSegment[];
      rawText: string;
      align?: 'left' | 'center' | 'right';
      fontSize?: 'xs' | 'sm' | 'base' | 'lg' | 'xl' | '2xl';
      splitRight?: InlineSegment[];
      sourceLine: number;
    }
  | { id: string; type: 'list'; ordered: boolean; items: { segments: InlineSegment[]; rawText: string }[]; sourceLine: number }
  | {
      id: string;
      type: 'table';
      headers: InlineSegment[][];
      rows: InlineSegment[][][];
      rawRows: string[][];
      alignments?: TableAlignment[];
      columnWidths?: (number | undefined)[];
      borderless?: boolean;
      bordered?: boolean;
      headerCells?: TableCellAst[];
      bodyCells?: TableCellAst[][];
      headerMeta?: TableRowMeta;
      rowMeta?: TableRowMeta[];
      sourceLine: number;
    }
  | {
      id: string;
      type: 'figure';
      assetId: string;
      caption?: string;
      widthPercent?: number;
      align?: 'left' | 'center' | 'right';
      placement?: 'inline' | 'top-right-corner' | 'bottom-banner';
      sourceLine: number;
    }
  | {
      id: string;
      type: 'box';
      style: 'dashed' | 'solid' | 'shaded';
      borderColor?: string;
      bgColor?: string;
      children: DocBlock[];
      sourceLine: number;
    }
  | {
      id: string;
      type: 'columns';
      left: DocBlock[];
      right: DocBlock[];
      leftWidthPercent?: number;
      rightBoxed?: boolean;
      rightBorderColor?: string;
      sourceLine: number;
    }
  | { id: string; type: 'math-block'; tex: string; sourceLine: number }
  | { id: string; type: 'quote'; segments: InlineSegment[]; rawText: string; sourceLine: number }
  | { id: string; type: 'divider'; sourceLine: number }
  | { id: string; type: 'page-break'; sourceLine: number };

export interface ExtractionProgress {
  stage: 'reading' | 'assets' | 'formatting' | 'enhancing' | 'done';
  label: string;
  percent: number;
}

import { Dispatch, SetStateAction } from 'react';
import { CompressionPreset, PdfMetadata, PdfSplitMode, PdfWatermarkOptions } from '../../../types';
import { Translator } from '../../../i18n';
import type { PdfPipelineRecipe, PdfPipelineStep } from '../../../main/pdf-pipeline';

export type PdfBatchTool = 'watermark' | 'compress' | 'page-numbers' | 'encrypt' | 'strip-metadata';

export type SubTab = 'merge' | 'split' | 'watermark' | 'metadata' | 'outline' | 'images' | 'organize' | 'security' | 'pipeline' | 'images-to-pdf' | 'compress' | 'page-numbers' | 'nup' | 'booklet' | 'annotate' | 'bookmarks' | 'normalize' | 'form' | 'visual-diff' | 'annotations' | 'bates' | 'sheet-composer' | 'cover-toc' | 'analyzer' | 'side-by-side' | 'seam-stamp';

export type TabKey = 'pdfMergeTab' | 'pdfSplitTab' | 'pdfWatermarkTab' | 'pdfMetadataTab' | 'pdfOutlineTab' | 'pdfToImagesTab' | 'pdfOrganizerTab' | 'pdfSecurityTab' | 'pdfPipelineTab' | 'pdfImagesToPdfTab' | 'pdfCompressTab' | 'pdfPageNumbersTitle' | 'pdfNUpTitle' | 'pdfBookletTab' | 'pdfAnnotateTitle' | 'pdfBookmarksTab' | 'pdfNormalizeTab' | 'pdfFormTab' | 'pdfVisualDiffTab' | 'pdfAnnotationsTab' | 'pdfBatesTab' | 'pdfSheetComposerTab' | 'pdfCoverTocTab' | 'pdfAnalyzerTab' | 'pdfSideBySideTab' | 'pdfSeamStampTab';

export const MENU_GROUPS: { titleKey: 'toolboxGroupPage' | 'toolboxGroupTransform' | 'toolboxGroupSecurity'; items: { value: SubTab; key: TabKey }[] }[] = [
  {
    titleKey: 'toolboxGroupPage',
    items: [
      { value: 'merge', key: 'pdfMergeTab' },
      { value: 'split', key: 'pdfSplitTab' },
      { value: 'outline', key: 'pdfOutlineTab' },
      { value: 'bookmarks', key: 'pdfBookmarksTab' },
      { value: 'normalize', key: 'pdfNormalizeTab' },
      { value: 'organize', key: 'pdfOrganizerTab' },
      { value: 'images-to-pdf', key: 'pdfImagesToPdfTab' },
      { value: 'nup', key: 'pdfNUpTitle' },
      { value: 'booklet', key: 'pdfBookletTab' },
      { value: 'sheet-composer', key: 'pdfSheetComposerTab' },
      { value: 'cover-toc', key: 'pdfCoverTocTab' }
    ]
  },
  {
    titleKey: 'toolboxGroupTransform',
    items: [
      { value: 'images', key: 'pdfToImagesTab' },
      { value: 'compress', key: 'pdfCompressTab' },
      { value: 'form', key: 'pdfFormTab' },
      { value: 'visual-diff', key: 'pdfVisualDiffTab' },
      { value: 'side-by-side', key: 'pdfSideBySideTab' },
      { value: 'analyzer', key: 'pdfAnalyzerTab' }
    ]
  },
  {
    titleKey: 'toolboxGroupSecurity',
    items: [
      { value: 'annotate', key: 'pdfAnnotateTitle' },
      { value: 'watermark', key: 'pdfWatermarkTab' },
      { value: 'seam-stamp', key: 'pdfSeamStampTab' },
      { value: 'page-numbers', key: 'pdfPageNumbersTitle' },
      { value: 'bates', key: 'pdfBatesTab' },
      { value: 'annotations', key: 'pdfAnnotationsTab' },
      { value: 'security', key: 'pdfSecurityTab' },
      { value: 'metadata', key: 'pdfMetadataTab' },
      { value: 'pipeline', key: 'pdfPipelineTab' }
    ]
  }
];

export const DEFAULT_WATERMARK: PdfWatermarkOptions = {
  text: '',
  fontSize: 36,
  opacity: 0.25,
  color: '#808080',
  rotate: 30,
  layout: 'center'
};

/** 各子面板共享的上下文：状态与 handler 由外层 PdfToolboxView 持有，保证切换标签零状态丢失 */
export interface PdfToolContext {
  t: Translator;
  busy: boolean;
  pickPdfs: (multiple: boolean) => Promise<string[]>;
  pickOutputFile: (defaultName: string) => Promise<string | undefined>;
  move: (files: string[], index: number, delta: number, setFiles: Dispatch<SetStateAction<string[]>>) => void;
  mergeFiles: string[];
  setMergeFiles: Dispatch<SetStateAction<string[]>>;
  splitFile: string;
  setSplitFile: Dispatch<SetStateAction<string>>;
  rangeInput: string;
  setRangeInput: Dispatch<SetStateAction<string>>;
  splitMode: PdfSplitMode;
  setSplitMode: Dispatch<SetStateAction<PdfSplitMode>>;
  watermarkFile: string;
  setWatermarkFile: Dispatch<SetStateAction<string>>;
  watermark: PdfWatermarkOptions;
  setWatermark: Dispatch<SetStateAction<PdfWatermarkOptions>>;
  metadataFile: string;
  setMetadataFile: Dispatch<SetStateAction<string>>;
  metadata: PdfMetadata;
  setMetadata: Dispatch<SetStateAction<PdfMetadata>>;
  outlineFile: string;
  setOutlineFile: Dispatch<SetStateAction<string>>;
  /** 仅在真正执行按书签拆分且后端返回无书签时为 true */
  outlineNoBookmarks: boolean;
  clearOutlineNotice: () => void;
  /** 从「按书签拆分」的琥珀色提示跳转到「拆分 / 提取」 */
  goToSplit: () => void;
  imagesFile: string;
  setImagesFile: Dispatch<SetStateAction<string>>;
  imageFormat: 'png' | 'jpg';
  setImageFormat: Dispatch<SetStateAction<'png' | 'jpg'>>;
  imageScale: 1.5 | 2 | 3;
  setImageScale: Dispatch<SetStateAction<1.5 | 2 | 3>>;
  imageQuality: number;
  setImageQuality: Dispatch<SetStateAction<number>>;
  imageMode: 'files' | 'zip' | 'long-image';
  setImageMode: Dispatch<SetStateAction<'files' | 'zip' | 'long-image'>>;
  securityFile: string;
  setSecurityFile: Dispatch<SetStateAction<string>>;
  encryptPassword: string;
  setEncryptPassword: Dispatch<SetStateAction<string>>;
  decryptPassword: string;
  setDecryptPassword: Dispatch<SetStateAction<string>>;
  pipelinePassword: string;
  setPipelinePassword: Dispatch<SetStateAction<string>>;
  imagePdfFiles: string[];
  setImagePdfFiles: Dispatch<SetStateAction<string[]>>;
  imagePdfPageMode: 'fit-image' | 'A4' | 'Letter';
  setImagePdfPageMode: Dispatch<SetStateAction<'fit-image' | 'A4' | 'Letter'>>;
  imagePdfMargin: 'none' | 'narrow' | 'normal';
  setImagePdfMargin: Dispatch<SetStateAction<'none' | 'narrow' | 'normal'>>;
  imagePdfAutoRotate: boolean;
  setImagePdfAutoRotate: Dispatch<SetStateAction<boolean>>;
  imagePdfQuality: number;
  setImagePdfQuality: Dispatch<SetStateAction<number>>;
  compressFile: string;
  setCompressFile: Dispatch<SetStateAction<string>>;
  compressPreset: CompressionPreset;
  setCompressPreset: Dispatch<SetStateAction<CompressionPreset>>;
  compressNotice: string | null;
  setCompressNotice: Dispatch<SetStateAction<string | null>>;
  pageNumFile: string;
  setPageNumFile: Dispatch<SetStateAction<string>>;
  pageNumPosition: 'bottom-center' | 'bottom-right' | 'top-right';
  setPageNumPosition: Dispatch<SetStateAction<'bottom-center' | 'bottom-right' | 'top-right'>>;
  pageNumFormat: '1' | '1 / N' | 'Page 1';
  setPageNumFormat: Dispatch<SetStateAction<'1' | '1 / N' | 'Page 1'>>;
  pageNumSkipFirst: boolean;
  setPageNumSkipFirst: Dispatch<SetStateAction<boolean>>;
  nUpFile: string;
  setNUpFile: Dispatch<SetStateAction<string>>;
  nUpPerSheet: 2 | 4;
  setNUpPerSheet: Dispatch<SetStateAction<2 | 4>>;
  handleMerge: () => Promise<void>;
  handleSplit: () => Promise<void>;
  handleWatermark: () => Promise<void>;
  loadMetadata: () => Promise<void>;
  handleSaveMetadata: () => Promise<void>;
  handleStripMetadata: () => Promise<void>;
  handleOutlineSplit: () => Promise<void>;
  handleToImages: () => Promise<void>;
  handleEncrypt: () => Promise<void>;
  handleDecrypt: () => Promise<void>;
  handlePipeline: () => Promise<void>;
  handleImagesToPdf: () => Promise<void>;
  handleCompress: () => Promise<void>;
  handleAddPageNumbers: () => Promise<void>;
  handleNUp: () => Promise<void>;
  /** v3.4 阶段 2：5 个高频工具的批量模式与 Recipe 编排 */
  batchMode: Record<PdfBatchTool, boolean>;
  setBatchMode: (tool: PdfBatchTool, enabled: boolean) => void;
  batchFiles: Record<PdfBatchTool, string[]>;
  setBatchFiles: (tool: PdfBatchTool, files: string[]) => void;
  batchOutputDir: string;
  setBatchOutputDir: (dir: string) => void;
  pickBatchOutputDir: () => Promise<void>;
  runBatchTool: (tool: PdfBatchTool, params?: Record<string, unknown>) => Promise<void>;
  batchSummary: string | null;
  recipes: PdfPipelineRecipe[];
  recipeSteps: PdfPipelineStep[];
  setRecipeSteps: Dispatch<SetStateAction<PdfPipelineStep[]>>;
  recipeName: string;
  setRecipeName: Dispatch<SetStateAction<string>>;
  recipePassword: string;
  setRecipePassword: Dispatch<SetStateAction<string>>;
  saveRecipe: () => Promise<void>;
  loadRecipe: (id: string) => void;
  deleteRecipe: (id: string) => Promise<void>;
  runRecipe: () => Promise<void>;
  /** v3.5 阶段 1：合并自动书签、书签编辑与页面尺寸统一/裁边 */
  mergeAutoBookmarks: boolean;
  setMergeAutoBookmarks: Dispatch<SetStateAction<boolean>>;
  bookmarksFile: string;
  setBookmarksFile: Dispatch<SetStateAction<string>>;
  bookmarks: import('../../../converter/pdf-bookmarks').PdfBookmarkNode[];
  setBookmarks: Dispatch<SetStateAction<import('../../../converter/pdf-bookmarks').PdfBookmarkNode[]>>;
  bookmarksPageCount: number;
  setBookmarksPageCount: Dispatch<SetStateAction<number>>;
  handleBookmarksRead: (filePath?: string) => Promise<void>;
  handleBookmarksWrite: () => Promise<void>;
  handleBookmarksImportMd: () => Promise<void>;
  handleBookmarksExportMd: () => Promise<void>;
  normalizeFile: string;
  setNormalizeFile: Dispatch<SetStateAction<string>>;
  normalize: NormalizeFormState;
  setNormalize: Dispatch<SetStateAction<NormalizeFormState>>;
  handleNormalize: () => Promise<void>;
  /** v3.7 阶段 1：双页对开切分与骑马钉小册子拼版 */
  bookletFile: string;
  setBookletFile: Dispatch<SetStateAction<string>>;
  bookletMode: 'split' | 'impose';
  setBookletMode: Dispatch<SetStateAction<'split' | 'impose'>>;
  splitDirection: 'horizontal' | 'vertical';
  setSplitDirection: Dispatch<SetStateAction<'horizontal' | 'vertical'>>;
  splitRatio: number;
  setSplitRatio: Dispatch<SetStateAction<number>>;
  splitReadingOrder: 'ltr' | 'rtl';
  setSplitReadingOrder: Dispatch<SetStateAction<'ltr' | 'rtl'>>;
  keepFirstSingle: boolean;
  setKeepFirstSingle: Dispatch<SetStateAction<boolean>>;
  keepLastSingle: boolean;
  setKeepLastSingle: Dispatch<SetStateAction<boolean>>;
  bookletSheetSize: 'A4' | 'Letter';
  setBookletSheetSize: Dispatch<SetStateAction<'A4' | 'Letter'>>;
  bookletBinding: 'left' | 'right';
  setBookletBinding: Dispatch<SetStateAction<'left' | 'right'>>;
  handleBooklet: () => Promise<void>;
}

export interface NormalizeFormState {
  targetSize: 'keep' | 'A4' | 'Letter' | 'A3' | 'B5';
  autoOrientation: boolean;
  cropEnabled: boolean;
  cropUnit: 'mm' | 'percent';
  cropTop: number;
  cropRight: number;
  cropBottom: number;
  cropLeft: number;
  applyTo: 'all' | 'odd' | 'even' | 'ranges';
  pageRanges: string;
}

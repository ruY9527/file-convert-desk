import React, { Suspense, useEffect, useState } from 'react';
import { CompressionPreset, PdfMetadata, PdfSplitMode, PdfToImageOptions, PdfWatermarkOptions } from '../../types';
import type { PdfPipelineRecipe, PdfPipelineStep } from '../../main/pdf-pipeline';
import type { PdfBookmarkNode } from '../../converter/pdf-bookmarks';
import type { NormalizeFormState } from './pdf-tools/types';
import { useTranslation } from '../../i18n/I18nProvider';
import { MENU_GROUPS, DEFAULT_WATERMARK, SubTab, PdfToolContext, PdfBatchTool } from './pdf-tools/types';
import { splitBaseName, formatBytes } from './pdf-tools/shared';
import ToolOutputBanner from './pdf-tools/ToolOutputBanner';

const MergePanel = React.lazy(() => import('./pdf-tools/MergePanel'));
const SplitPanel = React.lazy(() => import('./pdf-tools/SplitPanel'));
const WatermarkPanel = React.lazy(() => import('./pdf-tools/WatermarkPanel'));
const MetadataPanel = React.lazy(() => import('./pdf-tools/MetadataPanel'));
const OutlineSplitPanel = React.lazy(() => import('./pdf-tools/OutlineSplitPanel'));
const ToImagesPanel = React.lazy(() => import('./pdf-tools/ToImagesPanel'));
const SecurityPanel = React.lazy(() => import('./pdf-tools/SecurityPanel'));
const PipelinePanel = React.lazy(() => import('./pdf-tools/PipelinePanel'));
const ImagesToPdfPanel = React.lazy(() => import('./pdf-tools/ImagesToPdfPanel'));
const CompressPanel = React.lazy(() => import('./pdf-tools/CompressPanel'));
const PageNumbersPanel = React.lazy(() => import('./pdf-tools/PageNumbersPanel'));
const BookmarksPanel = React.lazy(() => import('./pdf-tools/BookmarksPanel'));
const PageNormalizePanel = React.lazy(() => import('./pdf-tools/PageNormalizePanel'));
const FormPanel = React.lazy(() => import('./pdf-tools/FormPanel'));
const VisualDiffPanel = React.lazy(() => import('./pdf-tools/VisualDiffPanel'));
const AnnotationsPanel = React.lazy(() => import('./pdf-tools/AnnotationsPanel'));
const BatesPanel = React.lazy(() => import('./pdf-tools/BatesPanel'));
const SheetComposerPanel = React.lazy(() => import('./pdf-tools/SheetComposerPanel'));
const CoverTocPanel = React.lazy(() => import('./pdf-tools/CoverTocPanel'));
const PdfAnalyzerPanel = React.lazy(() => import('./pdf-tools/PdfAnalyzerPanel'));
const SideBySidePanel = React.lazy(() => import('./pdf-tools/SideBySidePanel'));
const SeamStampPanel = React.lazy(() => import('./pdf-tools/SeamStampPanel'));
const NUpPanel = React.lazy(() => import('./pdf-tools/NUpPanel'));
const BookletPanel = React.lazy(() => import('./pdf-tools/BookletPanel'));
const PdfOrganizer = React.lazy(() => import('./PdfOrganizer'));
const PdfAnnotateView = React.lazy(() => import('./PdfAnnotateView'));

interface PdfToolboxViewProps {
  /** v3.3 命令面板直达子标签（受控） */
  subTab?: SubTab;
  onSubTabChange?: (next: SubTab) => void;
  /** v3.4 命令面板直达并载入指定 Recipe */
  recipeToLoad?: string;
  onRecipeLoaded?: () => void;
  /** v3.7 阶段 3：跨工具「继续处理」一次性预填路径（由 App 注入，消费后回调清空） */
  pendingInputPath?: string;
  pendingInputRole?: 'left' | 'right';
  onConsumePendingInput?: () => void;
}

/** PDF 工具箱：合并、拆分/提取、水印（v2.1 阶段 3 扩展元数据与书签拆分） */
const PdfToolboxView: React.FC<PdfToolboxViewProps> = ({
  subTab: controlledSubTab, onSubTabChange, recipeToLoad, onRecipeLoaded,
  pendingInputPath, pendingInputRole, onConsumePendingInput
}) => {
  const { t } = useTranslation();
  const [localSubTab, setLocalSubTab] = useState<SubTab>('merge');
  const subTab = controlledSubTab ?? localSubTab;
  const setSubTab = (next: SubTab) => {
    setLocalSubTab(next);
    onSubTabChange?.(next);
  };
  const [mergeFiles, setMergeFiles] = useState<string[]>([]);
  const [splitFile, setSplitFile] = useState('');
  const [rangeInput, setRangeInput] = useState('');
  const [splitMode, setSplitMode] = useState<PdfSplitMode>('extract-single');
  const [watermarkFile, setWatermarkFile] = useState('');
  const [watermark, setWatermark] = useState<PdfWatermarkOptions>(DEFAULT_WATERMARK);
  const [metadataFile, setMetadataFile] = useState('');
  const [metadata, setMetadata] = useState<PdfMetadata>({});
  const [outlineFile, setOutlineFile] = useState('');
  const [imagesFile, setImagesFile] = useState('');
  const [imageFormat, setImageFormat] = useState<'png' | 'jpg'>('png');
  const [imageScale, setImageScale] = useState<1.5 | 2 | 3>(2);
  const [imageQuality, setImageQuality] = useState(90);
  const [imageMode, setImageMode] = useState<'files' | 'zip' | 'long-image'>('files');
  const [securityFile, setSecurityFile] = useState('');
  const [encryptPassword, setEncryptPassword] = useState('');
  const [decryptPassword, setDecryptPassword] = useState('');
  const [pipelinePassword, setPipelinePassword] = useState('');
  const [imagePdfFiles, setImagePdfFiles] = useState<string[]>([]);
  const [imagePdfPageMode, setImagePdfPageMode] = useState<'fit-image' | 'A4' | 'Letter'>('fit-image');
  const [imagePdfMargin, setImagePdfMargin] = useState<'none' | 'narrow' | 'normal'>('normal');
  const [imagePdfAutoRotate, setImagePdfAutoRotate] = useState(true);
  const [imagePdfQuality, setImagePdfQuality] = useState(85);
  const [compressFile, setCompressFile] = useState('');
  const [compressPreset, setCompressPreset] = useState<CompressionPreset>('balanced');
  const [compressNotice, setCompressNotice] = useState<string | null>(null);
  const [pageNumFile, setPageNumFile] = useState('');
  const [pageNumPosition, setPageNumPosition] = useState<'bottom-center' | 'bottom-right' | 'top-right'>('bottom-center');
  const [pageNumFormat, setPageNumFormat] = useState<'1' | '1 / N' | 'Page 1'>('1');
  const [pageNumSkipFirst, setPageNumSkipFirst] = useState(false);
  const [nUpFile, setNUpFile] = useState('');
  const [nUpPerSheet, setNUpPerSheet] = useState<2 | 4>(4);
  // v3.7 阶段 1：双页对开切分与骑马钉小册子拼版
  const [bookletFile, setBookletFile] = useState('');
  const [bookletMode, setBookletMode] = useState<'split' | 'impose'>('split');
  const [splitDirection, setSplitDirection] = useState<'horizontal' | 'vertical'>('horizontal');
  const [splitRatio, setSplitRatio] = useState(0.5);
  const [splitReadingOrder, setSplitReadingOrder] = useState<'ltr' | 'rtl'>('ltr');
  const [keepFirstSingle, setKeepFirstSingle] = useState(false);
  const [keepLastSingle, setKeepLastSingle] = useState(false);
  const [bookletSheetSize, setBookletSheetSize] = useState<'A4' | 'Letter'>('A4');
  const [bookletBinding, setBookletBinding] = useState<'left' | 'right'>('left');
  const [outputs, setOutputs] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outlineNoBookmarks, setOutlineNoBookmarks] = useState(false);

  // v3.5 阶段 1：合并自动书签、书签编辑与页面尺寸统一/裁边
  const [mergeAutoBookmarks, setMergeAutoBookmarks] = useState(false);
  const [bookmarksFile, setBookmarksFile] = useState('');
  const [bookmarks, setBookmarks] = useState<PdfBookmarkNode[]>([]);
  const [bookmarksPageCount, setBookmarksPageCount] = useState(0);
  const [normalizeFile, setNormalizeFile] = useState('');
  const [normalize, setNormalize] = useState<NormalizeFormState>({
    targetSize: 'keep', autoOrientation: false, cropEnabled: false, cropUnit: 'mm',
    cropTop: 0, cropRight: 0, cropBottom: 0, cropLeft: 0, applyTo: 'all', pageRanges: ''
  });

  // v3.4 阶段 2：5 个高频工具批量模式 + Recipe 编排
  const [batchMode, setBatchModeState] = useState<Record<PdfBatchTool, boolean>>({
    watermark: false, compress: false, 'page-numbers': false, encrypt: false, 'strip-metadata': false
  });
  const [batchFiles, setBatchFilesState] = useState<Record<PdfBatchTool, string[]>>({
    watermark: [], compress: [], 'page-numbers': [], encrypt: [], 'strip-metadata': []
  });
  const [batchOutputDir, setBatchOutputDir] = useState('');
  const [batchSummary, setBatchSummary] = useState<string | null>(null);
  const [recipes, setRecipes] = useState<PdfPipelineRecipe[]>([]);
  const [recipeName, setRecipeName] = useState('');
  const [recipePassword, setRecipePassword] = useState('');
  const [recipeSteps, setRecipeSteps] = useState<PdfPipelineStep[]>([
    { type: 'merge', enabled: true },
    { type: 'remove-blank-pages', enabled: false },
    { type: 'compress', enabled: false, params: { preset: 'balanced' } },
    { type: 'page-numbers', enabled: false, params: { format: '1' } },
    { type: 'watermark', enabled: false, params: { text: '' } },
    { type: 'strip-metadata', enabled: true },
    { type: 'normalize-page-size', enabled: false, params: { targetSize: 'A4' } },
    { type: 'encrypt', enabled: false }
  ]);

  useEffect(() => {
    if (!window.electronAPI) return;
    window.electronAPI.pdfRecipesList().then(setRecipes).catch(() => {});
  }, []);

  useEffect(() => {
    if (!recipeToLoad) return;
    const recipe = recipes.find(r => r.id === recipeToLoad);
    if (!recipe) return;
    setSubTab('pipeline');
    setRecipeName(recipe.name);
    setRecipeSteps(recipe.steps);
    setRecipePassword('');
    onRecipeLoaded?.();
  }, [recipeToLoad, recipes]);

  const setBatchMode = (tool: PdfBatchTool, enabled: boolean) => {
    setBatchModeState(prev => ({ ...prev, [tool]: enabled }));
    setBatchSummary(null);
    setError(null);
    setOutputs([]);
  };
  const setBatchFiles = (tool: PdfBatchTool, files: string[]) =>
    setBatchFilesState(prev => ({ ...prev, [tool]: files }));
  const pickBatchOutputDir = async () => {
    if (!window.electronAPI) return;
    const dir = await window.electronAPI.selectOutputDir();
    if (dir) setBatchOutputDir(dir);
  };

  const runBatchTool = async (tool: PdfBatchTool, params?: Record<string, unknown>) => {
    if (!window.electronAPI) return;
    setBusy(true);
    setError(null);
    setOutputs([]);
    setBatchSummary(null);
    try {
      const res = await window.electronAPI.pdfBatchRun({
        tool, inputPaths: batchFiles[tool], outputDir: batchOutputDir, params
      });
      setOutputs(res.succeeded);
      setBatchSummary(t('pdfBatchSummary', { succeeded: res.succeeded.length, failed: res.failed.length }));
      if (res.failed.length > 0) {
        setError(res.failed.map(f => `${f.inputPath.split(/[\\/]/).pop()}: ${f.error}`).join('\n'));
      }
      if (tool === 'encrypt') setEncryptPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const saveRecipe = async () => {
    if (!window.electronAPI || !recipeName.trim()) return;
    const existing = recipes.find(r => r.name === recipeName.trim());
    const updated = await window.electronAPI.pdfRecipesSave({
      id: existing?.id || `recipe-${Date.now()}`,
      name: recipeName.trim(),
      steps: recipeSteps
    });
    setRecipes(updated);
    setBatchSummary(t('recipeSaved'));
  };
  const loadRecipe = (id: string) => {
    const recipe = recipes.find(r => r.id === id);
    if (!recipe) return;
    setRecipeName(recipe.name);
    setRecipeSteps(recipe.steps);
    setRecipePassword('');
    setError(null);
  };
  const deleteRecipe = async (id: string) => {
    if (!window.electronAPI) return;
    setRecipes(await window.electronAPI.pdfRecipesDelete(id));
  };
  const runRecipe = () => run(async () => {
    const out = await pickOutputFile(`${splitBaseName(mergeFiles[0] || 'document')}-recipe.pdf`);
    if (!out) return [];
    const recipe: PdfPipelineRecipe = {
      id: 'runtime', name: recipeName.trim() || 'runtime',
      steps: recipeSteps as PdfPipelineStep[], createdAt: '', updatedAt: ''
    };
    const res = await window.electronAPI!.pdfRecipeRun({
      inputPaths: mergeFiles, outputPath: out, recipe,
      password: recipePassword.trim() || undefined
    });
    setRecipePassword('');
    return [res.outputPath];
  });

  const pickPdfs = async (multiple: boolean): Promise<string[]> => {
    if (!window.electronAPI) return [];
    const paths = await window.electronAPI.selectFiles();
    const pdfs = paths.filter(p => p.toLowerCase().endsWith('.pdf'));
    if (pdfs.length === 0 && paths.length > 0) setError('请选择 PDF 文件');
    return multiple ? pdfs : pdfs.slice(0, 1);
  };

  const pickOutputFile = async (defaultName: string): Promise<string | undefined> => {
    if (!window.electronAPI) return undefined;
    const dir = await window.electronAPI.selectOutputDir();
    return dir ? `${dir.replace(/[\\/]$/, '')}/${defaultName}` : undefined;
  };

  const run = async (task: () => Promise<string[]>, opts?: { onError?: (message: string) => boolean }) => {
    setBusy(true);
    setError(null);
    setOutputs([]);
    try {
      setOutputs(await task());
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (!opts?.onError?.(message)) setError(message);
    } finally {
      setBusy(false);
    }
  };

  const move = (files: string[], index: number, delta: number, setFiles: React.Dispatch<React.SetStateAction<string[]>>) => {
    setFiles(prev => {
      const next = [...prev];
      const target = index + delta;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const handleMerge = () => run(async () => {
    const out = await pickOutputFile('merged.pdf');
    if (!out) return [];
    return [await window.electronAPI!.pdfMerge(mergeFiles, out, mergeAutoBookmarks ? { autoBookmarks: true } : undefined)];
  });

  const handleBookmarksRead = async (filePath?: string) => {
    if (!window.electronAPI) return;
    const target = filePath || bookmarksFile;
    if (!target) return;
    setBusy(true);
    setError(null);
    try {
      const res = await window.electronAPI.pdfBookmarksRead(target);
      setBookmarks(res.bookmarks);
      setBookmarksPageCount(res.numPages);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleBookmarksWrite = () => run(async () => {
    const out = await pickOutputFile(`${splitBaseName(bookmarksFile)}-bookmarks.pdf`);
    if (!out) return [];
    return [await window.electronAPI!.pdfBookmarksWrite({ inputPath: bookmarksFile, outputPath: out, bookmarks })];
  });

  const handleBookmarksImportMd = async () => {
    if (!window.electronAPI) return;
    setError(null);
    try {
      const paths = await window.electronAPI.selectFiles();
      const md = paths.find(p => /\.(md|markdown|txt)$/i.test(p));
      if (!md) return;
      setBookmarks(await window.electronAPI.pdfBookmarksImportMd(md));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleBookmarksExportMd = () => run(async () => {
    const out = await window.electronAPI!.selectSavePath('bookmarks.md', ['md']);
    if (!out) return [];
    return [await window.electronAPI!.pdfBookmarksExportMd({ bookmarks, outputPath: out })];
  });

  const handleNormalize = () => run(async () => {
    const out = await pickOutputFile(`${splitBaseName(normalizeFile)}-normalized.pdf`);
    if (!out) return [];
    const payload: Parameters<NonNullable<typeof window.electronAPI>['pdfNormalize']>[0] = {
      inputPath: normalizeFile,
      outputPath: out
    };
    if (normalize.targetSize !== 'keep') {
      payload.targetSize = normalize.targetSize;
      payload.autoOrientation = normalize.autoOrientation;
    }
    if (normalize.cropEnabled) {
      payload.crop = {
        unit: normalize.cropUnit,
        top: normalize.cropTop,
        right: normalize.cropRight,
        bottom: normalize.cropBottom,
        left: normalize.cropLeft,
        applyTo: normalize.applyTo,
        ...(normalize.applyTo === 'ranges' ? { pageRanges: normalize.pageRanges } : {})
      };
    }
    return [await window.electronAPI!.pdfNormalize(payload)];
  });

  const handleSplit = () => run(async () => {
    const dir = await window.electronAPI!.selectOutputDir();
    if (!dir) return [];
    return window.electronAPI!.pdfSplit(splitFile, rangeInput, dir, splitMode);
  });

  const handleWatermark = () => run(async () => {
    const out = await pickOutputFile(`${splitBaseName(watermarkFile)}-watermarked.pdf`);
    if (!out) return [];
    return [await window.electronAPI!.pdfWatermark(watermarkFile, out, watermark)];
  });

  const loadMetadata = async () => {
    setError(null);
    try {
      setMetadata(await window.electronAPI!.pdfGetMetadata(metadataFile));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSaveMetadata = () => run(async () => {
    const out = await pickOutputFile(`${splitBaseName(metadataFile)}-meta.pdf`);
    if (!out) return [];
    return [await window.electronAPI!.pdfUpdateMetadata(metadataFile, out, metadata)];
  });

  const handleStripMetadata = () => run(async () => {
    const out = await pickOutputFile(`${splitBaseName(metadataFile)}-clean.pdf`);
    if (!out) return [];
    return [await window.electronAPI!.pdfStripMetadata(metadataFile, out)];
  });

  const NO_BOOKMARKS_RE = /没有可解析的书签|无书签|no bookmarks/i;

  const handleOutlineSplit = () => run(async () => {
    setOutlineNoBookmarks(false);
    const dir = await window.electronAPI!.selectOutputDir();
    if (!dir) return [];
    try {
      return await window.electronAPI!.pdfSplitOutline(outlineFile, dir);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      // 仅真正执行拆分后返回「无书签」时标记，由面板展示带跳转按钮的琥珀色提示
      if (NO_BOOKMARKS_RE.test(message)) setOutlineNoBookmarks(true);
      throw err;
    }
  }, { onError: message => NO_BOOKMARKS_RE.test(message) });

  const handleToImages = () => run(async () => {
    const dir = await window.electronAPI!.selectOutputDir();
    if (!dir) return [];
    const options: PdfToImageOptions = {
      inputPath: imagesFile,
      outputDir: dir,
      format: imageFormat,
      scale: imageScale,
      quality: imageQuality,
      mode: imageMode,
      pageRanges: rangeInput
    };
    const result = await window.electronAPI!.pdfToImages(options);
    return result.outputs;
  });

  const handleEncrypt = () => run(async () => {
    const out = await pickOutputFile(`${splitBaseName(securityFile)}-encrypted.pdf`);
    if (!out) return [];
    return [await window.electronAPI!.pdfEncrypt(securityFile, out, encryptPassword)];
  });

  const handleDecrypt = () => run(async () => {
    const out = await pickOutputFile(`${splitBaseName(securityFile)}-decrypted.pdf`);
    if (!out) return [];
    const res = await window.electronAPI!.pdfDecrypt(securityFile, out, decryptPassword);
    if (!res.success) {
      throw new Error(res.code === 'PASSWORD_INCORRECT' ? t('pdfPasswordWrong') : (res.error || t('errPassword')));
    }
    return res.outputPath ? [res.outputPath] : [];
  });

  const handlePipeline = () => run(async () => {
    const out = await pickOutputFile(`${splitBaseName(mergeFiles[0] || 'document')}-pipeline.pdf`);
    if (!out) return [];
    const res = await window.electronAPI!.pdfPipeline({
      inputPaths: mergeFiles,
      outputPath: out,
      watermark: watermark.text.trim() ? watermark : undefined,
      encryptPassword: pipelinePassword.trim() || undefined
    });
    return [res.outputPath];
  });

  const handleImagesToPdf = () => run(async () => {
    const out = await pickOutputFile('images-combined.pdf');
    if (!out) return [];
    return [await window.electronAPI!.imagesToPdf({
      inputPaths: imagePdfFiles,
      outputPath: out,
      pageMode: imagePdfPageMode,
      margin: imagePdfMargin,
      autoRotate: imagePdfAutoRotate,
      jpegQuality: imagePdfQuality
    })];
  });

  const handleCompress = () => run(async () => {
    const out = await pickOutputFile(`${splitBaseName(compressFile)}-compressed.pdf`);
    if (!out) return [];
    const res = await window.electronAPI!.pdfCompress(compressFile, out, compressPreset);
    setCompressNotice(res.keptOriginal
      ? t('pdfCompressKeptOriginal')
      : t('pdfCompressResult', { a: formatBytes(res.originalSize), b: formatBytes(res.compressedSize), p: res.savedPercent }));
    return [res.outputPath];
  });

  const handleAddPageNumbers = () => run(async () => {
    const out = await pickOutputFile(`${splitBaseName(pageNumFile)}-numbered.pdf`);
    if (!out) return [];
    return [await window.electronAPI!.pdfAddPageNumbers(pageNumFile, out, {
      position: pageNumPosition,
      format: pageNumFormat,
      skipFirstPage: pageNumSkipFirst
    })];
  });

  const handleBooklet = () => run(async () => {
    const suffix = bookletMode === 'split' ? 'spread' : 'booklet';
    const out = await pickOutputFile(`${splitBaseName(bookletFile)}-${suffix}.pdf`);
    if (!out) return [];
    if (bookletMode === 'split') {
      return [await window.electronAPI!.pdfSplitSpread({
        inputPath: bookletFile,
        outputPath: out,
        direction: splitDirection,
        splitRatio,
        readingOrder: splitReadingOrder,
        keepFirstSingle,
        keepLastSingle
      })];
    }
    return [await window.electronAPI!.pdfBooklet({
      inputPath: bookletFile,
      outputPath: out,
      sheetSize: bookletSheetSize,
      binding: bookletBinding
    })];
  });

  const handleNUp = () => run(async () => {
    const out = await pickOutputFile(`${splitBaseName(nUpFile)}-${nUpPerSheet}up.pdf`);
    if (!out) return [];
    return [await window.electronAPI!.pdfNUp(nUpFile, out, nUpPerSheet)];
  });

  // v3.7 阶段 3：收到「继续处理」路径时按当前子标签一次性预填（消费后立即清空）
  const [standalonePath, setStandalonePath] = useState<{ subTab: SubTab; path: string; role?: 'left' | 'right' } | null>(null);
  useEffect(() => {
    if (!pendingInputPath) return;
    switch (subTab) {
      case 'merge':
        setMergeFiles(prev => (prev.includes(pendingInputPath) ? prev : [...prev, pendingInputPath]));
        break;
      case 'split': setSplitFile(pendingInputPath); break;
      case 'watermark': setWatermarkFile(pendingInputPath); break;
      case 'metadata': setMetadataFile(pendingInputPath); break;
      case 'outline': setOutlineFile(pendingInputPath); break;
      case 'images': setImagesFile(pendingInputPath); break;
      case 'compress': setCompressFile(pendingInputPath); break;
      case 'page-numbers': setPageNumFile(pendingInputPath); break;
      case 'nup': setNUpFile(pendingInputPath); break;
      case 'booklet': setBookletFile(pendingInputPath); break;
      case 'security': setSecurityFile(pendingInputPath); break;
      case 'bookmarks': setBookmarksFile(pendingInputPath); break;
      case 'normalize': setNormalizeFile(pendingInputPath); break;
      case 'images-to-pdf':
        setImagePdfFiles(prev => (prev.includes(pendingInputPath) ? prev : [...prev, pendingInputPath]));
        break;
      case 'organize':
      case 'annotate':
      case 'form':
      case 'visual-diff':
      case 'cover-toc':
      case 'analyzer':
      case 'side-by-side':
      case 'seam-stamp':
        // 独立面板为懒加载组件：用本地状态保留路径，避免在子面板挂载前被清空
        setStandalonePath({ subTab, path: pendingInputPath, role: pendingInputRole });
        break;
      default:
        break;
    }
    onConsumePendingInput?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingInputPath, pendingInputRole, subTab]);

  const ctx: PdfToolContext = {
    t, busy, pickPdfs, pickOutputFile, move,
    mergeFiles, setMergeFiles, splitFile, setSplitFile, rangeInput, setRangeInput, splitMode, setSplitMode,
    watermarkFile, setWatermarkFile, watermark, setWatermark,
    metadataFile, setMetadataFile, metadata, setMetadata,
    outlineFile, setOutlineFile,
    outlineNoBookmarks,
    clearOutlineNotice: () => setOutlineNoBookmarks(false),
    goToSplit: () => {
      setSubTab('split');
      setError(null);
      setOutputs([]);
      setOutlineNoBookmarks(false);
    },
    imagesFile, setImagesFile,
    imageFormat, setImageFormat, imageScale, setImageScale, imageQuality, setImageQuality, imageMode, setImageMode,
    securityFile, setSecurityFile, encryptPassword, setEncryptPassword, decryptPassword, setDecryptPassword,
    pipelinePassword, setPipelinePassword,
    imagePdfFiles, setImagePdfFiles, imagePdfPageMode, setImagePdfPageMode, imagePdfMargin, setImagePdfMargin,
    imagePdfAutoRotate, setImagePdfAutoRotate, imagePdfQuality, setImagePdfQuality,
    compressFile, setCompressFile, compressPreset, setCompressPreset, compressNotice, setCompressNotice,
    pageNumFile, setPageNumFile, pageNumPosition, setPageNumPosition, pageNumFormat, setPageNumFormat,
    pageNumSkipFirst, setPageNumSkipFirst, nUpFile, setNUpFile, nUpPerSheet, setNUpPerSheet,
    handleMerge, handleSplit, handleWatermark, loadMetadata, handleSaveMetadata, handleStripMetadata,
    handleOutlineSplit, handleToImages, handleEncrypt, handleDecrypt, handlePipeline,
    handleImagesToPdf, handleCompress, handleAddPageNumbers, handleNUp,
    batchMode, setBatchMode, batchFiles, setBatchFiles, batchOutputDir, setBatchOutputDir,
    pickBatchOutputDir, runBatchTool, batchSummary,
    recipes, recipeSteps, setRecipeSteps, recipeName, setRecipeName, recipePassword, setRecipePassword,
    saveRecipe, loadRecipe, deleteRecipe, runRecipe,
    mergeAutoBookmarks, setMergeAutoBookmarks,
    bookmarksFile, setBookmarksFile, bookmarks, setBookmarks, bookmarksPageCount, setBookmarksPageCount,
    handleBookmarksRead, handleBookmarksWrite, handleBookmarksImportMd, handleBookmarksExportMd,
    normalizeFile, setNormalizeFile, normalize, setNormalize, handleNormalize,
    bookletFile, setBookletFile, bookletMode, setBookletMode,
    splitDirection, setSplitDirection, splitRatio, setSplitRatio,
    splitReadingOrder, setSplitReadingOrder,
    keepFirstSingle, setKeepFirstSingle, keepLastSingle, setKeepLastSingle,
    bookletSheetSize, setBookletSheetSize, bookletBinding, setBookletBinding, handleBooklet
  };

  const renderPanel = (): React.ReactNode => {
    switch (subTab) {
      case 'merge': return <MergePanel ctx={ctx} />;
      case 'split': return <SplitPanel ctx={ctx} />;
      case 'watermark': return <WatermarkPanel ctx={ctx} />;
      case 'metadata': return <MetadataPanel ctx={ctx} />;
      case 'outline': return <OutlineSplitPanel ctx={ctx} />;
      case 'images': return <ToImagesPanel ctx={ctx} />;
      case 'organize': return <PdfOrganizer initialPath={standalonePath?.subTab === 'organize' ? standalonePath.path : undefined} />;
      case 'annotate': return <PdfAnnotateView initialPath={standalonePath?.subTab === 'annotate' ? standalonePath.path : undefined} />;
      case 'security': return <SecurityPanel ctx={ctx} />;
      case 'pipeline': return <PipelinePanel ctx={ctx} />;
      case 'images-to-pdf': return <ImagesToPdfPanel ctx={ctx} />;
      case 'compress': return <CompressPanel ctx={ctx} />;
      case 'page-numbers': return <PageNumbersPanel ctx={ctx} />;
      case 'nup': return <NUpPanel ctx={ctx} />;
      case 'booklet': return <BookletPanel ctx={ctx} />;
      case 'bookmarks': return <BookmarksPanel ctx={ctx} />;
      case 'normalize': return <PageNormalizePanel ctx={ctx} />;
      case 'form': return <FormPanel initialPath={standalonePath?.subTab === 'form' ? standalonePath.path : undefined} />;
      case 'visual-diff': return (
        <VisualDiffPanel
          initialLeftPath={standalonePath?.subTab === 'visual-diff' && standalonePath.role !== 'right' ? standalonePath.path : undefined}
          initialRightPath={standalonePath?.subTab === 'visual-diff' && standalonePath.role === 'right' ? standalonePath.path : undefined}
        />
      );
      case 'annotations': return <AnnotationsPanel />;
      case 'bates': return <BatesPanel />;
      case 'sheet-composer': return <SheetComposerPanel />;
      case 'cover-toc': return <CoverTocPanel initialPath={standalonePath?.subTab === 'cover-toc' ? standalonePath.path : undefined} />;
      case 'analyzer': return <PdfAnalyzerPanel initialPath={standalonePath?.subTab === 'analyzer' ? standalonePath.path : undefined} />;
      case 'side-by-side': return (
        <SideBySidePanel
          initialLeftPath={standalonePath?.subTab === 'side-by-side' && standalonePath.role !== 'right' ? standalonePath.path : undefined}
          initialRightPath={standalonePath?.subTab === 'side-by-side' && standalonePath.role === 'right' ? standalonePath.path : undefined}
        />
      );
      case 'seam-stamp': return <SeamStampPanel pendingInputPath={standalonePath?.subTab === 'seam-stamp' ? standalonePath.path : undefined} />;
      default: return null;
    }
  };

  // v5.2：工具箱左侧搜索过滤与常用星标置顶
  const [menuFilter, setMenuFilter] = useState('');
  const [pinnedPdf, setPinnedPdf] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('fcd:pinned:pdf');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });
  const togglePinPdf = (val: string) => {
    setPinnedPdf(prev => {
      const next = prev.includes(val) ? prev.filter(v => v !== val) : [...prev, val];
      try { localStorage.setItem('fcd:pinned:pdf', JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  };
  const allPdfItems = MENU_GROUPS.flatMap(g => g.items);
  const filterNorm = menuFilter.trim().toLowerCase();
  const matchesPdfItem = (item: { value: SubTab; key: Parameters<typeof t>[0] }) =>
    !filterNorm || t(item.key).toLowerCase().includes(filterNorm) || item.value.toLowerCase().includes(filterNorm);
  const pinnedPdfItems = allPdfItems.filter(item => pinnedPdf.includes(item.value) && matchesPdfItem(item));

  const renderMenuItem = (item: { value: SubTab; key: Parameters<typeof t>[0] }) => {
    const pinned = pinnedPdf.includes(item.value);
    return (
      <div key={item.value} style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === item.value}
          className={`toolbox-menu-item ${subTab === item.value ? 'active' : ''}`}
          style={{ flex: 1 }}
          onClick={() => {
            setSubTab(item.value);
            setError(null);
            setOutputs([]);
            setOutlineNoBookmarks(false);
            setEncryptPassword('');
            setDecryptPassword('');
            setPipelinePassword('');
            setCompressNotice(null);
          }}
        >{t(item.key)}</button>
        <button
          type="button"
          title={pinned ? t('toolboxUnpinTool') : t('toolboxPinTool')}
          aria-label={pinned ? t('toolboxUnpinTool') : t('toolboxPinTool')}
          onClick={() => togglePinPdf(item.value)}
          style={{
            background: 'transparent', border: 'none', cursor: 'pointer', padding: '2px 4px',
            fontSize: 12, color: pinned ? 'var(--color-primary)' : 'var(--text-muted)', opacity: pinned ? 1 : 0.45
          }}
        >{pinned ? '★' : '☆'}</button>
      </div>
    );
  };

  return (
    <div className="toolbox-layout">
      <div className="toolbox-menu" role="tablist" aria-label={t('tabPdfToolbox')}>
        <div style={{ padding: '0 4px 8px' }}>
          <input
            className="input"
            type="search"
            style={{ width: '100%', fontSize: 12, padding: '5px 8px' }}
            placeholder={t('toolboxFilterPlaceholder')}
            value={menuFilter}
            onChange={e => setMenuFilter(e.target.value)}
          />
        </div>
        {pinnedPdfItems.length > 0 && (
          <div>
            <div className="toolbox-group-title">{t('toolboxPinnedGroup')}</div>
            {pinnedPdfItems.map(renderMenuItem)}
          </div>
        )}
        {MENU_GROUPS.map(group => {
          const visible = group.items.filter(matchesPdfItem);
          if (visible.length === 0) return null;
          return (
            <div key={group.titleKey}>
              <div className="toolbox-group-title">{t(group.titleKey)}</div>
              {visible.map(renderMenuItem)}
            </div>
          );
        })}
      </div>

      <div className="toolbox-panel" role="tabpanel">
        <Suspense fallback={<div style={{ fontSize: '13px', color: 'var(--text-muted)' }}>…</div>}>
          {renderPanel()}
        </Suspense>
        <ToolOutputBanner t={t} error={error} outputs={outputs} />
      </div>
    </div>
  );
};

export default PdfToolboxView;

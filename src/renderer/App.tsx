import React, { useState, useCallback } from 'react';
import FileDropZone from './components/FileDropZone';
import FileList from './components/FileList';
import ConversionSettings from './components/ConversionSettings';
import ConversionProgress from './components/ConversionProgress';
import ConversionResult from './components/ConversionResult';
import Header from './components/Header';
import { FileFormat, FileInfo, ConversionOptions, ConversionProgress as Progress } from '../types';

type AppState = 'idle' | 'files-selected' | 'converting' | 'completed' | 'error';

// 判断 PDF 是否为扫描件（无文本层）
const isScannedPDF = async (pdfDoc: any): Promise<boolean> => {
  for (let i = 1; i <= pdfDoc.numPages; i++) {
    const page = await pdfDoc.getPage(i);
    const textContent = await page.getTextContent();
    if (textContent.items.length > 0) return false;
  }
  return true;
};

// 将 PDF 每页渲染为图片
const renderPDFPagesToImages = async (file: File): Promise<{ images: Blob[], widths: number[], heights: number[] }> => {
  const pdfjsLib = await import('pdfjs-dist');
  pdfjsLib.GlobalWorkerOptions.workerSrc = `/pdf.worker.min.js`;

  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;

  const images: Blob[] = [];
  const widths: number[] = [];
  const heights: number[] = [];

  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale: 2 });

    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const ctx = canvas.getContext('2d')!;

    await page.render({ canvasContext: ctx, viewport }).promise;

    const blob = await new Promise<Blob>((resolve) => {
      canvas.toBlob((b) => resolve(b!), 'image/png');
    });

    images.push(blob);
    widths.push(viewport.width);
    heights.push(viewport.height);
  }

  return { images, widths, heights };
};

// 使用 pdf.js 解析 PDF 文件（提取文本）
const parsePDFText = async (file: File): Promise<string> => {
  const pdfjsLib = await import('pdfjs-dist');
  pdfjsLib.GlobalWorkerOptions.workerSrc = `/pdf.worker.min.js`;

  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;

  let fullText = '';
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const textContent = await page.getTextContent();
    const pageText = textContent.items
      .map((item: any) => item.str)
      .join(' ');
    if (i > 1) fullText += '\n\n';
    fullText += pageText;
  }
  return fullText;
};

// 使用 mammoth.js 解析 DOCX 文件
const parseDOCX = async (file: File): Promise<string> => {
  // 动态加载 mammoth.js
  const mammoth = await import('mammoth');

  const arrayBuffer = await file.arrayBuffer();
  const result = await mammoth.extractRawText({ arrayBuffer });

  return result.value;
};

// 简单的浏览器端转换函数
const convertFileInBrowser = async (file: File, targetFormat: FileFormat): Promise<Blob> => {
  const sourceFormat = file.name.split('.').pop()?.toLowerCase() || 'txt';

  let text: string;

  // 检测 PDF 是否为扫描件
  let scannedPDFImages: { images: Blob[], widths: number[], heights: number[] } | null = null;
  if (sourceFormat === 'pdf') {
    try {
      const pdfjsLib = await import('pdfjs-dist');
      pdfjsLib.GlobalWorkerOptions.workerSrc = `/pdf.worker.min.js`;
      const ab = await file.arrayBuffer();
      const pdfDoc = await pdfjsLib.getDocument({ data: ab }).promise;
      const scanned = await isScannedPDF(pdfDoc);
      if (scanned) {
        scannedPDFImages = await renderPDFPagesToImages(file);
      }
    } catch (e) {
      console.error('PDF 检测失败:', e);
    }
  }

  // PDF 和 DOCX 文件需要特殊处理
  if (sourceFormat === 'pdf' && !scannedPDFImages) {
    try {
      text = await parsePDFText(file);
    } catch (error) {
      console.error('PDF 解析失败:', error);
      throw new Error('PDF 文件解析失败，请确保文件未损坏');
    }
  } else if (sourceFormat === 'docx' || sourceFormat === 'doc') {
    try {
      text = await parseDOCX(file);
    } catch (error) {
      console.error('DOCX 解析失败:', error);
      throw new Error('Word 文档解析失败，请确保文件未损坏');
    }
  } else {
    text = await file.text();
  }

  let outputContent: string;
  let mimeType: string;

  switch (targetFormat) {
    case 'txt':
      outputContent = text
        .replace(/#{1,6}\s+/g, '')
        .replace(/\*\*(.*?)\*\*/g, '$1')
        .replace(/\*(.*?)\*/g, '$1')
        .replace(/\[([^\]]+)\]\([^\)]+\)/g, '$1')
        .replace(/<[^>]+>/g, '')
        .replace(/```[\s\S]*?```/g, (match) => match.replace(/```\w*\n?/g, '').trim());
      mimeType = 'text/plain';
      break;

    case 'md':
      if (sourceFormat === 'html' || sourceFormat === 'htm') {
        outputContent = text
          .replace(/<h1[^>]*>(.*?)<\/h1>/gi, '# $1\n\n')
          .replace(/<h2[^>]*>(.*?)<\/h2>/gi, '## $1\n\n')
          .replace(/<h3[^>]*>(.*?)<\/h3>/gi, '### $1\n\n')
          .replace(/<h4[^>]*>(.*?)<\/h4>/gi, '#### $1\n\n')
          .replace(/<p[^>]*>(.*?)<\/p>/gi, '$1\n\n')
          .replace(/<strong[^>]*>(.*?)<\/strong>/gi, '**$1**')
          .replace(/<b[^>]*>(.*?)<\/b>/gi, '**$1**')
          .replace(/<em[^>]*>(.*?)<\/em>/gi, '*$1*')
          .replace(/<i[^>]*>(.*?)<\/i>/gi, '*$1*')
          .replace(/<a[^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/gi, '[$2]($1)')
          .replace(/<li[^>]*>(.*?)<\/li>/gi, '- $1\n')
          .replace(/<br\s*\/?>/gi, '\n')
          .replace(/<[^>]+>/g, '')
          .replace(/\n{3,}/g, '\n\n')
          .trim();
      } else if (sourceFormat === 'txt') {
        const lines = text.split('\n');
        outputContent = lines.map((line) => {
          const trimmed = line.trim();
          if (!trimmed) return '';
          if (trimmed.length < 50 && trimmed === trimmed.toUpperCase() && /[A-Z一-龥]/.test(trimmed)) {
            return `## ${trimmed}\n`;
          }
          return trimmed;
        }).join('\n');
      } else {
        outputContent = text;
      }
      mimeType = 'text/markdown';
      break;

    case 'html':
      if (sourceFormat === 'md') {
        outputContent = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <title>转换结果</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; line-height: 1.6; max-width: 800px; margin: 0 auto; padding: 20px; }
    h1, h2, h3 { color: #333; }
    code { background: #f4f4f4; padding: 2px 6px; border-radius: 3px; }
    pre { background: #f4f4f4; padding: 16px; border-radius: 6px; overflow-x: auto; }
    a { color: #0366d6; }
  </style>
</head>
<body>
${text
  .replace(/^### (.*$)/gm, '<h3>$1</h3>')
  .replace(/^## (.*$)/gm, '<h2>$1</h2>')
  .replace(/^# (.*$)/gm, '<h1>$1</h1>')
  .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
  .replace(/\*(.*?)\*/g, '<em>$1</em>')
  .replace(/\[([^\]]+)\]\(([^\)]+)\)/g, '<a href="$2">$1</a>')
  .replace(/`(.*?)`/g, '<code>$1</code>')
  .replace(/^- (.*$)/gm, '<li>$1</li>')
  .replace(/\n\n/g, '</p><p>')
  .replace(/\n/g, '<br>')}
</body>
</html>`;
      } else if (sourceFormat === 'txt') {
        outputContent = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <title>转换结果</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; line-height: 1.6; max-width: 800px; margin: 0 auto; padding: 20px; }
    p { margin-bottom: 1em; }
  </style>
</head>
<body>
${text.split(/\n\s*\n/).map(p => `<p>${p.trim().replace(/\n/g, '<br>')}</p>`).join('\n')}
</body>
</html>`;
      } else {
        outputContent = text;
      }
      mimeType = 'text/html';
      break;

    case 'pdf':
      outputContent = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <title>转换结果</title>
  <style>
    @page { size: A4; margin: 2cm; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; line-height: 1.6; }
  </style>
</head>
<body>
${sourceFormat === 'md' ? text
  .replace(/^### (.*$)/gm, '<h3>$1</h3>')
  .replace(/^## (.*$)/gm, '<h2>$1</h2>')
  .replace(/^# (.*$)/gm, '<h1>$1</h1>')
  .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
  .replace(/\*(.*?)\*/g, '<em>$1</em>')
  .replace(/\n\n/g, '</p><p>')
  .replace(/\n/g, '<br>')
: text.replace(/\n\s*\n/g, '</p><p>').replace(/\n/g, '<br>')}
</body>
</html>`;
      mimeType = 'text/html';
      break;

    case 'docx': {
      const { Document, Packer, Paragraph, TextRun, HeadingLevel, ImageRun, PageBreak } = await import('docx');
      const children: any[] = [];

      if (scannedPDFImages) {
        // 扫描件 PDF：将每页作为图片嵌入 DOCX
        const { images, widths, heights } = scannedPDFImages;

        for (let i = 0; i < images.length; i++) {
          const imgData = await images[i].arrayBuffer();
          // A4 可用宽度 = 11906 - 2*1440 = 9026 twips = 6.27 英寸 = 601.7 px @96dpi
          const pageWidthPx = 602;
          const imgW = widths[i];
          const imgH = heights[i];
          const scale = pageWidthPx / imgW;
          const displayW = Math.round(imgW * scale);
          const displayH = Math.round(imgH * scale);

          children.push(new Paragraph({
            children: [
              new ImageRun({
                data: new Uint8Array(imgData),
                transformation: { width: displayW, height: displayH },
              }),
            ],
          }));

          if (i < images.length - 1) {
            children.push(new Paragraph({ children: [new PageBreak()] }));
          }
        }
      } else {
        // 文本模式：生成文字内容
        const lines = text.split('\n');

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) {
            children.push(new Paragraph({ children: [] }));
            continue;
          }

          if (sourceFormat === 'md') {
            if (trimmed.startsWith('### ')) {
              children.push(new Paragraph({
                heading: HeadingLevel.HEADING_3,
                children: [new TextRun(trimmed.slice(4))]
              }));
            } else if (trimmed.startsWith('## ')) {
              children.push(new Paragraph({
                heading: HeadingLevel.HEADING_2,
                children: [new TextRun(trimmed.slice(3))]
              }));
            } else if (trimmed.startsWith('# ')) {
              children.push(new Paragraph({
                heading: HeadingLevel.HEADING_1,
                children: [new TextRun(trimmed.slice(2))]
              }));
            } else {
              children.push(new Paragraph({ children: [new TextRun(trimmed)] }));
            }
          } else {
            children.push(new Paragraph({ children: [new TextRun(trimmed)] }));
          }
        }
      }

      const doc = new Document({ sections: [{ children }] });
      const blob = await Packer.toBlob(doc);
      return blob;
    }

    default:
      outputContent = text;
      mimeType = 'text/plain';
  }

  return new Blob([outputContent], { type: mimeType });
};

const App: React.FC = () => {
  const [state, setState] = useState<AppState>('idle');
  const [files, setFiles] = useState<FileInfo[]>([]);
  const [rawFiles, setRawFiles] = useState<File[]>([]);
  const [targetFormat, setTargetFormat] = useState<FileFormat>('docx');
  const [options, setOptions] = useState<ConversionOptions>({
    targetFormat: 'docx',
    pageSize: 'A4',
    margins: 'normal'
  });
  const [progress, setProgress] = useState<Progress | null>(null);
  const [result, setResult] = useState<{ success: boolean; outputPath?: string; error?: string } | null>(null);

  const handleFilesSelected = useCallback((selectedFiles: FileInfo[], files?: File[]) => {
    setFiles(selectedFiles);
    if (files) {
      setRawFiles(files);
    }
    setState('files-selected');
    setResult(null);
  }, []);

  const handleRemoveFile = useCallback((index: number) => {
    setFiles(prev => {
      const newFiles = prev.filter((_, i) => i !== index);
      if (newFiles.length === 0) {
        setState('idle');
      }
      return newFiles;
    });
  }, []);

  const handleFormatChange = useCallback((format: FileFormat) => {
    setTargetFormat(format);
    setOptions(prev => ({ ...prev, targetFormat: format }));
  }, []);

  const handleOptionsChange = useCallback((newOptions: Partial<ConversionOptions>) => {
    setOptions(prev => ({ ...prev, ...newOptions }));
  }, []);

  const handleConvert = useCallback(async () => {
    if (files.length === 0) return;

    setState('converting');
    setProgress({ status: 'reading', progress: 0, message: '准备开始...' });

    if (window.electronAPI) {
      try {
        window.electronAPI.onConversionProgress((progress: Progress) => {
          setProgress(progress);
        });

        for (const file of files) {
          const result = await window.electronAPI.convertFile(file.path, options);
          if (!result.success) {
            throw new Error(result.error);
          }
          setResult({
            success: true,
            outputPath: result.outputPath
          });
        }

        setState('completed');
      } catch (error) {
        setState('error');
        setResult({
          success: false,
          error: error instanceof Error ? error.message : '转换失败'
        });
      } finally {
        window.electronAPI.removeConversionProgressListener();
      }
    } else {
      try {
        setProgress({ status: 'reading', progress: 20, message: '正在读取文件...' });
        await new Promise(resolve => setTimeout(resolve, 300));

        setProgress({ status: 'converting', progress: 40, message: '正在转换...' });
        await new Promise(resolve => setTimeout(resolve, 300));

        if (rawFiles.length === 0) {
          throw new Error('未找到文件');
        }

        const file = rawFiles[0];

        setProgress({ status: 'converting', progress: 60, message: '正在生成目标格式...' });
        await new Promise(resolve => setTimeout(resolve, 300));

        const outputBlob = await convertFileInBrowser(file, options.targetFormat);

        setProgress({ status: 'writing', progress: 80, message: '正在准备下载...' });
        await new Promise(resolve => setTimeout(resolve, 200));

        const outputFileName = files[0].name.replace(/\.[^/.]+$/, '') + '.' + options.targetFormat;
        const downloadUrl = URL.createObjectURL(outputBlob);

        const downloadLink = document.createElement('a');
        downloadLink.href = downloadUrl;
        downloadLink.download = outputFileName;
        document.body.appendChild(downloadLink);
        downloadLink.click();
        document.body.removeChild(downloadLink);

        const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;
        const homeDir = isMac ? '/Users/用户' : 'C:\\Users\\用户';
        const outputPath = isMac
          ? `${homeDir}/Downloads/${outputFileName}`
          : `${homeDir}\\Downloads\\${outputFileName}`;

        setProgress({ status: 'completed', progress: 100, message: '转换完成' });

        setResult({
          success: true,
          outputPath: outputPath
        });
        setState('completed');

        setTimeout(() => URL.revokeObjectURL(downloadUrl), 10000);

      } catch (error) {
        setState('error');
        setResult({
          success: false,
          error: error instanceof Error ? error.message : '转换失败'
        });
      }
    }
  }, [files, options]);

  const handleOpenFile = useCallback(() => {
    if (result?.outputPath) {
      if (window.electronAPI) {
        window.electronAPI.openFile(result.outputPath);
      } else {
        alert('文件已自动下载到您的下载文件夹，请在下载记录中查看。');
      }
    }
  }, [result]);

  const handleOpenFolder = useCallback(() => {
    if (result?.outputPath) {
      if (window.electronAPI) {
        const folderPath = result.outputPath.substring(0, result.outputPath.lastIndexOf('/'));
        window.electronAPI.openFolder(folderPath);
      } else {
        alert('文件已自动下载到您的下载文件夹，请在下载记录中查看。');
      }
    }
  }, [result]);

  const handleReset = useCallback(() => {
    setState('idle');
    setFiles([]);
    setRawFiles([]);
    setProgress(null);
    setResult(null);
  }, []);

  return (
    <div className="container">
      <Header />

      {state === 'idle' && (
        <FileDropZone onFilesSelected={handleFilesSelected} />
      )}

      {state === 'files-selected' && (
        <>
          <FileList
            files={files}
            onRemove={handleRemoveFile}
          />
          <ConversionSettings
            targetFormat={targetFormat}
            options={options}
            onFormatChange={handleFormatChange}
            onOptionsChange={handleOptionsChange}
          />
          <div style={{ textAlign: 'center', marginTop: '20px' }}>
            <button
              className="btn btn-primary"
              onClick={handleConvert}
              disabled={files.length === 0}
            >
              开始转换
            </button>
          </div>
        </>
      )}

      {state === 'converting' && progress && (
        <ConversionProgress progress={progress} />
      )}

      {state === 'completed' && result && (
        <ConversionResult
          success={true}
          outputPath={result.outputPath}
          onOpenFile={handleOpenFile}
          onOpenFolder={handleOpenFolder}
          onReset={handleReset}
        />
      )}

      {state === 'error' && result && (
        <ConversionResult
          success={false}
          error={result.error}
          onReset={handleReset}
        />
      )}
    </div>
  );
};

export default App;

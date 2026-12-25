import React from 'react';
import type { PdfBookmarkNode } from '../../../converter/pdf-bookmarks';
import { Plus, Trash } from '../Icons';
import FilePickerRow from './FilePickerRow';
import ToolPanelShell from './ToolPanelShell';
import { PdfToolContext } from './types';

function mapAt(list: PdfBookmarkNode[], path: number[], fn: (node: PdfBookmarkNode) => PdfBookmarkNode): PdfBookmarkNode[] {
  const [index, ...rest] = path;
  return list.map((node, i) => {
    if (i !== index) return node;
    if (rest.length === 0) return fn(node);
    return { ...node, children: mapAt(node.children || [], rest, fn) };
  });
}

function removeAt(list: PdfBookmarkNode[], path: number[]): PdfBookmarkNode[] {
  const [index, ...rest] = path;
  return list.reduce<PdfBookmarkNode[]>((acc, node, i) => {
    if (i !== index) {
      acc.push(node);
      return acc;
    }
    if (rest.length > 0) {
      const children = removeAt(node.children || [], rest);
      acc.push(children.length > 0 ? { ...node, children } : { title: node.title, page: node.page });
    }
    return acc;
  }, []);
}

/** 在同级兄弟节点内上下移动（跨层级位置不变） */
function moveAt(list: PdfBookmarkNode[], path: number[], delta: number): PdfBookmarkNode[] {
  const [index, ...rest] = path;
  if (rest.length === 0) {
    const target = index + delta;
    if (target < 0 || target >= list.length) return list;
    const next = [...list];
    [next[index], next[target]] = [next[target], next[index]];
    return next;
  }
  return list.map((node, i) => i === index
    ? { ...node, children: moveAt(node.children || [], rest, delta) }
    : node);
}

/** v3.5 阶段 1：PDF 书签 / 目录可视化编辑器（最多 3 级，支持 Markdown 目录互导） */
const BookmarksPanel: React.FC<{ ctx: PdfToolContext }> = ({ ctx }) => {
  const {
    t, busy, pickPdfs, bookmarksFile, setBookmarksFile, bookmarks, setBookmarks, bookmarksPageCount,
    handleBookmarksRead, handleBookmarksWrite, handleBookmarksImportMd, handleBookmarksExportMd
  } = ctx;

  const countAll = (list: PdfBookmarkNode[]): number =>
    list.reduce((sum, item) => sum + 1 + countAll(item.children || []), 0);

  const selectPdf = async () => {
    const picked = await pickPdfs(false);
    if (picked.length === 0) return;
    setBookmarksFile(picked[0]);
    await handleBookmarksRead(picked[0]);
  };

  const addRoot = () => setBookmarks(prev => [
    ...prev,
    { title: `${t('pdfBookmarksTitleLabel')} ${countAll(prev) + 1}`, page: 1 }
  ]);
  const addChild = (path: number[]) => setBookmarks(prev => mapAt(prev, path, node => ({
    ...node,
    children: [...(node.children || []), { title: t('pdfBookmarksAddChild'), page: node.page }]
  })));
  const updateNode = (path: number[], patch: Partial<PdfBookmarkNode>) =>
    setBookmarks(prev => mapAt(prev, path, node => ({ ...node, ...patch })));
  const removeNode = (path: number[]) => setBookmarks(prev => removeAt(prev, path));
  const moveNode = (path: number[], delta: number) => setBookmarks(prev => moveAt(prev, path, delta));

  const renderNodes = (nodes: PdfBookmarkNode[], parentPath: number[] = []): React.ReactNode =>
    nodes.map((node, index) => {
      const path = [...parentPath, index];
      const depth = path.length;
      const key = path.join('-');
      return (
        <div key={key}>
          <div className="bookmark-row" style={{ paddingLeft: `${(depth - 1) * 18}px` }}>
            <input
              className="input input-sm"
              style={{ flex: 1 }}
              aria-label={t('pdfBookmarksTitleLabel')}
              value={node.title}
              onChange={e => updateNode(path, { title: e.target.value })}
            />
            <input
              className="input input-sm"
              style={{ width: 72 }}
              type="number"
              min={1}
              max={bookmarksPageCount > 0 ? bookmarksPageCount : undefined}
              aria-label={t('pdfBookmarksPageLabel')}
              value={node.page}
              onChange={e => updateNode(path, { page: Number(e.target.value) })}
            />
            {depth < 3 && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => addChild(path)}
              ><Plus /> {t('pdfBookmarksAddChild')}</button>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              aria-label={t('pdfMoveUp')}
              title={t('pdfMoveUp')}
              onClick={() => moveNode(path, -1)}
            >↑</button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              aria-label={t('pdfMoveDown')}
              title={t('pdfMoveDown')}
              onClick={() => moveNode(path, 1)}
            >↓</button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              aria-label={t('pdfBookmarksRemove')}
              title={t('pdfBookmarksRemove')}
              onClick={() => removeNode(path)}
            ><Trash /></button>
          </div>
          {node.children && node.children.length > 0 && renderNodes(node.children, path)}
        </div>
      );
    });

  const status = bookmarksPageCount > 0
    ? t('pdfBookmarksReadDone', { count: countAll(bookmarks), pages: bookmarksPageCount })
    : undefined;

  return (
    <ToolPanelShell
      title={t('pdfBookmarksTab')}
      desc={t('toolDescBookmarks')}
      status={status}
      actions={(
        <>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void handleBookmarksImportMd()}>
            {t('pdfBookmarksImportMd')}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy || bookmarks.length === 0}
            onClick={() => void handleBookmarksExportMd()}
          >
            {t('pdfBookmarksExportMd')}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || !bookmarksFile || bookmarks.length === 0}
            onClick={() => void handleBookmarksWrite()}
          >
            {t('pdfBookmarksSave')}
          </button>
        </>
      )}
    >
      <FilePickerRow
        t={t}
        file={bookmarksFile}
        onPick={selectPdf}
        onClear={() => { setBookmarksFile(''); setBookmarks([]); }}
      />
      <div className="tool-panel-desc">{t('pdfBookmarksHint')}</div>
      <div className="tool-panel-desc">{t('pdfBookmarksMdHint')}</div>
      <div className="tool-field-row" style={{ justifyContent: 'space-between' }}>
        <button type="button" className="btn btn-secondary btn-sm" onClick={addRoot} disabled={busy}>
          <Plus /> {t('pdfBookmarksAdd')}
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={busy || !bookmarksFile}
          onClick={() => void handleBookmarksRead()}
        >
          {t('pdfBookmarksRead')}
        </button>
      </div>
      {bookmarks.length === 0 ? (
        <div className="tool-panel-desc">{t('pdfBookmarksEmpty')}</div>
      ) : (
        <div className="bookmark-tree" style={{ paddingLeft: 0 }}>
          {renderNodes(bookmarks)}
        </div>
      )}
    </ToolPanelShell>
  );
};

export default BookmarksPanel;

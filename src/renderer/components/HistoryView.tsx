import React from 'react';
import { HistoryEntry } from '../../types';
import { FORMAT_NAMES } from '../utils/file';

interface HistoryViewProps {
  entries: HistoryEntry[];
  onOpenFile: (outputPath: string) => void;
  onOpenFolder: (outputPath: string) => void;
  onPreview: (filePath: string, fileName: string) => void;
  onRetransform: (entry: HistoryEntry) => void;
  onRemove: (id: string) => void;
  onClear: () => void;
}

const formatTime = (createdAt: string): string => {
  const date = new Date(createdAt);
  return Number.isNaN(date.getTime()) ? createdAt : date.toLocaleString('zh-CN', { hour12: false });
};

const HistoryView: React.FC<HistoryViewProps> = ({
  entries,
  onOpenFile,
  onOpenFolder,
  onPreview,
  onRetransform,
  onRemove,
  onClear
}) => {
  return (
    <div className="card">
      <div style={{ display: 'flex', alignItems: 'center', marginBottom: '16px', gap: '12px' }}>
        <h3 style={{ flex: 1 }}>转换历史</h3>
        {entries.length > 0 && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => { if (window.confirm('确定清空全部历史记录吗？')) onClear(); }}
          >
            清空全部
          </button>
        )}
      </div>

      {entries.length === 0 && (
        <div style={{ textAlign: 'center', padding: '48px 16px', color: '#999' }}>
          <div style={{ fontSize: '40px', marginBottom: '12px' }}>🕘</div>
          还没有转换记录。完成一次转换后，这里会自动保存。
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {entries.map(entry => (
          <div
            key={entry.id}
            style={{
              border: '1px solid #e8e8e8', borderRadius: '8px', padding: '12px 14px',
              background: entry.status === 'success' ? '#fff' : '#fffbe6'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '14px' }}>{entry.status === 'success' ? '✅' : '❌'}</span>
              <span style={{ flex: 1, minWidth: 160, fontWeight: 500, wordBreak: 'break-all' }}>
                {entry.sourceName}
              </span>
              <span style={{ fontSize: '12px', color: '#666' }}>
                {FORMAT_NAMES[entry.sourceFormat]} → {FORMAT_NAMES[entry.targetFormat]}
              </span>
              <span style={{ fontSize: '12px', color: '#999' }}>{formatTime(entry.createdAt)}</span>
            </div>

            {entry.error && (
              <div style={{ fontSize: '12px', color: '#cf1322', marginTop: '6px', wordBreak: 'break-all' }}>
                {entry.error}
              </div>
            )}
            {entry.outputPath && (
              <div style={{ fontSize: '12px', color: '#999', marginTop: '6px', wordBreak: 'break-all' }}>
                保存到：{entry.outputPath}
              </div>
            )}

            <div style={{ display: 'flex', gap: '8px', marginTop: '10px', flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => onPreview(entry.sourcePath, entry.sourceName)}>
                预览原文件
              </button>
              {entry.outputPath && (
                <>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => onPreview(entry.outputPath!, entry.sourceName)}>
                    预览结果
                  </button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => onOpenFile(entry.outputPath!)}>
                    打开文件
                  </button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => onOpenFolder(entry.outputPath!)}>
                    打开所在文件夹
                  </button>
                </>
              )}
              <button type="button" className="btn btn-primary btn-sm" onClick={() => onRetransform(entry)}>
                再次转换
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => onRemove(entry.id)}>
                删除记录
              </button>
            </div>
          </div>
        ))}
      </div>

      <div style={{ fontSize: '12px', color: '#999', marginTop: '16px', textAlign: 'center' }}>
        最多保留最近 500 条记录，30 天前的记录会在启动时自动清理。
      </div>
    </div>
  );
};

export default HistoryView;

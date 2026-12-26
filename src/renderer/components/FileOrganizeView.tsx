import React, { useState } from 'react';
import { useTranslation } from '../../i18n/I18nProvider';
import DedupeTab from './file-organize/DedupeTab';
import BatchRenameTab from './file-organize/BatchRenameTab';
import FilenameLintTab from './file-organize/FilenameLintTab';

type OrganizeMode = 'dedupe' | 'rename' | 'lint';

/** v3.7 阶段 2 / v5.3 阶段 1 模块化瘦身：离线查重、安全批量重命名与文件名规范体检 */
const FileOrganizeView: React.FC<{ externalPaths?: string[] }> = ({ externalPaths }) => {
  const { t } = useTranslation();
  const [mode, setMode] = useState<OrganizeMode>('dedupe');

  return (
    <div className="card doc-tools-card">
      <div className="doc-tools-head">
        <div className="segment-group" role="tablist" aria-label={t('docToolsTabOrganize')}>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'dedupe'}
            className={`segment-btn ${mode === 'dedupe' ? 'active' : ''}`}
            onClick={() => setMode('dedupe')}
          >
            {t('organizeModeDedupe')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'rename'}
            className={`segment-btn ${mode === 'rename' ? 'active' : ''}`}
            onClick={() => setMode('rename')}
          >
            {t('organizeModeRename')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'lint'}
            className={`segment-btn ${mode === 'lint' ? 'active' : ''}`}
            onClick={() => setMode('lint')}
          >
            {t('organizeModeLint')}
          </button>
        </div>
      </div>
      {mode === 'dedupe' ? (
        <DedupeTab />
      ) : mode === 'rename' ? (
        <BatchRenameTab externalPaths={externalPaths} />
      ) : (
        <FilenameLintTab />
      )}
    </div>
  );
};

export default FileOrganizeView;

import React from 'react';
import type { FileFormat, FileInfo } from '../../types';
import PasswordModal from './PasswordModal';
import AiDiffModal from './AiDiffModal';
import RedactModal from './RedactModal';
import HelpModal from './HelpModal';
import WhatsNewModal from './WhatsNewModal';
import OnboardingModal from './OnboardingModal';
import ZipImportModal from './ZipImportModal';
import UrlConvertModal from './UrlConvertModal';
import DocsModal from './DocsModal';
import TaskCenterDrawer from './TaskCenterDrawer';
import DuplicateConfirmModal from './DuplicateConfirmModal';
import CommandPalette from './CommandPalette';
import type { PreviewRequest } from './MainContent';

const PreviewModal = React.lazy(() => import('./PreviewModal'));

type Conversion = ReturnType<typeof import('../hooks/useConversion').useConversion>;
type JobQueue = ReturnType<typeof import('../hooks/useJobQueue').useJobQueue>;

export interface AppModalsProps {
  conversion: Conversion;
  jobSnapshot: JobQueue['snapshot'];
  jobActions: JobQueue['actions'];
  /** 已终止弹窗状态 */
  previewRequest: PreviewRequest | null;
  onClosePreview: () => void;
  redactOpen: boolean;
  redactInitialPath?: string;
  onCloseRedact: () => void;
  onRedactUseAsInput: (outputPath: string) => Promise<void>;
  helpOpen: boolean;
  onCloseHelp: () => void;
  onOpenDocsFromHelp: () => void;
  onOpenWhatsNewFromHelp: () => void;
  outputFormats: FileFormat[];
  docsOpen: boolean;
  onCloseDocs: () => void;
  whatsNewOpen: boolean;
  appVersion: string;
  onCloseWhatsNew: () => void;
  onboardingOpen: boolean;
  onCloseOnboarding: () => void;
  zipPath: string | null;
  onZipUseFiles: (infos: FileInfo[], tempDir: string, repack: boolean, targetFormat: FileFormat) => void;
  onCloseZip: () => void;
  urlModalOpen: boolean;
  onCloseUrl: () => void;
  taskCenterOpen: boolean;
  onCloseTaskCenter: () => void;
  paletteOpen: boolean;
  paletteCommands: ReturnType<typeof import('./command-registry').buildCommandRegistry>;
  onClosePalette: () => void;
  onViewTaskCenterFromDuplicate: () => void;
}

/**
 * v3.5 阶段 4：全部模态框聚合（密码 / AI 差异 / 预览 / 脱敏 / 帮助 / 文档 / 新版亮点 /
 * 引导 / ZIP 导入 / URL 转换 / 任务中心 / 命令面板 / 重复确认）。
 * 由 App.tsx 抽离，纯结构拆分，状态与行为保持不变。
 */
const AppModals: React.FC<AppModalsProps> = ({
  conversion, jobSnapshot, jobActions, previewRequest, onClosePreview, redactOpen,
  redactInitialPath, onCloseRedact, onRedactUseAsInput, helpOpen, onCloseHelp,
  onOpenDocsFromHelp, onOpenWhatsNewFromHelp, outputFormats, docsOpen, onCloseDocs,
  whatsNewOpen, appVersion, onCloseWhatsNew, onboardingOpen, onCloseOnboarding,
  zipPath, onZipUseFiles, onCloseZip, urlModalOpen, onCloseUrl, taskCenterOpen,
  onCloseTaskCenter, paletteOpen, paletteCommands, onClosePalette, onViewTaskCenterFromDuplicate
}) => {
  const {
    settings, updateSettings, passwordRequest, handlePasswordSubmit, handlePasswordCancel,
    aiDiffRequest, handleAiDiffApply, handleAiDiffKeep, duplicatePending, resolveDuplicate,
    closeDuplicate
  } = conversion;

  return (
    <>
      {passwordRequest && (
        <PasswordModal
          fileName={passwordRequest.fileName}
          error={passwordRequest.error}
          onSubmit={handlePasswordSubmit}
          onCancel={handlePasswordCancel}
        />
      )}

      {aiDiffRequest && (
        <AiDiffModal
          before={aiDiffRequest.before}
          after={aiDiffRequest.after}
          onApply={handleAiDiffApply}
          onKeep={handleAiDiffKeep}
        />
      )}

      {previewRequest && (
        <React.Suspense fallback={null}>
          <PreviewModal
            filePath={previewRequest.filePath}
            fileName={previewRequest.fileName}
            comparePath={previewRequest.comparePath}
            proofreadLowConfidenceLines={previewRequest.proofreadLines}
            onClose={onClosePreview}
          />
        </React.Suspense>
      )}

      {redactOpen && (
        <RedactModal
          initialFilePath={redactInitialPath}
          onClose={onCloseRedact}
          onUseAsInput={onRedactUseAsInput}
        />
      )}

      {helpOpen && (
        <HelpModal
          outputFormats={outputFormats}
          customShortcuts={settings.customShortcuts}
          onOpenDocs={onOpenDocsFromHelp}
          onOpenWhatsNew={onOpenWhatsNewFromHelp}
          onClose={onCloseHelp}
        />
      )}
      {docsOpen && <DocsModal onClose={onCloseDocs} />}
      {whatsNewOpen && <WhatsNewModal version={appVersion} onClose={onCloseWhatsNew} />}
      {onboardingOpen && (
        <OnboardingModal
          settings={settings}
          onUpdateSettings={updateSettings}
          onClose={onCloseOnboarding}
        />
      )}
      {zipPath && (
        <ZipImportModal
          zipPath={zipPath}
          outputFormats={outputFormats}
          onUseFiles={onZipUseFiles}
          onClose={onCloseZip}
        />
      )}
      {urlModalOpen && <UrlConvertModal onClose={onCloseUrl} />}
      {taskCenterOpen && (
        <TaskCenterDrawer snapshot={jobSnapshot} actions={jobActions} onClose={onCloseTaskCenter} />
      )}
      {paletteOpen && (
        <CommandPalette
          commands={paletteCommands}
          onClose={onClosePalette}
        />
      )}
      {duplicatePending && (
        <DuplicateConfirmModal
          checks={duplicatePending.checks}
          onClose={closeDuplicate}
          onViewCenter={() => { closeDuplicate(); onViewTaskCenterFromDuplicate(); }}
          onSkip={dontWarn => resolveDuplicate('skip', dontWarn)}
          onForce={dontWarn => resolveDuplicate('force', dontWarn)}
        />
      )}
    </>
  );
};

export default AppModals;

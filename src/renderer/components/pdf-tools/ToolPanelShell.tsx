import React from 'react';

interface ToolPanelShellProps {
  /** 面板标题（16px SemiBold） */
  title: string;
  /** 一句话说明（12px muted） */
  desc: string;
  /** 底部操作栏左侧状态文案（如「已选 2 个文件」） */
  status?: React.ReactNode;
  /** 底部操作栏右侧按钮组，固定 gap: 10px，主操作按钮统一放右下角 */
  actions?: React.ReactNode;
  children: React.ReactNode;
}

/** PDF 工具箱全部子面板统一布局骨架：标题 + 说明 + 内容区 + 底部分隔操作栏 */
const ToolPanelShell: React.FC<ToolPanelShellProps> = ({ title, desc, status, actions, children }) => (
  <div className="tool-panel">
    <div className="tool-panel-header">
      <div className="tool-panel-title">{title}</div>
      <div className="tool-panel-desc">{desc}</div>
    </div>
    <div className="tool-panel-body">{children}</div>
    {(status || actions) && (
      <div className="tool-action-bar">
        {status && <div className="tool-action-status">{status}</div>}
        {actions && <div className="tool-action-bar-right">{actions}</div>}
      </div>
    )}
  </div>
);

export default ToolPanelShell;

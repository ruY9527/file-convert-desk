/**
 * v3.3 阶段 1：Ctrl/Cmd + K 全局命令面板。
 * 复用 useModalA11y（焦点归位 / Tab 陷阱 / Esc）与线性 Icons.tsx，
 * 支持中文 / 英文 / 拼音首字母模糊匹配，↑/↓ 循环选中、Enter 执行。
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from '../../i18n/I18nProvider';
import { useModalA11y } from '../hooks/useModalA11y';
import {
  Search, ArrowRight, File, Toolbox, DocTools, Clock, Settings, Zap, Plus,
  Shield, Sun, Moon, Help, Trash, Folder
} from './Icons';
import {
  CATEGORY_ORDER, CommandCategory, CommandItem, filterCommands
} from './command-registry';

interface CommandPaletteProps {
  commands: CommandItem[];
  onClose: () => void;
}

const CATEGORY_KEY: Record<CommandCategory, 'cmdCatQuick' | 'cmdCatPdf' | 'cmdCatDocs' | 'cmdCatQueue' | 'cmdCatSettings' | 'cmdCatRecent'> = {
  quick: 'cmdCatQuick',
  pdf: 'cmdCatPdf',
  docs: 'cmdCatDocs',
  queue: 'cmdCatQueue',
  settings: 'cmdCatSettings',
  recent: 'cmdCatRecent'
};

function iconForCategory(category: CommandCategory, id: string): React.ReactNode {
  if (id.startsWith('quick.add-files')) return <Plus />;
  if (id.startsWith('quick.add-folder')) return <Folder />;
  if (id.startsWith('quick.task-center')) return <Zap />;
  if (id.startsWith('quick.redact')) return <Shield />;
  if (id.startsWith('quick.toggle-theme')) return <Moon />;
  if (id.startsWith('quick.toggle-sidebar')) return <Sun />;
  if (id.startsWith('quick.open-help') || id.startsWith('quick.whats-new')) return <Help />;
  switch (category) {
    case 'pdf': return <Toolbox />;
    case 'docs': return <DocTools />;
    case 'queue': return <Trash />;
    case 'settings': return <Settings />;
    case 'recent': return <File />;
    default: return <Clock />;
  }
}

const CommandPalette: React.FC<CommandPaletteProps> = ({ commands, onClose }) => {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const filtered = useMemo(() => filterCommands(commands, query), [commands, query]);

  // 使用无障碍 Hook：自动聚焦首元素（搜索框）、Tab 陷阱、Esc 关闭并归位焦点
  useModalA11y(containerRef, onClose);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // 查询变化时重置选中项并滚动回顶部
  useEffect(() => {
    setSelectedIndex(0);
    if (listRef.current) listRef.current.scrollTop = 0;
  }, [query]);

  // 选中项变化时保持其在可视区域内
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const el = list.querySelector<HTMLElement>(`[data-command-index="${selectedIndex}"]`);
    if (!el) return;
    const top = el.offsetTop;
    const bottom = top + el.offsetHeight;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
  }, [selectedIndex, filtered]);

  const execute = (item: CommandItem) => {
    onClose();
    item.action();
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (filtered.length > 0) setSelectedIndex(i => (i + 1) % filtered.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (filtered.length > 0) setSelectedIndex(i => (i - 1 + filtered.length) % filtered.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const item = filtered[selectedIndex];
      if (item) execute(item);
    }
  };

  // 按类别分组展示（分组标题不参与键盘索引，索引对应 filtered 顺序）
  const groups = useMemo(() => {
    const map = new Map<CommandCategory, { item: CommandItem; index: number }[]>();
    filtered.forEach((item, index) => {
      const list = map.get(item.category) || [];
      list.push({ item, index });
      map.set(item.category, list);
    });
    return CATEGORY_ORDER.filter(cat => map.has(cat)).map(cat => ({ category: cat, entries: map.get(cat)! }));
  }, [filtered]);

  return (
    <div
      className="cmd-palette-overlay"
      onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div
        ref={containerRef}
        className="cmd-palette"
        role="dialog"
        aria-modal="true"
        aria-label={t('cmdPaletteTitle')}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <div className="cmd-palette-search">
          <Search />
          <input
            ref={inputRef}
            type="text"
            value={query}
            aria-label={t('cmdPalettePlaceholder')}
            placeholder={t('cmdPalettePlaceholder')}
            onChange={e => setQuery(e.target.value)}
          />
          <kbd>Esc</kbd>
        </div>

        <div className="cmd-palette-list" ref={listRef} role="listbox">
          {groups.length === 0 && <div className="cmd-palette-empty">{t('cmdPaletteEmpty')}</div>}
          {groups.map(group => (
            <div key={group.category} className="cmd-palette-group">
              <div className="cmd-palette-group-title">{t(CATEGORY_KEY[group.category])}</div>
              {group.entries.map(({ item, index }) => (
                <div
                  key={item.id}
                  data-command-index={index}
                  role="option"
                  aria-selected={selectedIndex === index}
                  className={`cmd-palette-item ${selectedIndex === index ? 'active' : ''}`}
                  onMouseEnter={() => setSelectedIndex(index)}
                  onClick={() => execute(item)}
                >
                  <span className="cmd-palette-icon">{iconForCategory(item.category, item.id)}</span>
                  <span className="cmd-palette-text">
                    <span className="cmd-palette-label">{item.label}</span>
                    {item.description && <span className="cmd-palette-desc">{item.description}</span>}
                  </span>
                  {item.shortcut && <kbd className="cmd-palette-shortcut">{item.shortcut}</kbd>}
                  {selectedIndex === index && <ArrowRight />}
                </div>
              ))}
            </div>
          ))}
        </div>

        <div className="cmd-palette-footer">
          <span>{t('cmdPaletteHint')}</span>
          <span>{filtered.length} / {commands.length}</span>
        </div>
      </div>
    </div>
  );
};

export default CommandPalette;

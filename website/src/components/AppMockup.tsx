import { useState } from 'react';
import type { Copy, Lang } from '../config/site';
import {
  CheckIcon,
  FileTextIcon,
  LayersIcon,
  MoonIcon,
  SunIcon,
  UploadIcon,
  WorkflowIcon,
} from './Icons';

type MockTab = 'convert' | 'pdf';
type MockTheme = 'dark' | 'light';

interface AppMockupProps {
  t: Copy;
  lang: Lang;
}

export function AppMockup({ t, lang }: AppMockupProps) {
  const [tab, setTab] = useState<MockTab>('convert');
  const [mockTheme, setMockTheme] = useState<MockTheme>('dark');
  const m = t.mockup;

  return (
    <div className="app-mockup" data-mock-theme={mockTheme}>
      <div className="mock-titlebar">
        <div className="mock-dots" aria-hidden="true">
          <span className="mock-dot red" />
          <span className="mock-dot yellow" />
          <span className="mock-dot green" />
        </div>
        <div className="mock-title">{m.appName}</div>
        <div className="mock-theme-switch" role="group" aria-label="Preview theme">
          <button
            type="button"
            className={`mock-theme-btn${mockTheme === 'dark' ? ' is-active' : ''}`}
            onClick={() => setMockTheme('dark')}
            aria-pressed={mockTheme === 'dark'}
          >
            <MoonIcon size={12} />
            <span>{m.theme.dark}</span>
          </button>
          <button
            type="button"
            className={`mock-theme-btn${mockTheme === 'light' ? ' is-active' : ''}`}
            onClick={() => setMockTheme('light')}
            aria-pressed={mockTheme === 'light'}
          >
            <SunIcon size={12} />
            <span>{m.theme.light}</span>
          </button>
        </div>
      </div>

      <div className="mock-body">
        <aside className="mock-sidebar" aria-label="App sidebar preview">
          <div className="mock-sidebar-label">{m.sidebarTitle}</div>
          <button
            type="button"
            className={`mock-nav-item${tab === 'convert' ? ' is-active' : ''}`}
            onClick={() => setTab('convert')}
          >
            <LayersIcon size={14} />
            {m.sidebarConvert}
          </button>
          <button
            type="button"
            className={`mock-nav-item${tab === 'pdf' ? ' is-active' : ''}`}
            onClick={() => setTab('pdf')}
          >
            <FileTextIcon size={14} />
            {m.sidebarPdf}
          </button>
          <div className="mock-nav-item" aria-hidden="true">
            <WorkflowIcon size={14} />
            {m.sidebarQueue}
          </div>
          <div className="mock-sidebar-footer">{m.statusOffline}</div>
        </aside>

        <div className="mock-main">
          <div className="mock-tabs" role="tablist" aria-label="App tabs preview">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'convert'}
              className={`mock-tab${tab === 'convert' ? ' is-active' : ''}`}
              onClick={() => setTab('convert')}
            >
              {m.tabs.convert}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'pdf'}
              className={`mock-tab${tab === 'pdf' ? ' is-active' : ''}`}
              onClick={() => setTab('pdf')}
            >
              {m.tabs.pdf}
            </button>
          </div>

          <div className="mock-content" role="tabpanel">
            {tab === 'convert' ? (
              <>
                <div className="mock-content-head">
                  <div className="mock-heading">{m.convertHeading}</div>
                  <div className="mock-target-pill">
                    {m.convertTarget} · PDF / DOCX / MD
                  </div>
                </div>
                <div className="mock-dropzone">
                  <UploadIcon size={20} />
                  <span>{m.convertDrop}</span>
                </div>
                <div className="mock-file-list">
                  {m.files.map((file) => (
                    <div className="mock-file-row" key={file.name}>
                      <span className="mock-file-icon">
                        <FileTextIcon size={14} />
                      </span>
                      <div className="mock-file-info">
                        <div className="mock-file-name">{file.name}</div>
                        <div className="mock-file-meta">{file.meta}</div>
                      </div>
                      <span className="mock-file-arrow" aria-hidden="true">
                        →
                      </span>
                      <span className="mock-file-target">{file.target}</span>
                    </div>
                  ))}
                </div>
                <div className="mock-cta-row">
                  <span className="mock-cta">{m.convertBtn}</span>
                </div>
              </>
            ) : (
              <>
                <div className="mock-content-head">
                  <div className="mock-heading">{m.pdfHeading}</div>
                  <div className="mock-target-pill">10+ {lang === 'zh' ? '工具' : 'tools'}</div>
                </div>
                <div className="mock-tool-grid">
                  {m.pdfTools.map((tool) => (
                    <div className="mock-tool-card" key={tool.name}>
                      <div className="mock-tool-name">{tool.name}</div>
                      <div className="mock-tool-desc">{tool.desc}</div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>

          <div className="mock-statusbar">
            <span className="mock-status-left">
              <span className="mock-status-dot" />
              {m.statusOffline}
            </span>
            <span className="mock-status-left">
              <CheckIcon size={11} />
              {m.statusReady}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

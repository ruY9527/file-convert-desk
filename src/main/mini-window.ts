import { BrowserWindow, globalShortcut, ipcMain } from 'electron';
import * as path from 'path';
import { JobQueue } from './job-queue';

const MINI_HTML = `<!DOCTYPE html><html lang="zh"><head><meta charset="utf-8"><style>
  html,body{margin:0;padding:0;font-family:-apple-system,"Segoe UI",sans-serif;background:#1f1f1f;color:#f0f0f0}
  .wrap{padding:16px;height:100%;display:flex;flex-direction:column;gap:10px}
  .drop{border:2px dashed #555;border-radius:8px;padding:22px;text-align:center;font-size:13px;cursor:pointer}
  .drop:hover{border-color:#8c9eff}
  select{background:#262626;color:#f0f0f0;border:1px solid #434343;border-radius:6px;padding:6px;font-size:12px}
  .bar{height:6px;background:#303030;border-radius:3px;overflow:hidden}
  .fill{height:100%;width:0;background:#8c9eff;transition:width .2s}
  .msg{font-size:11px;color:#bfbfbf;min-height:16px;word-break:break-all}
  button{background:#5b6ee8;color:#fff;border:0;border-radius:6px;padding:8px;font-size:12px;cursor:pointer}
</style></head><body><div class="wrap">
  <div class="drop" id="drop">拖入文件，或点击选择</div>
  <select id="format"><option value="docx">DOCX</option><option value="md">Markdown</option><option value="txt">TXT</option><option value="html">HTML</option><option value="xlsx">XLSX</option></select>
  <div class="bar"><div class="fill" id="fill"></div></div>
  <div class="msg" id="msg">准备就绪</div>
  <button id="open" style="display:none">打开文件</button>
</div><script>
  const drop=document.getElementById('drop'),fill=document.getElementById('fill'),msg=document.getElementById('msg'),open=document.getElementById('open');
  let lastPath='';
  drop.onclick=async()=>{const files=await window.miniAPI.selectFiles();if(files[0])run(files[0]);};
  drop.ondragover=e=>{e.preventDefault();drop.style.borderColor='#8c9eff';};
  drop.ondrop=async e=>{e.preventDefault();const f=e.dataTransfer.files[0];if(f)run(f.path);};
  async function run(p){msg.textContent='转换中…';fill.style.width='0';open.style.display='none';
    const r=await window.miniAPI.submit(p,document.getElementById('format').value);
    if(r.success){lastPath=r.outputPath||'';msg.textContent='转换完成';fill.style.width='100%';open.style.display='block';}
    else{msg.textContent=r.error||'转换失败';}}
  open.onclick=()=>{if(lastPath)window.miniAPI.openFile(lastPath);};
  window.miniAPI.onProgress(p=>{fill.style.width=(p.progress||0)+'%';if(p.message)msg.textContent=p.message;});
</script></body></html>`;

/** 可选迷你悬浮窗：全局快捷键默认关闭，任务提交共享 JobQueue */
export class MiniWindow {
  private win?: BrowserWindow;
  private shortcut?: string;
  private registered = false;
  private handlerRegistered = false;
  private lastOutput?: string;

  constructor(private readonly jobQueue: JobQueue) {}

  /** 注册/更新全局快捷键；返回 false 表示被占用 */
  setShortcut(shortcut?: string): { ok: boolean; message: string } {
    if (this.registered) {
      if (this.shortcut) globalShortcut.unregister(this.shortcut);
      this.registered = false;
    }
    this.shortcut = shortcut?.trim() || undefined;
    if (!this.shortcut) return { ok: true, message: '未启用' };
    const ok = globalShortcut.register(this.shortcut, () => this.show());
    this.registered = ok;
    if (!ok) return { ok: false, message: `快捷键 ${this.shortcut} 已被占用，请换一个组合` };
    if (!this.handlerRegistered) {
      ipcMain.handle('mini-submit', async (_event, inputPath: string, targetFormat: string) => {
        const { done } = this.jobQueue.submit({
          source: 'mini-window',
          inputPath,
          options: { targetFormat: targetFormat as never, conflictStrategy: 'auto-number' }
        });
        const result = await done;
        this.lastOutput = result.outputPath;
        return { success: result.success, outputPath: result.outputPath, error: result.error };
      });
      this.handlerRegistered = true;
    }
    return { ok: true, message: `已注册 ${this.shortcut}` };
  }

  /** 主进程收到热任务进度时转发给悬浮窗 */
  pushProgress(progress: { progress: number; message?: string }): void {
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send('mini-progress', progress);
  }

  show(): void {
    if (this.win && !this.win.isDestroyed()) {
      this.win.show();
      this.win.focus();
      return;
    }
    this.win = new BrowserWindow({
      width: 380,
      height: 260,
      frame: false,
      alwaysOnTop: true,
      resizable: false,
      skipTaskbar: true,
      webPreferences: {
        sandbox: true,
        webSecurity: true,
        contextIsolation: true,
        nodeIntegration: false,
        preload: path.join(__dirname, 'mini-preload.js')
      }
    });
    this.win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(MINI_HTML)}`);
    this.win.on('blur', () => this.win?.hide());
    this.win.on('closed', () => { this.win = undefined; });
  }

  dispose(): void {
    if (this.registered && this.shortcut) globalShortcut.unregister(this.shortcut);
    globalShortcut.unregisterAll();
    if (this.win && !this.win.isDestroyed()) this.win.destroy();
    this.win = undefined;
  }
}

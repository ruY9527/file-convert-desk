# 官方示范插件（`plugins-examples/`）

本目录是 `file-convert-desk` v3.0.0 轻量本地插件机制的 **3 个官方示范插件**，用于演示 `post-processor` 接口与 `plugin.json` 规范。

- **不默认打包**：`electron-builder` 的 `build.files` 仅包含 `dist/**` 与 `package.json`，并显式排除 `plugins-examples/**/*`。
- **不默认启用**：所有插件必须先复制到用户数据目录 `plugins/` 下，再由用户在「设置 → 插件」显式信任启用；新发现的插件一律 `disabled`。
- **异常隔离**：加载、执行、超时（`8000ms`）均由 `plugin-loader` 隔离，单个插件报错不会拖垮主转换流程；「安全模式」可一键禁用全部插件。
- **零外部依赖**：仅使用 Node 内置模块（`fs` / `path` / `crypto`）与纯 JS，无网络请求、无遥测。

| 插件 | 说明 |
|------|------|
| `zh-conv` | 对 `.txt` / `.md` / `.html` 输出做常用字简繁互转（默认简→繁）。v3.4 起通过 `configSchema` 在设置页「插件配置」切换方向；仍兼容环境变量 `FCD_ZH_CONV_DIRECTION=t2s` 与同目录 `config.json` 兜底 |
| `sha256-checksum` | 转换成功后用内置 `crypto` 生成 `<outputFile>.sha256`，格式与 GNU `sha256sum` 兼容（`sha256sum -c <outputFile>.sha256` 可直接校验） |
| `image-size-guard` | 当输出文件旁存在同名 `<stem>_assets/` 目录时，巡检超过阈值的图片并通过 `logger` 输出告警（`thresholdMb` 可在设置页配置，默认 2MB）；只读，不改动文件 |

## 安装与启用

- **推荐（v3.4）**：打开「设置 → 插件」，点击「导入插件目录」选择本目录下的某个插件文件夹（如 `plugins-examples/sha256-checksum`），或将其压缩为 `.zip` 后点击「导入 .zip 插件」；导入后默认禁用，需在列表中阅读风险提示并显式启用信任。
- **手动**：将需要的插件目录整体复制到 `<userData>/plugins/` 下（macOS 通常为 `~/Library/Application Support/file-convert-desk`，Windows 为 `%APPDATA%/file-convert-desk`，Linux 为 `~/.config/file-convert-desk`），重启应用后在「设置 → 插件」显式启用。
- 拥有 `configSchema` 的插件会在列表中显示「插件配置」按钮，保存后配置值持久化在 `userData/plugin-configs.json` 并以 `ctx.config` 注入插件。

## `plugin.json` 规范

```json
{
  "id": "sha256-checksum",
  "name": "SHA-256 存证校验文件",
  "version": "1.0.0",
  "apiVersion": "1",
  "kind": "post-processor",
  "entry": "index.js",
  "description": "..."
}
```

`post-processor` 模块需导出 `async function onAfterConvert(ctx)`，其中 `ctx = { inputPath, outputPath, targetFormat, logger, config }`；`config` 为 `configSchema` 经设置页表单保存后规范化注入的配置对象。完整开发文档见 `docs/PLUGIN_GUIDE.md`。

## 联调测试

```bash
npm test -- tests/v33-phase2-plugins.test.ts
```

测试会将 3 个示范插件复制到独立临时 `userData/plugins/`，通过 `plugin-loader` 的扫描、显式启用、`runEnabledPostProcessors` 真实 `require` 执行，并额外注入一个会抛异常的插件验证错误隔离。

# dsh-painter-board-extension

DSH 画板插件：工作区多画板、图片预览与排版、文件实时同步、用户标注/裁剪并保存或另存副本。

- 设计文档：[docs/画板插件设计文档.md](docs/画板插件设计文档.md)
- 目标宿主：DeepSeek Harness 0.2.2-rc.5
- 开发/测试环境：WSL Ubuntu 24.04，`~/.local/bin/dsh`（用户前缀安装），测试 profile `painter-dev`
- **不在 Windows 桌面端 DSH 上安装/测试本插件**

## 构建

```bash
# 在 WSL 中执行（仓库可通过 /mnt/d 访问）
pnpm install
pnpm build
```

> pnpm 11 可能提示 `Ignored build scripts: esbuild`；构建仍可用随包二进制。若遇到 esbuild 无法执行，运行 `pnpm approve-builds` 并允许 esbuild。

产出：

- `lib/index.js` —— Host 半侧（Node ESM）
- `lib/client.js` —— Client 半侧（`window.__ModuleLoader__` bundle）

## 安装到 WSL 测试 profile（仅测试环境）

见 `scripts/install-wsl-test-profile.sh`。插件只加入 `painter-dev` profile，不触碰其他 profile。

## 目录

```text
src/shared/   清单、路径、几何等纯函数
src/host/     工作区解析、画板、文件操作、RPC
src/client/   侧栏入口、launcher、右 dock tab、画板 UI
src/bundle/   ModuleLoader 入口
```

# dsh-painter-board-extension

DSH 画板插件：工作区多画板、图片预览与排版、文件实时同步、用户标注/裁剪并保存或另存副本。

- 设计文档：[docs/画板插件设计文档.md](docs/画板插件设计文档.md)
- 文件格式：[docs/画板文件格式.md](docs/画板文件格式.md)
- 示例 skill：[skills/painter/SKILL.md](skills/painter/SKILL.md)
- 目标宿主：DeepSeek Harness 0.2.2-rc.5
- 开发/测试环境：WSL Ubuntu 24.04，`~/.local/bin/dsh`（用户前缀安装），测试 profile `painter-dev`
- **不在 Windows 桌面端 DSH 上安装/测试本插件**

## 当前能力

- 左侧栏「画板」入口 → 对话留在中栏、画板在右 dock tab（方案 C）
- 一个工作区多画板；`canvas/<board>/canvas.json` + `images/`
- 外部放入图片自动发现；文件被外部删除时条目置灰并提示「找不到文件」，放回后恢复
- 图片拖动排版、缩放、旋转、锁定位置、置于顶层/底层并自动保存；3 秒轮询同步外部同名文件变化
- 整理菜单：对齐网格、恢复长宽比、恢复原始尺寸、适配内容、重置视图
- Ctrl+缩放保持原长宽比；Ctrl+拖动吸附到周围图片的边缘/中心
- Shift 框选、多选按钮逐张选择/取消；中键拖动画布、滚轮缩放（20%–500%），信息栏实时显示
- 右键图片：编辑 / 文字注释 / 复制 / 重命名 / 锁定 / 层级 / 删除（删除移到画板 `.trash`）
- 右键空白位置：在该位置导入图片（支持多张）；文字注释显示在图片左上角、随图片换行
- 选中图片点「加入对话」把画板路径、尺寸、注释写入对话输入框，供 LLM 识别
- 标注编辑器：画笔、箭头、方框、圆圈、裁剪、撤销/重做、缩放；保存回源图（`.history` 备份）或保存并创建副本
- 画板新建/切换/重命名/删除/管理使用画板内对话框
- 文件格式与给 LLM 的示例 skill 见下方链接

## 构建与测试

```bash
# 在 WSL 中执行（仓库可通过 /mnt/d 访问）
pnpm install
pnpm build
pnpm typecheck
pnpm test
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
src/client/   侧栏入口、launcher、右 dock tab、画板 UI、标注编辑器
src/bundle/   ModuleLoader 入口
tests/        shared 纯函数单元测试（node:test + 类型剥离）
```

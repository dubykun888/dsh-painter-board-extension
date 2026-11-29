---
name: painter
description: 查看、整理 DSH 画板；用户提到画板、图片位置、排版、把图片放进画板时使用。
---

# DSH 画板

画板根：工作区下的 `canvas/`。每块画板是 `canvas/<board>/`，其中有 `canvas.json` 和 `images/`。

清单 `canvas.json` 的关键字段：

- `items[]`：`id`、`src`（相对画板文件夹）、`x/y`（左上角）、`w/h`（显示尺寸）、`rotation`、`z`、`locked`、`hidden`、`note`（文字注释）、`natural`
- `rev`：每次修改后加 1
- `updatedAt`：ISO 时间

用户在画板里选中图片后点「加入对话」，画板会把图片路径、显示/原始尺寸和 `note` 写入输入框；你可以据此读取图片。

## 阅读

1. 列 `canvas/`，找到包含 `canvas.json` 的子文件夹。
2. 读 `canvas/<board>/canvas.json`。
3. 按需用 `read_image` 查看 `canvas/<board>/<items[].src>`。

## 放入图片

- 用其他 skill/插件生成或处理好图片，复制/写入 `canvas/<board>/images/<name>.png`（或 `canvas/<board>/` 下任意子目录）。
- 让画板自动发现即可；也可以主动在 `items[]` 追加条目。
- 不要覆盖同名文件，除非用户明确要求替换；默认用新文件名。

## 调整布局

- 只改 `x/y/w/h/rotation/z/hidden/locked`，保留其他字段和未知字段。
- `rev` 加 1，更新 `updatedAt`。
- 画板 UI 每 3 秒轮询。UI 打开时直接改清单会触发“画板已在磁盘上更新”的冲突提示；提醒用户刷新或覆盖。
- 同一画板尽量一次写完整个 `canvas.json`，不要并发写。

## 不要做

- 不生成/修改图片像素内容（画笔、剪贴、放大等交给其他工具）。本插件不注册生成/修图工具。
- 不删除 `canvas.json.bak`、`.history/`、`.trash/`。
- 删除图片前询问用户；优先让画板 UI 移入 `.trash`，不要直接 `rm`。
- 不要修改 `rev` 以外的清单版本字段（`version` 保持 1）。

## 格式

完整格式见仓库 `docs/画板文件格式.md`。

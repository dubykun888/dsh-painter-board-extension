export const PAINTER_CSS = `
.dp-page {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
}
.dp-top {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-bottom: 0.5px solid var(--dsw-alias-border-l3);
  flex: none;
  position: relative;
  z-index: 4;
}
.dp-board-switch { position: relative; min-width: 0; }
.dp-board-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 190px;
  padding: 4px 10px;
  border: 0.5px solid var(--dsw-alias-border-l3);
  border-radius: var(--dsw-radius-md, 8px);
  background: var(--dsw-alias-bg-l1, var(--dsw-alias-bg-base));
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  cursor: pointer;
}
.dp-board-btn span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dp-chevron { color: var(--dsw-alias-label-caption); font-size: 11px; flex: none; }
.dp-menu {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  min-width: 210px;
  max-height: 320px;
  overflow: auto;
  padding: 4px;
  border: 0.5px solid var(--dsw-alias-border-l3);
  border-radius: var(--dsw-radius-md, 8px);
  background: var(--dsw-alias-bg-l1, var(--dsw-alias-bg-base));
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.16);
  z-index: 20;
}
.dp-menu-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  padding: 6px 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}
.dp-menu-row:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dp-menu-row-active { color: var(--dsw-alias-brand-primary, var(--dsw-alias-label-primary)); }
.dp-menu-sep { height: 0.5px; margin: 4px 6px; background: var(--dsw-alias-border-l3); }
.dp-actions { display: flex; align-items: center; gap: 6px; margin-left: auto; }
.dp-btn {
  padding: 4px 10px;
  border: 0.5px solid var(--dsw-alias-border-l3);
  border-radius: var(--dsw-radius-md, 8px);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  cursor: pointer;
}
.dp-btn:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.dp-viewport {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: auto;
  background-color: var(--dsw-alias-bg-base);
  background-image: radial-gradient(var(--dsw-alias-border-l3) 1px, transparent 1px);
  background-size: 16px 16px;
}
.dp-item {
  position: absolute;
  border-radius: 4px;
  overflow: hidden;
  cursor: grab;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.12);
  touch-action: none;
  user-select: none;
}
.dp-item:active { cursor: grabbing; }
.dp-item-selected { outline: 2px solid var(--dsw-alias-brand-primary, #4f8cff); outline-offset: 1px; }
.dp-item-missing { cursor: default; background: var(--dsw-alias-bg-l2, #f2f2f2); }
.dp-img { display: block; width: 100%; height: 100%; object-fit: fill; pointer-events: none; }
.dp-missing-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  padding: 10px;
  text-align: center;
  color: var(--dsw-alias-label-tertiary);
  background: repeating-linear-gradient(45deg, var(--dsw-alias-bg-l1, #f5f5f5), var(--dsw-alias-bg-l1, #f5f5f5) 8px, var(--dsw-alias-bg-l2, #eee) 8px, var(--dsw-alias-bg-l2, #eee) 16px);
}
.dp-missing-title { font-weight: 600; color: var(--dsw-alias-label-secondary); }
.dp-missing-path { font-size: 11px; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dp-missing-hint { font-size: 11px; opacity: 0.8; }
.dp-center {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 100%;
  padding: 24px;
  text-align: center;
  color: var(--dsw-alias-label-secondary);
}
.dp-empty-board { position: absolute; inset: 0; }
.dp-status {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 6px 10px;
  border-top: 0.5px solid var(--dsw-alias-border-l3);
  color: var(--dsw-alias-label-tertiary);
  font-size: 11px;
  flex: none;
}
.dp-spacer { flex: 1; }
.dp-warn { color: var(--dsw-alias-label-warning, #d97706); }
.dp-muted { color: var(--dsw-alias-label-tertiary); font-size: 11px; }
.dp-error { color: var(--dsw-alias-label-danger, #d33); font-weight: 600; }
.dp-error-detail { font-size: 12px; opacity: 0.8; max-width: 560px; word-break: break-word; }
.dp-conflict {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  background: var(--dsw-alias-bg-warning, #fff7e6);
  color: var(--dsw-alias-label-warning, #8a5a00);
  font-size: 12px;
  flex: none;
}
.dp-editor-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.48);
}
.dp-editor {
  position: relative;
  display: flex;
  flex-direction: column;
  width: min(1400px, 94vw);
  height: min(940px, 90vh);
  min-height: 420px;
  overflow: hidden;
  border: 0.5px solid var(--dsw-alias-border-l3);
  border-radius: 12px;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.35);
}
.dp-editor-toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
  padding: 8px 10px;
  border-bottom: 0.5px solid var(--dsw-alias-border-l3);
  flex: none;
}
.dp-editor-tool {
  height: 28px;
  padding: 0 9px;
  border: 0.5px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  cursor: pointer;
}
.dp-editor-tool:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.dp-editor-tool:disabled { opacity: 0.35; cursor: default; }
.dp-editor-tool-active {
  border-color: var(--dsw-alias-border-l3);
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-brand-primary, var(--dsw-alias-label-primary));
  font-weight: 600;
}
.dp-editor-sep { width: 0.5px; height: 18px; margin: 0 5px; background: var(--dsw-alias-border-l3); }
.dp-editor-spacer { flex: 1; }
.dp-swatch {
  width: 18px;
  height: 18px;
  margin: 0 1px;
  border: 1px solid var(--dsw-alias-border-l3);
  border-radius: 50%;
  cursor: pointer;
}
.dp-swatch-active { outline: 2px solid var(--dsw-alias-brand-primary, #4f8cff); outline-offset: 1px; }
.dp-editor-stage {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  background-color: var(--dsw-alias-bg-l2, #f2f2f2);
  background-image: linear-gradient(45deg, var(--dsw-alias-border-l3) 25%, transparent 25%), linear-gradient(-45deg, var(--dsw-alias-border-l3) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, var(--dsw-alias-border-l3) 75%), linear-gradient(-45deg, transparent 75%, var(--dsw-alias-border-l3) 75%);
  background-size: 20px 20px;
  background-position: 0 0, 0 10px, 10px -10px, -10px 0;
}
.dp-editor-canvas { display: block; width: 100%; height: 100%; cursor: crosshair; touch-action: none; }
.dp-editor-loading, .dp-editor-error {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  text-align: center;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-secondary);
}
.dp-editor-error { color: var(--dsw-alias-label-danger, #d33); }
.dp-editor-cropbar {
  position: absolute;
  left: 50%;
  bottom: 12px;
  display: flex;
  gap: 6px;
  padding: 6px;
  transform: translateX(-50%);
  border: 0.5px solid var(--dsw-alias-border-l3);
  border-radius: 8px;
  background: var(--dsw-alias-bg-l1, #fff);
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.18);
}
.dp-editor-footer {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 10px;
  border-top: 0.5px solid var(--dsw-alias-border-l3);
  flex: none;
}
.dp-editor-confirm {
  position: absolute;
  inset: 0;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.35);
}
.dp-editor-confirm-box {
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: min(440px, 88%);
  padding: 18px;
  border: 0.5px solid var(--dsw-alias-border-l3);
  border-radius: 10px;
  background: var(--dsw-alias-bg-base);
  box-shadow: 0 12px 40px rgba(0, 0, 0, 0.25);
}
.dp-editor-confirm-title { font-weight: 600; font-size: 14px; }
.dp-editor-confirm-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px; margin-top: 6px; }
.dp-item-menu {
  position: fixed;
  z-index: 60;
  min-width: 160px;
  padding: 4px;
  border: 0.5px solid var(--dsw-alias-border-l3);
  border-radius: 8px;
  background: var(--dsw-alias-bg-l1, var(--dsw-alias-bg-base));
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.2);
}
.dp-item-menu .dp-menu-row:disabled { opacity: 0.4; cursor: default; }
.dp-item-menu .dp-menu-row:disabled:hover { background: transparent; }
`

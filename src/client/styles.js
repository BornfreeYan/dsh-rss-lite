/**
 * 面板样式。类名统一 `dsrl-` 前缀（全局注入，必须防撞）。
 *
 * 视觉规则（P6a）：
 *  - 只用 --dsw-alias-* 主题 token，深色/浅色都跟着宿主走；蓝色强调色用固定值兜底
 *  - 按压反馈在 :active（不是 click），符合 apple-design「响应该发生在按下瞬间」
 *  - 过渡统一一条缓动曲线；尊重 prefers-reduced-motion
 *  - 三栏：导航 196 / 列表 372 / 详情自适应
 *
 * @module dsh-rss-lite/client/styles
 */

const ACCENT = '#3b6fe0'
const ACCENT_SOFT = 'rgba(59, 111, 224, 0.14)'
const EASE = 'cubic-bezier(0.22, 0.61, 0.36, 1)'

export const CSS = `
.dsrl-root {
  display: flex; flex-direction: column; height: 100%; min-height: 0;
  background: var(--dsw-alias-bg-base, #ffffff);
  color: var(--dsw-alias-label-primary, #1e293b);
  font: 14px/1.55 system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif;
  --dsrl-accent: var(--dsw-alias-state-business-primary, ${ACCENT});
  --dsrl-accent-soft: ${ACCENT_SOFT};
  --dsrl-border: var(--dsw-alias-border-secondary, #e4e7ec);
  --dsrl-surface: var(--dsw-alias-bg-layer-1, #f7f8fa);
  --dsrl-surface-2: var(--dsw-alias-bg-layer-2, #eef1f5);
  --dsrl-text: var(--dsw-alias-label-primary, #1e293b);
  --dsrl-muted: var(--dsw-alias-label-secondary, #5b6673);
  --dsrl-ease: ${EASE};
}

/* 列宽拖拽把手：视觉上是一条线，命中区 7px 宽，方便抓 */
.dsrl-splitter {
  position: absolute; top: 0; bottom: 0; width: 7px;
  cursor: col-resize; z-index: 5; background: transparent;
  touch-action: none;
}
.dsrl-splitter::after {
  content: ''; position: absolute; top: 0; bottom: 0; left: 3px; width: 1px;
  background: var(--dsrl-border);
  transition: background 140ms var(--dsrl-ease), width 140ms var(--dsrl-ease);
}
.dsrl-splitter:hover::after,
.dsrl-splitter:active::after { background: var(--dsrl-accent); width: 2px; }

/* ---------------------------------------------------------------- 推文卡片 */
.dsrl-tweet { max-width: 640px; margin: 8px 0 24px; }
.dsrl-tweet-head {
  display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap;
  padding-bottom: 10px; border-bottom: 1px solid var(--dsrl-border); margin-bottom: 12px;
}
.dsrl-tweet-name { font-weight: 600; color: var(--dsrl-text); }
.dsrl-tweet-handle { color: var(--dsrl-muted); font-size: 13px; }
.dsrl-tweet-time { color: var(--dsrl-muted); font-size: 12px; }
.dsrl-tweet-head .dsrl-btn { margin-left: auto; }
.dsrl-tweet-text {
  white-space: pre-wrap; font-size: 15px; line-height: 1.7; color: var(--dsrl-text);
  margin: 0 0 12px;
}
.dsrl-tweet-photo {
  display: block; max-width: 100%; height: auto; margin: 10px 0;
  border-radius: 10px; background: var(--dsrl-surface);
}
/* 引用推文：整块可点，视觉上是张缩小卡片 */
.dsrl-quote {
  display: block; margin-top: 12px; padding: 12px;
  border: 1px solid var(--dsrl-border); border-radius: 10px;
  background: var(--dsrl-surface); text-decoration: none; color: inherit;
  transition: border-color 140ms var(--dsrl-ease);
}
.dsrl-quote:hover { border-color: var(--dsrl-accent); }
.dsrl-quote-head { font-size: 13px; color: var(--dsrl-muted); margin-bottom: 6px; }
.dsrl-quote-text {
  white-space: pre-wrap; font-size: 14px; line-height: 1.6; color: var(--dsrl-text); margin: 0;
}
.dsrl-quote-photo { display: block; max-width: 100%; height: auto; margin-top: 8px; border-radius: 8px; }

/* 转推标注：这条是别人转的，别让人以为是他自己写的 */
.dsrl-tweet-retweeted {
  margin: 0 0 8px; font-size: 12.5px; color: var(--dsrl-muted);
}
/* 视频卡：封面 + 播放说明，点了去 X（不内嵌播放器） */
.dsrl-tweet-video {
  position: relative; display: block; margin: 10px 0;
  border-radius: 10px; overflow: hidden; text-decoration: none;
  background: var(--dsrl-surface); border: 1px solid var(--dsrl-border);
}
.dsrl-tweet-video img { display: block; width: 100%; height: auto; }
.dsrl-tweet-video-play {
  display: block; padding: 8px 10px; font-size: 13px; color: var(--dsrl-text);
  background: var(--dsrl-surface); border-top: 1px solid var(--dsrl-border);
}
.dsrl-tweet-video:hover { border-color: var(--dsrl-accent); }

/* ---------------------------------------------------------------- 工具条 */

.dsrl-toolbar {
  display: flex; align-items: center; gap: 8px;
  padding: 10px 14px; border-bottom: 1px solid var(--dsrl-border);
  flex: 0 0 auto;
}
.dsrl-title { font-size: 15px; font-weight: 650; letter-spacing: -0.01em; }
.dsrl-badge {
  min-width: 20px; padding: 0 6px; height: 19px; border-radius: 999px;
  background: var(--dsrl-accent); color: #fff;
  font-size: 11.5px; font-weight: 600; line-height: 19px; text-align: center;
}
.dsrl-spacer { flex: 1 1 auto; }

.dsrl-btn {
  appearance: none; border: 1px solid var(--dsrl-border);
  background: transparent; color: var(--dsrl-text);
  padding: 6px 12px; border-radius: 9px;
  font: inherit; font-size: 13px; cursor: pointer;
  transition: background 140ms var(--dsrl-ease), transform 100ms var(--dsrl-ease), border-color 140ms var(--dsrl-ease);
}
.dsrl-btn:hover:not(:disabled) { background: var(--dsrl-surface-2); }
.dsrl-btn:active:not(:disabled) { transform: scale(0.97); }
.dsrl-btn:disabled { opacity: 0.45; cursor: default; }
.dsrl-btn-primary {
  background: ${ACCENT}; border-color: ${ACCENT}; color: #fff; font-weight: 550;
}
.dsrl-btn-primary:hover:not(:disabled) { background: #2f5fcc; border-color: #2f5fcc; }
.dsrl-btn-ghost { border-color: transparent; }
.dsrl-btn-ghost:hover:not(:disabled) { background: var(--dsrl-surface-2); }
.dsrl-btn[data-active="true"] {
  background: var(--dsrl-accent-soft); border-color: transparent;
  color: var(--dsrl-accent); font-weight: 600;
}

/* ------------------------------------------------------------------ 布局 */

.dsrl-body {
  display: grid; grid-template-columns: 196px var(--dsrl-list-w, 372px) minmax(0, 1fr);
  flex: 1 1 auto; min-height: 0; position: relative;
}
.dsrl-col { min-width: 0; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
.dsrl-col + .dsrl-col { border-left: 1px solid var(--dsrl-border); }
.dsrl-nav { background: var(--dsrl-surface); padding: 10px 8px; }
.dsrl-detail { display: flex; flex-direction: column; position: relative; overflow: hidden; }

@media (max-width: 900px) {
  .dsrl-body { grid-template-columns: 330px minmax(0, 1fr); }
  .dsrl-nav { display: none; }
  .dsrl-splitter { display: none; }
}
@media (max-width: 660px) {
  .dsrl-body { grid-template-columns: minmax(0, 1fr); }
  .dsrl-body[data-detail="true"] .dsrl-list { display: none; }
  .dsrl-body[data-detail="false"] .dsrl-detail { display: none; }
}

/* -------------------------------------------------------------- 左侧导航 */

.dsrl-nav-group { margin-bottom: 12px; }
.dsrl-nav-label {
  padding: 4px 8px; font-size: 11px; font-weight: 600; letter-spacing: 0.04em;
  text-transform: uppercase; color: var(--dsrl-muted);
}
.dsrl-nav-item {
  display: flex; align-items: center; gap: 6px; width: 100%;
  padding: 6px 9px; border: 0; border-radius: 9px; background: transparent;
  color: var(--dsrl-text); font: inherit; font-size: 13px; text-align: left; cursor: pointer;
  transition: background 140ms var(--dsrl-ease), transform 100ms var(--dsrl-ease);
}
.dsrl-nav-item:hover { background: var(--dsrl-surface-2); }
.dsrl-nav-item:active { transform: scale(0.985); }
.dsrl-nav-item[data-active="true"] {
  background: var(--dsrl-accent-soft); color: var(--dsrl-accent); font-weight: 600;
}
.dsrl-nav-name { flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsrl-nav-count { font-size: 11.5px; color: var(--dsrl-muted); font-variant-numeric: tabular-nums; }
.dsrl-nav-item[data-active="true"] .dsrl-nav-count { color: var(--dsrl-accent); }
.dsrl-dot { width: 5px; height: 5px; border-radius: 50%; background: var(--dsrl-accent); flex: 0 0 auto; }
.dsrl-dot[data-off="true"] { background: transparent; }

/* ------------------------------------------------- 分类输入（combobox） */
.dsrl-combo { position: relative; }
.dsrl-combo-input { width: 100%; padding-right: 28px; }
/* 自己的展开按钮：原生 datalist 的 ▼ 点了不弹，不能留 */
.dsrl-combo-toggle {
  position: absolute; right: 4px; top: 50%; transform: translateY(-50%);
  padding: 2px 6px; border: 0; border-radius: 6px; background: transparent;
  color: var(--dsrl-muted); font-size: 11px; line-height: 1; cursor: pointer;
}
.dsrl-combo-toggle:hover { background: var(--dsrl-surface-2); color: var(--dsrl-text); }
.dsrl-combo-menu {
  position: absolute; z-index: 30; left: 0; right: 0; top: calc(100% + 4px);
  margin: 0; padding: 4px; list-style: none;
  max-height: 200px; overflow-y: auto;
  background: var(--dsrl-surface, #ffffff); border: 1px solid var(--dsrl-border);
  border-radius: 9px; box-shadow: 0 10px 28px rgba(15, 23, 42, 0.18);
}
.dsrl-combo-menu button {
  display: block; width: 100%; padding: 6px 8px;
  border: 0; border-radius: 6px; background: transparent;
  color: var(--dsrl-text); font: inherit; font-size: 13px; text-align: left; cursor: pointer;
}
.dsrl-combo-menu button:hover { background: var(--dsrl-surface-2); }
.dsrl-combo-menu button[aria-selected="true"] { color: var(--dsrl-accent); font-weight: 600; }
.dsrl-combo-empty { padding: 6px 8px; font-size: 12.5px; color: var(--dsrl-muted); }

/* --------------------------------------------------------- 分类（可折叠/可拖） */
.dsrl-cat { margin: 2px 0; border-radius: 9px; }
.dsrl-cat[data-dragging="true"] { opacity: 0.45; }
.dsrl-cat[data-drop="true"] { box-shadow: inset 0 2px 0 0 var(--dsrl-accent); }
.dsrl-cat-head {
  display: flex; align-items: center; gap: 6px; width: 100%;
  padding: 6px 9px; border: 0; border-radius: 9px; background: transparent;
  color: var(--dsrl-text); font: inherit; font-size: 13px; font-weight: 600;
  text-align: left; cursor: pointer;
  transition: background 140ms var(--dsrl-ease);
}
.dsrl-cat-head:hover { background: var(--dsrl-surface-2); }
.dsrl-cat[data-open="true"] > .dsrl-cat-head { color: var(--dsrl-muted); }
/* 三角形：收起时向右，展开时向下 */
.dsrl-tri {
  flex: 0 0 auto; width: 10px; font-size: 9px; line-height: 1;
  color: var(--dsrl-muted);
  transition: transform 160ms var(--dsrl-ease);
}
.dsrl-tri[data-open="true"] { transform: rotate(90deg); }
/* 分类的未读总数：比单个源的计数更克制（描边小胶囊），一眼能和它下面的源区分开 */
.dsrl-cat-count {
  flex: 0 0 auto; min-width: 18px; padding: 0 5px;
  border: 1px solid var(--dsrl-border); border-radius: 999px;
  font-size: 10.5px; line-height: 15px; font-variant-numeric: tabular-nums;
  color: var(--dsrl-muted); text-align: center; background: transparent;
}
.dsrl-cat-count:empty { display: none; }
/* 分类下面的源往里缩一格，层级一眼看得出来 */
.dsrl-cat > .dsrl-nav-item { margin-left: 12px; width: calc(100% - 12px); }

/* -------------------------------------------------------------- 条目列表 */

.dsrl-list { display: flex; flex-direction: column; padding: 8px; gap: 4px; }
.dsrl-item {
  display: block; width: 100%; text-align: left; cursor: pointer;
  padding: 10px 12px; border: 1px solid transparent; border-radius: 10px;
  background: transparent; color: inherit; font: inherit;
  transition: background 140ms var(--dsrl-ease), border-color 140ms var(--dsrl-ease), transform 100ms var(--dsrl-ease);
}
.dsrl-item:hover { background: var(--dsrl-surface); }
.dsrl-item:active { background: var(--dsrl-surface-2); transform: scale(0.995); }
.dsrl-item[data-active="true"] {
  background: var(--dsrl-accent-soft);
  border-color: rgba(59, 111, 224, 0.32);
}
/* 已读 = 纯灰；未读 = 更亮 + 加粗 + 蓝点。三个一起做，只做其中一个都还不够醒目 */
.dsrl-item[data-read="false"] .dsrl-item-title {
  font-weight: 680; color: var(--dsrl-text);
}
.dsrl-item[data-read="true"]:not([data-active="true"]) {
  color: var(--dsrl-muted); opacity: 0.78;
}
.dsrl-item[data-read="true"] .dsrl-item-title { font-weight: 500; }
.dsrl-item-title {
  margin: 0 0 3px; font-size: 13.5px; font-weight: 600; line-height: 1.4;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
/* 未读标记：列表里唯一需要「不看文字就能感知」的状态 */
.dsrl-item-dot {
  display: inline-block; width: 6px; height: 6px; margin-right: 6px;
  border-radius: 50%; background: var(--dsrl-accent); vertical-align: middle;
}
.dsrl-item-meta {
  display: flex; align-items: center; gap: 6px; margin: 0 0 4px;
  font-size: 11.5px; color: var(--dsrl-muted);
}
.dsrl-item-excerpt {
  margin: 0; font-size: 12.5px; line-height: 1.5; color: var(--dsrl-muted);
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
.dsrl-star { color: #e5a11c; font-size: 11px; }

/* ---------------------------------------------------------------- 详情 */

.dsrl-detail-head {
  padding: 16px 20px 12px; border-bottom: 1px solid var(--dsrl-border);
  flex: 0 0 auto;
  /* 往下读时收起来：用 margin-top 负值而不是 display:none，这样能过渡 */
  transition: margin-top 180ms var(--dsrl-ease), opacity 140ms var(--dsrl-ease);
}
.dsrl-detail-head[data-hidden="true"] {
  margin-top: calc(-1 * var(--dsrl-head-h, 110px)); opacity: 0; pointer-events: none;
}
@media (prefers-reduced-motion: reduce) {
  .dsrl-detail-head { transition: none; }
}
.dsrl-detail-title {
  margin: 0 0 6px; font-size: 19px; font-weight: 680; line-height: 1.32;
  letter-spacing: -0.015em;
}
.dsrl-detail-meta {
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
  font-size: 12px; color: var(--dsrl-muted);
}
.dsrl-detail-actions { display: flex; gap: 6px; margin-left: auto; }
.dsrl-detail-scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 14px 20px 40px; }

/* -------------------------------------------------------------- 摘要块 */

.dsrl-summary {
  margin: 0 0 16px; padding: 12px 14px;
  background: var(--dsrl-surface); border-radius: 12px;
  border: 1px solid var(--dsrl-border);
}
.dsrl-summary-tldr {
  margin: 0 0 8px; font-size: 14px; font-weight: 620; line-height: 1.5;
}
.dsrl-summary-points {
  margin: 0; padding-left: 18px; font-size: 13px; line-height: 1.6; color: var(--dsrl-text);
}
.dsrl-summary-points li { margin: 2px 0; }
.dsrl-quotes { margin: 10px 0 0; padding: 0; list-style: none; }
.dsrl-quote {
  margin: 0 0 6px; padding-left: 10px; font-size: 12.5px; line-height: 1.55;
  color: var(--dsrl-muted); border-left: 2px solid var(--dsrl-border);
}
.dsrl-quote time { color: var(--dsrl-accent); font-variant-numeric: tabular-nums; margin-right: 6px; }
.dsrl-tags { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 8px; }
.dsrl-tag {
  padding: 1px 7px; border-radius: 999px; font-size: 11.5px;
  background: var(--dsrl-surface-2); color: var(--dsrl-muted);
}
.dsrl-summary-meta {
  display: flex; flex-wrap: wrap; gap: 6px; margin-top: 9px;
  font-size: 11px; color: var(--dsrl-muted);
}
.dsrl-chip {
  padding: 0 6px; border-radius: 4px; background: var(--dsrl-surface-2); line-height: 17px;
}
.dsrl-warn {
  margin: 8px 0 0; font-size: 11.5px; line-height: 1.5;
  color: var(--dsw-alias-state-error-primary, #c6392f);
  display: flex; flex-direction: column; gap: 2px;
}
.dsrl-summary-empty {
  display: flex; align-items: center; gap: 10px;
  font-size: 12.5px; color: var(--dsrl-muted);
}

/* -------------------------------------------------------------- 正文 */

.dsrl-prose {
  font-size: 14.5px; line-height: 1.75; color: var(--dsrl-text);
  overflow-wrap: anywhere;
}
.dsrl-prose > :first-child { margin-top: 0; }
.dsrl-prose h1, .dsrl-prose h2, .dsrl-prose h3, .dsrl-prose h4 {
  margin: 1.4em 0 0.5em; line-height: 1.35; letter-spacing: -0.01em; font-weight: 660;
}
.dsrl-prose h1 { font-size: 21px; }
.dsrl-prose h2 { font-size: 18px; }
.dsrl-prose h3 { font-size: 16px; }
.dsrl-prose h4 { font-size: 14.5px; }
.dsrl-prose p { margin: 0 0 0.9em; }
.dsrl-prose a { color: var(--dsrl-accent); text-decoration: none; border-bottom: 1px solid transparent; }
.dsrl-prose a:hover { border-bottom-color: var(--dsrl-accent); }
.dsrl-prose ul, .dsrl-prose ol { margin: 0 0 0.9em; padding-left: 22px; }
.dsrl-prose li { margin: 3px 0; }
.dsrl-prose blockquote {
  margin: 0 0 1em; padding: 2px 0 2px 12px;
  border-left: 3px solid var(--dsrl-border); color: var(--dsrl-muted);
}
.dsrl-prose code {
  padding: 1px 5px; border-radius: 4px; font-size: 0.9em;
  background: var(--dsrl-surface-2);
  font-family: ui-monospace, "Cascadia Code", Consolas, monospace;
}
.dsrl-prose pre {
  margin: 0 0 1em; padding: 11px 13px; border-radius: 9px;
  background: var(--dsrl-surface); border: 1px solid var(--dsrl-border);
  overflow-x: auto;
}
.dsrl-prose pre code { padding: 0; background: transparent; font-size: 12.5px; line-height: 1.6; }
/* 自动加载的图片：块级 + 限宽 + 圆角；透明 PNG 在深色下也给个底色垫着 */
.dsrl-prose img {
  display: block; margin: 0.9em 0; max-width: 100%; height: auto;
  border-radius: 8px; background: var(--dsrl-surface);
}
.dsrl-prose figure { margin: 0.9em 0; }
.dsrl-prose figcaption { margin-top: 4px; font-size: 12px; color: var(--dsrl-muted); }
.dsrl-img-broken { cursor: default; border-style: solid; opacity: 0.8; }
/* 含交互内容的提示条：不阻断阅读，但要说清"这里本来有东西，我们不跑它" */
.dsrl-embed-warn {
  display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
  margin: 12px 0 16px; padding: 10px 12px;
  border: 1px solid var(--dsrl-border); border-left: 3px solid #d19a3d;
  border-radius: 8px; background: var(--dsrl-surface);
  font-size: 13px; color: var(--dsrl-muted);
}
.dsrl-embed-warn .dsrl-btn { margin-left: auto; }
/* 空图表：图没了但图注还在，说清楚比留白强 */
.dsrl-figure-missing {
  display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
  margin: 14px 0; padding: 10px 12px;
  border: 1px dashed var(--dsrl-border); border-radius: 8px;
  font-size: 13px; color: var(--dsrl-muted);
}
.dsrl-figure-missing .dsrl-btn { margin-left: auto; }
.dsrl-figure-caption {
  flex: 1 0 100%; margin: 2px 0 0; font-size: 12px; font-style: italic;
  color: var(--dsrl-muted);
}

/* 正文里的内嵌媒体（iframe / video）换成的块：缩略图 + 去哪看 */
.dsrl-media {
  margin: 14px 0; border: 1px solid var(--dsrl-border); border-radius: 10px;
  overflow: hidden; background: var(--dsrl-surface);
}
.dsrl-media-link { display: block; text-decoration: none; color: inherit; }
.dsrl-media-link:hover { border-color: var(--dsrl-accent); }
.dsrl-media-thumb { display: block; width: 100%; height: auto; }
.dsrl-media-label {
  display: block; padding: 8px 10px; font-size: 12.5px;
  color: var(--dsrl-muted); border-top: 1px solid var(--dsrl-border);
}
.dsrl-prose table { width: 100%; border-collapse: collapse; margin: 0 0 1em; font-size: 13px; }
.dsrl-prose th, .dsrl-prose td { padding: 6px 9px; border: 1px solid var(--dsrl-border); text-align: left; }
.dsrl-prose th { background: var(--dsrl-surface); font-weight: 600; }
.dsrl-prose hr { border: 0; border-top: 1px solid var(--dsrl-border); margin: 1.4em 0; }
.dsrl-img-holder {
  display: inline-flex; align-items: center; gap: 6px;
  margin: 4px 0; padding: 8px 12px; border-radius: 10px;
  border: 1px dashed var(--dsrl-border); background: var(--dsrl-surface);
  color: var(--dsrl-muted); font-size: 12px; cursor: pointer;
  transition: border-color 140ms var(--dsrl-ease), transform 100ms var(--dsrl-ease);
}
.dsrl-img-holder:hover { border-color: var(--dsrl-accent); }
.dsrl-img-holder:active { transform: scale(0.985); }

/* ---------------------------------------------------------------- 目录 */

.dsrl-toc {
  position: absolute; top: 78px; right: 20px; z-index: 20;
  width: min(320px, 70%); max-height: 60vh; overflow-y: auto;
  padding: 6px; display: flex; flex-direction: column; gap: 1px;
  background: var(--dsw-alias-bg-base, #fff);
  border: 1px solid var(--dsrl-border); border-radius: 12px;
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.28);
  animation: dsrl-pop 140ms var(--dsrl-ease);
}
.dsrl-toc-item {
  display: block; width: 100%; text-align: left; cursor: pointer;
  padding: 6px 9px; border: 0; border-radius: 8px; background: transparent;
  color: var(--dsrl-text); font: inherit; font-size: 12.5px; line-height: 1.45;
  transition: background 140ms var(--dsrl-ease);
}
.dsrl-toc-item:hover { background: var(--dsrl-surface-2); }
.dsrl-toc-item[data-level="1"] { font-weight: 620; }
.dsrl-toc-item[data-level="2"] { padding-left: 18px; }
.dsrl-toc-item[data-level="3"] { padding-left: 30px; color: var(--dsrl-muted); }
.dsrl-toc-item[data-level="4"] { padding-left: 42px; color: var(--dsrl-muted); font-size: 12px; }

/* ---------------------------------------------------------------- 状态 */

.dsrl-note {
  display: flex; align-items: flex-start; gap: 8px;
  margin: 0 14px 10px; padding: 7px 10px; border-radius: 8px; font-size: 12.5px;
  background: var(--dsrl-accent-soft); color: var(--dsrl-accent);
}
.dsrl-note-text { flex: 1 1 auto; line-height: 1.5; }
/* 提示条自己带关闭按钮：像「实例缓存 5 分钟」这种话不需要一直挂着 */
.dsrl-note-close {
  flex: 0 0 auto; margin: -2px -4px 0 0; padding: 0 4px;
  border: 0; background: transparent; cursor: pointer;
  font-size: 15px; line-height: 1.2; color: inherit; opacity: 0.55;
}
.dsrl-note-close:hover { opacity: 1; }
.dsrl-note[data-kind="error"] {
  background: rgba(198, 57, 47, 0.12);
  color: var(--dsw-alias-state-error-primary, #c6392f);
}
.dsrl-center {
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: 10px; padding: 56px 28px; text-align: center; color: var(--dsrl-muted);
  font-size: 13px;
}
.dsrl-center h3 { margin: 0; font-size: 14.5px; color: var(--dsrl-text); font-weight: 600; }
.dsrl-center p { margin: 0; max-width: 36em; line-height: 1.6; }
.dsrl-skeleton {
  padding: 12px 14px; font-size: 12.5px; color: var(--dsrl-muted);
}

/* ---------------------------------------------------------------- 表单 */

.dsrl-form { padding: 12px 14px; border-bottom: 1px solid var(--dsrl-border); background: var(--dsrl-surface); }
.dsrl-field { margin-bottom: 8px; }
.dsrl-field label { display: block; margin-bottom: 4px; font-size: 12px; color: var(--dsrl-muted); }
.dsrl-input {
  width: 100%; box-sizing: border-box; padding: 6px 9px;
  border: 1px solid var(--dsrl-border); border-radius: 9px;
  background: var(--dsw-alias-bg-base, #fff); color: var(--dsrl-text);
  font: inherit; font-size: 13px;
  transition: border-color 140ms var(--dsrl-ease);
}
.dsrl-input:focus { outline: none; border-color: var(--dsrl-accent); }
.dsrl-form-actions { display: flex; gap: 6px; }
.dsrl-manage-row {
  display: flex; align-items: center; gap: 8px;
  padding: 10px 14px; border-bottom: 1px solid var(--dsrl-border);
}
.dsrl-manage-name { flex: 1 1 auto; min-width: 0; }
.dsrl-manage-name strong { display: block; font-size: 13.5px; font-weight: 600; }
.dsrl-manage-meta { font-size: 11.5px; color: var(--dsrl-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* ---------------------------------------------------------------- 弹窗 */

.dsrl-overlay {
  position: fixed; inset: 0; z-index: 60;
  display: flex; align-items: flex-start; justify-content: center;
  padding: 8vh 16px 16px;
  background: rgba(8, 10, 14, 0.5);
  backdrop-filter: blur(2px);
}
.dsrl-dialog {
  width: min(560px, 100%); max-height: 84vh;
  display: flex; flex-direction: column;
  background: var(--dsw-alias-bg-base, #fff);
  color: var(--dsrl-text);
  border: 1px solid var(--dsrl-border); border-radius: 14px;
  box-shadow: 0 18px 48px rgba(0, 0, 0, 0.35);
  animation: dsrl-pop 160ms var(--dsrl-ease);
}
@keyframes dsrl-pop { from { opacity: 0; transform: translateY(-6px) scale(0.99); } }
.dsrl-dialog-head {
  display: flex; align-items: center; gap: 8px;
  padding: 14px 16px 10px; border-bottom: 1px solid var(--dsrl-border);
}
.dsrl-dialog-title { flex: 1 1 auto; font-size: 14.5px; font-weight: 640; }
.dsrl-dialog-body { padding: 14px 16px; overflow-y: auto; }
.dsrl-dialog-actions {
  display: flex; justify-content: flex-end; gap: 8px;
  padding: 10px 16px 14px; border-top: 1px solid var(--dsrl-border);
}
.dsrl-textarea { resize: vertical; min-height: 84px; line-height: 1.5; font-family: inherit; }
.dsrl-hint { margin: 0 0 10px; font-size: 11.5px; line-height: 1.55; color: var(--dsrl-muted); }
.dsrl-section {
  margin: 14px 0 8px; padding-top: 10px;
  border-top: 1px solid var(--dsrl-border);
  font-size: 11px; font-weight: 650; letter-spacing: 0.05em;
  text-transform: uppercase; color: var(--dsrl-muted);
}
.dsrl-section:first-child { margin-top: 0; padding-top: 0; border-top: 0; }
.dsrl-hint-inline { margin: 0; flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsrl-grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.dsrl-check label { display: flex; align-items: center; gap: 7px; font-size: 13px; color: var(--dsrl-text); cursor: pointer; }
.dsrl-check input[type="checkbox"] { width: 15px; height: 15px; accent-color: var(--dsrl-accent); cursor: pointer; }
.dsrl-inline { display: flex; gap: 8px; align-items: center; }
.dsrl-inline .dsrl-btn { flex: 0 0 auto; white-space: nowrap; text-decoration: none; }

/* ------------------------------------------------------------ 管理工作区 */

.dsrl-manage { grid-column: 2 / -1; padding: 14px 18px 40px; }
/* 管理是全宽工作区，不是三栏之一：不这样写左侧会空一大块 */
.dsrl-body[data-manage="true"] { grid-template-columns: minmax(0, 1fr); }
.dsrl-body[data-manage="true"] .dsrl-manage { grid-column: 1 / -1; }
.dsrl-source {
  border: 1px solid var(--dsrl-border); border-radius: 12px;
  margin: 0 0 10px; background: var(--dsrl-surface);
}
.dsrl-source-head { display: flex; align-items: center; gap: 8px; padding: 10px 12px; }
.dsrl-source-name { flex: 1 1 auto; min-width: 0; }
.dsrl-source-name strong { display: block; font-size: 13.5px; font-weight: 620; }
.dsrl-source-meta {
  display: block; font-size: 11.5px; color: var(--dsrl-muted);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.dsrl-source-body {
  padding: 10px 12px 12px; border-top: 1px solid var(--dsrl-border);
  background: var(--dsw-alias-bg-base, #fff);
}

@media (prefers-reduced-motion: reduce) {
  .dsrl-root *, .dsrl-root *::before, .dsrl-root *::after {
    transition-duration: 0.01ms !important;
    animation-duration: 0.01ms !important;
  }
}
`

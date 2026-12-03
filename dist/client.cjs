var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/client/index.jsx
var index_exports = {};
__export(index_exports, {
  apply: () => apply,
  inject: () => inject
});
module.exports = __toCommonJS(index_exports);
var import_react = __toESM(require("react"), 1);

// locale/zh.json
var zh_default = {
  meta: {
    title: "\u8F7B\u91CF RSS",
    description: "\u8BA2\u9605 RSS/Atom/JSON Feed \u4E0E YouTube \u66F4\u65B0\uFF1AL0 \u6458\u8981\u4E00\u773C\u53EF\u8BFB\uFF0C\u4E00\u952E\u8DF3\u8F6C\u539F\u6587\uFF0Cagent \u53EF\u8C03\u7528\u5DE5\u5177\u3002\u4E0D\u505A\u9605\u8BFB\u5668\u3002",
    detail: "docs/DETAIL.md"
  },
  ui: {
    title: "\u66F4\u65B0",
    refresh: "\u5237\u65B0",
    refreshing: "\u6293\u53D6\u4E2D\u2026",
    markAllRead: "\u5168\u90E8\u5DF2\u8BFB",
    jump: "\u8DF3\u8F6C",
    empty: "\u8FD8\u6CA1\u6709\u8BA2\u9605\u3002\u8BA9 agent \u7528 rsslite_add \u6DFB\u52A0\u7B2C\u4E00\u4E2A\u6E90\uFF0C\u6216\u5728\u6B64\u70B9\u300C\u6DFB\u52A0\u300D\u3002",
    emptyFiltered: "\u6CA1\u6709\u672A\u8BFB\u6761\u76EE\u3002",
    truncated: "\u5DF2\u622A\u65AD",
    fromFeed: "\u6765\u81EA\u8BA2\u9605\u6458\u8981",
    timeUnknown: "\u65F6\u95F4\u672A\u77E5",
    noExcerpt: "\uFF08\u8BA2\u9605\u6E90\u672A\u63D0\u4F9B\u6458\u8981\uFF09",
    add: "\u6DFB\u52A0",
    addHint: "\u7C98\u8D34 RSS / Atom / JSON Feed \u5730\u5740\uFF0C\u6216 YouTube \u9891\u9053\u5730\u5740",
    url: "\u8BA2\u9605\u5730\u5740",
    name: "\u663E\u793A\u540D\uFF08\u53EF\u9009\uFF09",
    remove: "\u5220\u9664",
    loading: "\u52A0\u8F7D\u4E2D\u2026",
    failed: "\u52A0\u8F7D\u5931\u8D25",
    retry: "\u91CD\u8BD5",
    unreadOnly: "\u53EA\u770B\u672A\u8BFB",
    showAll: "\u770B\u5168\u90E8",
    newCount: "\u6761\u65B0\u5185\u5BB9",
    source: "\u6765\u6E90"
  }
};

// locale/en.json
var en_default = {
  meta: {
    title: "RSS Lite",
    description: "Subscribe to RSS/Atom/JSON Feeds and YouTube: one-line L0 excerpts, one-click open in browser, agent tools. Not a reader.",
    detail: "docs/DETAIL.md"
  },
  ui: {
    title: "Updates",
    refresh: "Refresh",
    refreshing: "Fetching\u2026",
    markAllRead: "Mark all read",
    jump: "Open",
    empty: "No subscriptions yet. Ask the agent to add one with rsslite_add, or add it here.",
    emptyFiltered: "No unread items.",
    truncated: "truncated",
    fromFeed: "From feed summary",
    timeUnknown: "Time unknown",
    noExcerpt: "(feed provided no summary)",
    add: "Add",
    addHint: "Paste an RSS / Atom / JSON Feed URL, or a YouTube channel URL",
    url: "Feed URL",
    name: "Name (optional)",
    remove: "Remove",
    loading: "Loading\u2026",
    failed: "Failed to load",
    retry: "Retry",
    unreadOnly: "Unread only",
    showAll: "Show all",
    newCount: "new items",
    source: "Source"
  }
};

// src/client/index.jsx
var API_PATH = "/api/rss-lite/rss";
var WORDS = { zh: zh_default.ui, en: en_default.ui };
var currentLanguage = "zh";
var languageListeners = /* @__PURE__ */ new Set();
function setLanguage(next) {
  if (next === currentLanguage) return;
  currentLanguage = next;
  for (const listener of languageListeners) listener();
}
function useLanguage() {
  const [, force] = import_react.default.useState(0);
  import_react.default.useEffect(() => {
    const listener = () => force((value) => value + 1);
    languageListeners.add(listener);
    return () => languageListeners.delete(listener);
  }, []);
  return currentLanguage;
}
function useT() {
  const language = useLanguage();
  return import_react.default.useCallback(
    (key) => WORDS[language]?.[key] ?? WORDS.zh[key] ?? key,
    [language]
  );
}
function formatTime(iso, t) {
  if (!iso) return t("timeUnknown");
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return t("timeUnknown");
  const diff = Date.now() - date.getTime();
  if (diff < 6e4) return "\u521A\u521A";
  if (diff < 36e5) return `${Math.floor(diff / 6e4)} \u5206\u949F\u524D`;
  if (diff < 864e5) return `${Math.floor(diff / 36e5)} \u5C0F\u65F6\u524D`;
  if (diff < 7 * 864e5) return `${Math.floor(diff / 864e5)} \u5929\u524D`;
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
async function callApi(path, init) {
  const response = await fetch(`${API_PATH}${path}`, {
    credentials: "same-origin",
    cache: "no-store",
    ...init
  });
  if (!response.ok && response.status !== 400) {
    throw new Error(`\u63A5\u53E3\u8FD4\u56DE HTTP ${response.status}`);
  }
  return response.json();
}
async function postAction(payload) {
  return callApi("", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload)
  });
}
var CSS = `
.dsh-rss-lite-page {
  display: flex; flex-direction: column; height: 100%; min-height: 0;
  background: var(--dsw-alias-bg-base, #fff);
  color: var(--dsw-alias-label-primary, #1e293b);
  font: 14px/1.55 system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif;
}
.dsh-rss-lite-header {
  display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
  padding: 14px 18px; border-bottom: 1px solid var(--dsw-alias-border-l2, #e2e8f0);
}
.dsh-rss-lite-title { font-size: 16px; font-weight: 650; margin: 0; display: flex; align-items: center; gap: 8px; }
.dsh-rss-lite-count {
  font-size: 12px; font-weight: 600; padding: 1px 7px; border-radius: 999px;
  background: var(--dsw-alias-interactive-bg-active, rgba(65,118,230,.11));
  color: var(--dsw-alias-state-business-primary, #3b6fe0);
}
.dsh-rss-lite-spacer { flex: 1 1 auto; }
.dsh-rss-lite-btn {
  font: inherit; font-size: 13px; cursor: pointer; white-space: nowrap;
  padding: 5px 11px; border-radius: 7px;
  border: 1px solid var(--dsw-alias-border-l2, #e2e8f0);
  background: var(--dsw-alias-bg-layer-1, #f8fafc);
  color: var(--dsw-alias-label-secondary, #526075);
  transition: background .12s ease, border-color .12s ease;
}
.dsh-rss-lite-btn:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover, rgba(15,23,42,.045));
  border-color: var(--dsw-alias-border-l3, #cbd5e1);
}
.dsh-rss-lite-btn:disabled { opacity: .5; cursor: default; }
.dsh-rss-lite-btn-primary {
  background: var(--dsw-alias-button-primary-fill, #3b6fe0);
  border-color: transparent;
  color: var(--dsw-alias-button-primary-ink, #fff);
}
.dsh-rss-lite-btn-primary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover, #2f5fc8); }
.dsh-rss-lite-btn-ghost { background: transparent; border-color: transparent; }
.dsh-rss-lite-notice {
  padding: 7px 18px; font-size: 12.5px;
  color: var(--dsw-alias-label-secondary, #526075);
  background: var(--dsw-alias-bg-layer-1, #f8fafc);
  border-bottom: 1px solid var(--dsw-alias-border-l2, #e2e8f0);
}
.dsh-rss-lite-notice-error { color: var(--dsw-alias-state-error-primary, #c6392f); }
.dsh-rss-lite-list { list-style: none; margin: 0; padding: 0; overflow-y: auto; flex: 1 1 auto; min-height: 0; }
.dsh-rss-lite-row {
  display: flex; gap: 12px; align-items: flex-start;
  padding: 12px 18px; border-bottom: 1px solid var(--dsw-alias-border-l2, #eef2f7);
}
.dsh-rss-lite-row:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(15,23,42,.045)); }
.dsh-rss-lite-row[data-read="true"] { opacity: .62; }
.dsh-rss-lite-dot {
  width: 7px; height: 7px; border-radius: 50%; margin-top: 8px; flex: 0 0 auto;
  background: var(--dsw-alias-state-business-primary, #3b6fe0);
}
.dsh-rss-lite-row[data-read="true"] .dsh-rss-lite-dot { background: transparent; }
.dsh-rss-lite-main { flex: 1 1 auto; min-width: 0; }
.dsh-rss-lite-rowhead { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.dsh-rss-lite-source {
  font-size: 11.5px; font-weight: 600; letter-spacing: .02em;
  color: var(--dsw-alias-label-tertiary, #64748b);
  max-width: 40%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.dsh-rss-lite-time { font-size: 11.5px; color: var(--dsw-alias-label-tertiary, #64748b); }
.dsh-rss-lite-itemtitle {
  font-size: 14px; font-weight: 600; color: var(--dsw-alias-label-primary, #1e293b);
  text-decoration: none; display: block; margin: 2px 0 3px;
  overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;
}
.dsh-rss-lite-itemtitle:hover { color: var(--dsw-alias-state-business-primary, #3b6fe0); }
.dsh-rss-lite-excerpt {
  font-size: 12.5px; color: var(--dsw-alias-label-secondary, #526075);
  margin: 0; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;
}
.dsh-rss-lite-cut {
  font-size: 11px; color: var(--dsw-alias-label-tertiary, #94a3b8);
  border: 1px solid var(--dsw-alias-border-l2, #e2e8f0); border-radius: 4px;
  padding: 0 4px; margin-left: 4px; white-space: nowrap;
}
.dsh-rss-lite-actions { display: flex; flex-direction: column; gap: 6px; flex: 0 0 auto; align-items: stretch; }
.dsh-rss-lite-empty { padding: 48px 24px; text-align: center; color: var(--dsw-alias-label-secondary, #526075); }
.dsh-rss-lite-empty h3 { margin: 0 0 8px; font-size: 15px; color: var(--dsw-alias-label-primary, #1e293b); }
.dsh-rss-lite-form {
  display: flex; gap: 8px; flex-wrap: wrap; padding: 12px 18px;
  border-bottom: 1px solid var(--dsw-alias-border-l2, #e2e8f0);
  background: var(--dsw-alias-bg-layer-1, #f8fafc);
}
.dsh-rss-lite-input {
  font: inherit; font-size: 13px; padding: 6px 10px; border-radius: 7px;
  border: 1px solid var(--dsw-alias-border-l2, #e2e8f0);
  background: var(--dsw-alias-bg-base, #fff);
  color: var(--dsw-alias-label-primary, #1e293b);
}
.dsh-rss-lite-input[dsh-rss-lite-wide] { flex: 1 1 260px; min-width: 180px; }
.dsh-rss-lite-sources { display: flex; gap: 6px; flex-wrap: wrap; padding: 8px 18px; border-bottom: 1px solid var(--dsw-alias-border-l2, #eef2f7); }
.dsh-rss-lite-chip {
  font-size: 12px; padding: 2px 9px; border-radius: 999px; cursor: pointer;
  border: 1px solid var(--dsw-alias-border-l2, #e2e8f0);
  background: transparent; color: var(--dsw-alias-label-secondary, #526075);
}
.dsh-rss-lite-chip[data-active="true"] {
  background: var(--dsw-alias-interactive-bg-active, rgba(65,118,230,.11));
  border-color: transparent; color: var(--dsw-alias-state-business-primary, #3b6fe0);
}
.dsh-rss-lite-chip[data-error="true"] { color: var(--dsw-alias-state-error-primary, #c6392f); }
`;
function Styles() {
  return /* @__PURE__ */ import_react.default.createElement("style", null, CSS);
}
var RSS_PATH = "M6.18 17.82a2.18 2.18 0 1 1-4.36 0 2.18 2.18 0 0 1 4.36 0ZM1.82 8.73a11.45 11.45 0 0 1 11.45 11.45h-3.27A8.18 8.18 0 0 0 1.82 12v-3.27ZM1.82 2a18.18 18.18 0 0 1 18.18 18.18h-3.27A14.91 14.91 0 0 0 1.82 5.27V2Z";
function RssIcon({ size = 18 }) {
  return /* @__PURE__ */ import_react.default.createElement("svg", { width: size, height: size, viewBox: "0 0 24 24", "aria-hidden": "true", focusable: "false" }, /* @__PURE__ */ import_react.default.createElement("path", { d: RSS_PATH, fill: "currentColor" }));
}
function Row({ item, t, onOpen, onToggleRead, onStar, busy }) {
  return /* @__PURE__ */ import_react.default.createElement(
    "li",
    {
      className: "dsh-rss-lite-row",
      "data-read": item.read ? "true" : "false",
      "data-dsh-rss-lite-id": item.id
    },
    /* @__PURE__ */ import_react.default.createElement("span", { className: "dsh-rss-lite-dot", "aria-hidden": "true" }),
    /* @__PURE__ */ import_react.default.createElement("div", { className: "dsh-rss-lite-main" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "dsh-rss-lite-rowhead" }, /* @__PURE__ */ import_react.default.createElement("span", { className: "dsh-rss-lite-source", title: item.sourceName }, item.sourceName || t("source")), /* @__PURE__ */ import_react.default.createElement("span", { className: "dsh-rss-lite-time" }, formatTime(item.publishedAt || item.fetchedAt, t)), item.starred ? /* @__PURE__ */ import_react.default.createElement("span", { className: "dsh-rss-lite-cut", title: "\u5DF2\u6536\u85CF" }, "\u2605") : null), /* @__PURE__ */ import_react.default.createElement(
      "a",
      {
        className: "dsh-rss-lite-itemtitle",
        href: item.url,
        title: item.title,
        onClick: (event) => {
          event.preventDefault();
          onOpen(item);
        }
      },
      item.title
    ), /* @__PURE__ */ import_react.default.createElement("p", { className: "dsh-rss-lite-excerpt" }, item.excerpt || t("noExcerpt"), item.excerptCut ? /* @__PURE__ */ import_react.default.createElement("span", { className: "dsh-rss-lite-cut", title: t("fromFeed") }, t("truncated")) : null)),
    /* @__PURE__ */ import_react.default.createElement("div", { className: "dsh-rss-lite-actions" }, /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "dsh-rss-lite-btn dsh-rss-lite-btn-primary", onClick: () => onOpen(item) }, t("jump")), /* @__PURE__ */ import_react.default.createElement(
      "button",
      {
        type: "button",
        className: "dsh-rss-lite-btn dsh-rss-lite-btn-ghost",
        disabled: busy,
        onClick: () => onToggleRead(item)
      },
      item.read ? "\u6807\u8BB0\u672A\u8BFB" : "\u6807\u8BB0\u5DF2\u8BFB"
    ), /* @__PURE__ */ import_react.default.createElement(
      "button",
      {
        type: "button",
        className: "dsh-rss-lite-btn dsh-rss-lite-btn-ghost",
        disabled: busy,
        onClick: () => onStar(item)
      },
      item.starred ? "\u53D6\u6D88\u6536\u85CF" : "\u6536\u85CF"
    ))
  );
}
function Panel() {
  const t = useT();
  const [snapshot, setSnapshot] = import_react.default.useState(null);
  const [status, setStatus] = import_react.default.useState("loading");
  const [error, setError] = import_react.default.useState("");
  const [notice, setNotice] = import_react.default.useState("");
  const [busy, setBusy] = import_react.default.useState("");
  const [unreadOnly, setUnreadOnly] = import_react.default.useState(true);
  const [sourceFilter, setSourceFilter] = import_react.default.useState("");
  const [showAdd, setShowAdd] = import_react.default.useState(false);
  const [draft, setDraft] = import_react.default.useState({ url: "", name: "" });
  const aliveRef = import_react.default.useRef(true);
  import_react.default.useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);
  const query = import_react.default.useMemo(() => {
    const params = new URLSearchParams();
    if (unreadOnly) params.set("unreadOnly", "1");
    if (sourceFilter) params.set("sourceId", sourceFilter);
    return params.toString();
  }, [unreadOnly, sourceFilter]);
  const load = import_react.default.useCallback(async () => {
    try {
      const data = await callApi(query ? `?${query}` : "");
      if (!aliveRef.current) return;
      setSnapshot(data);
      setStatus("ready");
      setError("");
    } catch (cause) {
      if (!aliveRef.current) return;
      setError(cause instanceof Error ? cause.message : String(cause));
      setStatus("error");
    }
  }, [query]);
  import_react.default.useEffect(() => {
    setStatus("loading");
    void load();
  }, [load]);
  const run = import_react.default.useCallback(
    async (label, payload, done) => {
      setBusy(label);
      setNotice("");
      try {
        const result = await postAction(payload);
        if (!aliveRef.current) return;
        if (result.snapshot) {
          setSnapshot(result.snapshot);
          setStatus("ready");
        }
        if (result.ok === false) {
          const hint = result.error?.hint ? ` \u2014 ${result.error.hint}` : "";
          setError(`${result.error?.message ?? "\u64CD\u4F5C\u5931\u8D25"}${hint}`);
        } else {
          setError("");
          if (done) done(result);
        }
      } catch (cause) {
        if (aliveRef.current) setError(cause instanceof Error ? cause.message : String(cause));
      } finally {
        if (aliveRef.current) setBusy("");
      }
    },
    []
  );
  const onOpen = import_react.default.useCallback(
    (item) => {
      const opened = window.open(item.url, "_blank", "noopener,noreferrer");
      if (!opened && aliveRef.current) {
        setNotice(`\u6D4F\u89C8\u5668\u62E6\u622A\u4E86\u65B0\u7A97\u53E3\uFF0C\u8BF7\u624B\u52A8\u6253\u5F00\uFF1A${item.url}`);
        return;
      }
      if (!item.read) void run("", { action: "markRead", ids: [item.id], read: true });
    },
    [run]
  );
  const onToggleRead = (item) => {
    void run("", { action: "markRead", ids: [item.id], read: !item.read });
  };
  const onStar = (item) => {
    void run("", { action: "star", id: item.id, starred: !item.starred });
  };
  const doRefresh = () => {
    void run("refresh", { action: "refresh" }, (result) => {
      const inserted = result.result?.inserted ?? 0;
      const failed = result.result?.failed ?? 0;
      setNotice(
        inserted > 0 ? `${inserted} ${t("newCount")}${failed > 0 ? `\uFF0C${failed} \u4E2A\u6E90\u5931\u8D25` : ""}` : failed > 0 ? `\u6CA1\u6709\u65B0\u5185\u5BB9\uFF0C${failed} \u4E2A\u6E90\u5931\u8D25\u4E86\uFF08\u770B\u4E0B\u65B9\u6765\u6E90\u884C\u7684\u7EA2\u8272\u6807\u8BB0\uFF09` : "\u6CA1\u6709\u65B0\u5185\u5BB9"
      );
    });
  };
  const submitAdd = (event) => {
    event.preventDefault();
    if (!draft.url.trim()) return;
    void run("add", { action: "add", url: draft.url.trim(), name: draft.name.trim() }, (result) => {
      const created = result.result?.created;
      setNotice(created ? `\u5DF2\u6DFB\u52A0\uFF0C\u65B0\u589E ${result.result?.itemCount ?? 0} \u6761` : result.result?.note || "\u8BE5\u5730\u5740\u5DF2\u5B58\u5728");
      setDraft({ url: "", name: "" });
      setShowAdd(false);
    });
  };
  const sources = snapshot?.sources ?? [];
  const items = snapshot?.items ?? [];
  const counts = snapshot?.counts ?? { total: 0, unread: 0, sources: 0 };
  return /* @__PURE__ */ import_react.default.createElement("div", { className: "dsh-rss-lite-page" }, /* @__PURE__ */ import_react.default.createElement(Styles, null), /* @__PURE__ */ import_react.default.createElement("div", { className: "dsh-rss-lite-header" }, /* @__PURE__ */ import_react.default.createElement("h1", { className: "dsh-rss-lite-title" }, /* @__PURE__ */ import_react.default.createElement(RssIcon, { size: 17 }), t("title"), counts.unread > 0 ? /* @__PURE__ */ import_react.default.createElement("span", { className: "dsh-rss-lite-count" }, counts.unread) : null), /* @__PURE__ */ import_react.default.createElement("span", { className: "dsh-rss-lite-spacer" }), /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "dsh-rss-lite-btn", onClick: () => setUnreadOnly((value) => !value) }, unreadOnly ? t("showAll") : t("unreadOnly")), /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "dsh-rss-lite-btn", onClick: () => setShowAdd((value) => !value) }, t("add")), /* @__PURE__ */ import_react.default.createElement(
    "button",
    {
      type: "button",
      className: "dsh-rss-lite-btn",
      disabled: busy !== "" || counts.unread === 0,
      onClick: () => void run("read", { action: "markRead", all: true })
    },
    t("markAllRead")
  ), /* @__PURE__ */ import_react.default.createElement(
    "button",
    {
      type: "button",
      className: "dsh-rss-lite-btn dsh-rss-lite-btn-primary",
      disabled: busy !== "",
      onClick: doRefresh
    },
    busy === "refresh" ? t("refreshing") : t("refresh")
  )), showAdd ? /* @__PURE__ */ import_react.default.createElement("form", { className: "dsh-rss-lite-form", onSubmit: submitAdd }, /* @__PURE__ */ import_react.default.createElement(
    "input",
    {
      className: "dsh-rss-lite-input",
      "dsh-rss-lite-wide": "",
      placeholder: t("addHint"),
      value: draft.url,
      onChange: (event) => setDraft({ ...draft, url: event.target.value }),
      "aria-label": t("url")
    }
  ), /* @__PURE__ */ import_react.default.createElement(
    "input",
    {
      className: "dsh-rss-lite-input",
      placeholder: t("name"),
      value: draft.name,
      onChange: (event) => setDraft({ ...draft, name: event.target.value }),
      "aria-label": t("name")
    }
  ), /* @__PURE__ */ import_react.default.createElement("button", { type: "submit", className: "dsh-rss-lite-btn dsh-rss-lite-btn-primary", disabled: busy !== "" }, busy === "add" ? "\u2026" : t("add"))) : null, error ? /* @__PURE__ */ import_react.default.createElement("div", { className: "dsh-rss-lite-notice dsh-rss-lite-notice-error" }, error) : null, !error && notice ? /* @__PURE__ */ import_react.default.createElement("div", { className: "dsh-rss-lite-notice" }, notice) : null, sources.length > 0 ? /* @__PURE__ */ import_react.default.createElement("div", { className: "dsh-rss-lite-sources" }, /* @__PURE__ */ import_react.default.createElement(
    "button",
    {
      type: "button",
      className: "dsh-rss-lite-chip",
      "data-active": sourceFilter === "" ? "true" : "false",
      onClick: () => setSourceFilter("")
    },
    "\u5168\u90E8\uFF08",
    counts.total,
    "\uFF09"
  ), sources.map((source) => /* @__PURE__ */ import_react.default.createElement(
    "button",
    {
      key: source.id,
      type: "button",
      className: "dsh-rss-lite-chip",
      "data-active": sourceFilter === source.id ? "true" : "false",
      "data-error": source.lastStatus === "error" || source.lastStatus === "auth" ? "true" : "false",
      title: source.lastStatus === "error" || source.lastStatus === "auth" ? `${source.lastErrorCode}: ${source.lastErrorText}` : source.url,
      onClick: () => setSourceFilter(sourceFilter === source.id ? "" : source.id)
    },
    source.name,
    source.lastStatus === "error" || source.lastStatus === "auth" ? " \u26A0" : ""
  ))) : null, status === "loading" ? /* @__PURE__ */ import_react.default.createElement("div", { className: "dsh-rss-lite-empty" }, t("loading")) : status === "error" ? /* @__PURE__ */ import_react.default.createElement("div", { className: "dsh-rss-lite-empty" }, /* @__PURE__ */ import_react.default.createElement("h3", null, t("failed")), /* @__PURE__ */ import_react.default.createElement("p", null, error), /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "dsh-rss-lite-btn", onClick: () => void load() }, t("retry"))) : items.length === 0 ? /* @__PURE__ */ import_react.default.createElement("div", { className: "dsh-rss-lite-empty" }, /* @__PURE__ */ import_react.default.createElement("h3", null, sources.length === 0 ? t("empty") : t("emptyFiltered")), sources.length === 0 ? /* @__PURE__ */ import_react.default.createElement("p", null, "\u4F8B\u5982\uFF1Ahttps://blog.cloudflare.com/rss/") : null) : /* @__PURE__ */ import_react.default.createElement("ul", { className: "dsh-rss-lite-list" }, items.map((item) => /* @__PURE__ */ import_react.default.createElement(
    Row,
    {
      key: item.id,
      item,
      t,
      busy: busy !== "",
      onOpen,
      onToggleRead,
      onStar
    }
  ))));
}
var inject = ["slots", "locale"];
function apply(ctx) {
  ctx.effect(() => {
    const service = ctx.get ? ctx.get("locale") : ctx.locale;
    const update = () => {
      const active = String(service?.getSnapshot?.().active ?? "zh");
      setLanguage(active.startsWith("en") ? "en" : "zh");
    };
    update();
    const dispose = service?.subscribe?.(update);
    return typeof dispose === "function" ? dispose : void 0;
  }, "dsh-rss-lite: locale");
  ctx.slots.inject("main", () => ctx.slots.register({ name: "main", key: "dsh-rss-lite" }, Panel));
  ctx.slots.inject("sidebar.panellist", () => ctx.slots.register(
    {
      name: "sidebar.panellist",
      id: "dsh-rss-lite",
      order: 60,
      label: () => WORDS[currentLanguage].title
    },
    function RssPanelIcon({ size }) {
      return /* @__PURE__ */ import_react.default.createElement(RssIcon, { size });
    }
  ));
}

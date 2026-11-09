/**
 * sidebar.js — GitHub 星标页：收藏夹侧栏 + 卡片/原生双模式
 *
 * 结构：
 *   GitHub 原生就是双栏（Layout-sidebar = 资料卡，Layout-main = 内容）。
 *   本脚本把侧栏追加到资料卡下方，不另造双栏；右上角原生列表面板由 CSS 隐藏，
 *   其「列表 (N) / 排序 / 创建列表」头部行被搬进侧栏复用（DOM 移动，事件保留）。
 *
 * 数据：
 *   列表清单从星标页 DOM 提取并缓存到 sessionStorage；列表页无清单时读缓存，
 *   缺当前项则按 URL slug 补一条（复用缓存显示名，避免重名项）。
 *
 * 页面标记：
 *   html.sbs-stars-page  星标页 / 列表页（stars-tag.js 打标）
 *   html.sbs-plain       原生风格（关闭卡片与密度规则）
 *   html.sbs-single      单列布局
 */
(function () {
  "use strict";

  var ITEM_SEL = "div.col-12.d-block.width-full.tmp-py-4.border-bottom.color-border-muted";
  var STORE_KEY = "sbs-lists-cache";
  var POLL_MS = 600;
  var PRELOAD_MS = 3500;

  /* ---------- 页面与用户 ---------- */

  function pageKind() {
    if (/^\/stars\/[^\/]+\/lists\//.test(location.pathname)) return "list";
    if (location.pathname.split("/").length === 2 &&
        new URLSearchParams(location.search).get("tab") === "stars") return "stars";
    return null;
  }

  function ownerName() {
    var img = document.querySelector('img[data-component="Avatar"][alt]') ||
              document.querySelector("img.avatar-user[alt]");
    if (img) {
      var name = (img.getAttribute("alt") || "").replace(/^@/, "").trim();
      if (name) return name;
    }
    var m = location.pathname.match(/\/stars\/([^\/]+)\//) ||
            location.pathname.match(/^\/([^\/]+)\/?$/);
    return m ? m[1] : null;
  }

  function currentListName() {
    var m = location.pathname.match(/\/stars\/[^\/]+\/lists\/([^\/]+)/);
    return m ? decodeURIComponent(m[1]) : null;
  }

  /** 列表 href 末段 slug —— 语言无关的稳定标识（显示名可能被汉化改写） */
  function slugOf(href) {
    var m = (href || "").match(/\/lists\/([^\/\?#]+)/);
    return m ? decodeURIComponent(m[1]).toLowerCase() : null;
  }

  /* ---------- 列表清单 ---------- */

  function extractListsFromDOM() {
    var out = [], seen = {};
    var links = document.querySelectorAll('a.Box-row[href*="/lists/"]');
    for (var i = 0; i < links.length; i++) {
      var a = links[i];
      var h3 = a.querySelector("h3");
      if (!h3) continue;
      var name = h3.textContent.trim();
      if (seen[name]) continue;
      seen[name] = 1;
      // 计数只留数字（原文本 "4 repositories" / "4 个仓库"，语言无关）
      var cnt = a.querySelector(".color-fg-muted");
      var mNum = cnt ? cnt.textContent.match(/\d+/) : null;
      out.push({ name: name, href: a.getAttribute("href"), count: mNum ? mNum[0] : "" });
    }
    return out;
  }

  function cacheLists(lists) {
    if (!lists || !lists.length) return;
    try { sessionStorage.setItem(STORE_KEY, JSON.stringify(lists)); } catch (e) {}
  }

  function loadCachedLists() {
    try {
      var raw = sessionStorage.getItem(STORE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (e) { return []; }
  }

  /* ---------- 小工具 ---------- */

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  /* ---------- 模式开关（localStorage，渲染前应用） ---------- */

  function readStored(key, fallback) {
    try {
      var v = localStorage.getItem(key);
      return v === null ? fallback : v;
    } catch (e) { return fallback; }
  }

  function isCardOn() { return readStored("sbs-style", "plain") === "card"; }
  function isColsOn() { return readStored("sbs-cols", "single") === "double"; }

  function setCardOn(on) {
    try { localStorage.setItem("sbs-style", on ? "card" : "plain"); } catch (e) {}
    document.documentElement.classList.toggle("sbs-plain", !on);
  }

  function setColsOn(on) {
    try { localStorage.setItem("sbs-cols", on ? "double" : "single"); } catch (e) {}
    document.documentElement.classList.toggle("sbs-single", !on);
  }

  function applyStoredStyle() {
    document.documentElement.classList.toggle("sbs-plain", !isCardOn());
    document.documentElement.classList.toggle("sbs-single", !isColsOn());
  }

  /* ---------- 原生头部行搬运 ---------- */

  /**
   * 查找原生的「列表 (N) / 排序 / 创建列表」头部行。
   * 三个候选按精确度递减；命中侧栏内的节点必须跳过，
   * 否则常驻守卫会把已搬进侧栏的头部当成「新副本」反复处理。
   */
  function findNativeHeader() {
    var candidates = [
      "turbo-frame#user-profile-frame > div > div.tmp-my-3.d-flex",
      "turbo-frame#user-profile-frame .tmp-my-3.d-flex",
      "details#user-lists-sort-options",
    ];
    for (var i = 0; i < candidates.length; i++) {
      var node = document.querySelector(candidates[i]);
      if (!node) continue;
      if (node.closest("[data-sbs-sidebar]")) continue;
      if (node.tagName === "DETAILS") {
        var row = node.closest(".tmp-my-3");
        if (row && row.querySelector("h2")) return row;
        continue;
      }
      return node;
    }
    return null;
  }

  /**
   * 把头部行搬进侧栏（DOM 移动，不是复制：事件绑定 / dialog 触发 / 汉化文本全部保留）。
   * 列表页原生没有 Sort/Create，findNativeHeader 返回 null 时什么也不做——
   * 列表页侧栏保持「无头部」状态（用户明确要求）。
   */
  function adoptNativeHeader(wrap, prepend) {
    var row = findNativeHeader();
    if (!row) return false;

    row.classList.add("sbs-native-header");
    // Turbo 重渲染会在原位置重建副本：移旧插新，保证侧栏只有一份
    var existing = wrap.querySelector(".sbs-native-header");
    if (existing && existing !== row) existing.remove();

    if (prepend && wrap.firstElementChild) {
      wrap.insertBefore(row, wrap.firstElementChild);
    } else {
      wrap.insertBefore(row, wrap.firstChild);
    }
    return true;
  }

  /** 头部 h2 形如「Lists (4)」——(N) 是列表数，不是仓库总数，仅作兜底 */
  function backfillAllCount(sidebar) {
    var h2 = sidebar.querySelector(".sbs-native-header h2");
    var allCount = sidebar.querySelector(".sbs-all .sbs-sidebar-count");
    if (!h2 || !allCount || allCount.textContent) return;
    var m = h2.textContent.match(/\((\d+)\)\s*$/);
    if (m) allCount.textContent = m[1];
  }

  /* ---------- 侧栏 DOM ---------- */

  /**
   * 官方 ToggleSwitch（Primer 源码结构）：
   *   span.ToggleSwitch              ← 根，inline-flex；--checked 挂这里
   *     span.ToggleSwitch-status     ← On/Off 文本（开关左侧）
   *     button.ToggleSwitch-track    ← 胶囊轨道，aria-pressed 驱动 knob/配色
   *       span.ToggleSwitch-icons（lineIcon 竖线 / circleIcon 空心圆环）
   *       span.ToggleSwitch-knob
   */
  function buildStyleSwitch(labelText, isOn, setOn) {
    var row = el("span", "sbs-style-row");
    var root = el("span", "ToggleSwitch ToggleSwitch--small sbs-style-switch");

    var status = el("span", "ToggleSwitch-status");
    status.appendChild(el("span", "ToggleSwitch-statusOn", "On"));
    status.appendChild(el("span", "ToggleSwitch-statusOff", "Off"));

    var track = el("button", "ToggleSwitch-track");
    track.type = "button";
    track.setAttribute("role", "switch");
    track.setAttribute("aria-label", labelText);
    track.setAttribute("aria-pressed", "false");

    // 官方图标 path（small = 12px），fill 走 currentColor 由官方 CSS 配色
    var icons = el("span", "ToggleSwitch-icons");
    var lineIcon = el("span", "ToggleSwitch-lineIcon");
    lineIcon.innerHTML =
      '<svg aria-hidden="true" width="12" height="12" viewBox="0 0 16 16" fill="currentColor">' +
      '<path fill-rule="evenodd" d="M8 2a.75.75 0 0 1 .75.75v11.5a.75.75 0 0 1-1.5 0V2.75A.75.75 0 0 1 8 2Z"/></svg>';
    var circleIcon = el("span", "ToggleSwitch-circleIcon");
    circleIcon.innerHTML =
      '<svg aria-hidden="true" width="12" height="12" viewBox="0 0 16 16" fill="currentColor">' +
      '<path fill-rule="evenodd" d="M8 12.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9ZM8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12Z"/></svg>';
    icons.appendChild(lineIcon);
    icons.appendChild(circleIcon);
    track.appendChild(icons);
    track.appendChild(el("span", "ToggleSwitch-knob"));

    root.appendChild(status);
    root.appendChild(track);

    function sync() {
      var on = isOn();
      track.setAttribute("aria-pressed", on ? "true" : "false");
      root.classList.toggle("ToggleSwitch--checked", on);
    }
    function toggle() {
      setOn(!isOn());
      sync();
    }
    track.addEventListener("click", toggle);
    status.addEventListener("click", toggle);   // 官方：点状态文字同样可切换
    sync();

    row.appendChild(el("span", "sbs-style-label", labelText));
    row.appendChild(root);
    return row;
  }

  function buildSidebar(lists) {
    var owner = ownerName();
    var cur = currentListName();

    var wrap = el("div", "sbs-sidebar");
    wrap.setAttribute("data-sbs-sidebar", "");

    adoptNativeHeader(wrap);

    // 首行 All Stars：总数取顶栏 Stars tab 的 CounterLabel（拿不到再靠头部 h2 兜底）
    var all = el("a", "sbs-sidebar-item sbs-all");
    all.href = "/" + owner + "?tab=stars";
    all.dataset.sbsFilter = "all";
    all.setAttribute("aria-label", "Stars");
    if (!cur) all.classList.add("sbs-active");
    all.appendChild(el("span", "sbs-sidebar-name", "All Stars"));

    var allCount = el("span", "sbs-sidebar-count");
    var starTab = document.querySelector('span[data-content="Stars"]');
    if (starTab) {
      var tabLink = starTab.closest("a") || starTab.closest("li") || starTab.parentElement;
      var counter = tabLink &&
        (tabLink.querySelector("[data-component='CounterLabel']") || tabLink.querySelector(".Counter"));
      if (counter) allCount.textContent = counter.textContent.trim().replace(/[^\d,]/g, "");
    }
    all.appendChild(allCount);
    wrap.appendChild(all);
    backfillAllCount(wrap);

    // 各列表：名称/链接/计数来自原生 DOM；高亮用 slug 匹配（显示名可能被汉化）
    var curSlug = cur ? cur.toLowerCase() : null;
    lists.forEach(function (l) {
      var item = el("a", "sbs-sidebar-item");
      item.href = l.href;
      item.dataset.sbsFilter = "list";
      item.dataset.sbsListName = l.name;
      item.dataset.sbsSlug = slugOf(l.href) || "";
      if (curSlug && item.dataset.sbsSlug === curSlug) item.classList.add("sbs-active");
      item.appendChild(el("span", "sbs-sidebar-name", l.name));
      item.appendChild(el("span", "sbs-sidebar-count", l.count));
      wrap.appendChild(item);
    });

    // 两个开关：Card Style（卡片/原生）、Two Columns（双列/单列），默认均 Off
    wrap.appendChild(buildStyleSwitch("Card Style",
      function () { return isCardOn(); },
      function (on) { setCardOn(on); }));
    wrap.appendChild(buildStyleSwitch("Two Columns",
      function () { return isColsOn(); },
      function (on) { setColsOn(on); }));

    return wrap;
  }

  function mountSidebar(lists) {
    if (document.querySelector("[data-sbs-sidebar]")) return false;   // 已挂载
    var host = document.querySelector(".Layout-sidebar .h-card");
    if (!host) return false;
    var sidebar = buildSidebar(lists);
    host.appendChild(sidebar);
    bindEvents(sidebar);
    return true;
  }

  /* ---------- 就地筛选 ---------- */

  var originalItems = null;

  /** 条目容器：星标页为 col-lg-12；列表页为 frame 内的 border-top.tmp-mt-5 */
  function gridContainer() {
    return (
      document.querySelector("turbo-frame#user-starred-repos > div > div.col-lg-12") ||
      document.querySelector("turbo-frame#user-profile-frame > div > div.border-top.tmp-mt-5") ||
      document.querySelector("turbo-frame > div > div.border-top.tmp-mt-5")
    );
  }

  /** 首次切换前保存星标页原始条目，供「All Stars」原地还原 */
  function saveOriginal() {
    if (originalItems) return;
    var grid = gridContainer();
    if (!grid) return;
    var items = grid.querySelectorAll(":scope > " + ITEM_SEL);
    if (items.length) originalItems = Array.prototype.slice.call(items);
  }

  /**
   * 就地筛选：把原生列表页 frame 内的整个内容区（标题区 + 条目块）
   * 原样搬进当前页，与刷新后的列表页观感一致。
   * 搬入前把仍留在 grid 里的侧栏头行先救回侧栏，避免被 innerHTML 清空连带删除。
   */
  function renderListBlock(doc) {
    var grid = gridContainer();
    if (!grid) return false;

    var region = doc.querySelector("turbo-frame#user-profile-frame > div.position-relative") ||
                 doc.querySelector("turbo-frame > div.position-relative");
    if (!region) return false;

    saveOriginal();

    var sidebar = document.querySelector("[data-sbs-sidebar]");
    var strayHeader = grid.querySelector(".sbs-native-header");
    if (strayHeader && sidebar) {
      sidebar.insertBefore(strayHeader, sidebar.firstElementChild || null);
    }

    grid.innerHTML = "";
    while (region.firstChild) grid.appendChild(region.firstChild);
    return true;
  }

  var loading = false;

  function loadList(list) {
    if (loading) return;
    loading = true;

    var url = list.href.indexOf("http") === 0 ? list.href : "https://github.com" + list.href;
    fetch(url, { credentials: "same-origin" })
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.text();
      })
      .then(function (html) {
        loading = false;
        var doc = new DOMParser().parseFromString(html, "text/html");
        if (!renderListBlock(doc)) {
          location.href = url;      // 解析失败：跳原生列表页兜底
          return;
        }
        history.replaceState(null, "", url);
        setActive(list.name);
      })
      .catch(function (err) {
        loading = false;
        console.warn("[sbs] 列表加载失败，回退为跳转:", err);
        location.href = url;
      });
  }

  /** All Stars：原地还原原始条目；没有备份（直接打开列表页）时跳转 */
  function restoreAll() {
    var grid = gridContainer();
    if (originalItems && grid) {
      grid.innerHTML = "";
      var frag = document.createDocumentFragment();
      for (var i = 0; i < originalItems.length; i++) frag.appendChild(originalItems[i]);
      grid.appendChild(frag);
      history.replaceState(null, "", "/" + ownerName() + "?tab=stars");
      setActive(null);
    } else {
      location.href = "/" + ownerName() + "?tab=stars";
    }
  }

  function setActive(name) {
    var items = document.querySelectorAll(".sbs-sidebar-item");
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var on = (name === null)
        ? it.dataset.sbsFilter === "all"
        : it.dataset.sbsListName === name;
      it.classList.toggle("sbs-active", on);
    }
  }

  function bindEvents(sidebar) {
    sidebar.addEventListener("click", function (e) {
      var t = e.target.closest(".sbs-sidebar-item");
      if (!t || !sidebar.contains(t)) return;
      var kind = t.dataset.sbsFilter;
      if (kind === "all") {
        e.preventDefault();
        restoreAll();
      } else if (kind === "list") {
        e.preventDefault();
        loadList({ name: t.dataset.sbsListName, href: t.getAttribute("href") });
      }
    });
  }

  /* ---------- 主流程 ---------- */

  function boot() {
    var kind = pageKind();
    if (!kind) return;

    var lists = extractListsFromDOM();
    cacheLists(lists);
    if (!lists.length) lists = loadCachedLists();

    // 列表页：缓存里没有当前列表时补一条（复用缓存显示名，避免「AI 工具 / ai-工具」重名项）
    if (kind === "list") {
      var cur = currentListName();
      var curSlug = cur ? cur.toLowerCase() : null;
      var known = lists.some(function (l) { return slugOf(l.href) === curSlug; });
      if (curSlug && !known) {
        var match = loadCachedLists().filter(function (l) {
          return slugOf(l.href) === curSlug;
        })[0];
        lists.push(match || { name: cur, href: location.pathname, count: "" });
      }
    }

    mountSidebar(lists);

    // 网格标记：让 CSS 的短选择器（.sbs-grid）覆盖渲染后的容器
    var grid = gridContainer();
    if (grid) grid.classList.add("sbs-grid");

    // 预藏解除：头部已进侧栏，或页面本来就没有排序控件
    if (document.querySelector(".sbs-sidebar .sbs-native-header") ||
        !document.querySelector("details#user-lists-sort-options")) {
      document.documentElement.classList.remove("sbs-preload");
    }
  }

  /**
   * 常驻守卫（600ms）：
   * ① 原位置出现头部副本 → 搬回侧栏（Turbo 重渲染会重建）
   * ② 网格容器丢失 sbs-grid 类 → 补上
   * ③ 星标页头部缺失 → 重新搬回（列表页原生无头部，保持缺失）
   */
  function guard() {
    setInterval(function () {
      var sidebar = document.querySelector("[data-sbs-sidebar]");
      if (!sidebar) return;

      if (findNativeHeader()) {
        adoptNativeHeader(sidebar, true);
        backfillAllCount(sidebar);
        document.documentElement.classList.remove("sbs-preload");
      }

      var grid = gridContainer();
      if (grid && !grid.classList.contains("sbs-grid")) grid.classList.add("sbs-grid");

      if (pageKind() === "stars" && !sidebar.querySelector(".sbs-native-header")) {
        if (adoptNativeHeader(sidebar, true)) backfillAllCount(sidebar);
      }
    }, POLL_MS);
  }

  /* ---------- 启动 ---------- */

  /* 版本探针：把运行中的扩展版本写进 <html data-sbs-ver>，
     并打印一行到控制台。排查「改了没生效」时，先看这两个值——
     控制台里的版本号才是真正在跑的代码版本（页面刷新不等于扩展重载）。 */
  try {
    var runningVer = chrome.runtime.getManifest().version;
    document.documentElement.setAttribute("data-sbs-ver", runningVer);
    console.log("[sbs] 扩展已加载 v" + runningVer);
  } catch (e) {}

  applyStoredStyle();   // 渲染前应用模式，避免闪烁
  if (document.documentElement) document.documentElement.classList.add("sbs-preload");
  setTimeout(function () {
    document.documentElement.classList.remove("sbs-preload");
  }, PRELOAD_MS);

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
  guard();

  // 挂载点或数据源一出现就挂载（抢在首帧前，消除原生头部的闪现）
  var mo = new MutationObserver(function () {
    if (document.querySelector("[data-sbs-sidebar]")) return;
    var ready =
      document.querySelector(".Layout-sidebar .h-card") &&
      (document.querySelector("turbo-frame#user-profile-frame > div > div.tmp-my-3.d-flex") ||
       document.querySelector('a.Box-row[href*="/lists/"]') ||
       loadCachedLists().length);
    if (ready) boot();
  });
  if (document.documentElement) {
    mo.observe(document.documentElement, { childList: true, subtree: true });
  }

  // 兜底轮询：observer 未触发时最多补 12 次
  var retries = 0;
  var timer = setInterval(function () {
    if (document.querySelector("[data-sbs-sidebar]") || ++retries > 12) {
      clearInterval(timer);
      mo.disconnect();
    } else {
      boot();
    }
  }, 500);

  document.addEventListener("turbo:load", boot);
  document.addEventListener("turbo:frame-load", boot);
  document.addEventListener("pjax:end", boot);
})();

/**
 * sidebar.js — GitHub 星标页「收藏夹侧栏」v2
 *
 * 布局策略（v0.5.1 修正）：
 * GitHub 页面原生就是双栏 Layout（左栏 Layout-sidebar = 个人资料卡，
 * 右栏 Layout-main = 内容）。侧栏不再自己造双栏，而是追加到左栏
 * 个人资料卡（h-card）下方 —— 头像/名字天然在左上角（GitHub 原版），
 * 观感与原版一致。右上角原生「列表 (N)」面板用 CSS 隐藏（功能被本侧栏替代）。
 *
 * 数据与降级：
 * - 列表清单从星标页 DOM 的列表索引提取（a.Box-row[href*="/lists/"]）
 * - 列表页（/stars/<u>/lists/<n>）DOM 中没有列表清单，从 sessionStorage
 *   取星标页缓存；无缓存时侧栏只显示「全部星标」+ 当前列表（从 URL 解析）
 * - 头像兼容两种形态：img[data-component=Avatar]（星标页）/
 *   img.avatar-user（列表页，alt="@name"）
 */
(function () {
  "use strict";

  var FLAG = "sbs-stars-page";
  var ITEM_SEL = "div.col-12.d-block.width-full.tmp-py-4.border-bottom.color-border-muted";
  var STORE_KEY = "sbs-lists-cache";

  /* ---------- 页面类型 ---------- */

  function pageKind() {
    if (/^\/stars\/[^\/]+\/lists\//.test(location.pathname)) return "list";
    if (location.pathname.split("/").length === 2 &&
        new URLSearchParams(location.search).get("tab") === "stars") return "stars";
    return null;
  }

  /* ---------- 用户信息 ---------- */

  function getUser() {
    var img = document.querySelector('img[data-component="Avatar"][alt]') ||
              document.querySelector("img.avatar-user[alt]");
    if (!img) return null;
    var alt = img.getAttribute("alt") || "";
    var name = alt.replace(/^@/, "").trim();
    if (!name) return null;
    var src = img.getAttribute("src") || "";
    return { name: name, avatar: src };
  }

  function ownerName() {
    var u = getUser();
    if (u && u.name) return u.name;
    var m = location.pathname.match(/\/stars\/([^\/]+)\//) || location.pathname.match(/^\/([^\/]+)\/?$/);
    return m ? m[1] : null;
  }

  /* ---------- 列表清单 ---------- */

  function extractListsFromDOM() {
    var out = [], seen = {};
    var links = document.querySelectorAll('a.Box-row[href*="/lists/"]');
    for (var i = 0; i < links.length; i++) {
      var a = links[i];
      var h3 = a.querySelector("h3");
      var cnt = a.querySelector(".color-fg-muted");
      if (!h3) continue;
      var name = h3.textContent.trim();
      if (seen[name]) continue;
      seen[name] = 1;
      // 计数只留数字（原文本如 "4 repositories"/"4 个仓库"，语言无关）
      var count = "";
      if (cnt) {
        var mNum = cnt.textContent.match(/\d+/);
        count = mNum ? mNum[0] : "";
      }
      out.push({ name: name, href: a.getAttribute("href"), count: count });
    }
    return out;
  }

  function cacheLists(lists) {
    if (!lists.length) return;
    try { sessionStorage.setItem(STORE_KEY, JSON.stringify(lists)); } catch (e) {}
  }

  function loadCachedLists() {
    try {
      var raw = sessionStorage.getItem(STORE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (e) { return []; }
  }

  function currentListName() {
    var m = location.pathname.match(/\/stars\/[^\/]+\/lists\/([^\/]+)/);
    return m ? decodeURIComponent(m[1]) : null;
  }

  /** 从列表 href 提取 slug（末段），作为语言无关的稳定标识 */
  function slugOf(href) {
    var m = (href || "").match(/\/lists\/([^\/\?#]+)/);
    return m ? decodeURIComponent(m[1]).toLowerCase() : null;
  }

  /* ---------- 侧栏 DOM ---------- */

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  /**
   * 搬运原生「列表 (N) / 排序方式 / 创建一个列表」头部行进侧栏。
   * - 是 DOM 移动（appendChild），不是复制：事件绑定、dialog 触发、
   *   Turbo 行为全部原样保留，汉化脚本改过的文本也原样保留
   * - 原节点从右上角移走，原位置自然留空，无需 CSS 隐藏
   * - 语言中性：标题取自原生 h2（Lists (4)），侧栏不产生任何新文案
   * - 选择器多候选：GitHub 改类名时逐个尝试，全失败返回 false
   *   （此时侧栏没有头部行，但预藏已被解除，右上角照常显示原生头部）
   */
  function findNativeHeader() {
    // ① 精确路径 ② frame 内任意层级 ③ 排序 details 反查头部容器。
    // 候选③是全局选择器，头部搬进侧栏后它仍会命中——必须跳过
    // 侧栏内节点，否则守卫会把侧栏里的头部当"新副本"误删
    var candidates = [
      "turbo-frame#user-profile-frame > div > div.tmp-my-3.d-flex",
      "turbo-frame#user-profile-frame .tmp-my-3.d-flex",
      "details#user-lists-sort-options",
    ];
    for (var i = 0; i < candidates.length; i++) {
      var node = document.querySelector(candidates[i]);
      if (!node) continue;
      if (node.closest("[data-sbs-sidebar]")) continue;   // 侧栏内的不是 stray
      if (node.tagName === "DETAILS") {
        var row = node.closest(".tmp-my-3");
        if (row && row.querySelector("h2")) return row;
        continue;   // 该候选失败，继续试下一个（虽然已是最后一个）
      }
      return node;
    }
    return null;
  }

  function adoptNativeHeader(wrap, prepend) {
    var row = findNativeHeader();
    if (!row) return false;
    // 理论上 findNativeHeader 已过滤侧栏内节点，此分支为保险
    if (row.classList.contains("sbs-native-header")) {
      row.remove();
      return true;
    }
    row.classList.add("sbs-native-header");
    // Turbo 重渲染会在右上角重建副本：移旧插新，保证侧栏只有一份头部
    var existing = wrap.querySelector(".sbs-native-header");
    if (existing && existing !== row) existing.remove();
    if (prepend && wrap.firstElementChild) {
      wrap.insertBefore(row, wrap.firstElementChild);   // 补搬：插到顶部
    } else {
      wrap.insertBefore(row, wrap.firstChild);          // 首挂：本来就在最前
    }
    return true;
  }

  function buildSidebar(lists) {
    var owner = ownerName();
    var cur = currentListName();

    var wrap = el("div", "sbs-sidebar");
    wrap.setAttribute("data-sbs-sidebar", "");

    // 原生头部（标题 + 排序 + 创建按钮）先入侧栏
    adoptNativeHeader(wrap);

    var h2 = wrap.querySelector(".sbs-native-header h2");

    // 首行：「全部星标」语义。文案取原版顶栏 Stars tab 的
    // <span data-content="Stars">（原版字段，汉化脚本兼容）
    var all = el("a", "sbs-sidebar-item sbs-all");
    all.href = "/" + owner + "?tab=stars";
    all.dataset.sbsFilter = "all";
    all.setAttribute("aria-label", "Stars");
    if (!cur) all.classList.add("sbs-active");

    var allName = el("span", "sbs-sidebar-name");
    // 首行文案：用户指定显示 "All Stars"
    allName.textContent = "All Stars";
    var allCount = el("span", "sbs-sidebar-count");
    // 总数：顶栏 Stars tab 的 CounterLabel 节点（实测 42）。
    // 用 querySelector 定位计数节点而非文本尾匹配——文本尾会误中
    // 其他数字。取不到再兜底 h2 的 (N)（那是列表数不是总数）
    var total = null;
    var starTab = document.querySelector('span[data-content="Stars"]');
    if (starTab) {
      var tabLink = starTab.closest("a") || starTab.closest("li") || starTab.parentElement;
      if (tabLink) {
        var counter = tabLink.querySelector("[data-component='CounterLabel']") ||
                      tabLink.querySelector(".Counter");
        if (counter) total = counter.textContent.trim().replace(/[^\d,]/g, "");
      }
    }
    if (!total && h2) {
      var mCount = h2.textContent.match(/\((\d+)\)\s*$/);
      if (mCount) total = mCount[1];
    }
    if (total) allCount.textContent = total;
    all.appendChild(allName);
    all.appendChild(allCount);
    wrap.appendChild(all);

    // 各列表（名称/链接/计数全部来自原生 DOM 文本，语言天然兼容）
    // 高亮匹配用 slug（href 末段）而非显示名：显示名「AI 工具」与
    // URL 解析名「ai-工具」可能不同，按名匹配会产生假列表项
    var curSlug = currentListName() ? currentListName().toLowerCase() : null;
    lists.forEach(function (l) {
      var item = el("a", "sbs-sidebar-item");
      item.href = l.href;
      item.dataset.sbsFilter = "list";
      item.dataset.sbsListName = l.name;
      item.dataset.sbsSlug = slugOf(l.href) || "";
      if (curSlug && item.dataset.sbsSlug === curSlug) item.classList.add("sbs-active");

      var nm = el("span", "sbs-sidebar-name", l.name);
      var ct = el("span", "sbs-sidebar-count", l.count);
      item.appendChild(nm);
      item.appendChild(ct);
      wrap.appendChild(item);
    });

    return wrap;
  }

  /* ---------- 挂载 ---------- */

  function mountSidebar(lists) {
    if (document.querySelector("[data-sbs-sidebar]")) return true;

    var sidebarHost = document.querySelector(".Layout-sidebar .h-card");
    if (!sidebarHost) return false;

    var sidebar = buildSidebar(lists);
    sidebarHost.appendChild(sidebar);      // 追加到资料卡下方 → 左上角观感
    return true;
  }

  /* ---------- 就地筛选（仅星标页） ---------- */

  var originalItems = null;

  function gridContainer() {
    return document.querySelector(
      "turbo-frame#user-starred-repos > div > div.col-lg-12");
  }

  function saveOriginal() {
    if (originalItems) return;
    var grid = gridContainer();
    if (!grid) return;
    var items = grid.querySelectorAll(":scope > " + ITEM_SEL);
    if (!items.length) return;
    originalItems = Array.prototype.slice.call(items);
  }

  function renderItems(items) {
    var grid = gridContainer();
    if (!grid) return false;
    saveOriginal();
    // 记录替换前视口相对网格的位置，替换后恢复滚动锚定，
    // 避免内容变短时浏览器回卷到页顶
    var gridTop = grid.getBoundingClientRect().top;
    var cur = grid.querySelectorAll(":scope > " + ITEM_SEL);
    for (var i = 0; i < cur.length; i++) cur[i].remove();
    var frag = document.createDocumentFragment();
    for (var j = 0; j < items.length; j++) frag.appendChild(items[j]);
    grid.appendChild(frag);
    // 仅当视口原本在网格内容区内才校正；页面顶部则不动
    var delta = grid.getBoundingClientRect().top - gridTop;
    if (Math.abs(delta) > 2 && window.scrollY > grid.offsetTop) {
      window.scrollBy(0, delta);
    }
    return true;
  }

  function loadList(list) {
    var url = list.href.indexOf("http") === 0 ? list.href : "https://github.com" + list.href;
    var slug = slugOf(list.href);

    // 二次点击秒开：条目 HTML 存 sessionStorage（首次 fetch 后写入）
    var cacheKey = "sbs-items-" + slug;
    var cachedHtml = null;
    try { cachedHtml = sessionStorage.getItem(cacheKey); } catch (e) {}
    if (cachedHtml) {
      applyFetchedItems(cachedHtml, list, url);
      return;
    }

    fetch(url, { credentials: "same-origin" })
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.text();
      })
      .then(function (html) {
        var doc = new DOMParser().parseFromString(html, "text/html");
        var nodes = doc.querySelectorAll(ITEM_SEL);
        if (!nodes.length) throw new Error("no items parsed");
        var holder = document.createElement("div");
        for (var i = 0; i < nodes.length; i++) holder.appendChild(document.importNode(nodes[i], true));
        var htmlStr = holder.innerHTML;
        try { sessionStorage.setItem(cacheKey, htmlStr); } catch (e) {}
        applyFetchedItems(htmlStr, list, url);
      })
      .catch(function (err) {
        console.warn("[sbs] 列表加载失败，回退为跳转:", err);
        location.href = url;
      });
  }

  /** 把缓存的条目 HTML 解析渲染（loadList 的共享尾部） */
  function applyFetchedItems(itemsHtml, list, url) {
    var holder = document.createElement("div");
    holder.innerHTML = itemsHtml;
    var arr = Array.prototype.slice.call(holder.querySelectorAll(ITEM_SEL));
    if (!arr.length) throw new Error("no items parsed");
    renderItems(arr);
    setPageMode(true);          // 列表视图：隐藏分页条
    history.replaceState(null, "", url);
    setActive(list.name);
  }

  /** 列表视图切换：隐藏分页条（列表内容不分页），回 Stars 时恢复 */
  function setPageMode(isList) {
    var pg = document.querySelector(
      "turbo-frame#user-starred-repos .paginate-container");
    if (pg) pg.style.display = isList ? "none" : "";
  }

  function restoreAll() {
    var owner = ownerName();
    var starsUrl = "/" + owner + "?tab=stars";
    if (originalItems && pageKind() === "stars") {
      renderItems(originalItems);
      setPageMode(false);      // 恢复分页条
      history.replaceState(null, "", starsUrl);
      setActive(null);
    } else {
      location.href = starsUrl;
    }
  }

  function setActive(name) {
    var items = document.querySelectorAll(".sbs-sidebar-item");
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var on = (name === null) ? it.dataset.sbsFilter === "all"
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
        // 侧栏存在就一律就地筛选——不再按 pageKind() 判断。
        // 此前按页面类型判断：就地筛选后 replaceState 已把 URL 变成列表页，
        // 下一次点击会被判成「列表页」而走默认跳转（整页跳原生页）。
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
    cacheLists(lists);                       // 星标页抓到就缓存
    if (!lists.length) lists = loadCachedLists();
    if (kind === "list") {
      // 列表页：只按 slug 补缺，且补的项复用缓存里的显示名（若有），
      // 杜绝「AI 工具 vs ai-工具」重复项
      var cur = currentListName();
      var curSlug = cur ? cur.toLowerCase() : null;
      var known = lists.some(function (l) {
        return slugOf(l.href) === curSlug;
      });
      if (curSlug && !known) {
        var cached = loadCachedLists();
        var match = null;
        for (var i = 0; i < cached.length; i++) {
          if (slugOf(cached[i].href) === curSlug) { match = cached[i]; break; }
        }
        lists.push(match || { name: cur, href: location.pathname, count: "" });
      }
    }

    if (mountSidebar(lists)) {
      bindEvents(document.querySelector("[data-sbs-sidebar]"));
    }
    // 预藏解除条件：头部行已搬入侧栏（右上角已空）才算完成；
    // 否则保留预藏，交给 watchLateHeader 补搬后解除——避免右上角闪现原生头部。
    // 3.5s 硬超时兜底（setTimeout 里已处理），此处只处理「已成功」的即时路径。
    var headerIn = document.querySelector(".sbs-sidebar .sbs-native-header");
    if (headerIn || !document.querySelector("details#user-lists-sort-options")) {
      document.documentElement.classList.remove("sbs-preload");
    }
  }

  /**
   * 头部行补搬：侧栏已挂载但头部行缺失（挂载早于头部渲染的时序）时，
   * 继续观察 DOM，头部行一出现立即补搬进侧栏。
   * 成功或 8 秒超时后停止。
   */
  function watchLateHeader() {
    if (document.querySelector(".sbs-sidebar .sbs-native-header")) {
      document.documentElement.classList.remove("sbs-preload");  // 已有→解除预藏
      return;
    }
    // 持久补搬：轮询（每 600ms）+ MutationObserver 双保险。
    // 不设超时上限——Turbo frame 异步替换内容的时间不可预估，
    // 而空转开销（一次 querySelector）可忽略。搬成功才停。
    var stopped = false;
    function tryAdopt() {
      if (stopped) return;
      var sidebar = document.querySelector("[data-sbs-sidebar]");
      if (!sidebar) return;   // 侧栏还没挂，等下一轮
      if (sidebar.querySelector(".sbs-native-header")) {
        stopped = true;
        document.documentElement.classList.remove("sbs-preload");
        return;
      }
      if (findNativeHeader()) {
        adoptNativeHeader(sidebar, true);   // 补搬：插到侧栏顶部
        // 补搬后回填首行总数徽章（首行可能早于头部行渲染）
        var h2 = sidebar.querySelector(".sbs-native-header h2");
        var allCount = sidebar.querySelector(".sbs-sidebar-item.sbs-all .sbs-sidebar-count");
        if (h2 && allCount && !allCount.textContent) {
          var mCount = h2.textContent.match(/\((\d+)\)\s*$/);
          if (mCount) allCount.textContent = mCount[1];
        }
        stopped = true;
        document.documentElement.classList.remove("sbs-preload");
      }
    }
    var mo2 = new MutationObserver(tryAdopt);
    if (document.documentElement) {
      mo2.observe(document.documentElement, { childList: true, subtree: true });
    }
    var poll = setInterval(function () {
      tryAdopt();
      if (stopped) { clearInterval(poll); mo2.disconnect(); }
    }, 600);
  }

  /**
   * 常驻守卫：Turbo 重渲染会用原始 HTML 在右上角重建头部行副本，
   * 任何「搬完即停」的逻辑都挡不住。此守卫永久轮询（600ms，开销=一次
   * querySelector），发现右上角新副本立即搬回侧栏顶部。
   * 侧栏不存在（非星标页）时静默等待。
   */
  function guardHeader() {
    setInterval(function () {
      var sidebar = document.querySelector("[data-sbs-sidebar]");
      if (!sidebar) return;
      var stray = findNativeHeader();
      if (stray) adoptNativeHeader(sidebar, true);
    }, 600);
  }

  // 启动即加预藏类（CSS 据此隐藏右上角原生头部/列表面板，防闪烁）；
  // boot() 挂载后移除；3.5 秒超时兜底移除，避免搬运失败时右上角永久空白
  if (document.documentElement) {
    document.documentElement.classList.add("sbs-preload");
  }
  setTimeout(function () {
    document.documentElement.classList.remove("sbs-preload");
  }, 3500);

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
  watchLateHeader();
  guardHeader();

  // MutationObserver：目标节点（头部行/侧栏挂载点）一出现立刻挂载，
  // 抢在首帧绘制之前，消除「原生头部先显示在右上角再跳到侧栏」的闪烁。
  // CSS 已用 visibility:hidden 预藏原生头部兜底（document_start 即生效）。
  var mo = new MutationObserver(function () {
    if (document.querySelector("[data-sbs-sidebar]")) {
      mo.disconnect();
      return;
    }
    // 挂载点与数据源（头部行或列表行）都就绪才挂，避免挂一半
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

  // 兜底轮询（observer 意外断开或节点动态注入时），最多 12 次 × 500ms
  var retries = 0;
  var timer = setInterval(function () {
    retries++;
    if (document.querySelector("[data-sbs-sidebar]") || retries > 12) {
      clearInterval(timer);
      mo.disconnect();
      return;
    }
    boot();
  }, 500);

  document.addEventListener("turbo:load", boot);
  document.addEventListener("turbo:frame-load", boot);
  document.addEventListener("pjax:end", boot);
})();

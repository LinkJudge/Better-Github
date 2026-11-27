(() => {
  "use strict";
  const {route, options, readOptions, applyOptions} = betterGithubStars;
  const structural = "#user-profile-frame, #user-starred-repos, #profile-lists-container, #user-list-repositories, .Layout-sidebar, .h-card, [data-tab-item='stars'], [data-content='Stars'], .col-lg-12, [data-sbs-sidebar]";
  let sidebar, links, grid, panel, header, placeholder, observer, scheduled;
  let linkState, lastStars, cacheKey, cachedLists;
  let switches = [];

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  // Reuse the two Primer small-switch glyphs. DOM construction also works on pages with Trusted Types.
  function switchIcon(className, pathData) {
    const wrapper = element("span", className);
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    for (const [key, value] of Object.entries({width: 12, height: 12, viewBox: "0 0 16 16", fill: "currentColor", "aria-hidden": "true"})) svg.setAttribute(key, value);
    const path = document.createElementNS(ns, "path");
    path.setAttribute("fill-rule", "evenodd");
    path.setAttribute("d", pathData);
    svg.append(path);
    wrapper.append(svg);
    return wrapper;
  }

  function buildSwitch(option) {
    const row = element("div", "sbs-style-row");
    const label = element("label", "sbs-style-label", option.label);
    const root = element("span", "ToggleSwitch ToggleSwitch--small sbs-style-switch");
    const status = element("span", "ToggleSwitch-status");
    status.setAttribute("aria-hidden", "true");
    status.append(element("span", "ToggleSwitch-statusOn", "On"), element("span", "ToggleSwitch-statusOff", "Off"));
    const button = element("button", "ToggleSwitch-track");
    button.type = "button";
    button.id = `better-github-${option.key}`;
    label.htmlFor = button.id;
    button.setAttribute("role", "switch");
    button.setAttribute("aria-label", option.label);
    const icons = element("span", "ToggleSwitch-icons");
    icons.append(
      switchIcon("ToggleSwitch-lineIcon", "M8 2a.75.75 0 0 1 .75.75v11.5a.75.75 0 0 1-1.5 0V2.75A.75.75 0 0 1 8 2Z"),
      switchIcon("ToggleSwitch-circleIcon", "M8 12.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9ZM8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12Z")
    );
    button.append(icons, element("span", "ToggleSwitch-knob"));
    root.append(status, button);
    row.append(label, root);
    function sync() {
      button.setAttribute("aria-checked", String(option.enabled));
      button.setAttribute("aria-pressed", String(option.enabled)); // Primer also styles this attribute.
      root.classList.toggle("ToggleSwitch--checked", option.enabled);
    }
    button.addEventListener("click", () => {
      option.enabled = !option.enabled;
      try { localStorage.setItem(option.key, option.enabled ? option.on : option.off); } catch { /* usable for this page */ }
      applyOptions();
      sync();
    });
    status.addEventListener("click", () => button.click());
    sync();
    switches.push(sync);
    return row;
  }

  function listInfo(href, owner) {
    if (typeof href !== "string" || !href) return null;
    try {
      const url = new URL(href, location.origin);
      if (url.origin !== location.origin || url.username || url.password) return null;
      const target = route(url);
      if (target?.slug && target.owner.toLowerCase() === owner.toLowerCase()) {
        return {href: url.pathname, slug: target.slug.toLowerCase()};
      }
    } catch { /* Ignore unrecognised links. */ }
    return null;
  }

  function formattedCount(text) {
    return text?.match(/\p{Nd}+(?:[,.\u00a0\u202f ]\p{Nd}+)*(?:[kKmM万亿])?\+?/u)?.[0] || "";
  }

  function readListPanel(source, owner) {
    const items = new Map();
    for (const anchor of source.querySelectorAll("a[href], button, summary, input, select, textarea, [tabindex], [contenteditable=true], [role=button], [role=checkbox], [role=switch], [role=menuitem], [role=combobox]")) {
      const info = listInfo(anchor.getAttribute("href"), owner);
      const name = anchor.querySelector("h3, h2")?.textContent.trim();
      // A new control, unknown layout or partially loaded link must stay available in GitHub's panel.
      if (!info || !name) return null;
      items.set(info.slug, {...info, name, count: formattedCount(anchor.querySelector(".color-fg-muted")?.textContent)});
    }
    return Array.from(items.values());
  }

  function selectCache(owner) {
    // An empty segment denotes a signed-out viewer; no GitHub username is empty.
    const viewer = document.querySelector('meta[name="user-login"]')?.content || "";
    const key = `sbs-lists:${viewer.toLowerCase()}:${owner.toLowerCase()}`;
    if (cacheKey === key) return;
    cacheKey = key;
    cachedLists = [];
    try {
      const saved = JSON.parse(sessionStorage.getItem(key));
      if (!Array.isArray(saved)) return;
      for (const entry of saved) {
        const info = listInfo(entry?.href, owner);
        if (info && typeof entry.name === "string" && entry.name) {
          cachedLists.push({...info, name: entry.name, count: formattedCount(String(entry.count ?? ""))});
        }
      }
    } catch { /* Empty or inaccessible cache. */ }
  }

  function storeLists(items) {
    const data = JSON.stringify(items);
    if (data === JSON.stringify(cachedLists)) return;
    cachedLists = items;
    try { sessionStorage.setItem(cacheKey, data); } catch { /* retain in-memory list */ }
  }

  function starCount(owner) {
    for (const tab of document.querySelectorAll("a[data-tab-item='stars'], a:has([data-content='Stars'])")) {
      const url = new URL(tab.href, location.origin);
      if (route(url)?.owner.toLowerCase() !== owner.toLowerCase()) continue;
      const counter = tab.querySelector("[data-component='CounterLabel'], .Counter");
      const count = formattedCount(counter?.title) || formattedCount(counter?.textContent);
      if (count) return count;
    }
    return "";
  }

  function updateLinks(current, items, frame) {
    const allHref = lastStars?.owner === current.owner ? lastStars.href : `/${current.owner}?tab=stars`;
    const all = {name: "All Stars", count: starCount(current.owner), href: allHref, slug: null};
    const active = current.slug?.toLowerCase() ?? null;
    let rows = [all, ...items];
    if (active && !items.some(item => item.slug === active)) {
      const title = frame.querySelector(".position-relative h1, h1");
      rows.push({name: title?.textContent.trim() || current.slug, href: location.pathname, slug: active, count: ""});
    }
    const state = JSON.stringify([rows, active]);
    if (linkState === state) return;
    linkState = state;
    const focused = links.contains(document.activeElement) ? document.activeElement.closest("a")?.href : null;
    links.replaceChildren(...rows.map(item => {
      const a = element("a", item.slug === null ? "sbs-sidebar-item sbs-all" : "sbs-sidebar-item");
      a.href = item.href;
      a.dataset.turbo = "true";
      a.dataset.turboFrame = "user-profile-frame";
      a.dataset.turboAction = "advance";
      if (item.slug === active) {
        a.classList.add("sbs-active");
        a.setAttribute("aria-current", "page");
      }
      a.append(element("span", "sbs-sidebar-name", item.name));
      if (item.count) a.append(element("span", "sbs-sidebar-count", item.count));
      return a;
    }));
    if (focused) [...links.children].find(link => link.href === focused)?.focus({preventScroll: true});
  }

  function restoreHeader() {
    if (placeholder?.isConnected && header) placeholder.replaceWith(header);
    else { placeholder?.remove(); header?.remove(); }
    header?.classList.remove("sbs-native-header");
    placeholder = header = null;
  }

  function moveHeader(source) {
    if (header && (!placeholder?.isConnected || placeholder.parentElement !== source?.parentElement)) restoreHeader();
    const row = source?.previousElementSibling;
    if (!row?.matches(".d-flex") || !row.querySelector(":scope > h2") || !row.querySelector("#user-lists-sort-options, button, [data-show-dialog-id]")) return;
    if (header) restoreHeader();
    header = row;
    placeholder = document.createComment("Better Github Lists");
    row.before(placeholder);
    row.classList.add("sbs-native-header");
    sidebar.prepend(row);
  }

  function removeSidebar() {
    restoreHeader();
    panel?.classList.remove("sbs-lists-replaced");
    sidebar?.remove();
    sidebar = panel = links = linkState = null;
    switches = [];
  }

  function markGrid(next) {
    if (grid !== next) {
      grid?.classList.remove("sbs-grid");
      grid?.querySelectorAll(":scope > .sbs-repo").forEach(row => row.classList.remove("sbs-repo"));
    }
    grid = next;
    if (!grid) return;
    grid.classList.add("sbs-grid");
    for (const row of grid.children) {
      row.classList.toggle("sbs-repo", row.matches("div.col-12") && !!row.querySelector("h3 a[href], h2.h3 a[href]"));
    }
  }

  function reset() {
    observer?.disconnect();
    observer = null;
    clearTimeout(scheduled);
    scheduled = null;
    removeSidebar();
    markGrid(null);
    const root = document.documentElement;
    root?.classList.remove("sbs-stars-page", "sbs-plain", "sbs-single");
    if (root) delete root.dataset.sbsVer;
  }

  function refresh() {
    clearTimeout(scheduled);
    scheduled = null;
    const current = route();
    if (!current || !document.documentElement) { reset(); return; }
    if (!observer) {
      observer = new MutationObserver(records => {
        for (const record of records) {
          const target = record.target;
          if (sidebar?.contains(target)) continue;
          if (panel?.contains(target) || target === grid || target.parentElement?.closest("a[data-tab-item='stars']") ||
              [...record.addedNodes, ...record.removedNodes].some(node => node.nodeType === 1 &&
                (node.matches(structural) || node.querySelector(structural)))) {
            schedule();
            break;
          }
        }
      });
      observer.observe(document.documentElement, {childList: true, subtree: true, characterData: true});
    }
    const frame = document.getElementById("user-profile-frame");
    const source = !current.slug && frame?.querySelector("#profile-lists-container");
    const repos = frame?.querySelector(current.slug ? "#user-list-repositories, :scope > div > div.border-top.tmp-mt-5" : "#user-starred-repos");
    if (!frame || (!source && !repos)) {
      removeSidebar();
      markGrid(null);
      document.documentElement.classList.remove("sbs-stars-page", "sbs-plain", "sbs-single");
      delete document.documentElement.dataset.sbsVer;
      return;
    }
    document.documentElement.classList.add("sbs-stars-page");
    applyOptions();
    const version = globalThis.chrome?.runtime?.getManifest?.().version;
    if (version) document.documentElement.dataset.sbsVer = version;
    markGrid(current.slug ? repos : repos?.querySelector(":scope > div > .col-lg-12"));
    const host = document.querySelector(".Layout-sidebar .h-card");
    if (!host) { removeSidebar(); return; }
    if (sidebar?.parentElement !== host) {
      removeSidebar();
      sidebar = element("section", "sbs-sidebar");
      sidebar.dataset.sbsSidebar = "";
      links = element("nav", "sbs-sidebar-links");
      links.setAttribute("aria-label", "Stars lists");
      sidebar.append(links, ...options.map(buildSwitch));
      host.append(sidebar);
    }
    if (!current.slug) lastStars = {owner: current.owner, href: location.pathname + location.search};
    selectCache(current.owner);
    if (panel !== source) { panel?.classList.remove("sbs-lists-replaced"); panel = source || null; }
    const items = panel ? readListPanel(panel, current.owner) : null;
    if (items) storeLists(items);
    updateLinks(current, items ?? (current.slug ? cachedLists : []), frame);
    panel?.classList.toggle("sbs-lists-replaced", !!items?.length);
    moveHeader(items ? panel : null);
  }

  function schedule() {
    if (!scheduled) scheduled = setTimeout(refresh, 0);
  }

  function navigate() {
    if (!route()) { reset(); return; }
    readOptions();
    refresh();
    switches.forEach(sync => sync());
  }

  for (const event of ["DOMContentLoaded", "turbo:load", "turbo:render", "turbo:frame-load", "pjax:end"]) {
    document.addEventListener(event, navigate);
  }
  document.addEventListener("turbo:before-cache", reset);
  document.addEventListener("turbo:before-frame-render", event => {
    if (event.target.id === "user-profile-frame") restoreHeader();
  });
  window.addEventListener("popstate", navigate);
  window.addEventListener("pageshow", navigate);
  window.addEventListener("storage", event => {
    if (sidebar && (!event.key || options.some(option => option.key === event.key))) navigate();
  });
  navigate();
})();

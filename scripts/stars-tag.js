/* Both content scripts share the extension's isolated world. */
const betterGithubStars = (() => {
  "use strict";
  const profilePath = /^\/([\w-]+)\/?$/;
  const listPath = /^\/stars\/([\w-]+)\/lists\/([^/]+)\/?$/;

  function route(url = location) {
    const list = url.pathname.match(listPath);
    if (list) {
      try {
        return {owner: list[1], slug: decodeURIComponent(list[2])};
      } catch { return null; }
    }
    const profile = url.pathname.match(profilePath);
    if (profile && new URLSearchParams(url.search).get("tab") === "stars") {
      return {owner: profile[1], slug: null};
    }
    return null;
  }

  const options = [
    {label: "Card Style", key: "sbs-style", on: "card", off: "plain", className: "sbs-plain"},
    {label: "Two Columns", key: "sbs-cols", on: "double", off: "single", className: "sbs-single"}
  ];

  function readOptions() {
    for (const option of options) {
      try { option.enabled = localStorage.getItem(option.key) === option.on; }
      catch { option.enabled ??= false; }
    }
  }

  function applyOptions() {
    for (const option of options) {
      document.documentElement.classList.toggle(option.className, !option.enabled);
    }
  }

  return {route, options, readOptions, applyOptions};
})();

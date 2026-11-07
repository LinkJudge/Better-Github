/**
 * stars-tag.js — 检测 GitHub 星标页并给 <html> 打标记
 *
 * 为什么打在 html（documentElement）而不是 body 上：
 * 1. 消除首屏闪烁（FOUC）：本脚本以 run_at: document_start 注入，
 *    此时 <html> 已存在而 <body> 尚未解析。标记必须在任何内容
 *    渲染之前就位，否则用户会先看到一瞬间的原版页面。
 * 2. 跨越 Turbo 导航存活：GitHub 翻页/切换 tab 走 Turbo，
 *    会整体替换 <body>（打在 body 上的标记随之丢失），但 <html>
 *    元素全程保留，标记不丢，美化样式不会在翻页后失效。
 *
 * 摘标记时机：从星标页导航到其他 GitHub 页面时，由 turbo:load /
 * turbo:frame-load / pjax:end 事件重新判定并摘除。
 */
(function () {
  "use strict";

  var FLAG = "sbs-stars-page";

  function isStars() {
    try {
      // 星标页（?tab=stars）或列表页（/stars/<user>/lists/<name>）都打标记，
      // 否则直接打开/刷新列表页 URL 时侧栏与卡片样式全部失效
      if (new URLSearchParams(location.search).get("tab") === "stars") return true;
      return /^\/stars\/[^\/]+\/lists\//.test(location.pathname);
    } catch (e) {
      return false;
    }
  }

  function tag() {
    var root = document.documentElement;
    if (root) {
      root.classList.toggle(FLAG, isStars());
    }
  }

  // document_start：<html> 已存在，立刻打标记（消除首屏闪烁的关键）
  tag();

  // 保险：万一极早执行时 documentElement 为空，DOM 就绪后补打
  document.addEventListener("DOMContentLoaded", tag);

  // Turbo / pjax 导航后重新判定（换页离开星标页时摘掉标记）
  document.addEventListener("turbo:load", tag);
  document.addEventListener("turbo:frame-load", tag);
  document.addEventListener("pjax:end", tag);
})();

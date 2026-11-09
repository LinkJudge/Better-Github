# Better Github

Chrome extension that beautifies GitHub. Currently: the Stars page.

- Card grid layout for starred repos (two columns, toggleable)
- Collections sidebar: avatar, All Stars + your Lists with counts
- Click a list to filter in place (no page reload)
- Native Lists / Sort / Create list controls kept, moved into the sidebar
- Two switches in the sidebar: **Card Style** (cards ↔ native rows) and **Two Columns** (two ↔ single), state remembered
- Native GitHub look (Primer colors, 6px radius), light/dark aware

## Install

1. Download the zip from Releases and unzip
2. Open `chrome://extensions`, enable Developer mode
3. Load the unzipped folder

Works in any Chromium browser (Chrome / Edge / Brave / Opera).

## Scope

Only the Stars page (`github.com/<user>?tab=stars` and list pages) is affected. More pages coming.

## Notes

Built against GitHub's current page markup. If GitHub redesigns those pages,
parts of the extension may stop working until it is updated.

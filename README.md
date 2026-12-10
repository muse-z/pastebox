# PasteBox

English | [简体中文](README.zh-CN.md)

PasteBox is a clipboard history for macOS. It lives in the menu bar and keeps the text, links, pictures and files you copy. Press `⌘⇧V` and a panel opens next to the pointer; pick an item with the keyboard, press Return, and it is pasted into the app you were using.

Built with [nsh](https://nsh.dev); its interaction follows PasteNow. The interface is in Chinese.

- [Install](#install)
- [First steps](#first-steps)
- [Everyday use](#everyday-use)
- [Shortcuts](#shortcuts)
- [Favorites and collections](#favorites-and-collections)
- [Settings](#settings)
- [Privacy and data](#privacy-and-data)
- [Updating and uninstalling](#updating-and-uninstalling)
- [Troubleshooting](#troubleshooting)
- [Development and releases](#development-and-releases)

## Install

Requires a Mac with Apple silicon (M series).

1. Download `PasteBox-<version>-macos-aarch64.tar.gz` from [Releases](https://github.com/muse-z/pastebox/releases/latest) and double-click it to unpack.
2. Drag `PasteBox.app` into the Applications folder.
3. PasteBox is not notarized by Apple, so macOS blocks it the first time. Remove the download mark in Terminal, then open it:

   ```bash
   xattr -dr com.apple.quarantine /Applications/PasteBox.app
   ```

   Or double-click it once, and when it is blocked, click **Open Anyway** at the bottom of **System Settings → Privacy & Security**.

Once open, PasteBox shows only a clipboard icon in the menu bar; it has no Dock icon.

## First steps

1. **Allow automatic pasting.** After you pick an item, PasteBox switches back to your app and presses `⌘V` for you, which needs the Accessibility permission. Turn PasteBox on in **System Settings → Privacy & Security → Accessibility** (the menu bar icon's 授予辅助功能权限… item opens it). Without the permission, the item is still put on the clipboard; you press `⌘V` yourself.
2. **Launch at login.** Check 开机时启动 in the menu bar icon's menu. Otherwise, what you copy after a restart and before you open PasteBox is not recorded.
3. **Try it.** Copy some text, press `⌘⇧V` in any text field, press Return: it is pasted.

## Everyday use

**Open the panel.** Press `⌘⇧V` in any app. The panel opens next to the pointer, flipping to the other side near a screen edge. Press it again or press `Esc` to close it. The menu bar icon's 打开剪贴板历史 item opens it too.

**Pick and paste.** `↑` `↓` select, `↩` pastes into the app you were in. `⌘1`–`⌘9` paste items 1–9 directly. To copy without pasting, use `⌘↩` or `⌘C`.

**Preview.** Long text and pictures that do not fit their row show in full beside the panel when selected; `Space` turns the preview on or off for any item.

**Search.** With the panel open, press `F` and type. Separate words with spaces: an item matches only when it has all of them, in any order. Search looks in titles, text, file names and the app an item came from. `Esc` leaves the search.

**Select several.** `⇧↑` `⇧↓`, or Shift-click, selects several items. Then:

- `↩` pastes them as one text, one item per line
- the right-click menu joins them as a dash list (`- `) or a numbered list (`1. `)
- `⌘S` puts them all in a collection, `⌘⌫` deletes them all

**Work with an item.**

- `⌘T` gives it a title, such as "weekly report opening"; the list shows the title, and search finds it
- `⌘E` edits its text; `⌘↩` saves
- `⌘⇧S` saves the text or picture to Downloads
- for a file, the right-click menu shows it in Finder or copies its full path
- `⌘⌫` deletes it; `⌘Z` brings it back

**Plain text.** `⌥↩` pastes as plain text: trailing spaces on each line and blank lines at the start and end are removed. Without opening the panel, `⌃⌥⌘V` pastes the newest item as plain text into the current app.

**Three views**, switched at the panel's bottom left:

| View | Good for |
| --- | --- |
| Compact list | Seeing the most items: one line of text with its length and age |
| Rich list | The icon of the app each item came from, and thumbnails for pictures |
| Grid | Two columns of tiles, for finding screenshots and pictures |

The bottom of the panel suggests a few shortcuts you have not used yet; one used three times makes way for the next.

## Shortcuts

**Anywhere**

| Keys | Action |
| --- | --- |
| `⌘⇧V` | Open or close the panel |
| `⌃⌥⌘V` | Paste the newest item as plain text |
| `⌃⌥⌘P` | Pause or resume recording |

**In the panel**

| Keys | Action |
| --- | --- |
| `↑` `↓` | Select |
| `⌘↑` `⌘↓` | First / last item |
| `↩` | Paste |
| `⌥↩` | Paste as plain text (the original, when plain text is the default) |
| `⌘↩` `⌘C` | Copy without pasting |
| `⌘1`–`⌘9` | Paste item 1–9 |
| `Space` | Preview on or off |
| `F` `⌘F` | Search |
| `←` `→` `⇥` | Switch tab |
| `⌘←` `⌘→` | First / last tab |
| `⇧↑` `⇧↓` | Select several |
| `⌘P` | Favorite or unfavorite |
| `⌘S` | Put in a collection |
| `⌘T` | Title |
| `⌘E` | Edit text |
| `⌘N` | New snippet |
| `⌘⇧S` | Save to Downloads |
| `⌘⌫` | Delete |
| `⌘Z` | Undo delete |
| `⌥↑` `⌥↓` | Move the item up or down in a collection |
| `⌥←` `⌥→` | Move the current tab (收藏 or a collection) left or right |
| `Esc` | Step back: preview, selection, search, then close the panel |

## Favorites and collections

The tabs at the top are 全部 (all), 收藏 (favorites) and the collections you make.

- **Favorites.** Press `⌘P` on an item; a star appears beside it. Favoriting only marks an item; it does not move it to the top.
- **Collections.** Click `+` at the top right → 新建收藏夹… (new collection). Put items in with `⌘S` or the right-click menu. You set the order inside a collection with `⌥↑` `⌥↓`. Right-click a tab to rename it or move it left or right (`⌥←` `⌥→`); this works for 收藏 too. Deleting a collection keeps its items; 收藏 cannot be deleted.
- **Snippets.** Click `+` → 新建文本片段… (new snippet), or press `⌘N`, and write text you reuse, such as a reply template. While a collection is shown, the new snippet goes into it.

Favorites and items in collections are never removed by the 300-item limit, by clearing the history or by automatic cleanup.

## Settings

**The gear at the panel's bottom right**

| Setting | What it does |
| --- | --- |
| 透明度 Opacity | Opaque shows a frosted panel; lower values let the windows behind show through |
| 默认以纯文本粘贴 Paste as plain text by default | `↩` pastes plain text and `⌥↩` the original |
| 打开面板时 When the panel opens | Keep the last state / go to the top when something new was copied (default) / always go to the top |
| 自动清理历史 Clear history automatically | Never (default), or items older than 1 day, 1 week, 1 month or 3 months |
| 不记录的 App Excluded apps | The apps you excluded; click one to record it again |
| 显示快捷键提示 / 从头再教一遍快捷键 | Show the shortcut hints / start them over |

**The menu bar icon**: paste the newest item as plain text, pause recording, paste after choosing, launch at login, grant the Accessibility permission, check for updates, clear the history (keeping favorites and collections), quit.

## Privacy and data

- **No passwords.** Copies from 1Password, Bitwarden, LastPass, Dashlane, Enpass, Keychain Access and the Passwords app are skipped, and so is anything another app marks as concealed on the clipboard.
- **Exclude an app.** Right-click an item that came from it and choose 不再记录来自「…」的内容 (stop recording this app).
- **Stays on your Mac.** The history is never uploaded. The only network use is checking GitHub for a new version.
- **Plain text only.** Formatted text is kept as its text, without fonts or colors.
- **Where it is.** `~/Library/Application Support/dev.local.pastebox/`, pictures in its `images/` folder. Up to 300 items are kept; beyond that the oldest item that is not a favorite or in a collection goes.

## Updating and uninstalling

**Updating.** PasteBox checks [Releases](https://github.com/muse-z/pastebox/releases) when it starts and every 6 hours. A new version downloads in the background and replaces the app when PasteBox quits; the next start opens it. Once it is downloaded, the menu bar shows 重启以更新到 x.x.x (restart to update) to update at once; 检查更新… checks by hand.

**Uninstalling.** Choose 退出 PasteBox (quit) in the menu bar icon's menu, then delete the app and its data:

```bash
rm -rf /Applications/PasteBox.app ~/Library/Application\ Support/dev.local.pastebox
```

Then remove PasteBox from **System Settings → Privacy & Security → Accessibility**.

## Troubleshooting

**`⌘⇧V` does nothing**

Check that the PasteBox icon is in the menu bar; if not, open PasteBox from Applications. If the icon is there, another app probably uses `⌘⇧V` too, often another clipboard tool (PasteNow, Meso, Raycast). Turn off or change its shortcut, or quit it. Meanwhile the menu bar icon's 打开剪贴板历史 item opens the panel.

**The item is copied but not pasted**

The Accessibility permission is off or no longer valid. Check PasteBox in **System Settings → Privacy & Security → Accessibility**; if it is on and still does not work, remove PasteBox from the list (`-`), add it again (`+`), then quit and reopen PasteBox.

**An update asks for the Accessibility permission again**

macOS remembers the permission by the app's signature. Versions from Releases share one certificate, so updates keep it. If you change the code and package it with `nsh package` yourself, the signature changes and the permission is lost; add PasteBox again as above.

**Something I copied is missing**

Check whether 暂停记录 (pause recording) is checked in the menu bar icon's menu, and whether the app is under 不记录的 App (excluded apps). Copies from password managers are not recorded.

## Development and releases

Needs [nsh](https://nsh.dev); releasing also needs Node.js and the [GitHub CLI](https://cli.github.com) (`gh`), logged in.

```bash
nsh run . --target macos   # develop with hot reload
nsh check                  # type check
nsh test                   # tests
./scripts/install.sh       # package, sign, install to /Applications and start
./scripts/release.sh 1.2.0 "What changed"  # publish a version; installed copies update to it
```

`scripts/release.sh` checks the working tree is clean and on `main`; sets the version in `nsh.json` and raises the build number; runs the checks and tests; packages and signs the app; writes the signed update manifest; commits, tags `v<version>` and pushes; creates the GitHub release; and installs it here. Set `PASTEBOX_SKIP_INSTALL=1` to skip the local install, to test that an installed copy updates itself.

**Code**

| File | What it holds |
| --- | --- |
| `App.tsx` | The panel, the preview bubble, the menu bar icon, the shortcuts |
| `store.ts` | History, collections, settings, the clipboard monitor, search |
| `paste.ts` | The long-running helper process: reads the pointer and the front app, switches back and presses `⌘V`, gets the source app's icon |
| `images.ts` | Saving and deleting pictures, saving to Downloads |
| `updates.ts` | Checking for and installing updates from GitHub Releases |
| `place.ts` | Where the panel opens next to the pointer |
| `scripts/check-helper.mjs` | Runs the helper script as the app builds it, so a syntax error fails before packaging |
| `assets/icon.svg` | The app icon's source; `assets/icon.png` is it rendered at 1024×1024 |

**Signing and keys.** Both stay on the publisher's Mac, never in the repository.

- The code signing certificate "PasteBox Local Signing", in the keychain `~/Library/Keychains/pastebox-signing.keychain-db`. It keeps every version's signature the same, so updates keep the Accessibility permission. Without it, `install.sh` falls back to an ad hoc signature and says so, and `release.sh` refuses to publish.
- The update signing key `~/Library/Application Support/pastebox-signing/update.secret`, matching `updater.publicKey` in `nsh.json`. The app accepts only update manifests signed with it. Never commit or share it.

# PasteBox

English | [简体中文](README.zh-CN.md)

PasteBox is a clipboard history for macOS. It lives in the menu bar and keeps the text, links, pictures and files you copy. Press `⌘⇧V` and a panel opens next to the pointer; pick an item with the keyboard, press Return, and it is pasted into the app you were using.

Built with [nsh](https://nsh.dev); its interaction follows PasteNow. The interface is in Chinese.

- [Install](#install)
- [First steps](#first-steps)
- [Everyday use](#everyday-use)
- [Shortcuts](#shortcuts)
- [Favorites and collections](#favorites-and-collections)
- [AI polishing](#ai-polishing)
- [Settings](#settings)
- [Privacy and data](#privacy-and-data)
- [Updating and uninstalling](#updating-and-uninstalling)
- [Troubleshooting](#troubleshooting)
- [Development and releases](#development-and-releases)
- [Changelog](#changelog)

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
| `⌘R` | AI polishing |
| `⌘,` | Open the settings |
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

## AI polishing

When you want a chat message to read better, an AI on your Mac can rewrite it and you paste the result straight away.

1. Copy what you wrote, open the panel with `⌘⇧V`, select it and press `⌘R` (or right-click → AI 润色).
2. The top of the panel shows four styles: 更得体 (more polite), 更简洁 (shorter), 更口语 (more casual) and 英文 (English). `←` `→` switch the style and rewrite at once.
3. When the result is in, `↩` pastes it, `⌘C` only copies it and `Esc` goes back to the list. The bottom line names the tool, the model and the time it took, such as `claude · haiku · 3.1 秒`.

The rewrite is kept as a new item; the original stays as it was.

Switching styles shows a rewrite done in the last day with the same settings at once, from a cache; the bottom line says 缓存 (cached) and gives the time it took then. `⌘R` asks the AI again. Another tool, model or prompt does not use the old ones.

PasteBox has no AI of its own and asks for no API key: it runs an AI command-line tool that is installed and signed in on your Mac. Choose which in the settings (`⌘,`) under AI 润色:

| Tool | Command |
| --- | --- |
| Claude Code (default, haiku) | `claude` |
| OpenAI Codex | `codex` |
| Gemini CLI | `gemini` |
| WorkBuddy / CodeBuddy | `codebuddy` |
| Qwen Code, Cursor CLI, GitHub Copilot CLI, opencode, pi, Kimi CLI, iFlow CLI, Factory Droid, Amp, Goose, Crush, Ollama, llm, AIChat | Their own commands |

The settings list the tools found on your Mac and fold the others away. Claude Code, Codex and pi are tested; the others have default command lines from their documentation, and you can change any of them under 命令 (command). A command line can use `{system}` (the prompt), `{message}` (the text), `{prompt}` (both together) and `{model}`; with none of the text placeholders, the text goes to the tool's standard input. 自定义命令 (custom command) runs any tool that is not in the list, such as `ollama run qwen3`.

Each style's prompt can be edited in the settings; clear it or press 恢复默认 to go back to the default. 试一下 (try it) rewrites a sample sentence with the current settings, to check the tool and the prompt work.

An app opened from Finder does not get your terminal's PATH and environment. The first time it polishes, PasteBox asks your zsh where the tools are and reads its environment (API keys, for example), only to run those tools.

## Settings

Press `⌘,`, or click the gear at the panel's bottom right → 设置…, to open the settings window.

| Section | What is in it |
| --- | --- |
| 通用 General | Paste after choosing, paste as plain text by default, move a pasted clip to the top, launch at login, the Accessibility permission; what the panel shows when it opens, the view, the opacity; the shortcut hints |
| 记录 Recording | Pause recording; automatic cleanup (never, or items unused for 1 day, 1 week, 1 month or 3 months); excluded apps, each of which can be recorded again |
| AI 润色 AI polishing | Which AI tool, its model and command line; each style's prompt; try it |

**The gear menu** keeps a few quick items: opacity, paste as plain text by default, show the shortcut hints.

**The menu bar icon**: paste the newest item as plain text, pause recording, paste after choosing, launch at login, grant the Accessibility permission, settings, check for updates, clear the history (keeping favorites and collections), quit.

## Privacy and data

- **No passwords.** Copies from 1Password, Bitwarden, LastPass, Dashlane, Enpass, Keychain Access and the Passwords app are skipped, and so is anything another app marks as concealed on the clipboard.
- **Exclude an app.** Right-click an item that came from it and choose 不再记录来自「…」的内容 (stop recording this app).
- **Stays on your Mac.** The history is never uploaded. PasteBox's own only network use is checking GitHub for a new version.
- **AI polishing.** Only when you press `⌘R` does the selected item go to the AI tool you chose, which sends it to its provider. Nothing is sent otherwise.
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

Check whether 暂停记录 (pause recording) is checked in the menu bar icon's menu, and whether the app is under settings → 记录 → 不记录的 App (excluded apps). Copies from password managers are not recorded.

**AI polishing says it cannot find a tool, or fails**

First check in Terminal that the tool works and is signed in (`claude`, `codex login`, ...). Then press 重新检测 (look again) in settings → AI 润色, and 试一下 (try it) to see the exact error. If the command line's options are wrong for your version, change them under 命令 (command).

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
| `App.tsx` | The panel, the preview bubble, the AI polishing view, the menu bar icon, the shortcuts |
| `Settings.tsx` | The settings window |
| `ai.ts` | AI polishing: the AI command-line tools' default command lines, the prompts, finding the tools, running one and reading its output |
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

## Changelog

**1.1.6** (2026-12-16)

- Fixed: PasteBox sometimes ended unexpectedly after sitting idle for a while. The cause was in nsh, the framework underneath, and is fixed in nsh 0.10.0.

**1.1.5** (2026-12-15)

- Fixed: with an app full screen on another display, Enter sometimes pasted into that app instead of the one you were typing in.
- Fixed: opening the panel and pressing Enter twice in a row sometimes did not paste the second time.
- New setting "Move a pasted clip to the top" (on by default): a clip you use becomes the first in All again; the order inside a collection does not change.
- Going to a tab now shows it from the top.

**1.1.4** (2026-12-14)

- New: if PasteBox ends unexpectedly, it opens again by itself within a few seconds, so your clipboard keeps being recorded. Quitting it yourself works as before.

**1.1.3** (2026-12-12)

- Fixed: after Enter, the clip was sometimes pasted into the app of the previous paste, or into another window, most often with several displays. It now goes to the app and window you were typing in when the panel opened.

**1.1.2** (2026-12-10)

- New: AI polishing. Select a clip and press `⌘R` to have an AI command line tool you are signed in to on this Mac rewrite it: more polite, shorter, more casual, or in English. Results are kept for a day.
- New: a settings window (`⌘,`) with General, Recording and AI polishing.
- The favorites tab and collections can be renamed and moved (`⌥←` `⌥→`).
- Clips with a title show both the title and the content.
- A new app icon.

**1.1.1** (2026-12-09)

- The panel opens with `⌘⇧V` again.
- The README is now a user guide in English and Chinese.

**1.1.0** (2026-12-09)

- A card panel: compact list, rich list and grid views, with adjustable opacity.
- Favorites and your own collections, ordered by hand.
- Search, Space to preview, pasting several clips as one, undoing a delete.
- Editing text, titles for clips, new text snippets.
- Shows the app each clip came from; skips password managers, and any app you exclude.
- Automatic cleanup, launch at login, plain text paste.
- Updates itself from GitHub Releases.

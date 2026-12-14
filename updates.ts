import { signal } from "nsh";
import { restartOnCrash, stopRestartOnCrash } from "./restart";
import { checkForUpdate, downloadUpdate, installAndRestart, installOnQuit, promptForUpdate } from "nsh/updater";

/** How often the app looks for a new release on GitHub while it runs. */
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

/** The version downloaded and waiting to replace the app when it quits; `null` when there is none. */
export const pendingUpdate = signal<string | null>(null);

/**
 * Looks for a newer release, downloads it in the background and has it replace the app when it quits,
 * so a paste is never interrupted by a restart. Quiet: failures are only logged.
 */
async function checkQuietly(): Promise<void> {
  try {
    const found = await checkForUpdate();
    if (!found || pendingUpdate() === found.version) return;
    if (!found.canInstall) {
      console.info(`PasteBox: ${found.version} is out, but this copy cannot replace itself`);
      return;
    }
    await downloadUpdate();
    await installOnQuit();
    pendingUpdate.set(found.version);
    console.info(`PasteBox: ${found.version} downloaded; it installs when PasteBox quits`);
  } catch (e) {
    console.warn("PasteBox: update check failed", e);
  }
}

/** Starts the checks: one shortly after launch, then every few hours. */
export function startUpdateChecks(): void {
  setTimeout(() => void checkQuietly(), 10_000);
  setInterval(() => void checkQuietly(), CHECK_EVERY_MS);
}

/** The tray's "检查更新…": the system's dialog, which says when it is up to date. */
export function checkNow(): void {
  void promptForUpdate().catch((e) => console.warn("PasteBox: update check failed", e));
}

/** The tray's "重启以更新到 x": installs the downloaded version now. */
export function restartToUpdate(): void {
  // The new version must not be opened while it is being put in place.
  stopRestartOnCrash();
  void installAndRestart().catch((e) => {
    console.warn("PasteBox: could not install the update", e);
    restartOnCrash();
  });
}

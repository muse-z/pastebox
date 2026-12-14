import process, { spawn } from "process";

/**
 * A shell script that outlives the app: it waits for the app (its parent) to end and opens it again.
 * The app ends the script before it quits by itself, so only an unexpected end (a crash) gets here.
 * It does nothing for a copy that is not an app bundle (`nsh run`), and it does not open an app that
 * ended within a minute of starting, so a crash at launch cannot repeat without end.
 * `$1` is the log file, when there is one. The first line names the script for `pkill -f` (install.sh).
 */
const WATCH = `# pastebox-watch
exec >/dev/null 2>&1
app=$PPID
exe=$(ps -o comm= -p $app)
bundle=\${exe%/Contents/MacOS/*}
[[ $bundle == *.app ]] || exit 0
while kill -0 $app; do sleep 2; done
(( SECONDS >= 60 )) || exit 0
[[ -n $1 ]] && print -r -- "$(date -u '+%Y-%m-%dT%H:%M:%SZ') WARN  PasteBox: ended unexpectedly; opening it again" >> $1
open -g $bundle
`;

let watcher: ReturnType<typeof spawn> | undefined;

/** Has the app opened again when it ends unexpectedly. Call `stopRestartOnCrash` before quitting. */
export function restartOnCrash(): void {
  if (watcher || process.platform !== "macos") return;
  try {
    watcher = spawn("/bin/zsh", ["-c", WATCH, "pastebox-watch", process.logFile ?? ""]);
  } catch (e) {
    console.warn("PasteBox: cannot watch for a crash", e);
  }
}

/** Ends the watching, so that the quit that follows is not taken for a crash. */
export function stopRestartOnCrash(): void {
  watcher?.kill();
  watcher = undefined;
}

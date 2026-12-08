// The snapshot test of FR-127160-16 (row P11 of #127160): a view's first tree as the TUI's own painter paints it, so a
// plugin's test can keep that text as a snapshot file.

/** The view that `paintView` paints, and its size. */
export interface PaintOptions {
  /** The id of the view in the plugin's manifest. */
  view: string;
  /** The width of the view, in cells. */
  columns: number;
  /** The most rows that the text has. */
  rows: number;
  /** The Muse Code command; `muse` on the PATH when not given. */
  command?: string;
}

/**
 * Paints the first tree of a view of the plugin in `dir` with the TUI's own painter, and gives its text. It runs
 * `muse plugins render`, so the text has one line for each painted row and no blanks at the ends of lines. That command
 * is in Meta builds with the `tui_plugins` gate on. When the view gives no tree, when the host refuses the tree or when
 * the command fails, it rejects with the command's reason, and a refused tree's fallback follows the reason. The test's
 * own time limit bounds the wait.
 *
 * ```ts
 * expect(await paintView(".", { view: "builds", columns: 40, rows: 12 })).toMatchFileSnapshot("snapshots/builds.txt");
 * ```
 */
export async function paintView(dir: string, options: PaintOptions): Promise<string> {
  // The text and the failures of `muse plugins render` are FR-127575-1 of spec 79509.
  // A dynamic import keeps the import graph of the server's entry free of Node's modules.
  const { execFile } = await import("node:child_process");
  const args = ["plugins", "render", dir, "--view", options.view, "--columns", String(options.columns), "--rows", String(options.rows)];
  return new Promise((resolve, reject) => {
    execFile(options.command ?? "muse", args, { encoding: "utf8" }, (error, stdout, stderr) => {
      if (error) reject(new Error(stderr.trim() || error.message, { cause: error }));
      else resolve(stdout);
    });
  });
}

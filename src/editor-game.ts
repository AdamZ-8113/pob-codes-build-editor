export type EditorGame = "poe1" | "poe2";

export function editorGame(value: unknown): EditorGame | undefined {
  return value === "poe1" || value === "poe2" ? value : undefined;
}

export function gameFromBuildXml(xml: string): EditorGame {
  // Read only the document element. A build name, comment or Notes section
  // can contain the other game's name.
  const root = /^\s*(?:(?:<\?[\s\S]*?\?>|<!--[\s\S]*?-->)\s*)*<(PathOfBuilding2?)(?=[\s/>])/.exec(xml);
  if (!root) throw new Error("Unrecognized Path of Building XML.");
  return root[1] === "PathOfBuilding2" ? "poe2" : "poe1";
}

const preferenceKey = "browserpob.game";

export function preferredGame(): EditorGame {
  try { return editorGame(localStorage.getItem(preferenceKey)) ?? "poe1"; }
  catch { return "poe1"; }
}

export function rememberGame(game: EditorGame) {
  try { localStorage.setItem(preferenceKey, game); }
  catch { /* History state still selects the game for this tab. */ }
}

import assert from "node:assert/strict";
import test from "node:test";
import { editorGame, gameFromBuildXml } from "../../src/editor-game.ts";

test("launch selects the XML document's game even with a declaration or comments", () => {
  assert.equal(gameFromBuildXml('\uFEFF<?xml version="1.0"?>\n<!-- <PathOfBuilding2/> --><PathOfBuilding><Notes>PathOfBuilding2</Notes></PathOfBuilding>'), "poe1");
  assert.equal(gameFromBuildXml('<PathOfBuilding2><Build/></PathOfBuilding2>'), "poe2");
  for (const xml of ["<PathOfBuilding20/>", "<Other><PathOfBuilding2/></Other>", "unrecognized"]) {
    assert.throws(() => gameFromBuildXml(xml), /Unrecognized/);
  }
  assert.equal(editorGame("poe2"), "poe2");
  assert.equal(editorGame("other"), undefined);
});

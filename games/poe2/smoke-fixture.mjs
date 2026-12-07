import { deflateSync, inflateSync } from "node:zlib";
import assert from "node:assert/strict";

// Synthetic public build. Node 4739 connects directly to the Witch start in 0_5.
const xml = `<PathOfBuilding2>
<Build level="57" className="Witch" ascendClassName="None" targetVersion="0_1" mainSocketGroup="1"/>
<Tree activeSpec="1"><Spec treeVersion="0_5" classInternalId="1" ascendancyInternalId="" nodes="54447,4739"/></Tree>
<Skills activeSkillSet="1"><SkillSet id="1"><Skill enabled="true" includeInFullDPS="true"><Gem gemId="Metadata/Items/Gem/SkillGemFireball" nameSpec="Fireball" level="10" quality="0" enabled="true"/></Skill></SkillSet></Skills>
<Items activeItemSet="1"><Item id="1">Rarity: RARE
Acceptance Band
Gold Ring
Implicits: 0
+17 to maximum Life</Item><ItemSet id="1"><Slot name="Ring 1" itemId="1"/></ItemSet></Items>
</PathOfBuilding2>`;

export const poe2SmokeCode = deflateSync(Buffer.from(xml)).toString("base64url");

export function checkPoe2Export(code) {
  const result = inflateSync(Buffer.from(code, "base64url")).toString();
  assert.match(result, /<PathOfBuilding2>/);
  assert.match(result, /<Build\s[^>]*\bclassName="Witch"/);
  assert.match(result, /<Build\s[^>]*\blevel="57"/);
  assert.match(result, /<Spec\s[^>]*\bnodes="(?:[^"]*,)?4739(?:,[^"]*)?"/);
  assert.match(result, /<Gem\s(?=[^>]*\bskillId="FireballPlayer")(?=[^>]*\blevel="10")[^>]*\bgemId="Metadata\/Items\/Gem\/SkillGemFireball"/);
  assert.match(result, /Acceptance Band/);
  assert.match(result, /\+17 to maximum Life/);
  assert.match(result, /<Slot\s(?=[^>]*\bname="Ring 1")(?=[^>]*\bitemId="1")/);
  const life = Number(result.match(/<PlayerStat\b(?=[^>]*\bstat="Life")[^>]*\bvalue="([^"]+)"/)?.[1]);
  assert.equal(life, 789, "Witch, tree and equipped ring Life on the pinned beta");
  const dps = Number(result.match(/<PlayerStat\b(?=[^>]*\bstat="TotalDPS")[^>]*\bvalue="([^"]+)"/)?.[1]);
  assert.ok(Math.abs(dps - 36.1125) < 0.00001, "Fireball DPS must match the desktop beta");
  return life;
}

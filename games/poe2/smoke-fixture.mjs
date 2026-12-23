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
// The 1.0 tree still uses 54447 as the Witch starting node.
export const poe2OneTreeCode = deflateSync(Buffer.from(
  xml.replace('treeVersion="0_5"', 'treeVersion="1_0"').replace('nodes="54447,4739"', 'nodes="54447,17386"')
    .replace("</PathOfBuilding2>", '<Config><Input name="guardAmount" number="456"/></Config></PathOfBuilding2>'),
)).toString("base64url");

// Public 1.0 Master at Arms tree based on PR #2715's Lessons in War example.
// The Mutewind node is intentionally incompatible with the chosen Redblade
// effect so the browser must discard it while preserving the Redblade node.
const warbandXml = `<PathOfBuilding2>
<Build level="85" className="Duelist" ascendClassName="Master at Arms" targetVersion="0_1"/>
<Tree activeSpec="1"><Spec treeVersion="1_0" classInternalId="3" ascendancyInternalId="Duelist1" nodes="42350,42459,50986,59779,62386,635,52449,40578">
<Overrides><VariantOverride nodeId="635" effectId="19007"/><AttributeOverride strNodes="" dexNodes="" intNodes=""/></Overrides>
</Spec></Tree></PathOfBuilding2>`;
export const poe2WarbandCode = deflateSync(Buffer.from(warbandXml)).toString("base64url");

export function poe2PassiveScalingCode(withScaling, dexterity = 100) {
  const scaling = withScaling ? "\n1% increased Attack Speed per 20 Dexterity, up to a maximum of 12%" : "";
  const build = `<PathOfBuilding2>
<Build level="1" className="Duelist" targetVersion="0_1"/>
<Tree activeSpec="1"><Spec treeVersion="1_0" classInternalId="3" nodes=""/></Tree>
<Items activeItemSet="1"><Item id="1">Rarity: RARE
Acceptance Band
Gold Ring
Implicits: 0
+${dexterity} to Dexterity${scaling}</Item><Item id="2">Rarity: NORMAL
Shortsword</Item><ItemSet id="1"><Slot name="Ring 1" itemId="1"/><Slot name="Weapon 1" itemId="2"/></ItemSet></Items>
</PathOfBuilding2>`;
  return deflateSync(Buffer.from(build)).toString("base64url");
}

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
  assert.equal(life, 731, "Witch, tree and equipped ring Life on the pinned release");
  const dps = Number(result.match(/<PlayerStat\b(?=[^>]*\bstat="TotalDPS")[^>]*\bvalue="([^"]+)"/)?.[1]);
  assert.ok(Math.abs(dps - 40.570833333333) < 0.00001, `Fireball DPS ${dps} must match the desktop release`);
  return life;
}

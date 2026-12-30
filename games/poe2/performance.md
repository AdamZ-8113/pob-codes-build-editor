# PoE2 performance review

The reviewed source is the [PoB2 0.28.1 release commit and seven dev fixes](source-pin.json). The PoB1 comparison is the [bundled source inventory](../../docs/BUNDLED_POB_CHANGES.md), the [browser runtime provenance](../../upstream/PROVENANCE.md), and the [performance findings](../../docs/performance/README.md). The PoE2 packer applies [the reviewed patch](performance.patch) in memory against exact source and result Git blobs. Each new PoB2 pin needs its own review.

The [upstream changes since 0.28.0](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/compare/e149e23ace8f0af29a50b385d0703c28b3b74701...4ba08639de67463507c46df7a84a7f54c85f2e5c) leave all four performance patch inputs unchanged. The same patch and result hashes cover `CalcsTab`, `ItemDBControl`, `ItemsTab` and `PassiveTreeView`. Upstream [#3071](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/pull/3071) copies the override table in `CalcSetup` so path calculations can release the actor and its environment. Both the foreground calculator and helpers use that fix. The separate compatibility patch preserves the new Enduring Legacy guard in `CalcDefence` and the updated Iron Grip, Iron Will and Commanding Rage rules in `ModParser`.

## PoB2 Power Reports

The [performance patch](performance.patch) combines four changes against the
reviewed 0.28.1 source. These are browser backports. Check each one for
upstream absorption when changing the pin.

| PoB2 change | Integration |
| --- | --- |
| [#3051](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/pull/3051) at `d5160d96a` | Skip building skills that the alternate weapon set will immediately replace during passive previews. Keep the main group and groups with setup side effects. |
| [#3080](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/pull/3080) at `c3a77d943` | Record which passive modifiers can affect Full DPS once per calculator. Reuse unchanged totals or eligible non-damaging skill passes. Includes the contribution from @kimvais and the granted-effect ID cache fix. |
| [#3098](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/pull/3098) at `ee373ab86` | Prepare eligible melee hits once per override. Prefer that override's captured pass over cached skill rows and merge in original skill order. |
| [#3089](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/pull/3089) at `4f3eb59f9` | Clear global calculation caches before the initial output of both a loaded build and a Compare entry. |

`CreateNodePowerCalculator` enables passive reuse and melee preparation together
only for Full DPS with a Full DPS base. Every browser helper and the foreground
calculator use that factory. The initial passive dependency recording uses the
ordinary trigger path. Melee preparation applies to recalculations after the
recording. The browser keeps its existing helper pool and batch thresholds.

The patch adds `Modules/CalcPassiveReuse.lua` to the core package. The patch
loader requires an absent source and verifies the result blob. When upstream
adds the module, review the new source and remove the added-file handling from
the packer along with the absorbed patch section.

## PoB1 pull requests

| PoB1 change | PoB2 disposition |
| --- | --- |
| [#10360, editing and layout](https://github.com/PathOfBuildingCommunity/PathOfBuilding/pull/10360) | Excluded. The bundled PR changes controls and behavior across tabs. PoB2 keeps the controls supplied by the release. |
| [#10371, exclude hidden slots in stat sorting](https://github.com/PathOfBuildingCommunity/PathOfBuilding/pull/10371) | Upstream 0.28.1 excludes hidden non-weapon slots. The cached comparison path preserves that filter and skips inactive slots. Weapon slots use the calculated weapon set, which may differ from the visible item set. |
| [#10372, cache unique-item scores](https://github.com/PathOfBuildingCommunity/PathOfBuilding/pull/10372) | Adapted in `ItemDBControl`. Unique entries cache individual slot scores by build revision, calculator, metric, and effective weapon set. Filters and eligibility are evaluated again on each rebuild. The cache invalidates when candidate text changes, preserves charm and flask overrides, and keeps the original score aggregation and sorting. |
| [#10373, skip cluster power for Offence/Defence](https://github.com/PathOfBuildingCommunity/PathOfBuilding/pull/10373) | Adapted in `CalcsTab:PowerBuilder`. Only a named node metric consumes cluster scores. The builder clears stale entries and uses the same granted-passive lookup in both progress counting and calculation. |
| [#10313, skip unneeded calculation stages](https://github.com/PathOfBuildingCommunity/PathOfBuilding/pull/10313) | PoB2 provides its own Full DPS fast path and skips defensive estimations for metrics that do not use them. Upstream 0.28.1 flags the five per-damage-type maximum hit metrics for those estimations. |
| [#10381, power cache context correctness](https://github.com/PathOfBuildingCommunity/PathOfBuilding/pull/10381) | The PoB1 cache-key patch is game-specific. PoB2 stores post-transformation modifiers, attributes, granted nodes, and jewel data through different paths. A correctness port needs PoB2 collision fixtures for those cases and evidence covering adds, removes, and overlapping modifier keys. The bundle keeps the upstream cache. |
| [#9863, calculation-only jewel comparison builds](https://github.com/PathOfBuildingCommunity/PathOfBuilding/pull/9863) | No matching caller. PoB1 clones and rebuilds a temporary spec in its item comparison helper. PoB2's `AddItemTooltip` passes a replacement directly to the existing calculator, so the local removal of unused clone fields has no matching allocation either. |
| [#10383, Power Report relevance pruning](https://github.com/PathOfBuildingCommunity/PathOfBuilding/pull/10383) | Deferred. The local overlay observes dependencies across modifier, aura, skill, trigger, and calculation modules. It needs dependency-observation and unpruned parity evidence specific to PoB2 before it can skip calculations. |

## Local Lua and generated-data adaptations

| PoB1 change | PoB2 disposition |
| --- | --- |
| Gem-dropdown hover cache | Already supplied in the upstream `GemSelectControl:Draw`. The cached tooltip accounts for gem, output revision, socket group, metric, and default gem level, quality, and corruption. PoB2 also supplies lazy skill scoring and a Full DPS cache through [#2473](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/pull/2473) and [#2448](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/pull/2448). |
| Limited-unique item comparisons | Adapted on the upstream `ItemsTab:AddItemTooltip`. When the count in eligible slots equals the unique limit, only the matching replacement slots are calculated. The normal sort and single-slot override still use the upstream comparison path. |
| Power Report environment reuse | Deferred. PoB2 already reuses the calculator environment on an explicit fast path for gem sorting. That path assumes stable tree and item state and does not cover tree overrides with PoB2-specific weapon-set contexts. Reusing setup for those overrides needs isolation and exact result coverage. |
| Per-override trigger-source cache | The PoB1 rebase carries the cache's dependency-observer and setup-reuse integration. PoB2's main actor does not run that trigger-discovery path in `CalcPerform`, and its minion path requires its own review if either deferred Power Report layer is ported. |
| Node-power worker delegation | PoB2 uses the shared helper pool for eligible passive-tree batches. Its Lua calculator and node cache own the scores. The serial and delegated passes skip unreachable unallocated ascendancy nodes, matching 0.28.1. The heat map scores individual nodes first, and the Power Report queues full paths once it has those scores. Each phase uses the serial calculator for small batches or when a helper is unavailable. |
| Unique-sort workers, on-demand helper catalogue, and progress | Deferred. The hook, candidate serialization, lazy catalogue lookup, and progress callbacks expect PoB1's unique keys and item override types. PoB2 uses the optimized serial sort in the patch and the upstream native coroutine progress. |
| Tooltip comparison scheduling, delay, and operation cache | Deferred. PoB1 installs those adapters around named item-stat methods that PoB2's monolithic tooltip method does not expose. The release draws its own item tooltips. |
| Numeric-control calculation scheduling | Deferred. The staging and export-flush adapter was checked against PoB1's rebuild lifecycle. PoB2 has its own weapon-set reconciliation, build sharing, and output paths. |
| Browser UI defaults, compact status text, and power-node depth default | Excluded from the performance port. Keep the upstream options, visual presentation, and report depth. Any browser build-path compatibility is handled separately by the host. |
| Import capabilities, preferred export site, and pending-folder marker | Browser host and storage adaptations. These have no corresponding calculation speedup. |
| Sparse Timeless seed materialization | No matching lookup. PoB2's `PassiveSpec` implements its own conquered-jewel handling for Kalguuran and Abyss jewels. Its PoB1 binary `readLUT` references are commented out. |
| Generated mastery modifier-cache supplement | No matching generator input at this pin. PoB2 retains an inherited mastery-option function, but its `PassiveTree` leaves the mastery-effect index empty and the packaged trees provide no mastery options to parse. |
| Passive-tree connector and artwork optimization | Partly present upstream. PoB2 already pregenerates bounds and batches visible main-tree connectors by texture. The patch adds whole-screen culling for static tree images, including both halves of split assets. Moving PoB1's retained-drag capture or subgraph-connector culling into PoB2 would require side-by-side and overlay-mode rendering evidence, including weapon-set colors and unlock-dependent artwork. |

## Shared browser runtime

The two games use the same Wasm and WebGL host. Compact Lua values, mimalloc, the main interpreter's GC policy, and broker buffer reuse come from that host. Shared rendering retains draw buffers, packs escape colors as RGBA, interns and coalesces textures, culls offscreen static quads, caches text measurements, aligns glyphs to physical pixels, and reuses identical frames. Both games use mouse-motion coalescing, streaming Wasm and overlapping prerequisite loads. See the [pob-web #220 through #226 inventory](../../docs/performance/RUNTIME_AND_RENDERING.md#renderer-work) and the [runtime provenance](../../upstream/PROVENANCE.md). Native source buffering and browser read-ahead were experiments outside the shipped PoB1 baseline. Game-specific helper admission, memory retirement, helper workload GC policy, time slices, progress, and chunk handoffs are tied to the deferred helpers.

Both games also use the shared startup readiness, lazy package loading and direct launch-code boot path. Payload hints use the selected game's tree paths. The PoB1 Timeless archive hint has no equivalent PoB2 binary table. PoB2 starts calculation helpers on demand for batches of at least 200 calculations on devices that meet the shared admission limits. Set `nodePowerHelpers=0` in the editor URL to compare the same report on the serial path.

PoB2 limits progress display updates to ten percentage points per 160 ms within each report phase. A tree drag pauses the foreground calculation coroutine while helper workers continue their assigned batches.

## Browser parity and timing

Serve the release editor on loopback with the same PoE2 image assets as both
packed payloads. Keep a copy of the baseline PoE2 manifest and its packages
outside the candidate output directory. Run from the repository root.

```sh
node tools/profiles/profile-poe2-power.mjs --origin=http://127.0.0.1:3010/ --baseline=/path/to/baseline/payload-poe2 --rounds=3
```

The default candidate is `.runtime/payload-poe2`. The default fixture is the
public 1.0 Witch. Use `--build=<local XML or code file>`, `--metric=TotalDPS`
or `--metric=FullDPS`, and `--depth=5` or `--depth=All` to change the workload.
Choose a depth with at least 200 node evaluations so that helpers can run.

Each pair uses a fresh headless Chrome context per arm, a fixed Lua hash seed
and the same driver. The runner alternates arm order and repeats with helpers
disabled and enabled. It times the first heat map and complete Power Report
from the start of the builder, excluding build load, snapshot collection and
screen presentation. The final snapshot compares base DPS, every node and
cluster score, maxima, per-path values, pending flags and formatted report
rows. Numbers retain 17 significant digits. The runner prints hashes, work counts,
environment details and timings. Missing helper work on eligible phases fails the run.

### Browser backport comparison

The baseline was the public editor at `eec1e03`, generation
`41fbefd88fa5c53110a49809`. The test served its shell, WebAssembly driver
and verified PoE2 packages locally in headless Chrome 159 on Windows with
a Ryzen 7 9800X3D, eight logical processors available and a 1600 x 1000
viewport at DPR 1. The candidate replaced the PoE2 payload. Its unpacked
core differed in six Lua files plus the new passive reuse module.

Times below are seconds to the complete report, baseline to candidate.
Rapid Shot uses medians of three alternating pairs. The trigger and
weapon-set examples each had one pair per mode, so those timings are
illustrative. The weapon-set report's 172 paths stayed below the shared
200-job threshold. Both Full DPS examples delegated nodes and paths.

| Fixture | Metric and depth | Helpers off | Three helpers |
| --- | --- | --- | --- |
| [Rapid Shot](https://github.com/pobredux/corpus-public/blob/9101af8bcaac60bc274d40bfe93375b76b92cb20/poe2/conquerors-of-wraeclast/2026-12-23/builds/c436a4238a2e.xml), Full DPS enabled for groups 8 and 9 | Full DPS, 5 | 48.34 to 30.45 | 14.59 to 9.54 |
| [Melee trigger](https://pob.codes/b/lpVrTgXwkhx) | Full DPS, 3 | 160.04 to 82.09 | 50.44 to 25.57 |
| [Weapon sets](https://pob.codes/b/xdkD98qEo-y) | Hit DPS, 3 | 19.39 to 17.48 | 12.53 to 12.07 |

The public 1.0 Witch at depth All for Hit DPS took 14.00 to 12.16 seconds
in a single serial pair. Its first helper pair was slower (5.39 to 7.19
seconds) and overlapped other validation. Three separate alternating helper
pairs had medians of 6.56 and 5.88 seconds. The ranges overlapped and the
direction varied, so this case shows no consistent speedup.

All 30 completed reports matched exactly within their workload. One baseline trigger trial timed out during helper
startup and was excluded. The rerun completed 451 node and 264 path
calculations remotely in each arm.

The [#3089 reproduction](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/pull/3089)
was checked separately. Immediately after loading Galvanic Rounds, opening
Falling Thunder or importing it into Compare gave 303,749.73 combined DPS
on the baseline. Both candidate paths returned the fresh-load value of
305,577.75 on the first calculation.

## Validation

Run `npm run pack:poe2`, then `node --test games/poe2/performance.test.mjs`. The test reads the default exact PoB2 checkout or an explicit `POB2_SOURCE_ROOT` with LF checkout bytes. It checks the transformed inventory and verifies that a change to a pinned file fails the identity check. Set `POB2_PERFORMANCE_BUSTED=1` to run the upstream item database and Power Report specs plus [the port's Lua regressions](performance.spec.lua) through the upstream LuaJIT/Busted image. The suite checks sort invalidation, slot eligibility, cluster calculation gating, exact power metric parity for a spell and a minion skill, limited-unique comparisons, and static asset bounds. The package tests compare all ten patched Lua files byte for byte with the reviewed results, verify both batch calls and the path-memory fix, and check shared tree images against their original files. The [trigger spec patch](triggers.spec.patch) brings in the upstream #3098 regression for the LuaJIT suite only.

For the 0.28.1 update, headless Chromium ran the public 1.0 Witch fixture with Hit DPS at all depths on both 0.28.0 and the reviewed dev revision. An in-memory test hook recorded single-stat, offence, defence and path values by node ID at the end of each phase. The heat map and final report matched exactly across both versions with three helpers and with helpers disabled. On the updated build, helpers completed 1,161 of 1,547 node calculations and 256 of 341 path calculations. Work distribution varies with completion order. This verifies delegation and result parity. It does not measure elapsed-time gains.

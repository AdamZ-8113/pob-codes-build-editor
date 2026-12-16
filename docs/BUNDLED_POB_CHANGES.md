# Bundled Path of Building changes

This document is the human-readable inventory of Path of Building changes that
the Build Editor packages on top of its pinned desktop PoB base. The machine
authority is [`source-pin.json`](../source-pin.json): it records the immutable
base revision, overlay order, patch hashes, and exact source/result identities.
Update this document whenever that ledger changes.

## Base

- Repository: [PathOfBuildingCommunity/PathOfBuilding](https://github.com/PathOfBuildingCommunity/PathOfBuilding)
- Branch: `dev`
- Revision: `55021d35f0c4c60a34a5abc3408966fe219a4174` (PoB 2.69.1)

An upstream PR remains bundled at its recorded head until the pinned base is
updated to include it or the overlay is deliberately removed. GitHub merge
status is informational; it does not alter a released build by itself.

## Upstream PR overlays

These exact diffs are composed in the listed order before browser-specific
pack-time adaptations run.

| Ledger identity | Change carried by the build |
| --- | --- |
| `10360` — [PoB #10360](https://github.com/PathOfBuildingCommunity/PathOfBuilding/pull/10360) | Broad UI and editing improvements across the passive tree, skills, items, calculations, configuration, and import/export screens, including always-visible node-power controls with the Power Report action gated by the heat map without metric selection enabling it. |
| `10372` — [PoB #10372](https://github.com/PathOfBuildingCommunity/PathOfBuilding/pull/10372) | Caches unique-item sort results until the build changes. |
| `10373` — [PoB #10373](https://github.com/PathOfBuildingCommunity/PathOfBuilding/pull/10373) | Skips cluster-passive work that Offence/Defence power mode does not consume. |
| `10313` — [PoB #10313](https://github.com/PathOfBuildingCommunity/PathOfBuilding/pull/10313) | Skips Full DPS and eHP stages when the selected power-report metric cannot read them. |
| `10381` — [PoB #10381](https://github.com/PathOfBuildingCommunity/PathOfBuilding/pull/10381) | Fixes power-report cache correctness by separating radius-jewel, tattoo, Timeless/conquered, mastery, structured, and post-parsing modifier contexts. |

The composite resolves overlapping files semantically. In particular, the
power-report result keeps #10373's cluster gating, #10313's calculation-stage
options, and #10381's context-aware cache keys and regression coverage.
PR #10371's hidden-slot exclusion is now supplied by the pinned upstream base;
its original diff remains in the repository as historical evidence. The unique
score cache still checks slot visibility. The composite keeps the unified item
quality editor, upstream catalyst clearing, and requires a physical socket before
granting Dialla's matching-colour bonus in the new calculation path.
The exact archived diffs for #10360, #10372 and #10313 no longer apply
independently to this newer base; their `conflictResolutionBase` values bind the
reviewed semantic resolutions to this pin and expire on the next source change.

PoB 2.69.1 supplies the secondary minion Energy Shield fix previously carried
by the editor. It also handles missing jewel radii and caps inverted elemental
resistance at 100% before penetration.

The editor keeps its compact loadout and item controls alongside
upstream's checkbox images, dropdown strike-through and item-list icons. The
Viscera database uses the same responsive dimensions as the other databases.
The unified modifier editor uses the upstream slot-aware comparison when it
previews Crucible changes.

The 3.30 and 3.30 Ruthless sprite declarations reference the same jewel and
jewel-radius atlases as 3.29. Where the pinned checkout omits the PNGs, the
packer restores their SHA-256-verified bytes from 3.29 in the same checkout.

## Required local source patches

`power-report-relevance-pruning` is retained in
[`power-report-relevance-pruning.patch`](../patches/power-report-relevance-pruning.patch).
It is composed **after all five PRs and before the browser adapters**, using the
`source-composite` stage. It is also tracked in
[PoB #10383](https://github.com/PathOfBuildingCommunity/PathOfBuilding/pull/10383);
the recorded local layer remains authoritative until a pinned base contains
equivalent behavior.

For each Power Report, a recording calculation identifies which modifiers the
selected metric reads. Simple node additions that provably cannot affect those
reads reuse the unchanged result. A zero result alone never makes a node safe
to skip. Removals, mixed changes and uncertain interactions use normal
calculations; unsafe cached calculations disable pruning for that report.

The browser's serial path and each helper operation create their own observer
and relevance memo. Importing a build or starting another report creates fresh
state. The retained patch includes the desktop regression tests; the browser
adapter preserves traversal, cache keys, result order and fallback behavior.

`power-report-environment-reuse` follows relevance pruning in
[`power-report-env-reuse.patch`](../patches/power-report-env-reuse.patch).
One Power Report operation may reuse its captured item and active-skill setup
only when the passive override is proven independent of every setup read.
Reusable state is restored between candidates; uncertain changes fall back to
a fresh calculation environment. The patch includes the setup-independence,
copy-on-write, state-restoration, lifecycle, and exact-output regressions.

**Carry both patches in every future bundle and deployment.** Source-ledger
validation rejects their absence, reordering, or broken composition. On an
upstream pin refresh, review both layers alongside the five PRs. Remove either
only after verifying equivalent upstream behavior and updating the ledger,
regressions and this inventory together. An upstream merge by itself does not
update a bundle.

The dev trigger-source cache is scoped to each override, including overrides
using reused setup. Dependency-observation passes execute the source reads
instead of reusing accepted or rejected probes, and nested calculations retain
the observer. Normal calculations retain upstream's trigger caching.

## Pack-time PoB patches

These patches are applied after the upstream-plus-local source composite, in this order.

| Ledger identity | Change carried by the build |
| --- | --- |
| `gem-dropdown-hover` (`gemDropdownHover`) | Caches gem-dropdown hover tooltip content and its comparison calculation until the inputs change. |
| `limited-unique-item-comparisons` (`limitedUniqueItemComparisons`) | Stops unique-item comparison work once the already-filtered slot limit is full. |
| `importtab-host-capabilities` (`importTabHostCapabilities`) | Hides unsupported OAuth UI according to host capabilities while preserving public-account and code/file import. |
| `preferred-export-site` (`preferredExportSite`) | Selects PoB Codes as the existing sharing-site choice for browser editor sessions. |
| `calculation-only-jewel-specs` (`calculationOnlyJewelSpecs`) | Carries the calculation-only temporary jewel-spec portion of [PoB #9863](https://github.com/PathOfBuildingCommunity/PathOfBuilding/pull/9863), plus the local omission of unused `nodeCopy.power` tables in those temporary clones. |
| `node-power-delegation` (`nodePowerDelegation`) | Adds the checked batch seam used by bounded browser helpers while retaining serial fallback, PoB calculations, context-aware cache keys, and merge order. |
| `compact-status-text` (`compactStatusText`) | Fits three browser-constrained status messages into PoB's ordinary control text without changing other typography. |
| `power-node-depth-default` (`powerNodeDepthDefault`) | Defaults the node-power search depth to 5 while retaining the existing 10, 15, All, and Custom choices. |
| `build-list-pending-folders` (`buildListPendingFolders`) | Keeps tokened, incomplete browser folder imports out of PoB's recursive build scan until the broker removes the exact pending sentinel. |
| `tree-connector-culling` (`treeConnectorCulling`) | Culls offscreen connectors and asset artwork, including cluster/comparison connectors and half-group images. Retains stable tree artwork during ordinary drags through optional native capture/translation functions; invalidates on state changes and keeps dynamic states on PoB's live drawing path. |

**Carry the passive-tree improvements in every future bundle and deployment.**
The retained PoB patch is
[`tree-connector-culling.patch`](../patches/tree-connector-culling.patch); the
companion WASM implementation provides bounded artwork capture/replay and packed
escape colors in the adopted driver. Both parts must survive source refreshes.
The optional Lua capability check preserves compatibility with desktop hosts;
it is not a reason to omit the native implementation from an editor build.
The source ledger rejects a missing overlay or adapter. On a PoB pin update,
rebase and validate the patch until equivalent upstream behavior is verified,
then update the ledger, regression coverage and this inventory together. See
[the maintenance steps](DEVELOPMENT.md#retained-passive-tree-drawing-improvements)
and [release requirements](RELEASING.md#required-passive-tree-improvements-in-release-artifacts).

## Other checked PoB source adapters

These browser-owned adaptations are also part of the packaged PoB source. They
are tracked as adapters rather than ordered overlays because some are exact
result locks or build transforms instead of standalone patch files.

| Adapter identity | Change carried by the build |
| --- | --- |
| `calculationScheduling` | Stages eligible numeric-control rebuilds and flushes at every calculation/export boundary; synchronous mode remains available. |
| `browserUiDefaults` | Defaults Show Animations off for new browser sessions and migrates persisted desktop-only build paths to the browser-local default while preserving valid browser settings and upstream desktop behavior. |
| `uniqueComparisonDelay` | Delays expensive unique-item stat differences until a stable hover and cancels on input or revision changes. |
| `sparseTimelessSeeds` | Materializes requested Timeless records sparsely while preserving PoB's binary decoding and remapping. |
| `uniqueSortDelegation` | Adds the checked per-candidate batch hook used by bounded helper workers, with PoB's filtering, scoring, and final order unchanged. |

## Generated PoB data

These additions are generated from the packed sources at pack time and pinned
under `generated` in `source-pin.json`. They change no PoB Lua source.

| Ledger identity | Change carried by the build |
| --- | --- |
| `masteryModCacheSupplement` | Appends PoB's own `parseMod` results for the mastery-option lines that the latest tree's first passive spec requests and that `Data/ModCache.lua` does not ship. The shipped cache bytes are kept verbatim; only new keys are added. |

`PassiveSpec:AddMasteryEffectOptionsToNode` asks `PassiveTree:ProcessStats` to
parse each mastery's cumulative option lines, retrying a line that does not
parse alone concatenated with the lines after it. PoB's own ModCache
regeneration never builds a passive spec, so those combination strings miss the
cache and each runs a full `ModParser` scan on the first spec of a cold start.

`scripts/build/mod-cache` regenerates the entries on every pack. It compiles
the browser driver's vendored Lua interpreter for Node in the pinned Emscripten
image, without network access, and boots PoB headless on the staged packed
sources. There it builds a real passive spec for `latestTreeVersion`, records
every line requested from the mastery-option path that the shipped cache lacks,
and serializes PoB's parse results with PoB's own `main:SaveModCache`. Any
entry that would not reload identically is excluded (for example a value that
`%.14g` cannot represent exactly), so PoB keeps parsing it on demand.

After packing, the verifier extracts the hash-checked payload packages. It
checks that every shipped entry is unchanged and that each added entry gives the
same `parseMod` output as a fresh on-demand parse. It also checks that the
latest tree's mastery options miss only the ledgered exclusions. The pinned
result hash, entry count and exclusions change only through review. For tree
`3_30` the generator adds 248 entries, with no exclusions.

On a pin bump, pack reports a changed source or result identity, or a changed
inventory, and leaves the generated module under `.runtime/mod-cache-supplement/`.
Review its entries before recording the reported values. Once upstream's
own ModCache contains these lines, the generator finds no missing entries and
the supplement can be removed.

Runtime, renderer, loading, and WebAssembly improvements that do not modify the
packaged PoB source are outside this ledger. Glorious Vanity eligibility for
parallel power reports, workload-specific garbage collection, and shorter UI
work slices are browser-driver features shipped as part of the application;
they are not additional PoB overlays. Runtime adaptations are documented in
[`../upstream/PROVENANCE.md`](../upstream/PROVENANCE.md); the repository
[`README`](../README.md) also tracks improvements submitted upstream.

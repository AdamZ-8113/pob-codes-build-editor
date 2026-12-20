# Vendored pob-web runtime

The same browser driver hosts the [Path of Building 2 release](../games/poe2/README.md).
Its [source pin](../games/poe2/source-pin.json), [upstream license](../games/poe2/LICENSE.md)
and [performance patch review](../games/poe2/performance.md) belong to the PoE2 payload.
For repeated PoE2 tree images and PoE1 ascendancy background and mastery
effect PNGs, the [packer](packages/packer/src/pack.ts)
keeps every virtual filename and points identical image bytes at one member
of the same generation. The [driver](packages/driver/src/c/image.c) accepts a
direct image alias only when its target exists with matching dimensions.
The original three-column image index remains valid.

Source: <https://github.com/atty303/pob-web>

Revision: `db9fd4a097476039387261e3aabc4cd08d3747a3` (retrieved 2026-09-28 UTC).

The driver, DDS reader, game definitions, fonts, and packer are reused implementation
code from that revision. The production pob.cool web application, accounts,
deployment configuration, and asset CDN are not part of this application. The
PoB Codes `/import2` trial packages the vendored runtime as an isolated,
scriptless Cloudflare static-assets deployment.
`LICENSE` contains pob-web's MIT license. `NOTICE.md` preserves the font notices.

Native dependencies are vendored at the source repository's submodule revisions:

- Lua: <https://github.com/atty303/lua>, `a76fc772308d5578634f1a114428d1b1d6c510b3`.
  The MIT license is embedded in `vendor/lua/lua.h`.
- luautf8: <https://github.com/starwing/luautf8>, `f36cc914ae9015cd3045987abadd83bbcfae98f0`.
  See `vendor/luautf8/LICENSE`.

The build uses `emscripten/emsdk:6.0.6`, matching upstream's Emscripten pin.
Generated compiler output and dependency installations are ignored local inputs.
The selected Path of Building revision and overlay ledger are separately pinned
by `../source-pin.json`; the browser bridge is independent of that packaged source.

The native compression bridge accepts zlib and gzip streams. `Deflate(data, true)`
emits gzip; an omitted, nil, false or non-boolean option keeps the original zlib
format. `Inflate` rejects raw DEFLATE and retains first-stream behavior (trailing
bytes and additional members are ignored). Build exports still use zlib. The
existing allocation limits, Timeless collection threshold, retry and protected
Lua-string cleanup remain intact. Native tests cover both formats, including
allocation failures. `scripts/test-compression-compatibility.mjs --bridge-only`
is run by the native build gate and checks interoperability with independent
Node zlib vectors. Its `--source-root=<PoB checkout>` mode also exercises the
checkout's unchanged TradeHelpers and base64 module; this does not change the pin.

The ledger carries upstream PRs
[#10360](https://github.com/PathOfBuildingCommunity/PathOfBuilding/pull/10360),
[#10372](https://github.com/PathOfBuildingCommunity/PathOfBuilding/pull/10372),
[#10373](https://github.com/PathOfBuildingCommunity/PathOfBuilding/pull/10373),
[#10313](https://github.com/PathOfBuildingCommunity/PathOfBuilding/pull/10313),
and [#10381](https://github.com/PathOfBuildingCommunity/PathOfBuilding/pull/10381)
at their exact recorded heads. Their individual diffs and SHA-256 values are
preserved under `../patches/upstream/`; `../patches/pob-pr-composite.patch`
records the composition onto dev revision
`5606cc64fa9f15694e69001a52b90aa968d01a86` (PoB 2.69.0), including the semantic resolution
where #10371 and #10372 both change `ItemDBControl.lua`, and where #10313 is
applied after #10373, followed by #10381. Those three PRs overlap in
`CalcsTab.lua` and `TestPowerReport_spec.lua`; the resolution keeps #10373's
`useClusterPower` gating, #10313's stage options, #10381's context-aware cache
keys, and all specs. The composite also includes the two required local Power
Report patches described below. PR #10360 is recorded through head
`dddd929e190e46af36dd185f842ef53726c1d28a`, including its always-visible node
power controls and heat-map-gated Power Report action without metric selection
enabling the heat map. The composite SHA-256 is
`c1e6983c4444e7f411224cb9d57eae7c1370a5235fad71e3e738f406833671ff`
and its result tree is `7ba807fce2a596a53727d7630d28668598818dcd`.
PR #10371 is absorbed by this base; its original diff remains historical.
The rebase retains new upstream specs alongside local regressions. The catalyst
regression uses the unified quality control retained by #10360; its underlying
quality/reset assertions are unchanged. The new upstream socket-quality helper
also checks for an actual socket before applying Dialla's always-matching bonus.
The per-override trigger-source cache remains enabled, but observer calculations
bypass it to record every dependency, including rejected cost probes. Nested
calculations propagate the observer and reused setup resets that cache per override.
The exact #10360, #10372 and #10313 evidence diffs remain byte-preserved against
their recorded PR bases. Their `conflictResolutionBase` ledger fields record that
their non-applying contexts were manually resolved in this composite at the
selected pin; those fields are invalid after any pin movement.

The composite carries two narrow 2.69.0 compatibility fixes. The unique trade
name is already a string when it is lowercased, so the call uses Lua syntax
accepted by the browser interpreter. Defensive Life pools initialize Energy
Shield from the minion and skill being evaluated, including a secondary
spectre when the selected skill summons no minion.

The relevance layer observes the new influence-gated skill query through a
calculation-local view of the configured modifiers. The reuse layer starts
merged modifier databases with the same parent state as fresh databases,
including when a minion's output retains a reference to its source skill.

The maintainer-supplied 2026-09-30 gem-dropdown hover patch is preserved in
`../patches/gem-dropdown-hover-tooltip.patch` (SHA-256
`6df3ff9dff331dbb637fdea199895739cc66da6c541ceb0eec92ce7e529cdd0b`).
The packer applies its three `GemSelectControl.lua` hunks through
`../scripts/patches/gem-hover-patch.mjs`, verifying both source and result blob hashes from the
pin. This caches dropped-list tooltip content and its comparison calculation
until its inputs change. The original source checkout, native bridge and
calculator formulas are unchanged. The patch also retains the supplied upstream
spec changes; browser acceptance and invalidation are exercised separately by
`../tools/profiles/profile-gem-hover.mjs`. Its Lua diagnostics are test-only, appended to
in-memory benchmark archives and never shipped in the payload.

The 2026-10-01 limited-unique item comparison optimization is preserved in
`../patches/limited-unique-item-comparisons.patch` (SHA-256
`27361f45e1b27c127b60ac980dfe9617d35051bdc2225ec987d66dab23f34519`).
`../scripts/patches/item-comparison-patch.mjs` checks the patch and exact source/result blob
hashes before applying it to the in-memory pack input. It checks the already
filtered slots for a filled unique limit and invokes PoB's existing comparison
helper only for matching items. The original eligibility, exact equality, slot
order, passive-tree reconstruction, general sorting and calculator formulas
remain unchanged. The prepared checkout is never edited for this overlay.
Browser acceptance compares complete tooltips and canonical exports, including
native level, flask, weapon-set, item-set and passive-spec edits.

The additional October 1 `../patches/calculation-only-jewel-specs.patch`
(SHA-256 `2c537a136088daf1381bcdf55daeade47f4fa8ad2f6a7cdf0bed3f1d132325e6`)
contains the narrow calculation-only temporary-spec portion of
[PoB PR #9863](https://github.com/PathOfBuildingCommunity/PathOfBuilding/pull/9863)
at head `5cafb7f4f05299f08f2e68e6aadfd13396c71642`. UI path/highlight work is
skipped only for jewel comparison clones; dependencies, allocation and calculator
socket distances remain authoritative. A separate local addition removes empty
`nodeCopy.power` tables unused by temporary comparison calculations; that addition
is not attributed to the upstream PR. Live specs and heatmaps are unchanged.
`../scripts/patches/jewel-spec-patch.mjs` checks both file inputs/results and the retained patch.
The source pin distinguishes untouched prepared checkout hashes from the
ItemsTab input produced by the preceding limited-unique overlay. Browser
acceptance includes Thread of Hope/Timeless comparisons and Split Personality.

The October 1 `../patches/importtab-host-capabilities.patch` is a checked
pack-time adaptation of `ImportTab.lua`. It gates the OAuth section on the host
capability table, defaults that capability off, removes the disabled section's
layout gap, and leaves public-account plus build-code/file controls intact.
`../scripts/patches/importtab-host-patch.mjs` verifies the exact prepared input, patch SHA-256,
and result blob. The browser host independently refuses OAuth callbacks.

The October 2 `../patches/preferred-export-site.patch` is a second checked
`ImportTab.lua` adaptation applied after the host-capability patch. It selects
PoB's existing `PoBCodes` sharing entry when a browser editor session opens,
without changing the upstream sharing-site list or its alphabetical order.
`../scripts/patches/preferred-export-site-patch.mjs` verifies the patch, chained
input, and exact result blob.

The public configuration bridge adds one narrow native export through
`boot.lua`, `driver.c`, the existing UI worker, and `Driver`. It mutates only
the active `ConfigTab` on the displayed BUILD instance, accepts bounded options
already represented by native controls, snapshots and rolls back atomically,
and invokes PoB's ordinary undo/control/mod-list/build/calculation hooks. The
browser-side transaction owner preserves manual-over-automatic precedence and
restores exact build-code snapshots for undo. It does not embed a second build
engine or infer configuration policy.

Local adaptations: the Deno workspace excludes the production web package and
unneeded dependencies, standalone demo shell, and deployment/release tests; the
local shell supplies assets, host networking/OAuth callbacks, and capability
reporting. Comlink, MessagePorts, SharedArrayBuffer/Atomics, broker/subworkers,
the Lua host ABI, WebGL2 renderer, OffscreenCanvas, and original Lua UI remain
the upstream architecture.

The checked `treeConnectorCulling` pack-time adapter caches conservative bounds
when PoB constructs straight and arc connectors, including cluster connectors.
The tree view rejects connectors outside the full screen before preparing native
draw commands. Bounds include all artwork states and a two-pixel viewport margin;
unknown geometry keeps the original draw path. The patch, both source blobs and
both resulting blobs are pinned in `source-pin.json`. The prepared source and
calculation behavior are unchanged. `node scripts/test-tree-connectors.mjs`
exercises the adapted geometry and retained tree-view specs with LuaJIT/Busted.

The same adapter retains stable world artwork during an ordinary tree drag,
using optional `CaptureDrawCache`, `ReplayDrawCache` and `ReleaseDrawCache` host
functions. Input and hit testing, the tiled background and jewel radii remain
live. Hover, search, comparison, heat-map, trace, modifier-key and pending-edit
states use ordinary drawing. Revisions, spec/tree changes, zoom, viewport changes
and mouse release discard the cache. Hosts without the capability retain the
ordinary drawing path. Asset culling accounts for full image extents and both
halves of large group backgrounds.

The native host owns bounded command buffers, retains original double
coordinates, and translates before the existing float/DPI conversion. Replay
culls offscreen images/quads and preserves layer, color and text semantics.
Texture identity or DPI changes reject replay. Capture errors, unsupported
viewport commands and the four-MiB recording limit fall back or clean up;
explicit release and a Lua finalizer reclaim storage. This reuses native drawing
commands, not GPU buffers, and does not change the renderer protocol.

The native draw bridge emits parsed escape colors through the existing packed
RGBA command. This removes per-color string allocation, copying and JavaScript
parsing while preserving Lua's floating-point draw-color state and the exact
indexed/hex palette (including the rounded `^8` gray). Numeric-color truncation
and the legacy escape-command decoder remain compatible. Native regression tests
cover indexed colors, mixed-case hex, suffixes, rejected escapes and all byte values.

Right-button input begins a browser clipboard read inside the input gesture.
The driver carries a per-click read identity through the worker and broker,
and drains that click at its original position before releasing the snapshot.
PoB's existing Lua controls remain responsible for invoking Paste, filtering
text and replacing selections; other right-click actions remain native.

Page departure terminates the main and filesystem workers synchronously after
detaching input and closing helpers. A departing document cannot rely on a
native shutdown reply or its one-second fallback timer. Broker resources must
be released before the next page initializes its filesystem. Explicit driver destruction
outside page departure retains its graceful native shutdown and bounded fallback.

The native filesystem integration test uses the local compiler's `build/release`
output directory. The source pin and packaging adjustments are implemented in
the local packer; `scripts/build/build-runtime.mjs` uses the toolchain image by immutable digest
and the image's Make generator.
The root Deno compiler options match the driver's DOM, JSX, and Emscripten
environment so the surrounding localhost shell can be typechecked together
with its imported bridge and Vite configuration.

The checked `browserUiDefaults` pack-time adapter changes the initial
`Main.showAnimations` value from true to false in the browser package. After
loading settings in the writable browser UI environment, it also resets and
immediately resaves any persisted build path that cannot resolve within the
browser's `/app/user/` mount. Read-only headless helper interpreters skip that
migration. This migrates desktop Windows path overrides without user action
while preserving valid browser-local custom paths. The prepared desktop checkout
and upstream defaults remain unchanged, and PoB continues to load and save
explicit user choices through its existing setting fields.

`Driver.attachToDOM` accepts an optional external toolbar target. The overlay
portals its existing controls into the localhost shell header and releases the
canvas's old toolbar gutter. The default in-canvas toolbar remains available to
other hosts. Header mode opens zoom controls downward. The PoB Codes shell owns
the fullscreen control so the entire shell enters fullscreen and its exit control
remains reachable; fullscreen is therefore omitted from the embedded tools menu. Native PoB controls and
calculations are unchanged. The editable canvas host explicitly retains the
default arrow cursor so its keyboard-input surface does not expose a text I-beam.

The pinned PoB dev uses `+=` and `..=`. The vendored Lua lexer and
parser implement these statements directly in Lua bytecode; packaged PoB source is
not rewritten. Native regression tests cover locals, globals, upvalues, captured
table/index targets, RHS mutations, metamethods, precedence, and invalid targets.
The C bridge reports boot failures, and the worker checks both native startup
status and Lua errors caught internally by PoB before reporting a ready session.
Native tests explicitly instantiate Emscripten's exported module factory before
reporting success; importing the generated `.mjs` alone does not run its C main.

Queued Lua input is consumed before replacing held-key or mouse-position state,
so rapid events preserve their modifiers and click coordinates even before the
next animation frame. Mouse-only motion has one RPC in flight plus one replaceable
pending position. Discrete input and resize/visibility messages first flush that
position synchronously, preserving cursor/key ordering. Explicit input flush and
build export wait for the input RPCs and consume pending Lua events. Detach and
destroy discard buffered motion.
Before releasing a held mouse button, a pending final drag position is rendered
under the old held-button state. This preserves complete drags that arrive
between animation frames without forcing synchronous renders for free motion.
The mouse handler captures document-wide releases for buttons pressed inside
PoB, releases them on window blur/document hiding, and reconciles held buttons
against `MouseEvent.buttons` before forwarding movement. This prevents missed
releases from keeping the tree or scrollbars attached to the cursor. Shell-only
releases are ignored and release handling does not steal focus from the shell.

Mouse motion requests one redraw. Other invalidations retain their three-frame
budget, and neither can shorten explicit Lua frame requests. A frame consumes its
budget at entry so requests made by coroutines during that frame remain pending.

Glyph bitmap positions snap to framebuffer pixels while retaining fractional
font advances and kerning for text layout. The surrounding shell also uses an
integer toolbar button line height to avoid a half-pixel canvas boundary.

The WebGL2 context requests `antialias: false`. Chrome 154's default multisampled
framebuffer with blending left sparse bright pixels on the internal triangle
diagonal of solid dark panels, reproducible directly with two overlapping quads
and visible in framebuffer readback. Single-sample rasterization removes those
seams while preserving texture filtering and glyph alpha blending. The standalone
`tests/browser/test-render-seams.mjs` checks reduced opaque/translucent quads and native
Import/Export panels at DPR 1/2; shader precision, Lua, native draw commands,
canvas placement and frame reuse are unchanged.
The harness remains manual while its fixed import-panel sampling region is
investigated against the current UI; the CI registry records that exclusion.

`../tests/browser-harnesses.json` records development CI coverage and manual
acceptance prerequisites. Platform-sensitive framebuffer, tooltip and frame-timing
checks remain manual where Linux shadow runs exposed unstable results. Their
recorded local results are retained; inclusion in the registry does not imply
that every acceptance harness runs in CI.
Native editing/save/reload and render-reuse acceptance also remain manual after
Linux shadow runs exposed reload timeouts and resize/DPR pixel-parity failures.

The renderer rejects wholly offscreen static quads before texture resolution and
GPU submission, preserving boundary geometry and dynamic texture updates. The
embedded `item-tooltip-cache.lua` adapter memoizes up to 64 item-tooltip
comparison operation sequences within the current build/calculator revision.
It invalidates on edits and bypasses unsupported contracts; the original first
calculation and tooltip formatting remain intact. The pinned PoB checkout is
unchanged. Native tests cover cache invalidation and fallback,
and renderer tests cover clipping boundaries and texture-update side effects.
Release linking retains function names with `-g0 -g2` rather than DWARF, which
otherwise limits Emscripten's Binaryen optimization passes. Full source debugging
remains available in the separate Debug build. No fast-math options are enabled.

The native image bridge interns resource IDs by filename and effective sampler
flags. The JavaScript repository coalesces matching in-flight/loaded resources,
shares their GPU texture identity, and supplies a redraw completion only for a
new successfully loaded image. This prevents temporary influence-icon handles
in the original Items tooltip from causing perpetual loads/redraws and growing
image/texture caches. Native and JavaScript tests cover identity, reloads, flags,
concurrency and failures; a selected-item browser check covers stable caches and
idle redraws without altering packaged PoB source.

The native draw bridge now caches device scale per frame, retains geometrically
grown command storage, checks overflow/allocation failure, and appends string
headers/text without a temporary allocation. Shutdown releases native storage.
The image index is dynamically allocated, validated, sorted and binary searched;
interned resources retain dimensions and notify JavaScript only once. Native
regressions cover serialized bytes, DPR changes, allocation failure, long lines,
malformed/duplicate records, and more than 1,024 image records.

The October 1 native text-width cache avoids repeated Lua/Wasm-to-JavaScript
measurements for identical effective font heights, font indices and UTF-8 bytes.
It owns strings in a collision-checked LRU capped at 4,096 entries and 1 MiB of
text. Original JavaScript measurements remain authoritative on misses; physical
widths are converted using the current device scale. Null strings and scaled
heights at or below two bypass caching, preserving the original bridge behavior.
Initialization/shutdown and an explicit font-change invalidation export clear
entries. Native regression tests and the headless DPR/zoom pixel oracle cover
ownership, collisions, bounds, allocation failures, DPI and all loaded fonts.
The native draw profile exposes hits, misses, crossings and retained bytes;
`?textWidthCache=off` provides the local same-binary comparison mode.
The generic native implementation is submitted upstream in
[pob-web PR #226](https://github.com/atty303/pob-web/pull/226).

Driver startup overlaps broker preparation, the generated Emscripten streaming
loader (including its ArrayBuffer fallback), and six font fetches. Lua starts
only after all prerequisites. The native HTTP helper uses `pob_http_fetch` so its
EM_JS name cannot shadow the generated loader's browser `fetch`. Both streaming
and buffer instantiation retain debug-image registration. Browser regression
checks real streaming success and deliberately forced wrong-MIME fallback.
Successful static image completion requests one
frame; explicit Lua budgets remain authoritative. `runtime-profile.lua`, embedded
beside the existing tooltip adapter, records bounded opt-in calculation/heatmap
timings. Worker diagnostics count bridge calls, retained draw-buffer growth,
observed Wasm capacities, startup phases, image decode costs and broker operations.
An opt-in bounded filesystem trace contains only read-only payload paths. Wasm
capacity and Lua allocation samples are not total process or live-object memory.

The explicit calculation adapter extracts the original pinned `Build:OnFrame`
rebuild block into `DesktopEnsureOutputs`; source hashes and exact anchor counts
reject drift. `calculation-scheduler.lua` stages only known numeric-control change
callbacks, keeping original notification order and undo states. It flushes before
save/export, discrete changes, focus loss, comparison/calculator consumers and
active power work. The model and outputs retain a coherent completed revision
while text is pending. MAIN and CALCS remain together; their arithmetic is intact.
`?synchronousCalculations=1` disables staging. Native tests cover notification order,
all consumer boundaries, bounded queues/waits, cancellation and errors; browser
tests compare semantic XML and undo/redo with synchronous behavior.

`unique-comparison-delay.lua` wraps only the unique database tooltip/control.
It retains base text and delays exact stat differences until a stable 150 ms hover;
wheel, row, revision, modifier, screen or tab visibility changes cancel or restart
pending work. Slow frames preserve the hover deadline. It
invalidates PoB's cached pending tooltip when ready and then calls the original
comparison/cache. Native and browser regressions cover stationary completion,
wheel boundaries, focus-routed wheel input, cancellation and exact tooltip reuse.

Native compression moved to a checked allocation/cleanup helper with GC retry,
full GC before large Timeless inflation and protected Lua result allocation.
The pinned Timeless loader adapter rejects failed inflation before opening a
cache file. The Glorious Vanity seed adapter preserves original binary decoding
and readLUT/remapping, but materializes requested records with 32 cached strings
per node and checkpoints every 256 seeds. Exact source hashes/anchor counts,
exhaustive forward/reverse synthetic seed parity and real-family browser checks
guard updates. The filesystem directory finalizer now tolerates a previously
closed handle, covered by native integration collection tests.

Renderer reuse compares all command bytes plus image/glyph generations, retaining
at most 8 MiB. It skips renderer compilation/submission only, never Lua execution.
Resize, resource, layer and backend changes invalidate it; `?renderReuse=0` disables
it. Unit resource-generation checks and browser pixel/stat/pan comparisons protect
the existing dynamic texture and culling behavior. The standalone runtime probes
are test programs only; they introduced no worker pool, bytecode payload,
decode worker, allocator switch or memory-size change. The later unique-sort
worker integration is documented below.

Desktop archive schema 2 reuses production Browser-PoB's content identity and
complete tree-family principles, not its per-file schema or source pin:

| Desktop field | Meaning relative to production packaging |
| --- | --- |
| `sourceRevision` | Independent desktop release SHA, with any beta backports recorded in preparation provenance |
| package `id` | Core, complete tree version (including Ruthless/alternate), or reviewed Timeless archive identity |
| package `startup` | Source-derived boot requirement (`core` and PoB's declared latest tree); schema 1 reads as eager |
| `sha256`, `bytes`, `uncompressedBytes` | Compressed archive content hash and compressed/expanded sizes |
| package `files[].path`, `bytes` | Exact archive membership, relative to read-only `/root` |
| `directories` | Explicit directory namespace, including empty directories |

`payload-manifest.ts` validates classification, path safety, sizes, uniqueness and
file/directory collisions. The packer uses deterministic calendar fields/order,
publishes verified content-addressed ZIPs before the mutable manifest, and retains
one predecessor generation. Cleanup accepts only validated hashes owned by an
older manifest. `scripts/build/pack.mjs` fingerprints generator inputs, manifest and archives.
The generated-output verifier checks every legacy file byte and directory.

The broker builds the complete immutable namespace from manifest metadata, then
validates and mounts only startup packages before Lua begins. The first open of
a lazy file coalesces one streamed fetch, size/SHA-256/exact-membership checks,
and mount; synchronous reads of lazy sources are forbidden. One post-ready idle
lane prefetches remaining trees before Timeless data. The driver forwards
byte/verification progress to a shell overlay derived from the PoB Codes
Analyzer tokens.

Transport failures retry with bounded no-progress and total-demand deadlines;
integrity failures are terminal immediately. On terminal demand failure the
broker stops subscript workers, the driver terminates the Lua worker, and the
blocked filesystem RPC never returns an errno to PoB. The native bridge also
traps a timed-out manifest-owned root operation. This preserves the original
reason eager loading was chosen: failed asset reads cannot enter tree or
Timeless regeneration paths. Legacy ZIP loading is explicit or selected by a
manifest 404, never by a corrupt manifest/package. Image transport and Lua
virtual paths remain unchanged. Production packaging uses release-relative
asset URLs so `/import2` never falls through to the main web Worker.

The unique-sort worker integration uses the pinned dev source after the five-PR
composite and gem-hover patch. Upstream supplies #10371's evaluator visibility boundary and PR
#10372 supplies PoB's cache; the local delegation adapter only supplies the
browser batch hook used by helper workers.

`../patches/unique-sort-delegation.patch` (SHA-256
`c220a02dc8f792799efb96bdc857ab7aab2567f1e9e466437bff146fa3f73e64`)
extracts the unchanged candidate/slot evaluation loop from
`ItemDBControl:ListBuilder` into `EvaluateItemPower` and adds an optional
batch evaluator with serial fallback. Input blob
`550943265ac25fbe3d4c8ea02e3ef40481840deb` becomes
`e2cbeb9e1ab969f9769c1493b8152c733e5d72e7`.
The pinned source had no callable per-candidate boundary; an external wrapper
alone would have duplicated that loop or replaced ListBuilder. This isolated,
checked hook is the permitted narrow source adaptation. Filtering, slot
eligibility, calculator code and final comparison/order remain PoB-owned.
The patch includes focused upstream specs for absent/partial/full delegation,
zero and invalid-slot values. Those specs were run in a disposable patched
checkout, separately from browser tests.

The driver owns up to three headless workers, starts them concurrently after
readiness, and delegates immutable XML build snapshots plus active weapon set,
sort mode and exact candidate raw data. Build lifetime/revision and operation
generations reject stale replies. The UI worker computes an equal share
through the same evaluator, yielding approximately every 35 ms. Helpers use
25-candidate initial/large-heap chunks, otherwise 100, with a 15-second deadline
per import/chunk request. Parsed candidate reuse is bounded by database keys;
calculated scores are never cached by this integration. Scores use 17-digit
strings across JSON to retain full double precision.

Unique-sort helpers resolve missing catalogue membership through the embedded
`helper-unique-catalogue.lua` adapter instead of completing the entire catalogue
after import. A lazy title index narrows candidates using PoB's original text
normalizers; the original Item constructor must verify the exact database key.
Unresolved keys finish the original loader, including its timeout and rejection
behavior. The index is recreated after each XML import for tree-dependent data.
Scoring still parses the supplied raw item and uses the existing raw-equality
cache; the UI catalogue and score calculations are unchanged. Native regression
fixtures exercise lazy imports, raw edits, undo/redo, reimports, stale jobs,
metric/weapon changes, unknown keys and loader timeouts.

Each helper gets a dedicated broker port restricted to immutable root reads
and its own file descriptors. Shared verified lazy archives are reused.
Helpers have no user storage, network, clipboard, OAuth or
subscript access. Crash, timeout, stale work and memory retirement return to
the original serial path. Import can restart retired helpers; terminal payload
integrity failures close the whole pool and preserve the existing session
failure behavior.

Main, subscript and helper RPC clients reuse transport storage across synchronous
requests. Replies copy metadata and binary data before the next call. Retained
payload capacity is bounded at 4 MiB; larger HTTP responses use disposable buffers.
This reduces startup and reload allocation churn while preserving the shared
memory protocol and its existing 120-second deadline.

The original whole-browser acceptance used a 6 GiB hard budget and 5.5 GiB
admission ceiling. That remains the conservative policy. Desktop user agents
with at least 8 GiB reported RAM, or unavailable RAM information (including
Firefox), use a 7 GiB budget and 6.5 GiB admission ceiling. CPU count controls
helper eligibility separately; it does not select the memory policy. These
device signals do not measure available RAM or guarantee allocation success.
Each helper may reserve up to 1 GiB of Wasm memory, subject to the aggregate
admission model; the pool is not guaranteed three helpers at that maximum.
The main interpreter's 2 GiB cap and maximum of three helpers are unchanged.
On aggregate pressure, batch dispatch pauses until in-flight chunks finish,
then the pool releases excess helpers, retaining validated results and continuing
with two or one helpers as needed. Per-interpreter limits, invalid results and
worker errors still retire the pool for serial fallback. Diagnostics distinguish
helper reduction from retirement. Regression tests cover both memory policies,
combined Power Report fields, exact ordering, in-flight growth and cancellation.
Conservative runtime guards reserve space beyond observed Wasm capacities;
they are not an OS process-memory limiter. Mobile, low-core/low-memory devices
and unadmitted UI heaps remain serial. `?helpers=0` forces serial comparison.
Future source updates repack with checked patch/hash evidence and rerun
equivalence, memory and affected regressions; a changed callable contract
requires adapter maintenance. An equivalent upstream hook can replace the
carried patch during normal maintenance. No upstream merge is required.

`../scripts/lib/process-memory.mjs` samples Windows private commit for a dedicated browser
process tree, validating process creation times on parent/child edges.
Initial parent-ID-only results adopted unrelated processes after PID reuse
and were rejected. `../tools/profiles/profile-unique-memory.mjs` adds diagnostics only to
in-memory acceptance archives; it never changes packaged PoB. The finite
`../tests/browser/test-helper-workers.mjs` entry point compares full-precision scores,
ordering and complete canonical exports, exercises all Timeless families and
reimports, and checks cancellation, failures, containment and mobile serial
mode. Reports identify the exact Wasm, runtime sources, fixtures, harnesses,
browser and machine; headless/sub-interval memory limits are explicit.
This is manual Windows-only acceptance evidence; it is excluded from the
development browser CI subset in `../tests/browser-harnesses.json`.

Helper startup remains eager by default. The October 1 opt-in `helperStart=lazy`
policy advertises eligible capacity without creating interpreters until a sort
delegates work. Pool profiling distinguishes armed capacity, booting and ready
workers, recording start count and startup duration. Both policies preserve
admission, cancellation, failure fallback and exact sort/export equivalence;
lazy startup reduces pre-sort allocations but adds first-sort latency.

Eligible eager capacity is advertised while the pool boots. Reports and sorts
submitted during startup await the existing startup promise before checking
generation and admission, allowing the first operation to use helpers instead
of falling back merely because boot is incomplete. Concurrent boot preserves
the three-worker limit, cancellation, memory admission and serial fallback;
failure retires all workers, and detached members cannot continue booting.
Helper-pool unit tests cover early submission, cancellation while waiting,
teardown and partial boot failure. First-operation gains depend on helper
readiness; active-report peak memory can increase when helpers perform work.

The item-hover experiment replaces the raw calculator-output cache with a bounded
cache of exact comparison `AddLine`/`AddSeparator` calls. It wraps only
`ItemsTab:AddItemStatDifferences`, retaining PoB's calculations, special-jewel
spec reconstruction and tooltip layout. It invalidates on build/calculator,
item, slot, view and formatting changes and bypasses unsupported contracts.
The former cache copied complete output graphs, including requirement-source
item/gem references, on both misses and hits. Diagnostic switches retain the
former cache and an uncached path for comparison; aggregate copy/cache counters
retain no build or item strings. `../tools/profiles/profile-item-hover.mjs` appends diagnostics
only to hash-verified in-memory acceptance packages, compares full tooltip text
and complete canonical exports, and records frame CPU rather than GPU latency.
The operation cache requires no pinned PoB source or calculator arithmetic changes.

Item-list hover tooltips now schedule `ItemsTab:AddItemStatDifferences` on one existing
helper-pool member through `item-comparison-workers.lua`. The immutable snapshot
includes the build epoch/revision, raw candidate (including selected variants),
owned item identity, comparison slot and numeric formatting options. The helper
calls PoB's original method and returns validated primitive tooltip operations;
up to 64 completed results are retained per revision. The unique database keeps
its existing 150 ms transient-hover delay; no longer delay is introduced.
The pool serializes comparisons with its other jobs, discards superseded results,
can start one member when parallel sorting is disabled, and retains the existing
memory admission limits. Cold helper startup and snapshot hydration remain
first-comparison costs. `itemComparisons=0` selects the original synchronous path
for diagnostic parity checks and existing UI-calculator profiling.
Explicit item editing panels retain their original comparison/refresh path.

Comparison file requests use a separate payload progress reason, resolved by the
same manifest and integrity checks as other reads. They do not display the global
loading overlay. A terminal comparison payload failure retires its helper before
Lua can receive a failed read; ordinary UI demand failures retain their existing
fatal behavior. A UI demand for the same in-flight package promotes its progress
back to the foreground. The native adapter tests and browser comparison harness
cover stale replies, exact tooltip parity, unchanged player stats and continued
input handling while a jewel download is deliberately held open.

The runtime-memory adaptation embeds `gc-policy.lua` before both boot paths.
The driver supplies role-specific pause values (UI 100, helper 400); choosing
400 leaves `collectgarbage` unwrapped. Other values intercept only `setpause`,
forwarding every other GC operation and preserving existing explicit collections
and native allocation-failure recovery. The actual policy is in runtime diagnostics.

`CMakeLists.txt` enables the vendored Lua implementation's existing `LUA_NANTRICK`
and little-endian mode, without editing Lua or PoB source. Tagged values occupy
8 bytes on wasm32, preserving double-precision numbers. The root wrapper's
`--compact-values=off` restores 16-byte values. Common compile flags apply to
the driver and every Lua-containing native test; those tests also use the same
growable mimalloc heap. Static layout assertions and numeric/table/GC tests
cover both representations, including NaN, infinities, signed zero, subnormals,
large exact numbers and the existing += parser behavior. The 2 GiB ceiling,
string settings and exception mode are unchanged. The measured dlmalloc
alternative was rejected and its experimental switch removed.

The finite `../tests/browser/test-runtime-memory.mjs` comparison composes the existing profiler,
sampler and full-export canonicalizer. Saved baseline binaries are routed only
to the isolated test browser. It checks five fresh-build sorts, all retained
Timeless families, a completed heatmap, exact full-precision scores/order and
complete exports. Original-policy memory retirement is retained in memory
evidence but cannot inflate the speed comparison; the candidate must never
retire. Local acceptance and final-build candidate remeasurement recorded 15.3%
lower median private-commit peak, 10.2% faster warm sorts and 2.1% faster heatmaps. Detailed figures,
reproduction and update requirements are in `../README.md`.
This comparison is manual Windows-only acceptance evidence and is excluded
from the development browser CI subset. The recorded results above are retained.

The October 6 browser node-power adapter is retained in
`../patches/node-power-delegation.patch` and checked by
`../scripts/patches/node-power-patch.mjs`. The pin records its patch and exact
CalcsTab source/result identities. Every pack and release includes it; the
adapter itself leaves the prepared desktop checkout unchanged. The source
composite also carries the relevance and environment-reuse patches documented
below. It shares the existing bounded helper pool, preserving PoB calculation
functions, #10381's
context-aware cache keys, and result merge order. Eligible release sessions enable it by default;
`?nodePowerHelpers=0` forces serial calculation for diagnostics.

The October 6 compact-status-text adapter is retained in
`../patches/compact-status-text.patch` and checked by
`../scripts/patches/status-text-patch.mjs`. It reduces only the Timeless Jewel
league notice, the gem dropdown's sorting progress, and the power-report
progress toast to PoB's ordinary 16-unit control text. Other toast headings and
control typography are unchanged. Exact source/result identities keep this
browser-only presentation adjustment separate from the prepared checkout.

The October 12 `build-list-pending-folders` adapter is retained in
`../patches/build-list-pending-folders.patch` and checked by
`../scripts/patches/build-list-pending-patch.mjs`. It changes only
`Modules/BuildListHelpers.lua`: a folder containing the exact
`.pob-codes-import.pending` sentinel is neither displayed nor recursively
scanned. The broker owns that marker, its random ownership token, and a private
recovery manifest; successful sequential writes become visible by removing the
marker. This is a browser failure-containment seam, not a change to build XML,
sorting, filtering, or normal desktop folders. Source/result blob identities
and the pack-time overlay ledger guard drift.

Delegation uses the authoritative `data.powerStatList` entries for every node
metric, including Full DPS, Offence/Defence, defensive and minion metrics.
Standard, All and nonnegative integer custom depths are eligible, with at least
200 evaluation items. Timeless families use the same immutable XML import and
node resolution as the serial evaluator; there is no family allowlist. Small
workloads, item-only metrics, unknown definitions and invalid depths stay serial.
Failed or unavailable helpers also return to serial calculation. Helpers
retain the existing desktop CPU/memory admission checks and keep build inputs
only in memory. This is a browser-owned adaptation, not a desktop PoB contribution.

Node-power helper jobs now select GC pause 100 before importing their build,
avoiding transient heap growth that could retire an otherwise eligible helper.
Unique-item work restores its configured pause (400 by default), including the
original unwrapped collector at 400. Explicit collections and allocation-failure
recovery are unchanged. `runtimeGCPolicy.pause` is the active policy;
`configuredPause` and the pool's `gcPause` retain the configured startup setting.
The UI's share of delegated work yields between complete evaluations after
approximately 20 ms. The 2 GiB Wasm ceiling and whole-browser admission budget
are unchanged. The per-helper retirement threshold is now 1 GiB, allowing
the observed 708 MiB Firefox helpers when the aggregate budget also permits them.
Pool diagnostics preserve the
last retired workers' capacities so a fallback's memory cause remains inspectable.

`../tools/profiles/profile-heatmap.mjs` checks exact heatmap and full-report
snapshots and records report time, bounded worker-response samples, frame CPU
time and completed-frame gaps. Response samples include worker/broker queueing;
they are not input-to-paint measurements. Restart trials check superseded jobs
against fresh imports. Report diagnostics expose per-report mode, fallback reason,
metric, depth, completion and local/remote counts separately from cumulative pool
counters; sanitized debug exports retain these aggregate fields. Composite
Offence/Defence replies preserve all three numeric fields. Each pool import and
chunk retains its bounded deadline; total report time no longer discards healthy
long-running work after 60 seconds and repeats it serially.
The node-power adapter announces each report through PoB's existing
progress callback at 0% before planning or helper calculation. It publishes the
fraction of evaluated items from UI work and validated helper chunks as each
chunk finishes, instead of waiting for the whole helper batch. Counts are scoped
to the current request; cancelled/replaced requests and late updates cannot
advance a new report. Final replies and tail handoffs count each item once,
preserving the original total. Progress stays monotonic through the final
merge and is capped at 99% until the completion callback removes the toast
immediately after publishing the report. Immediate removal avoids leaving a
99% toast on an idle canvas before PoB's timed hide animation can finish. It
respects dismissal, restores the indicator when reopening a pending heatmap,
and removes stale report toasts on build replacement/shutdown. This changes no
calculation scheduling or helper policy; PoB's existing toast throttle applies.
The unique-item sorting adapter likewise displays the percentage of evaluated
items while waiting, counting UI evaluations and each validated helper chunk
through the same request-scoped progress channel. It rejects invalid or regressing
counts, counts final replies once, and stays below 100% until results are ready.

If helpers finish before the UI share, one handoff moves at least 25 remaining
serializable evaluations to the idle pool. Completed evaluations keep their
original indices, unresolvable nodes remain local, and revision/metric/depth
cancellation checks also cover the handoff. Diagnostics count this transfer.

Firefox profiling uses an isolated loopback proxy so worker requests receive the
same verified diagnostic package and Lua seed as the UI. The profiler inspects
both Juggler Runtime and WorkerMain and rejects automation without the upstream
`allowUnobservedWasm` fix, which otherwise disables the optimizing tier. An
explicit `--firefox-executable` may select a separate test installation; no
installed browser or user profile is patched by the profiler. Browser and
harness identities remain in the report.

### Power Report relevance pruning (October 8)

The source composite now includes the separate local
`../patches/power-report-relevance-pruning.patch` after the five upstream PRs.
Its SHA-256 is
`a71414ce8b2e317d111087b4c28b99d219091084e155d0db8c9e71a9ec9ed7c4`.
The 13-file source/spec patch records calculation reads and conservatively
reuses the unchanged output for irrelevant pure node additions. Uncertain
cases and unsafe cached calculations retain the normal calculation path.
It is tracked in
[Path of Building #10383](https://github.com/PathOfBuildingCommunity/PathOfBuilding/pull/10383)
and is required in future bundles until equivalent behavior is present in the
pinned base.

On October 15, 2026, this patch and the source composite were regenerated from
their exact recorded trees with expanded unified-diff context. The additional
context makes every retained preimage unambiguous to the fail-closed drift
matcher after upstream duplicated a nearby aura-condition block. Source and
result blob hashes, the composite result tree, and shipped behavior are
unchanged; this was patch-evidence maintenance, not a source-pin update.

### Power Report environment reuse (October 12)

The source composite next applies
`../patches/power-report-env-reuse.patch` (SHA-256
`e450d5c65ae369e39909a0ec2c76c35f45d5dec605ec8c0fe767be57bc5bddae`).
The seven-file source/spec patch captures one setup snapshot per Power Report
operation and reuses it only for passive overrides proven independent of setup.
Calculation-owned state is restored between candidates, setup database writes
are replayed, and uncertain changes retain a fresh environment. The regression
coverage includes independence, copy-on-write, state restoration, snapshot
lifetime, and exact report output.

The checked node-power delegation patch is rebased on both source layers. It
shares `CreateNodePowerCalculator` between the serial fallback and helper operations;
observers, node memos, and setup snapshots last for one operation only. Helpers
construct it after selecting the report metric and obtaining a fresh
calculator. The private unpruned validation path also bypasses relevance
pruning, setup reuse, and delegation. This integration does not change report
traversal, cache keys or merge order. See
`../docs/BUNDLED_POB_CHANGES.md` for retention and upstream absorption rules.

### Homepage link launch (October 15)

`boot.lua`'s `loadBuildFromCode` opens a decodable code from the build selector
with `main:SetMode("BUILD", false, "Imported build", xml)` and
`newModeChangeToTree`, the path PoB uses for a startup import link. It replaces
an unnamed `Build:Init` followed by the import tab's "Import to a new build"
re-initialization; codes that do not inflate, and imports from BUILD mode, keep
the import-tab path. `Driver.loadBuildFromCode` can skip helper startup for a
launch import, and `prefetchPayloadPrefixes` lets the host background-load lazy
packages (a launch build's Timeless Jewel table or tree version) after the
startup packages. These are implemented but not yet released; see
`../docs/performance/COLD_START.md#homepage-link-launch`.

### Mastery-option ModCache supplement (October 15)

`packages/packer/src/pack.ts` gains two modes. `--stage` writes the adapted
sources the payload would contain, without images or packages.
`--mod-cache-supplement=<file>` appends a generated `main:SaveModCache` module
to the packaged `Data/ModCache.lua` through
`../scripts/patches/mod-cache-supplement-patch.mjs`, which checks the shipped and
result blob hashes recorded under `generated.masteryModCacheSupplement` in
`../source-pin.json` and accepts only new keys. `../scripts/build/pack.mjs`
stages the sources, generates the module with `../scripts/build/mod-cache`, packs,
and verifies the packed packages before writing provenance.

The generator compiles this directory's vendored Lua and luautf8 with
`../scripts/build/mod-cache/lua-runner.c` for Node. It uses the same digest-pinned
`emscripten/emsdk:6.0.6` image and the driver's compact-value definitions, with
networking disabled. The runner is cached under `.runtime/` by the hash of its
inputs and is never part of the payload or driver. See
`../docs/BUNDLED_POB_CHANGES.md#generated-pob-data` for the exactness checks.

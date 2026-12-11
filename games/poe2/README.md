# Browser PoB for Path of Exile 2

The editor runs the official community PoB2 beta
in the same WASM driver and fullscreen viewport as PoE1. The [pin](source-pin.json)
records the [December 11, 2026 beta](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/commit/bdce84afd83e0f3d88dfa2f64c3bc3fca13c0c90) (`0.25.0`),
including the 1.0 passive tree and native PoB Codes sharing,
the assembled Git tree, and the [license](LICENSE.md). The reviewed
[PoB2 PR #2715](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/pull/2715)
fixes Master at Arms Warband choices. Reviewed PRs
[#2709](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/pull/2709)
and [#2710](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/pull/2710)
add support for specific 1.0 passive mechanics and wording. Their pinned source
and each assembled tree are recorded until the changes land upstream.
The [performance review](performance.md) records which PoE1 changes apply.
The PoE1 in-game UI patch set is specific to its own payload.

## Opening and saving builds

At `/browserpob/`, choose **PoE 2**. The header, segmented progress display,
About dialog, zoom and fullscreen controls are shared. Browser storage keeps
the games' build lists and settings in separate directories. Selecting a game
sets the preference for future visits. A build link opens its own game in
that tab and preserves your preference for your next direct visit.

Open a build from its PoB Codes page or import a code using PoB2's native
Import/Export tab. **Desktop PoB** downloads the open build as XML for the
PoB2 desktop app. **Open Build** shares through the configured PoB Codes
API and requires PoE2 uploads to be enabled there. The hosted character
API and folder-import sidebar are PoE1 integrations.

The native Import/Export tab also accepts `pob.codes/b/…` links and offers
`pob.codes` as a sharing destination. Upstream
[upstream PR #2641](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/pull/2641)
provides both behaviors.

## Build and refresh

The [browser compatibility patch](browser-compat.patch) translates the beta's
optional indexing, `continue`, compound subtraction and pipe lambda to the
Lua syntax supported by the shared WASM interpreter. Large DDS textures are
served in parts of up to 16 MiB and decoded from their original bytes. All
six upstream tree versions ship. The payload provenance records the image
and part hashes that the release verifier checks.

Use the [local setup](../../README.md#local-setup) once for both games.
`npm run pack:poe2` prepares only PoE2. `npm run pack` prepares both.
The generated PoE2 payload lives in `.runtime/payload-poe2/`. On the
development server, open the usual editor at `http://127.0.0.1:3010/`.

To update the beta, resolve the official repository's `refs/heads/beta` and
`refs/heads/dev`. Review the commits since their merge base and pin both revisions,
the merge base and the assembled tree. If carrying unmerged pull requests,
pin each head and assembled tree. For a multi-commit pull request, record its
complete linear commit list in `commits`, oldest first, ending at the pinned
head. For a pull request based on an earlier development revision, record that
revision as `baseRevision`. The packer checks every parent, verifies that an
older base is an ancestor of pinned dev, and checks each resulting merge tree.
Missing history, an unlisted commit, or a changed tree stops the build.
Verify the beta manifest and upstream
license bytes, then review each retained patch against the assembled source.
The packer keeps the beta manifest and marks it as an installed beta so PoB
uses its normal save directory and keeps developer mode disabled.
Repack, rebuild the native driver when its sources change, and exercise
a PoE2 build from the selector and a link. Check its export in PoB2, both
games' storage, switching, fullscreen and About. Build and verify the
two-game release and run the headless release tests.

Run the upstream ImportTab spec from the assembled source to check that it can
import a PoB Codes link with a query string and fragment.

Both payloads and the single shell go through the [editor release process](../../docs/RELEASING.md).
The existing static editor deployment owns the canonical URL and retains
the preceding generation for sessions already open.

## Desktop comparison

The [public test build](smoke-fixture.mjs) is a level 57 Witch with Fireball
at level 10, an equipped life ring and the Spell Damage node next to the
Witch start. The fixture has 789 Life,
43.335 average hit, 7% critical strike chance, 35 mana cost, and 36.1125 hit
DPS. The release browser test opens, exports and reimports the build, then
checks the XML download and sharing action.

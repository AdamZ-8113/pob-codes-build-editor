# Browser PoB for Path of Exile 2

The editor runs [PoB2 0.28.1](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/commit/60e8e7c4b761f12421c6b883e17cf6fa7a94ab65)
with [seven subsequent dev commits](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/compare/60e8e7c4b761f12421c6b883e17cf6fa7a94ab65...4ba08639de67463507c46df7a84a7f54c85f2e5c).
The [pin](source-pin.json) records the release commit, its tree, the ordered
commits, the final tree, the [license](LICENSE.md) and the compatibility patch.
The release fixes Enduring Legacy, item imports and skill calculations, and
reduces memory retention during path calculations. The seven commits correct
the spelling of evadable, Spectre Spirit costs, Iron Grip and Iron Will, Rage
loss and delay, and levels inherited by support-granted skills. They also add
Commanding Rage's minion attack speed and missing Spectre skills.
Eligible heat maps and Power Reports use the shared calculation workers.
The [performance review](performance.md) covers PoB2 calculation backports,
cache invalidation and the PoE1 optimizations used by this payload.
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

The [browser compatibility patch](browser-compat.patch) translates PoB2's
optional indexing, `const`, `continue`, compound assignments and pipe lambda to the
Lua syntax supported by the shared WASM interpreter. Large DDS textures are
served in parts of up to 16 MiB and decoded from their original bytes. All
six upstream tree versions ship. Tree images with identical SHA-256 hashes
share one physical asset within the same generation. An optional fourth
column in `.image.tsv` maps duplicate names directly to that asset. Each
original name remains present in its tree package, with its original dimensions.
Split textures keep their own parts. The payload provenance records the image
and part hashes that the release verifier checks.

Use the [local setup](../../README.md#local-setup) once for both games.
`npm run pack:poe2` prepares only PoE2. `npm run pack` prepares both.
The generated PoE2 payload lives in `.runtime/payload-poe2/`. On the
development server, open the usual editor at `http://127.0.0.1:3010/`.

For a tagged release, resolve the upstream `v<version>` tag to a commit and
tree. Pin those identities, `branch: "master"`, the numeric version and the
release timestamp. Omit `backports` for a tagged release. The packer verifies
the tag on first fetch, then checks the commit, clean tree, license and manifest
version on preparation. The browser marks that version as an installed release
so PoB uses its regular save directory and keeps developer mode disabled.
Review both checked patches against the new source. In particular, verify
that new Lua syntax works with the shared interpreter and that delegated
calculations use the same node eligibility rules as upstream.

For a release commit followed by reviewed linear dev fixes, set
`backports.base` to the release revision and list every subsequent commit
in `backports.commits`, oldest first. Set `devRevision` to the last commit
and `mergedTree` to its tree. The packer fetches that exact revision and
checks every parent back to the release, both trees and the unchanged manifest.
This is how 0.28.1 was pinned before a release tag was available.

When testing an upstream beta with backports, pin the beta and dev revisions,
their merge base and the assembled tree. Pin each additional PR head and
assembled tree. For a multi-commit PR, record its complete linear commit list
in `commits`, oldest first. For an older base, record `baseRevision`.
The packer verifies every parent, the base's ancestry and each merge tree.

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
Witch start. The fixture has 731 Life,
48.685 average hit, 7% critical strike chance, 35 mana cost, and 40.570833 hit
DPS. The 1.0 fixture allocates Candlemass' Essence and has 751 Life.
The release browser test opens, exports and reimports the build, then
checks the XML download and sharing action.

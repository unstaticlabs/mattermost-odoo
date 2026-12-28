# mattermost-odoo

Odoo links in Mattermost show what they lead to: a task with its stage, people
and deadline, any other record in a few words, and a Knowledge note that one
reads whole in the right-hand panel. This repository holds both parts of the integration for `chat.unstaticlabs.com` and
`odoo.unstaticlabs.com`:

| Folder | What it is | How it ships |
|---|---|---|
| `mattermost-plugin/` | The Mattermost plugin `com.unstaticlabs.odoo` (Go and React) | `make usl-deploy` in that folder, from a Mac with the `odoo` SSH alias |
| `odoo/usl_mattermost/` | The Odoo module | The Odoo repository (`unstaticlabs/odoo`) pins a commit of this repository, and its image build copies the module into `/mnt/custom-addons` |
| `docs/api.md` | The API between the two, version 1 | Change it first, then both parts |

Nobody links an account. Both apps log in with Pocket ID, and the Pocket ID
user id joins a Mattermost user to an Odoo user.

![Cards under two messages of a bot, and a note open in the panel](docs/images/note-panel.jpg)

Two kinds of cards exist, and `docs/api.md` has the rule of each:

- **Stored task cards.** The plugin adds a task's card to the post when its
  author sends it, for a project that the channel may see. Mobile shows them too.
- **Previews.** The web and desktop apps ask Odoo what the other links lead to,
  with the rights of the person who looks. Bots' posts and notes have these.

## Status

- `docs/api.md`: version 1, with every request and response body.
- `odoo/usl_mattermost/`: source consumed through the Odoo distribution's pinned
  repository binding. Qualify it with the distribution's native module tests.
- A runtime audit on 12 November 2026 observed Mattermost plugin version 0.2.1.
  Its exact deployed Git revision has not been established; a version number
  alone does not identify the deployed source.
- `.github/workflows/plugin-ci.yml` qualifies plugin source and the Linux bundle
  on pull requests, pushes to `main` and manual runs. It retains the archive under
  the workflow checkout SHA. Deployment remains a separate operation.

Known limit: a live refresh changes the post's attachments, so Mattermost shows
the poster's message as "(edited)". The first card, added while the message is
posted, does not.

## Plugin settings

The plugin reads its settings from environment variables of the Mattermost
server first, then from System Console > Plugins > Odoo:

| Environment variable | Setting | Value |
|---|---|---|
| `USL_ODOO_URL` | Odoo URL, which must start with `https://` | `https://odoo.unstaticlabs.com` |
| `USL_ODOO_PLUGIN_KEY` | Plugin signing key | the same value as Odoo's `usl_mattermost_plugin_key` file |
| `USL_ODOO_WEBHOOK_KEY` | Odoo webhook key | the same value as Odoo's `usl_mattermost_webhook_key` file |
| `USL_ODOO_PREVIOUS_WEBHOOK_KEY` | Previous Odoo webhook key | only during a rotation |

On `chat.unstaticlabs.com`, the gitops compose sets the variables from
Komodo variables that rotator writes, so no key is typed in the System
Console.

The plugin also creates the bot `@odoo`, which announces in a channel when
someone links or unlinks a project there.

## Test the Odoo module

Run the tests with the `test` service of the Odoo repository, with this
module mounted next to its add-ons. From `~/projects/odoo`:

```bash
docker compose -p usl-odoo-saas-19-3 --profile test run --rm -v ~/projects/mattermost-odoo/odoo:/mnt/mattermost-odoo:ro -e ODOO_ADDONS_PATH=/opt/odoo/addons,/opt/odoo/odoo/addons,/mnt/custom-addons,/mnt/oca-addons,/mnt/mattermost-odoo -e ODOO_INIT_DB=odoo_addon_test_usl_mattermost -e USL_EINVOICE_LIVE_ENABLED=0 -e USL_EREPORTING_LIVE_ENABLED=0 test odoo --config=/etc/odoo/odoo.conf --database=odoo_addon_test_usl_mattermost --init=usl_mattermost --without-demo=true --workers=0 --max-cron-threads=0 --test-enable --test-tags=/usl_mattermost --stop-after-init
```

The test image must exist: `docker compose -p usl-odoo-saas-19-3 --profile test build test`.

## The plugin

- Built from `mattermost/mattermost-plugin-starter-template` at commit
  `c332fdcc` (2026-10-15). The template's licence is in
  `mattermost-plugin/LICENSE` (Apache 2.0).
- `make usl-dist` builds a bundle with Linux binaries only. `make usl-deploy`
  builds it and installs it with `scripts/usl-install.sh` (SSH to the host,
  `mmctl --local` in the container).
- The version comes from git: a tag `v<version>` on the commit you build, for
  example `v0.1.0`. Use build metadata (`+usl.N`) for a rebuild of the same
  version, never a pre-release (`-usl.N`): Mattermost treats a pre-release as
  older.

### Qualify a plugin change

Use the Go version declared in `mattermost-plugin/go.mod` and the Node version in
`mattermost-plugin/.nvmrc`. From `mattermost-plugin/`:

```sh
make manifest-check apply
go vet -mod=readonly ./server/... ./build/...
go test -mod=readonly -race ./server/... ./build/...
npm ci --prefix webapp
npm run lint --prefix webapp
npm run check-types --prefix webapp
npm run test-ci --prefix webapp -- --ci
make usl-dist
python3 scripts/verify-usl-bundle.py dist/*.tar.gz
```

The native preparation generates the ignored Go and frontend manifests required
by the tests. Go checks name only the plugin and build-tool packages, so Go
samples inside frontend dependencies are not treated as product packages.
`npm ci` uses the committed lockfile; the bundle then follows the existing
`usl-dist` target. Verification checks the manifest, actual Linux amd64/arm64 ELF
headers, nonempty web entry and archive size below 90 MiB, and reports its SHA-256.

CI uses read-only repository permissions, immutable official action revisions and
the declared runtime files. It receives no service credentials and performs no
installation on Mattermost or Odoo. Its retained bundle proves source/build
qualification; runtime source attribution and service behavior are checked at
deployment.

## The Odoo module

The module lives here, so that a change to the API changes both parts in one
commit. It follows `ARCHITECTURE.md` of the Odoo repository: an isolated custom
module that depends only on `project`, `usl_knowledge` and `usl_pocketid`, and
changes no Odoo core file. What a link leads to is read by `usl_knowledge`, which
answers the same question for the notes in Obsidian.

## Secrets

Two keys, one for each direction, both tracked in rotator. See `docs/api.md`.
No Odoo API key and no per-user secret exist.

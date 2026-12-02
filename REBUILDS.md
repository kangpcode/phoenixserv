# Retro reconstructions (1.1.0 – 1.3.5)

## What these are

`PhoeniXServ-<version>-retro-<arch>.<ext>` packages are **reconstructions**, not
historical artifacts.

The repository contains tagged real source milestones at:

| Version | Real source state |
| --- | --- |
| 1.1.0 | commit `112bbf13f` (initial fork release) |
| 1.3.6 | tag `v1.3.6` (`7fba546e7`) |
| 2.1.0 | current `phoenixserv` branch |

Versions 1.2.0 through 1.3.5 (and intermediate 2.0.0 changelog milestone) existed as changelog entries without separate multi-platform historical source trees.

A retro package stamps an older version into the package metadata (`Version:`, `app.asar` `package.json`, `Description:` noting reconstruction, `-retro-` artifact name).

## How they are built

```bash
./scripts/build-retro.sh              # all versions
./scripts/build-retro.sh 1.2.0 1.3.2  # selected versions
```

The script sets `PHOENIX_RETRO_VERSION`, which `scripts/app-builder.ts` forwards
to electron-builder as `extraMetadata.version` plus a `-retro` artifact name.
Artifacts and the `RETRO-NOTES.txt` checksum manifest land in `release/retro/`.

## Publishing

Tagging `v2.1.0` (or triggering `workflow_dispatch` with `2.1.0`) and pushing publishes the real multi-platform release through
`.github/workflows/release.yml`. Retro packages can be published on demand with
`.github/workflows/retro-release.yml` (manual dispatch); it marks the release as
a pre-release and uploads the `.deb` files together with `RETRO-NOTES.txt`.

# Retro reconstructions (1.1.0 – 2.1.0)

## What these are

`PhoeniXServ-<version>-retro-<arch>.<ext>` packages are **reconstructions**, not
historical artifacts.

The repository contains tagged real source milestones at:

| Version | Real source state |
| --- | --- |
| 1.1.0 | commit `112bbf13f` (initial PhoeniXServ release) |
| 1.3.6 | commit `7fba546e7` (rebrand pass, icons & installer) |
| 2.1.0 | commit `403218874` (auto-update popup & cloud node sync) |
| 2.3.6 | current `phoenixserv` branch (`v2.3.6` latest release) |

Versions `1.2.0` through `1.3.5` and `2.0.0` existed as changelog milestones without separate multi-platform historical source packages.

A retro package stamps an older version into the package metadata (`Version:`, `app.asar` `package.json`, `Description:` noting reconstruction, `-retro-` artifact name).

## How they are built

```bash
./scripts/build-retro.sh              # all versions (1.1.0 – 2.1.0)
./scripts/build-retro.sh 1.2.0 1.3.2  # selected versions
```

The script patches `package.json` cleanly around each build, forwards the version to electron-builder, and stores artifacts and the `RETRO-NOTES-*.txt` checksum manifest in `release/retro/`.

## Publishing

- Tagging `v2.3.6` (or triggering `workflow_dispatch` with `2.3.6`) and pushing publishes the real multi-platform latest release through `.github/workflows/release.yml`.
- Previous versions (`1.1.0` – `2.1.0`) can be published per-version (`per-version-tags`) on demand via `.github/workflows/retro-release.yml` (`workflow_dispatch` or `retro-sync-*` tag push).

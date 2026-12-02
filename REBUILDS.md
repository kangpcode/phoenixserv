# Retro reconstructions (1.1.0 – 1.3.5)

## What these are

`PhoeniXServ-<version>-retro-<arch>.<ext>` packages are **reconstructions**, not
historical artifacts.

The repository only ever contained real code for two versions:

| Version | Real source state |
| --- | --- |
| 1.1.0 | commit `112bbf13f` (initial fork release) |
| 1.3.6 | current `phoenixserv` branch |

Versions 1.1.0 (multi-platform) and 1.2.0 through 1.3.5 existed only as changelog entries or initial Linux builds. No multi-platform source snapshot survived for them, so an authentic build is impossible.

A retro package therefore takes the **current 1.3.6 source tree** and stamps an
older version into the package metadata. Concretely, it differs from 1.3.6 only
in:

- `Version:` in the Debian control file,
- `version` in the bundled `app.asar` `package.json` (shown in About),
- the `Description:` line, which states that it is a reconstruction,
- the artifact name, which contains `-retro-`.

Application code, dependencies and features are identical to 1.3.6. Do not
present these packages as what shipped on those dates, and do not use them to
reason about regressions in old releases.

## How they are built

```bash
./scripts/build-retro.sh              # all versions
./scripts/build-retro.sh 1.2.0 1.3.2  # selected versions
```

The script sets `PHOENIX_RETRO_VERSION`, which `scripts/app-builder.ts` forwards
to electron-builder as `extraMetadata.version` plus a `-retro` artifact name.
Artifacts and the `RETRO-NOTES.txt` checksum manifest land in `release/retro/`.

## Publishing

Tagging `v1.3.6` and pushing publishes the real release through
`.github/workflows/release.yml`. Retro packages can be published on demand with
`.github/workflows/retro-release.yml` (manual dispatch); it marks the release as
a pre-release and uploads the `.deb` files together with `RETRO-NOTES.txt`.

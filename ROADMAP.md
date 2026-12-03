# PhoeniXServ Roadmap

Current lines: **desktop app 2.3.6** · **cloud panel 1.1.3**

PhoeniXServ versions the desktop app and the `phxserv-cloud` panel independently. The roadmap
below tracks both lines. Shipped work is documented in [`CHANGELOG.md`](CHANGELOG.md) and on the
website at [`/changelog/`](https://kangpcode.github.io/phoenixserv/changelog/); this page only
looks forward.

## Shipped — app 2.3.6 / cloud 1.1.3

- Linux blank-window fix: GPU compositing and hardware acceleration disabled on Linux.
- Main window re-creation resets renderer readiness and clears stale window references.
- Storage reads tolerate empty/expired entries; Podman and Startup Groups no longer crash.
- GitHub OAuth defaults refreshed, plus a GitHub App manifest and creation script.
- Public roadmap and changelog shipped for both version lines.

## Next — app 2.4.0

- **Unified updater** — one update surface that reports app and cloud panel versions side by side,
  with per-line channels (stable / beta) and clear release notes.
- **Cloud panel health** — a node health view for the cloud panel: service state, queue backlog and
  certificate expiry in one screen.
- **Startup group snapshots** — export and import a startup group (exact service versions and
  ports) so a team can share a reproducible local stack.
- **Linux packaging** — keep `.deb`, `.rpm` and `.AppImage` in lockstep and add an automatic
  post-install smoke test on the release workflow.

## Next — cloud panel 1.1.x

- **Release channel sync** — the panel follows its own line (`1.1.x`) without ever comparing
  against the app's `2.x` releases.
- **Roadmap & changelog inside the panel** — link the website roadmap and changelog directly from
  the panel footer.
- **Upgrade safety** — pre-update state backup and a one-click rollback for failed panel updates.

## Later — 3.0

- **Shared plugin catalog** — the same plugin package installs in the desktop app and the cloud
  panel, with a single signature and capability manifest.
- **Remote nodes** — manage several `phxserv-cloud` nodes from one panel, with per-node licenses
  and telemetry.
- **Native licensing v2** — offline activation with hardware-bound license files, replacing the
  current portal-verified flow.
- **ARM64 parity** — Linux ARM64 and Apple Silicon builds published from the same release tag.

## How this roadmap works

- Items move to [`CHANGELOG.md`](CHANGELOG.md) when a release ships; nothing is removed from the
  roadmap silently.
- Dates are target windows, not promises. Version numbers can change before release.
- Feature requests go to the GitHub issue tracker: <https://github.com/kangpcode/phoenixserv/issues>.

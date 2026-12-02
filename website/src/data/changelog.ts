export interface ChangelogEntry {
  version: string
  date: string
  title: string
  summary: string
  changes: string[]
}

export const changelog: ChangelogEntry[] = [
  {
    version: '1.1.0',
    date: '2026-12-02',
    title: 'PhoeniXServ 1.1.0 — first public fork release',
    summary:
      'A complete rebrand of FlyEnv 4.21.1 with a Liquid Glass interface, a Creator page, an independent license document and a release installer.',
    changes: [
      'Rebranded product, executable, package name, icons, desktop entry and every bundled locale to PhoeniXServ.',
      'Added the Liquid Glass theme layer (src/render/style/liquid-glass.scss) and refined controls, surfaces and gradients.',
      'Added a Creator page describing the maintainer, origin, repository and license.',
      'Rewrote LICENSE as a self-contained BSD 3-Clause document and expanded NOTICE with trademarks, scope and support details.',
      'Shipped LICENSE and NOTICE inside the application resources.',
      'Disabled the upstream FlyEnv auto-update feed and pointed update checks at the PhoeniXServ repository.',
      'Added scripts/install.sh with install, uninstall, purge and dry-run modes.',
      'Regenerated the full icon set (16–1024 px, @2x variants, multi-size .ico).',
      'Replaced remaining user-facing FlyEnv strings in windows, notifications, MCP tooling and error messages.'
    ]
  },
  {
    version: '1.0.0-fork',
    date: '2026-11-30',
    title: 'Fork baseline — FlyEnv 4.21.1',
    summary:
      'The upstream codebase was imported under its BSD 3-Clause license and prepared for rebranding.',
    changes: [
      'Imported FlyEnv 4.21.1 sources, helper and build configuration.',
      'Set the fork version line to 1.1.0 and product metadata to kangpcode.',
      'Added NOTICE documenting the changes made for this fork.'
    ]
  }
]

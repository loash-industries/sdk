#!/usr/bin/env node
// Copy the repository-level files each package's npm tarball must carry.
//
//   node scripts/copy-package-docs.mjs          # every package
//   node ../../scripts/copy-package-docs.mjs    # from a package dir (prepack)
//
// npm packs only files inside a package's own directory. Every package gets the
// LICENSE; @trinaryex/sdk also gets the root README.md (the umbrella's README)
// and DESIGN.md. The copies are git-ignored.
import { copyFileSync, existsSync, readdirSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const packagesDir = join(root, 'packages')

const cwd = process.cwd()
const targets =
  dirname(cwd) === packagesDir
    ? [basename(cwd)]
    : readdirSync(packagesDir).filter((name) =>
        existsSync(join(packagesDir, name, 'package.json')),
      )

for (const name of targets) {
  const files =
    name === 'sdk' ? ['LICENSE', 'README.md', 'DESIGN.md'] : ['LICENSE']
  for (const file of files) {
    copyFileSync(join(root, file), join(packagesDir, name, file))
  }
  console.log(`packages/${name}: ${files.join(', ')}`)
}

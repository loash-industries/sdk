#!/usr/bin/env node
// Set every workspace package to one version, in lockstep.
//
//   node scripts/set-version.mjs 6.1.0
//
// Writes `version` into the root and every packages/*/package.json, and pins
// each dependency on a sibling workspace package to that exact version, so a
// published @trinaryex/sdk@X.Y.Z depends on @trinaryex/core@X.Y.Z and so on.
// Packages from other repositories (@trinaryex/keyspace) are left alone.
// The publish workflow runs it with the version semantic-release tagged.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const version = process.argv[2]
if (!version || !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error('usage: node scripts/set-version.mjs <semver>')
  process.exit(2)
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const manifests = [
  join(root, 'package.json'),
  ...readdirSync(join(root, 'packages'))
    .map((name) => join(root, 'packages', name, 'package.json'))
    .filter((path) => existsSync(path)),
]
const read = (path) => JSON.parse(readFileSync(path, 'utf8'))
const workspaceNames = new Set(
  manifests.slice(1).map((path) => read(path).name),
)

for (const path of manifests) {
  const pkg = read(path)
  pkg.version = version
  for (const field of ['dependencies', 'devDependencies', 'peerDependencies']) {
    for (const dep of Object.keys(pkg[field] ?? {})) {
      if (workspaceNames.has(dep)) pkg[field][dep] = version
    }
  }
  writeFileSync(path, JSON.stringify(pkg, null, 2) + '\n')
  console.log(`${pkg.name}@${version}`)
}

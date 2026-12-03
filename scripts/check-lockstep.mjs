#!/usr/bin/env node
// Fail unless every workspace package is at one version, in lockstep.
//
//   node scripts/check-lockstep.mjs [<expected-version>]
//
// Checks that:
// - every packages/* directory is listed in the root `workspaces`, so no
//   package can be left out of a release;
// - every workspace package has the same version (the expected one, if given);
// - every dependency on a sibling is pinned to exactly that version.
//
// Prints the workspace directories in release (dependency) order, one per
// line, so the publish job stages exactly what was checked, in that order.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const expected = process.argv[2]
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const read = (path) => JSON.parse(readFileSync(path, 'utf8'))
const problems = []

const workspaces = read(join(root, 'package.json')).workspaces ?? []
const listed = new Set(workspaces)
for (const dir of readdirSync(join(root, 'packages'))) {
  const rel = `packages/${dir}`
  if (existsSync(join(root, rel, 'package.json')) && !listed.has(rel)) {
    problems.push(
      `${rel} is not in the root workspaces, so it would not be released`,
    )
  }
}

const pkgs = workspaces.map((rel) => ({
  rel,
  pkg: read(join(root, rel, 'package.json')),
}))
const names = new Set(pkgs.map(({ pkg }) => pkg.name))
const version = expected ?? pkgs[0]?.pkg.version
for (const { rel, pkg } of pkgs) {
  if (pkg.version !== version) {
    problems.push(`${pkg.name} (${rel}) is at ${pkg.version}, not ${version}`)
  }
  for (const field of ['dependencies', 'devDependencies', 'peerDependencies']) {
    for (const [dep, range] of Object.entries(pkg[field] ?? {})) {
      if (names.has(dep) && range !== version) {
        problems.push(
          `${pkg.name} pins ${dep}@${range} in ${field}, not ${version}`,
        )
      }
    }
  }
}

if (problems.length) {
  for (const p of problems) console.error(`lockstep: ${p}`)
  process.exit(1)
}
for (const { rel } of pkgs) console.log(rel.slice('packages/'.length))

import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * The repository's packages release together: one version, and each one
 * depends on its siblings at exactly that version. `scripts/set-version.mjs`
 * keeps it so at release time; this keeps it so between releases.
 */
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'))
const rootPkg = read(join(root, 'package.json'))
const packages = readdirSync(join(root, 'packages')).map((dir) => ({
  dir,
  pkg: read(join(root, 'packages', dir, 'package.json')),
}))
const names = new Set(packages.map(({ pkg }) => pkg.name))

/** Packages each one may import, in build order. No cycles, no skipping up. */
const ALLOWED: Record<string, string[]> = {
  core: [],
  markets: ['core'],
  hauling: ['core', 'markets'],
  armature: ['core', 'markets'],
  sdk: ['core', 'markets', 'hauling', 'armature'],
  mcp: ['sdk'],
}

describe('workspace packages', () => {
  it('lists every package as a workspace, in build order', () => {
    expect(rootPkg.workspaces).toEqual(
      ['core', 'markets', 'hauling', 'armature', 'sdk', 'mcp'].map(
        (dir) => `packages/${dir}`,
      ),
    )
  })

  // The same check the publish job runs after setting the release version:
  // every packages/* directory released, one version, exact sibling pins.
  it('passes the release lockstep check', () => {
    const out = execFileSync(
      process.execPath,
      [join(root, 'scripts', 'check-lockstep.mjs'), rootPkg.version],
      { encoding: 'utf8' },
    )
    expect(out.trim().split('\n')).toEqual(
      rootPkg.workspaces.map((w: string) => w.slice('packages/'.length)),
    )
  })

  it.each(packages)('$dir shares the root version', ({ pkg }) => {
    expect(pkg.version).toBe(rootPkg.version)
  })

  it.each(packages)('$dir pins its siblings to that version', ({ pkg }) => {
    for (const field of [
      'dependencies',
      'devDependencies',
      'peerDependencies',
    ]) {
      for (const [dep, range] of Object.entries(pkg[field] ?? {})) {
        if (names.has(dep))
          expect(`${dep}@${range}`).toBe(`${dep}@${rootPkg.version}`)
      }
    }
  })

  it.each(packages)(
    '$dir depends only on the packages below it',
    ({ dir, pkg }) => {
      const siblings = Object.keys(pkg.dependencies ?? {})
        .filter((dep) => names.has(dep))
        .map((dep) => dep.replace('@trinaryex/', ''))
        .sort()
      expect(siblings).toEqual([...ALLOWED[dir]].sort())
    },
  )

  it.each(packages.filter(({ dir }) => dir !== 'mcp'))(
    '$dir keeps @mysten/sui and zod as peers and has no side effects',
    ({ pkg }) => {
      expect(pkg.peerDependencies).toEqual({
        '@mysten/sui': '^2.16.0 || ^3.0.0',
        zod: '^4.0.0',
      })
      expect(pkg.sideEffects).toBe(false)
    },
  )

  it.each(packages.filter(({ dir }) => dir !== 'mcp'))(
    '$dir imports only the packages it depends on',
    ({ dir }) => {
      const src = join(root, 'packages', dir, 'src')
      const files = readdirSync(src, {
        recursive: true,
        encoding: 'utf8',
      }).filter((f) => f.endsWith('.ts'))
      const imported = new Set<string>()
      for (const file of files) {
        const text = readFileSync(join(src, file), 'utf8')
        for (const m of text.matchAll(/from '@trinaryex\/([a-z]+)'/g))
          imported.add(m[1])
      }
      for (const name of imported) expect(ALLOWED[dir]).toContain(name)
    },
  )
})

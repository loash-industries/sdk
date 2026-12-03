import { bcs } from '@mysten/sui/bcs'

import { parseFreezeState, parseOuState } from '../src/governance'
import { fetchEncryptedEntries, parseCapabilityVault } from '../src/proposals'

/**
 * Cycle 8 (ARMATURE-45) appends `min_version: u64` to the Armature `key`
 * objects. These fixtures are assembled field by field from the Move
 * declarations on armature `cycle-8` — not with the SDK's own structs — so a
 * decoder that forgot the field, or read it from the wrong offset, fails here.
 * Each case also proves the decoder needs the field: the same bytes without
 * it do not parse.
 */

const hex = (pair: string) => `0x${pair.repeat(32)}`
const addr = (a: string) => bcs.Address.serialize(a).toBytes()
const u64 = (n: bigint) => bcs.u64().serialize(n).toBytes()
const bool = (b: boolean) => bcs.bool().serialize(b).toBytes()
const str = (s: string) => bcs.string().serialize(s).toBytes()
const uleb = (n: number) => new Uint8Array([n])
const cat = (...parts: Uint8Array[]) =>
  new Uint8Array(parts.flatMap((p) => [...p]))

const OU = hex('c1')
const MIN_VERSION = 0x01020304n
const tail = u64(MIN_VERSION)

describe('Cycle 8 min_version decoding', () => {
  it('reads OU.min_version after entries', () => {
    const prefix = cat(
      addr(OU), // id
      uleb(0), // status: Active
      addr(hex('a0')), // governance.members.id
      u64(2n), // governance.members.size
      u64(2n), // governance.member_count
      u64(5n), // governance.roster_version
      addr(hex('a1')), // treasury_id
      addr(hex('a2')), // capability_vault_id
      addr(hex('a3')), // charter_id
      addr(hex('a4')), // emergency_freeze_id
      bool(false), // execution_paused
      uleb(0), // controller_cap_id: none
      bool(true), // controller_paused
      u64(9n), // encrypt_epoch
      uleb(1), // entries: one id
      addr(hex('e0')),
    )
    const state = parseOuState(cat(prefix, tail))
    expect(state).toMatchObject({
      status: 'active',
      memberCount: 2,
      rosterVersion: 5,
      controllerPaused: true,
      encryptEpoch: 9,
      entries: [hex('e0')],
      minVersion: Number(MIN_VERSION),
    })
    expect(() => parseOuState(prefix)).toThrow()
  })

  it('reads EmergencyFreeze.min_version after freeze_exempt_types', () => {
    const prefix = cat(
      addr(hex('f0')), // id
      addr(OU), // ou_id
      uleb(1), // frozen_types: one entry
      str(`${'0a'.repeat(32)}::m::T`),
      u64(77n),
      u64(604_800_000n), // max_freeze_duration_ms
      uleb(0), // freeze_exempt_types: empty
    )
    const freeze = parseFreezeState(cat(prefix, u64(3n)))
    expect(freeze.maxFreezeDurationMs).toBe(604_800_000)
    expect([...freeze.frozenTypes.values()]).toEqual([77])
    expect(freeze.minVersion).toBe(3)
    expect(() => parseFreezeState(prefix)).toThrow()
  })

  it('reads CapabilityVault.min_version after ids_by_type', () => {
    const cap = hex('e7')
    const prefix = cat(
      addr(hex('d0')), // id
      addr(OU), // ou_id
      uleb(1), // cap_types
      str('0x2::m::Cap'),
      uleb(1), // cap_ids
      addr(cap),
      uleb(1), // ids_by_type: one entry
      str('0x2::m::Cap'),
      uleb(1),
      addr(cap),
    )
    const vault = parseCapabilityVault(cat(prefix, u64(4n)))
    expect(vault.capIds).toEqual([cap])
    expect(vault.minVersion).toBe(4)
    expect(() => parseCapabilityVault(prefix)).toThrow()
  })

  it('reads EncryptedEntry.min_version after encrypt_epoch', async () => {
    const prefix = cat(
      addr(hex('e0')), // id
      addr(OU), // ou_id
      str('walrus:blob'), // location
      str('board notes'), // description
      addr(hex('11')), // created_by
      u64(6n), // encrypt_epoch
    )
    const client = (content: Uint8Array) =>
      ({
        core: { getObjects: async () => ({ objects: [{ content }] }) },
      }) as never
    const [entry] = await fetchEncryptedEntries(
      client(cat(prefix, u64(2n))),
      [hex('e0')],
      6,
    )
    expect(entry).toMatchObject({
      location: 'walrus:blob',
      encryptEpoch: 6,
      stale: false,
      minVersion: 2,
    })
    await expect(
      fetchEncryptedEntries(client(prefix), [hex('e0')], 6),
    ).rejects.toThrow()
  })
})

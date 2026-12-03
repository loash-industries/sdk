import { z } from 'zod'

import type { ProposalConfig } from './governanceBase'
import { normalizeMoveType } from './governanceBase'

/**
 * Zod schemas for the Armature (organizations & governance) indexer surface,
 * pinned against the published gateway spec at
 * `https://api.trinary.exchange/swagger.json` (verified 2026-09-11; cycle-7
 * fields re-verified 2026-10-01 against the vendored
 * `test/fixtures/gateway-openapi.json`).
 *
 * Same conventions as `src/schemas.ts`: validate the snake_case wire shape and
 * TRANSFORM into the SDK's camelCase domain shape, with the domain types in
 * `armature/types.ts` inferred from here (single source of truth). Epoch-ms
 * timestamps stay `number`; vote weights are small integers (board voting is
 * weight-1 per member) so they stay `number` rather than becoming `bigint`.
 *
 * See DESIGN-ARMATURE.md §2 / §13.1 for the route inventory.
 */

// ─── Organizations (A1–A5) ───────────────────────────────────────────────────

/** Expanded org metadata, or `{ errorReason }` when `metadata_uri` failed. */
export interface OrgMetadata {
  imageUrl?: string
  description?: string
  version?: number
  /** Present INSTEAD of the other fields when resolution failed. */
  errorReason?: string
}

export const OrgMetadataSchema = z
  .object({
    image_url: z.string().optional(),
    description: z.string().optional(),
    version: z.number().optional(),
    error_reason: z.string().optional(),
  })
  .transform((v): OrgMetadata => ({
    imageUrl: v.image_url,
    description: v.description,
    version: v.version,
    errorReason: v.error_reason,
  }))

/** A member address resolved to a game participant. `player` is the only kind today. */
export const OrgActorSchema = z
  .object({ type: z.literal('player'), name: z.string() })
  .transform((v) => ({ type: v.type, name: v.name }))

export type OrgActor = z.output<typeof OrgActorSchema>

/**
 * One organization (or organizational unit) and, recursively, its children.
 *
 * The wire type is self-referential (`ous: OrgResponse[]`), so the output type
 * is declared explicitly and the schema annotated against it — `z.lazy` alone
 * cannot infer through a `.transform()` cycle.
 */
export interface Org {
  /** Object ID of this organization / unit. */
  orgId: string
  /** Charter object (name + metadata). Null when unresolved. */
  charterId: string | null
  /** TreasuryVault — the deposit target for this unit. Null when unresolved. */
  treasuryId: string | null
  /** CapabilityVault holding the control caps officer actions need. */
  capabilityVaultId: string | null
  /** EmergencyFreeze object — required by every `submit_vote_execute`. */
  emergencyFreezeId: string | null
  name: string | null
  metadataUri: string | null
  metadata: OrgMetadata
  /** Governance board of THIS unit (empty for models without a member board). */
  members: string[]
  /** Child units — same shape, arbitrarily deep. */
  ous: Org[]
  /**
   * Member addresses across the WHOLE tree resolved to character names.
   * Present on the top-level organization only; unresolved addresses omitted.
   */
  actors?: Record<string, OrgActor>
  /** The unit's trading TradingAccount. Null when it has no trading account. */
  tradingAccountId: string | null
  /**
   * The `SubOUControl` cap on the PARENT that points at this unit — what the
   * `control-*` strategies consume. Null for a top-level organization.
   */
  subdaoControlCapId: string | null
}

export const OrgSchema: z.ZodType<Org, unknown> = z.lazy(() =>
  z
    .object({
      org_id: z.string(),
      charter_id: z.string().nullable(),
      treasury_id: z.string().nullable(),
      capability_vault_id: z.string().nullable(),
      emergency_freeze_id: z.string().nullable(),
      name: z.string().nullable(),
      metadata_uri: z.string().nullable(),
      metadata: OrgMetadataSchema,
      members: z.array(z.string()),
      ous: z.array(OrgSchema),
      actors: z.record(z.string(), OrgActorSchema).optional(),
      trading_account_id: z.string().nullable(),
      subdao_control_cap_id: z.string().nullable(),
    })
    .transform((v): Org => ({
      orgId: v.org_id,
      charterId: v.charter_id,
      treasuryId: v.treasury_id,
      capabilityVaultId: v.capability_vault_id,
      emergencyFreezeId: v.emergency_freeze_id,
      name: v.name,
      metadataUri: v.metadata_uri,
      metadata: v.metadata,
      members: v.members,
      ous: v.ous,
      actors: v.actors,
      tradingAccountId: v.trading_account_id,
      subdaoControlCapId: v.subdao_control_cap_id,
    })),
)

export const OrgListSchema = z.array(OrgSchema)

/** One row of the discovery directory — top-level organizations only. */
export interface OrgDirectoryEntry {
  orgId: string
  name: string
  treasuryId: string
  imageUrl?: string
  description?: string
  /** Line members across the whole tree — a size hint, not officers. */
  memberCount: number
}

export const OrgDirectoryEntrySchema = z
  .object({
    org_id: z.string(),
    name: z.string(),
    treasury_id: z.string(),
    image_url: z.string().optional(),
    description: z.string().optional(),
    member_count: z.number(),
  })
  .transform((v): OrgDirectoryEntry => ({
    orgId: v.org_id,
    name: v.name,
    treasuryId: v.treasury_id,
    imageUrl: v.image_url,
    description: v.description,
    memberCount: v.member_count,
  }))

export const OrgDirectoryPageSchema = z
  .object({
    data: z.array(OrgDirectoryEntrySchema),
    next_cursor: z.string().nullable(),
  })
  .transform((v) => ({ entries: v.data, nextCursor: v.next_cursor }))

/** A search hit — may be a unit deep in a tree, hence the `root*` fields. */
export interface OrgSearchResult {
  orgId: string
  name: string
  treasuryId: string
  imageUrl?: string
  description?: string
  rootOrgId: string
  rootName: string
  /** 0 = the organization itself, 1 = officer tier, 2+ = member tier. */
  depth: number
}

export const OrgSearchResultSchema = z
  .object({
    org_id: z.string(),
    name: z.string(),
    treasury_id: z.string(),
    image_url: z.string().optional(),
    description: z.string().optional(),
    root_org_id: z.string(),
    root_name: z.string(),
    depth: z.number(),
  })
  .transform((v): OrgSearchResult => ({
    orgId: v.org_id,
    name: v.name,
    treasuryId: v.treasury_id,
    imageUrl: v.image_url,
    description: v.description,
    rootOrgId: v.root_org_id,
    rootName: v.root_name,
    depth: v.depth,
  }))

/** `/v1/search` returns both groups; `orgs.search()` reads only `orgs`. */
export const OrgSearchResponseSchema = z
  .object({ orgs: z.array(OrgSearchResultSchema).optional() })
  .transform((v) => v.orgs ?? [])

// ─── Proposals (A7) ──────────────────────────────────────────────────────────

export const ProposalCompositeStepSchema = z
  .object({
    step_index: z.number(),
    step_type_key: z.string(),
    step_type: z.string().nullable(),
  })
  .transform((v) => ({
    stepIndex: v.step_index,
    stepTypeKey: v.step_type_key,
    /** Fully-qualified payload type for `advance_step<P>`; null if undecoded. */
    stepType: v.step_type,
  }))

/** u64 as a decimal string (or a number from older builds) → number. */
const u64 = z.union([z.string(), z.number()]).transform((v) => Number(v))

/**
 * The type-slot `ProposalConfig` a proposal was created under, as the indexer
 * reconstructs it from `TypeSlotAdded` / `TypeSlotConfigUpdated` events.
 * u64s cross as decimal strings (an "infinite" expiry exceeds 2^53); they are
 * converted to `number`, which is exact for every realistic value.
 */
export const ProposalConfigWireSchema = z
  .object({
    quorum: z.number(),
    approval_threshold: z.number(),
    propose_threshold: u64,
    expiry_ms: u64,
    execution_delay_ms: u64,
    cooldown_ms: u64,
    composable_allowed: z.boolean(),
    permissions: u64,
    borrow_scope: z.array(z.string()),
  })
  .transform((v): ProposalConfig => ({
    quorum: v.quorum,
    approvalThreshold: v.approval_threshold,
    proposeThreshold: v.propose_threshold,
    expiryMs: v.expiry_ms,
    executionDelayMs: v.execution_delay_ms,
    cooldownMs: v.cooldown_ms,
    composableAllowed: v.composable_allowed,
    permissions: v.permissions,
    borrowScope: v.borrow_scope.map(normalizeMoveType),
  }))

/**
 * Indexer proposal summary — DISCOVERY plus the slot config at creation.
 *
 * Cycle 7 deletes a proposal on execution or cleanup, so for `executed` /
 * `expired` rows this is the only record left. Snapshot weight and per-voter
 * votes are not served — hydrate the live object (`governance.proposal()`)
 * while it still exists (DESIGN-ARMATURE.md §8).
 */
export const ProposalSummarySchema = z
  .object({
    proposal_id: z.string(),
    org_id: z.string(),
    type_key: z.string().nullable(),
    proposer: z.string().nullable(),
    status: z.enum(['pending', 'passed', 'executed', 'expired']),
    yes_weight: z.number(),
    no_weight: z.number(),
    payload_type: z.string().nullable(),
    frame_id: z.string().nullable(),
    created_checkpoint: z.number(),
    // Cycle 7. Optional on the wire so a pre-cycle-7 indexer build still parses.
    metadata_ipfs: z.string().nullable().optional(),
    config: ProposalConfigWireSchema.nullable().optional(),
    created_ms: z.number().nullable().optional(),
    composite: z.array(ProposalCompositeStepSchema).optional(),
    payload_bcs: z.string().nullable().optional(),
    executor: z.string().nullable().optional(),
    executed_ms: z.number().nullable().optional(),
  })
  .transform((v) => ({
    proposalId: v.proposal_id,
    /** The UNIT the proposal belongs to (votes and execution go there). */
    orgId: v.org_id,
    typeKey: v.type_key,
    proposer: v.proposer,
    /**
     * `pending` INCLUDES a lapsed voting window nobody cleaned up yet — such a
     * proposal can be deleted (`governance.deleteExpired`), not voted on.
     */
    status: v.status,
    yesWeight: v.yes_weight,
    noWeight: v.no_weight,
    payloadType: v.payload_type,
    /** Shared CompositeFrame id; null for every non-composite proposal. */
    frameId: v.frame_id,
    /** Checkpoint sequence number, NOT a timestamp — see `createdMs`. */
    createdCheckpoint: v.created_checkpoint,
    /** IPFS metadata recorded at submission, if any. */
    metadataIpfs: v.metadata_ipfs ?? null,
    /** The slot config at creation; null if not indexed or the slot is gone. */
    config: v.config ?? null,
    /** Epoch ms of the creating checkpoint; null if not indexed. */
    createdMs: v.created_ms ?? null,
    composite: v.composite,
    /**
     * BCS bytes (base64) of the payload, recorded at creation — decode
     * against `payloadType`. Survives the on-chain proposal's deletion, so it
     * is the record of what an executed proposal did. Null when not indexed.
     */
    payloadBcs: v.payload_bcs ?? null,
    /** Address that executed the proposal; null when not executed. */
    executor: v.executor ?? null,
    /** Epoch ms of the execution checkpoint; null when not executed. */
    executedMs: v.executed_ms ?? null,
  }))

export const ProposalSummaryListSchema = z.array(ProposalSummarySchema)

// ─── Keyspaces (A10) ─────────────────────────────────────────────────────────

export const AccessibleKeyspaceSchema = z
  .object({
    acl_id: z.string(),
    matched_org_id: z.string().nullable(),
    name: z.string(),
    registrant_org_id: z.string().nullable(),
    match_via: z.enum(['created', 'player_grant', 'machine_grant', 'ou_grant']),
    roles: z.array(z.enum(['grant', 'read', 'write'])),
  })
  .transform((v) => ({
    aclId: v.acl_id,
    /** The org the access came through; null for a direct/personal grant. */
    matchedOrgId: v.matched_org_id,
    name: v.name,
    registrantOrgId: v.registrant_org_id,
    /**
     * `created` takes precedence over grants. `machine_grant` (cycle 7) is a
     * grant to the address as a service / bot key rather than as a player.
     */
    matchVia: v.match_via,
    roles: v.roles,
  }))

export const AccessibleKeyspaceListSchema = z.array(AccessibleKeyspaceSchema)

// ─── Shared storage / DaoReceiptVault (E1) ───────────────────────────────────

export const VaultAclEntrySchema = z
  .object({
    role: z.enum(['deposit', 'withdraw', 'edit']),
    principal_kind: z.enum(['player', 'machine', 'ou']),
    principal_value: z.string(),
  })
  .transform((v) => ({
    role: v.role,
    /** Wallet (`player`), service/bot key (`machine`), or organization id (`ou`). */
    principal: { kind: v.principal_kind, value: v.principal_value },
  }))

export const HubDaoVaultSchema = z
  .object({
    vault_id: z.string(),
    registrant_dao_id: z.string().nullable(),
    hub_id: z.string(),
    collection_id: z.string().nullable(),
    status: z.string(),
    acl: z.array(VaultAclEntrySchema),
  })
  .transform((v) => ({
    vaultId: v.vault_id,
    /** The org that registered the vault — half of the registry key. */
    registrantOrgId: v.registrant_dao_id,
    hubId: v.hub_id,
    collectionId: v.collection_id,
    /** Only `active` vaults are returned by the endpoint. */
    status: v.status,
    /** Grant/revoke-netted, one entry per principal per role. */
    acl: v.acl,
  }))

export const HubDaoVaultListSchema = z.array(HubDaoVaultSchema)

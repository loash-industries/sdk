/**
 * The two governance definitions the Armature indexer schemas need: the
 * voting-rules shape a proposal type carries, and the canonical Move-type
 * form that type names are compared in. `@trinaryex/armature` (governance)
 * re-exports both; they live here so the read layer does not depend on it.
 */

/** One proposal type's voting rules, in basis points / milliseconds. */
export interface ProposalConfig {
  /** Share of TOTAL board weight that must vote, in bps (10000 = 100%). */
  quorum: number
  /** Share of CAST weight that must approve, in bps. */
  approvalThreshold: number
  /**
   * Minimum voting weight a proposer needs. Board weight is 1 per member, so
   * anything above 1 means nobody can submit this type.
   */
  proposeThreshold: number
  /**
   * How long voting stays open, AND how long a passed proposal stays
   * executable once its delay has elapsed. Enormous values mean "never
   * expires" and can exceed 2^53 — compare, do not do arithmetic.
   */
  expiryMs: number
  /** Non-zero forbids atomic execute — `submit_vote_execute` asserts this. */
  executionDelayMs: number
  /** Minimum time between executions of this type; enforced at execution. */
  cooldownMs: number
  /**
   * Whether this type may appear as a step inside a `Composite` proposal.
   * `add_step` rejects types without it, so `canComposite()` consults it before
   * a cart is bundled.
   */
  composableAllowed: boolean
  /**
   * Cycle 7 — `armature::permissions` bits the type's requests carry. A handler
   * whose mutator needs a bit the slot lacks aborts with
   * `proposal::EPermissionDenied`. See `PERMISSIONS` (`@trinaryex/armature`). Absent means 0.
   */
  permissions?: number
  /**
   * Cycle 7 — capability types (0x-prefixed Move types) a `VAULT_BORROW`
   * request of this type may borrow or loan. Absent means empty.
   */
  borrowScope?: string[]
}

/**
 * Canonical form of a Move type string: every address zero-padded to 64
 * lowercase hex WITH a `0x` prefix, whitespace removed. On-chain `TypeName`s
 * (`with_defining_ids`) omit the prefix and pad; SDK callers usually write
 * `0x2::sui::SUI`. Both normalise to the same string, so they compare equal.
 */
export function normalizeMoveType(type: string): string {
  return type
    .replace(/\s+/g, '')
    .replace(
      /(^|[<,])(?:0x)?([0-9a-fA-F]{1,64})::/g,
      (_m, lead: string, addr: string) =>
        `${lead}0x${addr.toLowerCase().padStart(64, '0')}::`,
    )
}

# Data other services depend on

The payouts service and the analytics export read these collections straight from
MongoDB. **Do not rename a collection or an existing field, and do not change what an
existing field means.** Adding fields, indexes and new enum values is fine.

| Collection      | Fields others read                                                              |
| --------------- | ------------------------------------------------------------------------------- |
| `researchers`   | `_id`, `email`, `apiToken`, `balanceCents`                                      |
| `participants`  | `_id`, `email`, `country`, `status`, `walletCents`                              |
| `studies`       | `_id`, `owner`, `title`, `status`, `closedBy`, `quota`, `incentiveCents`, `completedCount` |
| `responses`     | `_id`, `study`, `participant`, `status`, `completedAt`, `payoutCents`, `chargeCents` |
| `ledgerentries` | `_id`, `participant`, `researcher`, `kind`, `amountCents`, `study`, `response`   |

## Money rules

- `participants.walletCents` is what the participant can cash out. It must always equal
  the sum of `amountCents` over that participant's ledger entries.
- `researchers.balanceCents` must always equal the sum of `amountCents` over that
  researcher's ledger entries.
- `amountCents` is signed. Positive adds to a wallet or balance, negative takes from it.
- `studies.completedCount` is the number of completed responses that count against the quota.

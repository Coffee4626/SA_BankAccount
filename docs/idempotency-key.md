# Transfer retry protection

## Background

Every transfer request carries an `Idempotency-Key`, a unique ID chosen by the client for that one transfer. If the network drops and the client retries with the same key, the server returns the first result instead of charging twice.

## The problem

The server matched a retry on the source account and key only. It did not check that the request was the same:

1. Send 100 VND to B with key `K`. It succeeds.
2. Send **900 VND** with the same key `K`, for example because of a client bug.
3. The server answers `200`, `success: true`, with the old 100 VND transfer.

The 900 VND was never sent, but the client could easily show "success".

## The change

When the key already exists, the server now compares the request with the saved transfer:

| Same key, and... | Result |
| --- | --- |
| same recipient, amount and description | `200`, returns the original transfer (as before) |
| any of them is different | `409 IDEMPOTENCY_KEY_REUSED`, no money moves |

The check is in `src/modules/money-movement/application/use-cases/transfer-money.use-case.ts`. It uses columns that already exist in the `transfers` table, so no database migration is needed.

## Is it actually better?

Yes for **correctness**: a different transfer can no longer be reported as successful. It is **not a speed improvement**, and speed was not measured.

Two new HTTP tests run against the real server and PostgreSQL 15:

| Case | Before | After |
| --- | --- | --- |
| Same key, different amount, recipient or description | `200` | `409` |
| Two simultaneous requests, same key, different amounts | `201` + `200` | `201` + `409` |
| Same key, identical request | `200` | `200` |

Results of all test suites after the change:

| Suite | Result |
| --- | --- |
| Unit | 174/174 passed |
| HTTP end-to-end | 8/8 passed |
| Swagger contract | passed |
| Integration | 45/46 passed |

The one integration failure (`banking-flow.spec.ts`, which compares a database decimal to a string) also happens without this change.

## Trade-off

The server is stricter. A client that retries with a changed description used to get `200` and now gets `409`. This is intended: a different request needs a new key.
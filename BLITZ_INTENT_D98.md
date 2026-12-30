# D98: synthetic delivery outbox laboratory
The real Render staging probe proves PostgreSQL connectivity, not a cold-start SLA.
The current transfer in src/server/quoteTransfer.js aborts after 8 seconds.
The outbox candidate uses Node SQLite transactions, stores only synthetic batch hashes and counts,
never sends requests, never stores a production payload or secret, and never enables contacts.
Only a verified acknowledgement of the exact attempt can mark a batch verified.
An uncertain result is not delivery; operator review, a 60-second minimum cooldown,
and at most two attempts are enforced. Expired leases cannot finalize.
Run on Node >=22.13: node --test ci/d98-outbox.test.mjs.
This is a local synthetic experiment, NOT a production or staging database adapter.
Future implementation requires a durable authorized cloud store, secure receipt lookup,
atomic claims, an operator-triggered execution path, entitlement/quota verification, and end-to-end
synthetic acceptance; never place SQLite on ephemeral Vercel or Render free storage.
No automatic keepalive, background polling, provider or runtime changes.

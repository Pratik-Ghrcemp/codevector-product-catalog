Subject: CodeVector Internship Take-Home Submission

Hi Siddharth,

I am sharing my take-home submission for the product catalog backend.

Live URL: `<add Render URL after deployment>`
GitHub repo: `<add GitHub repo URL>`

## What I Built

I built a Node.js + Express backend backed by Neon PostgreSQL. It supports browsing 200,000 products newest-first, filtering by category, and paginating with a stable cursor strategy.

There is also a small optional UI at `/` for manually browsing the products.

## Technical Highlights

- Keyset pagination instead of offset pagination, so deep pages do not require scanning through skipped rows.
- Composite indexes on `(created_at DESC, id DESC)` and `(category, created_at DESC, id DESC)` to support both unfiltered and category-filtered browsing.
- Dual-cursor pagination using:
  - a fixed snapshot ceiling from page 1
  - a moving page floor from the last row of the previous page
- Bulk seeding with PostgreSQL `generate_series` instead of 200,000 individual insert calls from Node.js. On my run, the 200,000-row seed completed in about 3.5 seconds.
- A DB-backed pagination correctness test (`npm run test:pagination`) that inserts newer products and updates existing rows between page requests, then verifies there are no duplicates and no newly inserted rows inside the active browsing session.

## The Important Pagination Decision

The most important design choice was using `created_at` instead of `updated_at` for pagination order.

`updated_at` looks natural for "newest first", but it breaks pagination when products are updated while someone is browsing. Updating a product would move it to the top of the result set, which can cause duplicates or missed rows across page requests.

I used `(created_at DESC, id DESC)` instead:

- `created_at` is immutable for the browsing order, so updates do not move rows between pages.
- `id` is a deterministic tie-breaker when many products share the same timestamp.
- new inserts are kept above the first page snapshot and do not interfere with an active browsing session.

## AI Usage

I used AI to move faster on implementation review, documentation, and edge-case checking.

One AI mistake I caught: AI initially suggested sorting/paginating by `updated_at`. I realized that would break pagination during updates because rows could move between pages while the user is browsing. I switched the design to `created_at` with a fixed snapshot ceiling and moving page floor.

## What I Would Improve With More Time

- Move schema creation into migrations.
- Add production observability: structured logs, query timings, and slow-query alerts.
- Add rate limiting and request validation middleware for a public deployment.
- Add broader automated test coverage for validation errors, empty categories, and deployment health checks.

Thanks for reviewing my submission.

Best,
Pratik

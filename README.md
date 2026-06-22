# Product Catalog Backend

Backend for browsing 200,000 products with category filtering and stable cursor pagination.

This project is intentionally small, but the pagination is designed for the hard part of the assignment: staying fast and correct while data changes during browsing.

## Reviewer Summary

- Node.js + Express API backed by Neon PostgreSQL.
- Bulk seed script creates 200,000 products without a slow insert loop.
- Keyset pagination, not offset pagination.
- Stable ordering by `(created_at DESC, id DESC)`.
- Dual-cursor strategy: fixed snapshot ceiling plus moving page floor.
- Category filtering uses a matching composite index.
- DB-backed correctness test simulates inserts and updates during pagination.
- Optional lightweight UI is available at `/`.

## Why This Approach

### Offset Pagination Is the Wrong Shape

Offset pagination is easy to write:

```sql
LIMIT 20 OFFSET 100000
```

But the database still has to walk past the skipped rows. Deep pages get slower as the offset grows.

This API uses keyset pagination instead. Each request continues from the last seen tuple, so PostgreSQL can use the index to jump to the next page.

### Why `created_at` Beats `updated_at`

Sorting by `updated_at` looks natural for a "newest first" product feed, but it breaks correctness when products are updated mid-browse.

Example:

1. A user loads page 1.
2. A product on page 4 gets updated.
3. Its `updated_at` changes and it moves near the top.
4. The user continues to page 2 or 3.

That movement can create duplicates or missed products.

This implementation sorts by:

```sql
created_at DESC, id DESC
```

`created_at` is stable for the browsing order, so updates do not move rows between pages. `id` is the deterministic tie-breaker for rows with the same timestamp.

## Dual-Cursor Pagination

The cursor stores two different boundaries.

Fixed snapshot ceiling:

- `snapshotCreatedAt`
- `snapshotId`

Moving page floor:

- `lastCreatedAt`
- `lastId`

On page 1, the API captures the newest row for the current filter. That row becomes the fixed ceiling for the browsing session.

Every request applies:

```sql
(created_at, id) <= (snapshotCreatedAt, snapshotId)
```

That keeps newly inserted products out of the active browsing session. New products appear after the user refreshes from page 1, not in the middle of page 3.

Every request after page 1 also applies:

```sql
(created_at, id) < (lastCreatedAt, lastId)
```

That moving floor advances the user through the snapshot.

Together:

- inserts do not shift later pages
- updates do not reorder products
- duplicate rows are avoided
- skipped rows are avoided

## Database Indexes

The seed script creates the indexes used by the pagination query:

```sql
CREATE INDEX IF NOT EXISTS products_created_at_id_idx
  ON products (created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS products_category_created_at_id_idx
  ON products (category, created_at DESC, id DESC);
```

The first index supports all-products browsing. The second supports category-filtered browsing while preserving the same ordering.

## Setup

Install dependencies:

```bash
npm install
```

Create local environment config:

```bash
cp .env.example .env
```

Set a real Neon/Postgres URL in `.env`:

```env
DATABASE_URL=postgresql://USER:PASSWORD@HOST/DATABASE?sslmode=require
PORT=3000
SEED_TOTAL=200000
```

Important:

- `.env` is local and ignored by Git.
- `.env.example` is committed as a safe template.
- Do not put real database credentials in `.env.example`.

## Commands

Run syntax checks:

```bash
npm run check
```

Seed 200,000 products:

```bash
npm run seed
```

Verify row count and indexes:

```bash
npm run verify:db
```

Run the pagination correctness test:

```bash
npm run test:pagination
```

Start the server:

```bash
npm start
```

Development mode:

```bash
npm run dev
```

## API

Base URL locally:

```text
http://localhost:3000
```

Health check:

```bash
curl "http://localhost:3000/ping"
```

Categories:

```bash
curl "http://localhost:3000/api/categories"
```

First page:

```bash
curl "http://localhost:3000/api/products?limit=20"
```

Filter by category:

```bash
curl "http://localhost:3000/api/products?category=Books&limit=20"
```

Next page:

```bash
curl "http://localhost:3000/api/products?limit=20&cursor=PASTE_NEXT_CURSOR"
```

Filtered next page:

```bash
curl "http://localhost:3000/api/products?category=Books&limit=20&cursor=PASTE_NEXT_CURSOR"
```

Response shape:

```json
{
  "success": true,
  "data": [
    {
      "id": "7a71a1d3-7a1d-4d8d-95d9-5f57ef582477",
      "name": "Books Item 123",
      "category": "Books",
      "price": "299.99",
      "created_at": "2026-06-22T16:58:40.000Z",
      "updated_at": "2026-06-23T03:11:10.000Z"
    }
  ],
  "pagination": {
    "nextCursor": "eyJjYXRlZ29yeSI6IkJvb2tzIiwi...",
    "hasNextPage": true,
    "limit": 20
  }
}
```

## Project Structure

```text
config/db.js              PostgreSQL pool and environment validation
routes/productRoutes.js   Product list API and dual-cursor pagination
scripts/seed.js           Bulk product generation using Postgres
scripts/verify-db.js      Row count and index verification
scripts/test-pagination.js DB-backed pagination correctness test
public/index.html         Optional browser UI
server.js                 Express application entry point
SUBMISSION_NOTE.md        Email-ready submission note
```

## Data Generation

The seed script uses PostgreSQL `generate_series` inside a single `INSERT INTO ... SELECT` statement to create rows in bulk. This avoids 200,000 separate application-level inserts and keeps seeding fast.

Product fields:

- `id`
- `name`
- `category`
- `price`
- `created_at`
- `updated_at`

## Correctness Test

`npm run test:pagination` starts the Express app on a random local port and uses a temporary test category in the configured database.

It verifies the core assignment requirement by:

- loading page 1
- inserting 50 newer products before loading page 2
- updating `updated_at` for a product already seen
- confirming later pages contain no duplicates
- confirming newly inserted products do not appear inside the active cursor session
- deleting the temporary test products at the end

## Production Notes

- `PORT` is read from `process.env.PORT`, so it works on platforms like Render.
- Database SSL is enabled for hosted Postgres and disabled for local Postgres.
- Placeholder database URLs fail fast with a clear error message.
- `package-lock.json` is committed for reproducible installs.

## Future Improvements

- Move schema/index creation into migrations.
- Add structured request logs and slow-query metrics.
- Add rate limiting for public deployment.
- Add broader automated coverage for validation errors, empty categories, and deployment health checks.

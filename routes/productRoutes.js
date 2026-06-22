import express from 'express';
import pool from '../config/db.js';

const router = express.Router();

/**
 * Encodes the pagination state into an opaque URL-safe cursor.
 *
 * The cursor intentionally stores both:
 * - a fixed snapshot ceiling from page 1 (`snapshotCreatedAt`, `snapshotId`)
 * - a moving page floor from the last returned row (`lastCreatedAt`, `lastId`)
 *
 * The ceiling prevents newly inserted rows from shifting later pages, while the
 * floor lets each request advance through the snapshot.
 */
function encodeCursor(payload) {
  return Buffer.from(JSON.stringify(payload)).toString('base64url');
}

/**
 * Decodes and validates an opaque cursor. Invalid cursors return null so the
 * route can respond with a controlled 400 instead of leaking parser errors.
 */
function decodeCursor(cursor) {
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));

    if (
      !Object.hasOwn(parsed, 'category')
      || !parsed.lastCreatedAt
      || !parsed.lastId
      || !parsed.snapshotCreatedAt
      || !parsed.snapshotId
    ) {
      return null;
    }

    return parsed;
  } catch {
    return null;
  }
}

/**
 * Keeps page sizes bounded so a single request cannot ask Postgres for an
 * unbounded result set.
 */
function parseLimit(limit) {
  const parsed = Number.parseInt(limit, 10);

  if (Number.isNaN(parsed) || parsed < 1) {
    return 20;
  }

  return Math.min(parsed, 100);
}

/**
 * GET /api/categories
 *
 * Returns available categories for clients that do not want to hardcode filter
 * values. This endpoint is intentionally tiny, but keeps the UI aligned with
 * whatever data was seeded.
 */
router.get('/categories', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT DISTINCT category
      FROM products
      ORDER BY category ASC
    `);

    res.json({
      success: true,
      data: result.rows.map((row) => row.category),
    });
  } catch (error) {
    console.error('Categories API error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * Finds the newest row for the current filter. This becomes the fixed snapshot
 * ceiling for the browsing session.
 */
async function getSnapshotBoundary(category) {
  const result = await pool.query(
    `
      SELECT created_at, id
      FROM products
      WHERE ($1::text IS NULL OR category = $1)
      ORDER BY created_at DESC, id DESC
      LIMIT 1
    `,
    [category],
  );

  return result.rows[0] || null;
}

/**
 * GET /api/products
 *
 * Implements keyset pagination over `(created_at DESC, id DESC)`.
 *
 * The query applies two tuple predicates:
 * - `(created_at, id) <= snapshot`: stay inside the original page-1 snapshot
 * - `(created_at, id) < last`: continue after the previous page
 *
 * This combination avoids duplicates and misses while new products are inserted
 * or existing products are updated during a user's browsing session.
 */
router.get('/products', async (req, res) => {
  try {
    const category = req.query.category || null;
    const limit = parseLimit(req.query.limit);
    const cursor = req.query.cursor ? decodeCursor(req.query.cursor) : null;

    if (req.query.cursor && !cursor) {
      return res.status(400).json({ error: 'Invalid cursor format' });
    }

    if (cursor && cursor.category !== category) {
      return res.status(400).json({ error: 'Cursor category does not match request category' });
    }

    const snapshot = cursor || await getSnapshotBoundary(category);

    if (!snapshot) {
      return res.json({
        success: true,
        data: [],
        pagination: {
          nextCursor: null,
          hasNextPage: false,
          limit,
        },
      });
    }

    const snapshotCreatedAt = cursor?.snapshotCreatedAt || snapshot.created_at;
    const snapshotId = cursor?.snapshotId || snapshot.id;
    const lastCreatedAt = cursor?.lastCreatedAt || null;
    const lastId = cursor?.lastId || null;

    const result = await pool.query(
      `
        SELECT id, name, category, price, created_at, updated_at
        FROM products
        WHERE ($1::text IS NULL OR category = $1)
          AND (created_at, id) <= ($2::timestamptz, $3::uuid)
          AND ($4::timestamptz IS NULL OR (created_at, id) < ($4::timestamptz, $5::uuid))
        ORDER BY created_at DESC, id DESC
        LIMIT $6
      `,
      [category, snapshotCreatedAt, snapshotId, lastCreatedAt, lastId, limit + 1],
    );

    const hasNextPage = result.rows.length > limit;
    const data = result.rows.slice(0, limit);
    const last = data[data.length - 1];

    res.json({
      success: true,
      data,
      pagination: {
        nextCursor: hasNextPage
          ? encodeCursor({
              category,
              snapshotCreatedAt,
              snapshotId,
              lastCreatedAt: last.created_at,
              lastId: last.id,
            })
          : null,
        hasNextPage,
        limit,
      },
    });
  } catch (error) {
    console.error('Products API error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;

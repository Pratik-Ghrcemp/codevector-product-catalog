import pool from '../config/db.js';

const TOTAL_PRODUCTS = Number.parseInt(process.env.SEED_TOTAL || '200000', 10);

/**
 * Creates the products table and bulk-loads synthetic data using Postgres
 * `generate_series`. This avoids 200,000 individual round trips from Node.
 */
async function seed() {
  console.time('Seed completed');

  await pool.query('CREATE EXTENSION IF NOT EXISTS pgcrypto;');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS products (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      price NUMERIC(10, 2) NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await pool.query('TRUNCATE TABLE products;');

  await pool.query(
    `
      INSERT INTO products (name, category, price, created_at, updated_at)
      SELECT
        categories.category || ' Item ' || series.product_number AS name,
        categories.category,
        ROUND((10 + random() * 4990)::numeric, 2) AS price,
        timestamps.created_at,
        timestamps.created_at + (random() * INTERVAL '7 days') AS updated_at
      FROM generate_series(1, $1::int) AS series(product_number)
      CROSS JOIN LATERAL (
        SELECT (ARRAY[
          'Electronics',
          'Clothing',
          'Books',
          'Home',
          'Toys',
          'Beauty',
          'Sports'
        ])[1 + floor(random() * 7)::int] AS category
        WHERE series.product_number IS NOT NULL
      ) AS categories
      CROSS JOIN LATERAL (
        SELECT NOW() - (random() * INTERVAL '90 days') AS created_at
        WHERE series.product_number IS NOT NULL
      ) AS timestamps;
    `,
    [TOTAL_PRODUCTS],
  );

  await pool.query(`
    CREATE INDEX IF NOT EXISTS products_created_at_id_idx
      ON products (created_at DESC, id DESC);
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS products_category_created_at_id_idx
      ON products (category, created_at DESC, id DESC);
  `);

  const count = await pool.query('SELECT COUNT(*)::int AS count FROM products;');
  console.log(`Inserted ${count.rows[0].count} products.`);
  console.timeEnd('Seed completed');
}

seed()
  .catch((error) => {
    console.error('Seed failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });

import pool from '../config/db.js';

const EXPECTED_PRODUCTS = Number.parseInt(process.env.SEED_TOTAL || '200000', 10);

/**
 * Verifies the seeded row count and the two indexes used by the keyset queries.
 */
async function verifyDatabase() {
  const productCount = await pool.query('SELECT COUNT(*)::int AS count FROM products;');
  const indexes = await pool.query(`
    SELECT indexname
    FROM pg_indexes
    WHERE schemaname = 'public'
      AND tablename = 'products'
      AND indexname IN (
        'products_created_at_id_idx',
        'products_category_created_at_id_idx'
      )
    ORDER BY indexname;
  `);

  console.log(`Products: ${productCount.rows[0].count}`);
  console.log(`Required indexes: ${indexes.rows.map((row) => row.indexname).join(', ')}`);

  if (productCount.rows[0].count < EXPECTED_PRODUCTS) {
    throw new Error(`Expected at least ${EXPECTED_PRODUCTS} products. Run npm run seed again.`);
  }

  if (indexes.rows.length !== 2) {
    throw new Error('Required pagination indexes are missing. Run npm run seed again.');
  }
}

verifyDatabase()
  .catch((error) => {
    console.error('Database verification failed:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });

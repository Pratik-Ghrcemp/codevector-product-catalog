import assert from 'node:assert/strict';
import { once } from 'node:events';
import { app } from '../server.js';
import pool from '../config/db.js';

const TEST_CATEGORY = `Pagination Test ${Date.now()}`;
const PAGE_SIZE = 20;

function buildUrl(baseUrl, cursor = null) {
  const params = new URLSearchParams({
    category: TEST_CATEGORY,
    limit: String(PAGE_SIZE),
  });

  if (cursor) {
    params.set('cursor', cursor);
  }

  return `${baseUrl}/api/products?${params.toString()}`;
}

async function fetchPage(baseUrl, cursor = null) {
  const response = await fetch(buildUrl(baseUrl, cursor));
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.success, true);

  return body;
}

async function insertProducts(count, createdAtSql, namePrefix) {
  await pool.query(
    `
      INSERT INTO products (name, category, price, created_at, updated_at)
      SELECT
        $1 || ' ' || series.product_number,
        $2,
        99.99,
        ${createdAtSql},
        ${createdAtSql}
      FROM generate_series(1, $3::int) AS series(product_number);
    `,
    [namePrefix, TEST_CATEGORY, count],
  );
}

async function run() {
  const server = app.listen(0);
  await once(server, 'listening');

  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    await pool.query('CREATE EXTENSION IF NOT EXISTS pgcrypto;');

    await insertProducts(
      65,
      "NOW() - (series.product_number * INTERVAL '1 minute')",
      'Stable product',
    );

    const pageOne = await fetchPage(baseUrl);
    assert.equal(pageOne.data.length, PAGE_SIZE);
    assert.equal(pageOne.pagination.hasNextPage, true);

    const pageOneIds = new Set(pageOne.data.map((product) => product.id));

    await insertProducts(
      50,
      "NOW() + (series.product_number * INTERVAL '1 minute')",
      'Newer product',
    );

    const oldestPageOneProduct = pageOne.data.at(-1);

    await pool.query(
      `
        UPDATE products
        SET updated_at = NOW() + INTERVAL '30 days'
        WHERE id = $1
      `,
      [oldestPageOneProduct.id],
    );

    const pageTwo = await fetchPage(baseUrl, pageOne.pagination.nextCursor);
    assert.equal(pageTwo.data.length, PAGE_SIZE);

    const pageTwoIds = new Set(pageTwo.data.map((product) => product.id));
    const duplicateIds = [...pageTwoIds].filter((id) => pageOneIds.has(id));

    assert.deepEqual(duplicateIds, []);
    assert.equal(
      pageTwo.data.some((product) => product.name.startsWith('Newer product')),
      false,
    );

    const pageThree = await fetchPage(baseUrl, pageTwo.pagination.nextCursor);
    assert.equal(pageThree.data.length, PAGE_SIZE);

    const combinedIds = new Set([
      ...pageOne.data.map((product) => product.id),
      ...pageTwo.data.map((product) => product.id),
      ...pageThree.data.map((product) => product.id),
    ]);

    assert.equal(combinedIds.size, PAGE_SIZE * 3);

    console.log('Pagination correctness test passed.');
    console.log('- no duplicates across pages');
    console.log('- new inserts did not enter the active cursor session');
    console.log('- updated_at changes did not reorder the browsing session');
  } finally {
    await pool.query('DELETE FROM products WHERE category = $1;', [TEST_CATEGORY]);
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
  }
}

run().catch((error) => {
  console.error('Pagination correctness test failed:', error);
  process.exitCode = 1;
});

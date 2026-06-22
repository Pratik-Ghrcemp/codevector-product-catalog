import pkg from 'pg';
import dotenv from 'dotenv';

dotenv.config();

const { Pool } = pkg;

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is required. Add it to .env before starting the app.');
}

let databaseUrl;

try {
  databaseUrl = new URL(process.env.DATABASE_URL);
} catch {
  throw new Error('DATABASE_URL must be a valid PostgreSQL connection string.');
}

const placeholderValues = new Set([
  'USER',
  'USERNAME',
  'PASSWORD',
  'REAL_PASSWORD',
  'HOST',
  'DATABASE',
]);

const username = decodeURIComponent(databaseUrl.username);
const password = decodeURIComponent(databaseUrl.password);
const databaseName = databaseUrl.pathname.replace('/', '');
const hostname = databaseUrl.hostname;

if (
  placeholderValues.has(username)
  || placeholderValues.has(password)
  || placeholderValues.has(hostname)
  || placeholderValues.has(databaseName)
  || username.toLowerCase().includes('your')
  || password.toLowerCase().includes('your')
  || password.toLowerCase().includes('real_')
  || hostname.toLowerCase().includes('your-host')
) {
  throw new Error(
    'DATABASE_URL still contains placeholder values. Paste your real Neon/Supabase/Postgres connection string in .env.',
  );
}

const sslMode = databaseUrl.searchParams.get('sslmode');
const isLocalDatabase = ['localhost', '127.0.0.1'].includes(hostname);

databaseUrl.searchParams.delete('sslmode');

const pool = new Pool({
  connectionString: databaseUrl.toString(),
  ssl: isLocalDatabase || sslMode === 'disable' ? false : { rejectUnauthorized: false },
});

export default pool;

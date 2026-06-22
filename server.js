import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { pathToFileURL } from 'url';
import productRoutes from './routes/productRoutes.js';
import pool from './config/db.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static('public'));

app.use('/api', productRoutes);

app.get('/ping', async (req, res) => {
  try {
    await pool.query('SELECT 1;');
    res.json({ message: 'Server and database are running.' });
  } catch (error) {
    console.error('Ping failed:', error);
    res.status(500).json({ error: 'Database connection failed' });
  }
});

function startServer(port = PORT) {
  return app.listen(port, () => {
    console.log(`Server running on http://localhost:${port}`);
  });
}

function shutdown(server, signal) {
  console.log(`${signal} received. Shutting down...`);
  server.close(() => {
    pool.end().finally(() => process.exit(0));
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = startServer();

  process.on('unhandledRejection', (error) => {
    console.error('Unhandled promise rejection:', error);
  });

  process.on('uncaughtException', (error) => {
    console.error('Uncaught exception:', error);
    server.close(() => {
      pool.end().finally(() => process.exit(1));
    });
  });

  process.on('SIGTERM', () => shutdown(server, 'SIGTERM'));
  process.on('SIGINT', () => shutdown(server, 'SIGINT'));
}

export { app, startServer };
export default app;

import 'dotenv/config';
import http from 'http';
import { attachSocketIO, createExpressApp } from './app.js';
import { connectDB } from './config/db.js';

const PORT = Number(process.env.PORT || 5000);

const start = async () => {
  await connectDB();
  const app = createExpressApp();
  const server = http.createServer(app);
  attachSocketIO(server);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[Backend] SaylaniHub API + Socket.io listening on port ${PORT}`);
  });
};

start().catch((err) => {
  console.error('[Backend] Startup error:', err);
  process.exit(1);
});

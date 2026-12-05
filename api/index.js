import 'dotenv/config';
import { createExpressApp } from '../app.js';
import { ensureDbConnected } from '../config/db.js';

const app = createExpressApp();

export default async function handler(req, res) {
  await ensureDbConnected();
  return app(req, res);
}
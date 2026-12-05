import dotenv from 'dotenv';
import fs from 'fs';
import mongoose from 'mongoose';
import path from 'path';

const ENV_VAR_CANDIDATES = [
  'MONGODB_URI',
  'MONGO_URI',
  'MONGODB_URL',
  'MONGO_URL',
  'DATABASE_URL',
];

let envFilesLoaded = false;
let lastDbError = null;
let configuredEnvName = null;

const loadEnvFilesOnce = () => {
  if (envFilesLoaded) return;
  envFilesLoaded = true;
  const candidateFiles = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), 'backend', '.env'),
  ];
  for (const filePath of candidateFiles) {
    if (fs.existsSync(filePath)) {
      dotenv.config({ path: filePath, override: false, quiet: true });
    }
  }
};

const encodeCredentialPart = (str = '') =>
  str.replace(/%(?![0-9A-Fa-f]{2})|[^A-Za-z0-9\-_.!~*'()%]/g, (ch) =>
    ch === '%' ? '%25' : encodeURIComponent(ch)
  );

export const normalizeMongoUri = (raw) => {
  let uri = String(raw || '').trim();

  // Strip surrounding quotes if pasted with quotes into Secrets
  while (
    (uri.startsWith('"') && uri.endsWith('"')) ||
    (uri.startsWith("'") && uri.endsWith("'")) ||
    (uri.startsWith('`') && uri.endsWith('`'))
  ) {
    uri = uri.slice(1, -1).trim();
  }

  // Strip accidental "MONGODB_URI=" prefix inside value
  uri = uri
    .replace(/^(?:MONGODB_URI|MONGO_URI|MONGODB_URL|MONGO_URL|DATABASE_URL)\s*=\s*/i, '')
    .trim();

  while (
    (uri.startsWith('"') && uri.endsWith('"')) ||
    (uri.startsWith("'") && uri.endsWith("'"))
  ) {
    uri = uri.slice(1, -1).trim();
  }

  // Remove accidental line breaks from multi-line copy-paste
  uri = uri.replace(/[\r\n]+/g, '');

  const schemeMatch = uri.match(/^(mongodb(?:\+srv)?:\/\/)([\s\S]+)$/i);
  if (!schemeMatch) return uri;

  const scheme = schemeMatch[1].toLowerCase();
  const restAll = schemeMatch[2];

  // Isolate userinfo from hosts using the final '@' preceding a valid Mongo host list
  const authMatch = restAll.match(
    /^([\s\S]*?)@((?:localhost|[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+)(?::\d{1,5})?(?:,(?:localhost|[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+)(?::\d{1,5})?)*)((?:[/?#][\s\S]*)?)$/
  );
  if (!authMatch) {
    return `${scheme}${restAll}`;
  }

  const [, userInfo, hosts, tail] = authMatch;
  const colonIdx = userInfo.indexOf(':');
  if (colonIdx === -1) {
    return `${scheme}${encodeCredentialPart(userInfo)}@${hosts}${tail}`;
  }

  const rawUser = userInfo.slice(0, colonIdx);
  const rawPass = userInfo.slice(colonIdx + 1);
  return `${scheme}${encodeCredentialPart(rawUser)}:${encodeCredentialPart(rawPass)}@${hosts}${tail}`;
};

const resolveMongoEnv = () => {
  loadEnvFilesOnce();
  for (const key of ENV_VAR_CANDIDATES) {
    const val = process.env[key]?.trim();
    if (val && val !== 'MY_MONGODB_URI') {
      return { key, value: val };
    }
  }
  return { key: null, value: '' };
};

export const hasConfiguredMongoUri = () => Boolean(resolveMongoEnv().value);

export const isMongoConnected = () => mongoose.connection.readyState === 1;

export const getDbStatus = () => ({
  connected: isMongoConnected(),
  readyState: mongoose.connection.readyState,
  configured: hasConfiguredMongoUri(),
  envVariable: configuredEnvName || resolveMongoEnv().key || 'MONGODB_URI',
  dbName: isMongoConnected() ? mongoose.connection.name || null : null,
  error: isMongoConnected() ? null : lastDbError,
});

const formatSafeConnectionError = (err) => {
  const rawMsg = String(err?.message || 'Unknown error');
  // Redact any URI or credential-like substrings before inspecting/returning
  const safeMsg = rawMsg
    .replace(/mongodb(?:\+srv)?:\/\/\S+/gi, '[redacted-uri]')
    .replace(/:\/\/[^@\s]+@/g, '://[redacted]@');

  if (/bad auth|authentication failed/i.test(safeMsg)) {
    return 'Authentication failed — verify your MongoDB Atlas database username and password.';
  }
  if (/tlsv1 alert internal error|ssl3_read_bytes/i.test(safeMsg)) {
    return 'MongoDB Atlas rejected the TLS handshake (tlsv1 alert internal error). In MongoDB Atlas -> Security -> Network Access, add 0.0.0.0/0 (Allow Access from Anywhere) so this cloud environment can reach your cluster.';
  }
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|timed out|Server selection timed out|whitelist|IP/i.test(safeMsg)) {
    return `Could not reach MongoDB Atlas cluster — check Network Access IP allowlist (0.0.0.0/0) and cluster hostname (${err?.name || 'NetworkError'}).`;
  }
  if (/Invalid|scheme|Protocol|unescaped/i.test(safeMsg)) {
    return `Invalid MongoDB connection string format (${safeMsg}).`;
  }
  return `MongoDB connection error (${err?.name || 'Error'}${err?.code ? ` ${err.code}` : ''}): ${safeMsg.slice(0, 140)}`;
};

mongoose.connection.on('connected', () => {
  lastDbError = null;
});

mongoose.connection.on('disconnected', () => {
  if (hasConfiguredMongoUri() && !lastDbError) {
    lastDbError = 'Disconnected from MongoDB.';
  }
});

mongoose.connection.on('error', (err) => {
  lastDbError = formatSafeConnectionError(err);
});

let connectInFlight = null;
let lastAttemptAt = 0;
let retryTimer = null;

const scheduleBackgroundRetry = () => {
  if (retryTimer || isMongoConnected() || !hasConfiguredMongoUri()) return;
  retryTimer = setTimeout(async () => {
    retryTimer = null;
    if (hasConfiguredMongoUri() && !isMongoConnected()) {
      await connectDB({ force: true });
    }
  }, 15000);
  if (typeof retryTimer.unref === 'function') retryTimer.unref();
};

export const ensureDbConnected = async () => {
  if (!hasConfiguredMongoUri() || isMongoConnected()) return true;
  if (connectInFlight) return connectInFlight;
  if (Date.now() - lastAttemptAt < 5000) return false;
  return connectDB({ force: true });
};

export const connectDB = async ({ force = false } = {}) => {
  if (isMongoConnected()) return true;
  if (connectInFlight) return connectInFlight;
  if (!force && lastAttemptAt > 0 && Date.now() - lastAttemptAt < 5000) {
    return false;
  }

  lastAttemptAt = Date.now();

  connectInFlight = (async () => {
    const { key, value } = resolveMongoEnv();
    configuredEnvName = key;

    if (!value) {
      lastDbError = null;
      console.warn('[DB] MONGODB_URI not configured; running with local preview store.');
      return false;
    }

    const normalizedUri = normalizeMongoUri(value);

    if (/<[^>]+>/.test(normalizedUri)) {
      lastDbError =
        'Connection string still contains angle-bracket placeholders like <password>. Replace them with your actual Atlas credentials.';
      console.error(`[DB] ${lastDbError}`);
      return false;
    }

    let dbNameOption;
    const hostAndRest =
      normalizedUri
        .replace(/^mongodb(?:\+srv)?:\/\//i, '')
        .split('@')
        .pop() || '';
    const pathPart = (hostAndRest.split('?')[0] || '').split('/').slice(1).join('/');
    if (!pathPart) {
      dbNameOption = process.env.MONGODB_DB_NAME?.trim() || 'saylanihub';
    }

    try {
      mongoose.set('strictQuery', true);
      await mongoose.connect(normalizedUri, {
        serverSelectionTimeoutMS: 10000,
        family: 4,
        ...(dbNameOption ? { dbName: dbNameOption } : {}),
      });
      lastDbError = null;
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      console.log(`[DB] MongoDB Atlas connected (${key}) -> db: ${mongoose.connection.name}`);
      return true;
    } catch (err) {
      lastDbError = formatSafeConnectionError(err);
      console.error(`[DB] MongoDB connection failed (${key}): ${lastDbError}`);
      scheduleBackgroundRetry();
      return false;
    } finally {
      connectInFlight = null;
    }
  })();

  return connectInFlight;
};

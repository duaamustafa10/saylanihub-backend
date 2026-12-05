import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { hasConfiguredMongoUri, isMongoConnected } from '../config/db.js';

const STORE_FILE = path.resolve('/tmp', 'saylanihub-preview-store.json');
const registry = new Map();
let memoryStore = null;

const loadStore = () => {
  if (memoryStore) return memoryStore;
  try {
    if (fs.existsSync(STORE_FILE)) {
      const raw = fs.readFileSync(STORE_FILE, 'utf8');
      memoryStore = JSON.parse(raw);
    } else {
      memoryStore = {};
    }
  } catch {
    memoryStore = {};
  }
  return memoryStore;
};

const saveStore = () => {
  if (!memoryStore) return;
  try {
    fs.writeFileSync(STORE_FILE, JSON.stringify(memoryStore, null, 2), 'utf8');
  } catch {
    // Ignore disk write issues in read-only environments
  }
};

const getCollection = (name) => {
  const store = loadStore();
  if (!Array.isArray(store[name])) {
    store[name] = [];
  }
  return store[name];
};

const clone = (obj) => JSON.parse(JSON.stringify(obj));

const getByPath = (obj, dotPath) => {
  return dotPath.split('.').reduce((acc, part) => (acc == null ? undefined : acc[part]), obj);
};

const setByPath = (obj, dotPath, value) => {
  const parts = dotPath.split('.');
  let current = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    if (!current[parts[i]] || typeof current[parts[i]] !== 'object') {
      current[parts[i]] = {};
    }
    current = current[parts[i]];
  }
  current[parts[parts.length - 1]] = value;
};

const normalizeId = (val) => {
  if (val == null) return val;
  if (typeof val === 'object' && val._id) return String(val._id);
  return String(val);
};

const matchCondition = (doc, key, cond) => {
  if (key === '$or') {
    return Array.isArray(cond) && cond.some((sub) => matchesFilter(doc, sub));
  }
  if (key === '$and') {
    return Array.isArray(cond) && cond.every((sub) => matchesFilter(doc, sub));
  }

  const val = getByPath(doc, key);

  if (cond && typeof cond === 'object' && !(cond instanceof RegExp) && !(cond instanceof Date)) {
    const keys = Object.keys(cond);
    const hasOperator = keys.some((k) => k.startsWith('$'));
    if (hasOperator) {
      for (const op of keys) {
        const target = cond[op];
        if (op === '$in') {
          const list = Array.isArray(target) ? target.map(normalizeId) : [];
          if (Array.isArray(val)) {
            if (!val.some((v) => list.includes(normalizeId(v)))) return false;
          } else if (!list.includes(normalizeId(val))) {
            return false;
          }
        } else if (op === '$ne') {
          if (normalizeId(val) === normalizeId(target)) return false;
        } else if (op === '$gt') {
          if (!(new Date(val).getTime() > new Date(target).getTime() || val > target)) return false;
        } else if (op === '$gte') {
          if (!(new Date(val) >= new Date(target) || val >= target)) return false;
        } else if (op === '$lt') {
          if (!(new Date(val) < new Date(target) || val < target)) return false;
        } else if (op === '$lte') {
          if (!(new Date(val) <= new Date(target) || val <= target)) return false;
        } else if (op === '$regex') {
          const regex = target instanceof RegExp ? target : new RegExp(target, cond.$options || 'i');
          if (!regex.test(String(val || ''))) return false;
        } else if (op === '$exists') {
          const exists = val !== undefined && val !== null;
          if (Boolean(target) !== exists) return false;
        } else if (op === '$all') {
          if (!Array.isArray(val) || !Array.isArray(target)) return false;
          const normVal = val.map(normalizeId);
          if (!target.every((t) => normVal.includes(normalizeId(t)))) return false;
        }
      }
      return true;
    }
  }

  if (cond instanceof RegExp) {
    return cond.test(String(val || ''));
  }

  if (Array.isArray(val)) {
    return val.some((v) => normalizeId(v) === normalizeId(cond));
  }

  return normalizeId(val) === normalizeId(cond);
};

const matchesFilter = (doc, filter = {}) => {
  if (!filter || Object.keys(filter).length === 0) return true;
  return Object.entries(filter).every(([key, cond]) => matchCondition(doc, key, cond));
};

const applyProjection = (doc, selectStr, hiddenFields = []) => {
  const result = clone(doc);
  if (!selectStr) {
    for (const field of hiddenFields) {
      delete result[field];
    }
    return result;
  }

  const tokens = selectStr.trim().split(/\s+/);
  const includes = tokens.filter((t) => !t.startsWith('-') && !t.startsWith('+'));
  const excludes = tokens.filter((t) => t.startsWith('-')).map((t) => t.slice(1));
  const explicitPlus = tokens.filter((t) => t.startsWith('+')).map((t) => t.slice(1));

  if (includes.length > 0) {
    const projected = { _id: result._id };
    for (const field of includes) {
      if (result[field] !== undefined) projected[field] = result[field];
    }
    return projected;
  }

  for (const field of hiddenFields) {
    if (!explicitPlus.includes(field)) {
      delete result[field];
    }
  }
  for (const field of excludes) {
    delete result[field];
  }
  return result;
};

const resolvePopulate = (doc, populates, schemaRefs) => {
  const out = { ...doc };
  for (const pop of populates) {
    const { path: fieldPath, select } = typeof pop === 'string' ? { path: pop, select: null } : pop;
    const refCollection = schemaRefs[fieldPath];
    if (!refCollection) continue;
    const refDocs = getCollection(refCollection);
    const val = getByPath(out, fieldPath);

    if (Array.isArray(val)) {
      const populated = val
        .map((id) => {
          const found = refDocs.find((d) => String(d._id) === normalizeId(id));
          return found ? applyProjection(found, select, registry.get(refCollection)?.hiddenFields || []) : null;
        })
        .filter(Boolean);
      setByPath(out, fieldPath, populated);
    } else if (val) {
      const found = refDocs.find((d) => String(d._id) === normalizeId(val));
      if (found) {
        setByPath(
          out,
          fieldPath,
          applyProjection(found, select, registry.get(refCollection)?.hiddenFields || [])
        );
      }
    }
  }
  return out;
};

const ensureFallbackAllowed = () => {
  if (hasConfiguredMongoUri() && !isMongoConnected()) {
    const err = new Error(
      'MongoDB Atlas is configured but currently disconnected. Please verify your connection string and Atlas Network Access allowlist.'
    );
    err.statusCode = 503;
    throw err;
  }
};

class FallbackQuery {
  constructor(collectionName, mode, args, options) {
    this.collectionName = collectionName;
    this.mode = mode;
    this.args = args;
    this.options = options;
    this._sort = null;
    this._limit = null;
    this._skip = 0;
    this._select = null;
    this._populates = [];
    this._lean = false;
  }

  sort(sortObj) {
    this._sort = sortObj;
    return this;
  }

  limit(n) {
    this._limit = n;
    return this;
  }

  skip(n) {
    this._skip = n;
    return this;
  }

  select(selectStr) {
    this._select = selectStr;
    return this;
  }

  populate(pathArg, selectArg) {
    if (typeof pathArg === 'string') {
      this._populates.push({ path: pathArg, select: selectArg || null });
    } else if (pathArg && typeof pathArg === 'object') {
      this._populates.push(pathArg);
    }
    return this;
  }

  lean() {
    this._lean = true;
    return this;
  }

  wrapDoc(raw) {
    if (!raw) return null;
    const hidden = this.options.hiddenFields || [];
    let processed = applyProjection(raw, this._select, hidden);
    if (this._populates.length > 0) {
      processed = resolvePopulate(processed, this._populates, this.options.refs || {});
    }
    if (this._lean) return processed;
    return attachDocMethods(this.collectionName, processed, this.options, raw);
  }

  async exec() {
    ensureFallbackAllowed();
    const col = getCollection(this.collectionName);

    if (this.mode === 'findById') {
      const found = col.find((d) => String(d._id) === String(this.args.id));
      return this.wrapDoc(found);
    }

    if (this.mode === 'findOne') {
      const found = col.find((d) => matchesFilter(d, this.args.filter));
      return this.wrapDoc(found);
    }

    if (this.mode === 'find') {
      let list = col.filter((d) => matchesFilter(d, this.args.filter));
      if (this._sort) {
        const entries = Object.entries(this._sort);
        list = [...list].sort((a, b) => {
          for (const [k, dir] of entries) {
            const av = getByPath(a, k);
            const bv = getByPath(b, k);
            if (av === bv) continue;
            if (av == null) return 1;
            if (bv == null) return -1;
            return (av > bv ? 1 : -1) * (dir >= 0 ? 1 : -1);
          }
          return 0;
        });
      }
      if (this._skip > 0) list = list.slice(this._skip);
      if (this._limit != null) list = list.slice(0, this._limit);
      return list.map((item) => this.wrapDoc(item));
    }

    if (this.mode === 'findByIdAndUpdate') {
      const idx = col.findIndex((d) => String(d._id) === String(this.args.id));
      if (idx === -1) return null;
      const updated = applyUpdate(col[idx], this.args.update);
      col[idx] = updated;
      saveStore();
      return this.wrapDoc(updated);
    }

    return null;
  }

  then(resolve, reject) {
    return this.exec().then(resolve, reject);
  }
}

const applyUpdate = (doc, update) => {
  const next = clone(doc);
  const hasOperators = Object.keys(update).some((k) => k.startsWith('$'));

  if (!hasOperators) {
    Object.assign(next, clone(update));
  } else {
    if (update.$set) {
      for (const [k, v] of Object.entries(update.$set)) {
        setByPath(next, k, clone(v));
      }
    }
    if (update.$unset) {
      for (const k of Object.keys(update.$unset)) {
        delete next[k];
      }
    }
    if (update.$addToSet) {
      for (const [k, v] of Object.entries(update.$addToSet)) {
        const arr = Array.isArray(next[k]) ? next[k] : [];
        const items = v && v.$each ? v.$each : [v];
        for (const item of items) {
          if (!arr.some((x) => normalizeId(x) === normalizeId(item))) {
            arr.push(clone(item));
          }
        }
        next[k] = arr;
      }
    }
    if (update.$push) {
      for (const [k, v] of Object.entries(update.$push)) {
        const arr = Array.isArray(next[k]) ? next[k] : [];
        arr.push(clone(v));
        next[k] = arr;
      }
    }
    if (update.$inc) {
      for (const [k, v] of Object.entries(update.$inc)) {
        const curr = Number(getByPath(next, k) || 0);
        setByPath(next, k, curr + Number(v));
      }
    }
  }

  next.updatedAt = new Date().toISOString();
  return next;
};

const attachDocMethods = (collectionName, viewDoc, options, rawDoc) => {
  const instance = { ...viewDoc };

  Object.defineProperty(instance, 'save', {
    enumerable: false,
    value: async function () {
      const col = getCollection(collectionName);
      const idx = col.findIndex((d) => String(d._id) === String(this._id));
      const merged = { ...(rawDoc || {}), ...clone(this) };
      if (options.beforeSave) {
        await options.beforeSave(merged, idx === -1);
      }
      merged.updatedAt = new Date().toISOString();
      if (idx === -1) {
        col.push(merged);
      } else {
        col[idx] = merged;
      }
      saveStore();
      Object.assign(this, applyProjection(merged, null, options.hiddenFields || []));
      return this;
    },
  });

  Object.defineProperty(instance, 'toObject', {
    enumerable: false,
    value: function () {
      return clone(this);
    },
  });

  Object.defineProperty(instance, 'toJSON', {
    enumerable: false,
    value: function () {
      const obj = clone(this);
      for (const h of options.hiddenFields || []) {
        delete obj[h];
      }
      return obj;
    },
  });

  if (options.methods) {
    for (const [mName, fn] of Object.entries(options.methods)) {
      Object.defineProperty(instance, mName, {
        enumerable: false,
        value: fn.bind(instance),
      });
    }
  }

  return instance;
};

export const createAdaptiveModel = (MongooseModel, collectionName, options = {}) => {
  registry.set(collectionName, { MongooseModel, options, hiddenFields: options.hiddenFields || [] });

  return {
    find(filter = {}) {
      if (isMongoConnected()) return MongooseModel.find(filter);
      return new FallbackQuery(collectionName, 'find', { filter }, options);
    },

    findOne(filter = {}) {
      if (isMongoConnected()) return MongooseModel.findOne(filter);
      return new FallbackQuery(collectionName, 'findOne', { filter }, options);
    },

    findById(id) {
      if (isMongoConnected()) return MongooseModel.findById(id);
      return new FallbackQuery(collectionName, 'findById', { id }, options);
    },

    async create(data) {
      if (isMongoConnected()) return MongooseModel.create(data);
      ensureFallbackAllowed();
      const col = getCollection(collectionName);
      const now = new Date().toISOString();
      const doc = {
        _id: crypto.randomBytes(12).toString('hex'),
        ...(options.defaults ? options.defaults() : {}),
        ...clone(data),
        createdAt: now,
        updatedAt: now,
      };
      if (options.beforeSave) {
        await options.beforeSave(doc, true);
      }
      col.push(doc);
      saveStore();
      const view = applyProjection(doc, null, options.hiddenFields || []);
      return attachDocMethods(collectionName, view, options, doc);
    },

    findByIdAndUpdate(id, update, opts = {}) {
      if (isMongoConnected()) return MongooseModel.findByIdAndUpdate(id, update, opts);
      return new FallbackQuery(collectionName, 'findByIdAndUpdate', { id, update, opts }, options);
    },

    async findByIdAndDelete(id) {
      if (isMongoConnected()) return MongooseModel.findByIdAndDelete(id);
      ensureFallbackAllowed();
      const col = getCollection(collectionName);
      const idx = col.findIndex((d) => String(d._id) === String(id));
      if (idx === -1) return null;
      const [removed] = col.splice(idx, 1);
      saveStore();
      return removed;
    },

    async deleteOne(filter = {}) {
      if (isMongoConnected()) return MongooseModel.deleteOne(filter);
      ensureFallbackAllowed();
      const col = getCollection(collectionName);
      const idx = col.findIndex((d) => matchesFilter(d, filter));
      if (idx === -1) return { deletedCount: 0 };
      col.splice(idx, 1);
      saveStore();
      return { deletedCount: 1 };
    },

    async updateMany(filter = {}, update = {}) {
      if (isMongoConnected()) return MongooseModel.updateMany(filter, update);
      ensureFallbackAllowed();
      const col = getCollection(collectionName);
      let modifiedCount = 0;
      for (let i = 0; i < col.length; i++) {
        if (matchesFilter(col[i], filter)) {
          col[i] = applyUpdate(col[i], update);
          modifiedCount++;
        }
      }
      saveStore();
      return { modifiedCount };
    },

    async countDocuments(filter = {}) {
      if (isMongoConnected()) return MongooseModel.countDocuments(filter);
      ensureFallbackAllowed();
      const col = getCollection(collectionName);
      return col.filter((d) => matchesFilter(d, filter)).length;
    },
  };
};

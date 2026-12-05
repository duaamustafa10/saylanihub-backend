import mongoose from 'mongoose';
import { createAdaptiveModel } from '../utils/modelAdapter.js';

const lostFoundSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, enum: ['lost', 'found'], required: true },
    title: { type: String, required: true, trim: true, maxlength: 140 },
    description: { type: String, required: true, trim: true, maxlength: 2000 },
    category: {
      type: String,
      enum: ['Electronics', 'ID Cards', 'Books', 'Accessories', 'Keys', 'Bags', 'Other'],
      default: 'Other',
    },
    location: { type: String, trim: true, default: 'Main Campus' },
    dateOccurred: { type: Date, default: Date.now },
    keywords: [{ type: String, lowercase: true, trim: true }],
    imageUrl: { type: String, default: '' },
    imagePublicId: { type: String, default: '' },
    status: {
      type: String,
      enum: ['Pending', 'Matched', 'Found', 'Returned'],
      default: 'Pending',
    },
    matchedItemIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'LostFoundItem' }],
    resolvedAt: { type: Date },
  },
  { timestamps: true }
);

lostFoundSchema.index({ type: 1, status: 1, keywords: 1 });

const MongooseLostFoundItem =
  mongoose.models.LostFoundItem || mongoose.model('LostFoundItem', lostFoundSchema);

const LostFoundItem = createAdaptiveModel(MongooseLostFoundItem, 'lost_found_items', {
  refs: {
    user: 'users',
    matchedItemIds: 'lost_found_items',
  },
  defaults: () => ({
    category: 'Other',
    location: 'Main Campus',
    keywords: [],
    imageUrl: '',
    imagePublicId: '',
    status: 'Pending',
    matchedItemIds: [],
  }),
});

export default LostFoundItem;

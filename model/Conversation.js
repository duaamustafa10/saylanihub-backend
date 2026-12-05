import mongoose from 'mongoose';
import { createAdaptiveModel } from '../utils/modelAdapter.js';

const conversationSchema = new mongoose.Schema(
  {
    participants: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }],
    contextType: {
      type: String,
      enum: ['general', 'lost_found', 'complaint', 'volunteer'],
      default: 'general',
    },
    contextId: { type: String, default: '' },
    contextTitle: { type: String, default: '' },
    lastMessage: {
      text: { type: String, default: '' },
      sender: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      createdAt: { type: Date },
    },
    unreadCounts: {
      type: Map,
      of: Number,
      default: {},
    },
  },
  { timestamps: true }
);

conversationSchema.index({ participants: 1, updatedAt: -1 });

const MongooseConversation =
  mongoose.models.Conversation || mongoose.model('Conversation', conversationSchema);

const Conversation = createAdaptiveModel(MongooseConversation, 'conversations', {
  refs: {
    participants: 'users',
    'lastMessage.sender': 'users',
  },
  defaults: () => ({
    participants: [],
    contextType: 'general',
    contextId: '',
    contextTitle: '',
    lastMessage: { text: '', sender: null, createdAt: null },
    unreadCounts: {},
  }),
});

export default Conversation;

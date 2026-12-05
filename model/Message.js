import mongoose from 'mongoose';
import { createAdaptiveModel } from '../utils/modelAdapter.js';

const messageSchema = new mongoose.Schema(
  {
    conversation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Conversation',
      required: true,
    },
    sender: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    text: { type: String, trim: true, maxlength: 4000, default: '' },
    attachmentUrl: { type: String, default: '' },
    attachmentPublicId: { type: String, default: '' },
    attachmentType: { type: String, enum: ['', 'image', 'pdf'], default: '' },
    readBy: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  },
  { timestamps: true }
);

messageSchema.index({ conversation: 1, createdAt: 1 });

const MongooseMessage = mongoose.models.Message || mongoose.model('Message', messageSchema);

const Message = createAdaptiveModel(MongooseMessage, 'messages', {
  refs: {
    conversation: 'conversations',
    sender: 'users',
  },
  defaults: () => ({
    text: '',
    attachmentUrl: '',
    attachmentPublicId: '',
    attachmentType: '',
    readBy: [],
  }),
});

export default Message;

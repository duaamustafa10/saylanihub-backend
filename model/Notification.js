import mongoose from 'mongoose';
import { createAdaptiveModel } from '../utils/modelAdapter.js';

const notificationSchema = new mongoose.Schema(
  {
    recipient: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    type: {
      type: String,
      enum: [
        'complaint_status',
        'lost_found_match',
        'lost_found_status',
        'volunteer_status',
        'new_message',
        'system',
      ],
      default: 'system',
    },
    title: { type: String, required: true, trim: true, maxlength: 140 },
    message: { type: String, required: true, trim: true, maxlength: 500 },
    link: { type: String, default: '/' },
    relatedId: { type: String, default: '' },
    isRead: { type: Boolean, default: false },
  },
  { timestamps: true }
);

notificationSchema.index({ recipient: 1, isRead: 1, createdAt: -1 });

const MongooseNotification =
  mongoose.models.Notification || mongoose.model('Notification', notificationSchema);

const Notification = createAdaptiveModel(MongooseNotification, 'notifications', {
  refs: {
    recipient: 'users',
  },
  defaults: () => ({
    type: 'system',
    link: '/',
    relatedId: '',
    isRead: false,
  }),
});

export default Notification;

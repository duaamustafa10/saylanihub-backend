import mongoose from 'mongoose';
import { createAdaptiveModel } from '../utils/modelAdapter.js';

const eventSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 140 },
    eventDate: { type: Date, required: true },
    location: { type: String, required: true, trim: true, maxlength: 140 },
    roles: { type: String, trim: true, default: 'General Coordination', maxlength: 240 },
    description: { type: String, trim: true, default: '', maxlength: 500 },
    slotsNeeded: { type: Number, default: 20, min: 1, max: 1000 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

eventSchema.index({ eventDate: 1, createdAt: -1 });

const MongooseEvent = mongoose.models.Event || mongoose.model('Event', eventSchema);

const Event = createAdaptiveModel(MongooseEvent, 'events', {
  refs: {
    createdBy: 'users',
  },
  defaults: () => ({
    roles: 'General Coordination',
    description: '',
    slotsNeeded: 20,
  }),
});

export default Event;

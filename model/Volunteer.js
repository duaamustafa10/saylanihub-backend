import mongoose from 'mongoose';
import { createAdaptiveModel } from '../utils/modelAdapter.js';

const volunteerSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    fullName: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, trim: true, lowercase: true },
    phone: { type: String, trim: true, default: '' },
    event: { type: String, required: true, trim: true, maxlength: 140 },
    eventDate: { type: Date },
    availability: { type: String, required: true, trim: true, maxlength: 200 },
    skills: { type: String, trim: true, default: 'General Coordination' },
    department: { type: String, trim: true, default: '' },
    notes: { type: String, trim: true, default: '' },
    status: {
      type: String,
      enum: ['Pending', 'Approved', 'Active', 'Completed'],
      default: 'Pending',
    },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

volunteerSchema.index({ event: 1, status: 1, user: 1 });

const MongooseVolunteer =
  mongoose.models.Volunteer || mongoose.model('Volunteer', volunteerSchema);

const Volunteer = createAdaptiveModel(MongooseVolunteer, 'volunteers', {
  refs: {
    user: 'users',
    reviewedBy: 'users',
  },
  defaults: () => ({
    phone: '',
    skills: 'General Coordination',
    department: '',
    notes: '',
    status: 'Pending',
  }),
});

export default Volunteer;

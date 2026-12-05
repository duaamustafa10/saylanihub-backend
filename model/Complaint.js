import mongoose from 'mongoose';
import { createAdaptiveModel } from '../utils/modelAdapter.js';

const complaintSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    category: {
      type: String,
      enum: [
        'Internet',
        'Electricity',
        'Water',
        'Maintenance',
        'Cleanliness',
        'Lab Equipment',
        'Other',
      ],
      required: true,
    },
    priority: {
      type: String,
      enum: ['Low', 'Medium', 'High', 'Urgent'],
      default: 'Medium',
    },
    location: { type: String, trim: true, default: 'Campus Lab / Classroom' },
    description: { type: String, required: true, trim: true, maxlength: 3000 },
    attachmentUrl: { type: String, default: '' },
    attachmentPublicId: { type: String, default: '' },
    attachmentType: { type: String, enum: ['', 'image', 'pdf'], default: '' },
    status: {
      type: String,
      enum: ['Submitted', 'In Progress', 'Resolved'],
      default: 'Submitted',
    },
    adminNotes: { type: String, trim: true, default: '' },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    resolvedAt: { type: Date },
  },
  { timestamps: true }
);

complaintSchema.index({ status: 1, category: 1, user: 1 });

const MongooseComplaint =
  mongoose.models.Complaint || mongoose.model('Complaint', complaintSchema);

const Complaint = createAdaptiveModel(MongooseComplaint, 'complaints', {
  refs: {
    user: 'users',
    assignedTo: 'users',
  },
  defaults: () => ({
    priority: 'Medium',
    location: 'Campus Lab / Classroom',
    attachmentUrl: '',
    attachmentPublicId: '',
    attachmentType: '',
    status: 'Submitted',
    adminNotes: '',
  }),
});

export default Complaint;

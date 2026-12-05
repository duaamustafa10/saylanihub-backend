import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { createAdaptiveModel } from '../utils/modelAdapter.js';

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    username: { type: String, trim: true, maxlength: 60 },
    password: { type: String, required: true, minlength: 6, select: false },
    role: { type: String, enum: ['student', 'staff', 'admin'], default: 'student' },
    department: { type: String, trim: true, default: 'Web & Mobile App Development' },
    phone: { type: String, trim: true, default: '' },
    avatarUrl: { type: String, default: '' },
    avatarPublicId: { type: String, default: '' },
    isEmailVerified: { type: Boolean, default: false },
    verificationToken: { type: String, select: false },
    resetPasswordToken: { type: String, select: false },
    resetPasswordExpires: { type: Date, select: false },
    lastSeen: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

userSchema.pre('save', async function () {
  if (!this.isModified('password')) return;
  const salt = await bcrypt.genSalt(12);
  this.password = await bcrypt.hash(this.password, salt);
});

userSchema.methods.comparePassword = async function (candidatePassword) {
  return bcrypt.compare(candidatePassword, this.password);
};

const MongooseUser = mongoose.models.User || mongoose.model('User', userSchema);

const User = createAdaptiveModel(MongooseUser, 'users', {
  hiddenFields: ['password', 'verificationToken', 'resetPasswordToken', 'resetPasswordExpires'],
  defaults: () => ({
    role: 'student',
    department: 'Web & Mobile App Development',
    phone: '',
    avatarUrl: '',
    avatarPublicId: '',
    isEmailVerified: false,
  }),
  beforeSave: async (doc, isNew) => {
    if (doc.email) doc.email = doc.email.trim().toLowerCase();
    if (!doc.username && doc.email) {
      doc.username = doc.email.split('@')[0];
    }
    if (doc.password && !doc.password.startsWith('$2a$') && !doc.password.startsWith('$2b$')) {
      const salt = await bcrypt.genSalt(12);
      doc.password = await bcrypt.hash(doc.password, salt);
    }
    if (isNew && !doc.lastSeen) {
      doc.lastSeen = new Date().toISOString();
    }
  },
  methods: {
    async comparePassword(candidatePassword) {
      return bcrypt.compare(candidatePassword, this.password);
    },
  },
});

export default User;

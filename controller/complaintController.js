import { deleteFromStorage, uploadToStorage } from '../config/cloudinary.js';
import { sendEmail } from '../config/mail.js';
import Complaint from '../model/Complaint.js';
import Notification from '../model/Notification.js';
import User from '../model/User.js';
import { complaintStatusEmailTemplate } from '../utils/emailTemplates.js';
import { emitRecordUpdate, emitToUser } from '../utils/socketEmitter.js';

const escapeRegex = (s = '') => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const createComplaint = async (req, res, next) => {
  try {
    const { title, category, priority, location, description } = req.body;
    if (!title || typeof title !== 'string' || !category || !description || typeof description !== 'string') {
      return res.status(400).json({ message: 'Title, category, and description are required.' });
    }

    let attachmentUrl = '';
    let attachmentPublicId = '';
    let attachmentType = '';

    if (req.file) {
      const uploaded = await uploadToStorage(req.file, 'saylanihub/complaints');
      attachmentUrl = uploaded.url;
      attachmentPublicId = uploaded.publicId;
      attachmentType = req.file.mimetype === 'application/pdf' ? 'pdf' : 'image';
    }

    const complaint = await Complaint.create({
      user: req.user._id,
      title: title.trim(),
      category,
      priority: ['Low', 'Medium', 'High', 'Urgent'].includes(priority) ? priority : 'Medium',
      location: typeof location === 'string' && location.trim() ? location.trim() : 'Campus Lab / Classroom',
      description: description.trim(),
      attachmentUrl,
      attachmentPublicId,
      attachmentType,
      status: 'Submitted',
    });

    const populated = await Complaint.findById(complaint._id).populate('user', 'name email role avatarUrl');

    // Notify campus admins
    const admins = await User.find({ role: 'admin' }).lean();
    for (const admin of admins) {
      if (String(admin._id) === String(req.user._id)) continue;
      const notif = await Notification.create({
        recipient: admin._id,
        type: 'complaint_status',
        title: 'New Campus Complaint Submitted',
        message: `${req.user.name} submitted "${complaint.title}" (${complaint.category} · ${complaint.priority}).`,
        link: '/complaints',
        relatedId: String(complaint._id),
      });
      emitToUser(admin._id, 'notification:new', notif);
    }

    emitRecordUpdate('complaints', { action: 'created', complaint: populated });
    res.status(201).json({ complaint: populated });
  } catch (err) {
    next(err);
  }
};

export const getComplaints = async (req, res, next) => {
  try {
    const { status, category, priority, search } = req.query;
    const filter = {};

    // Strict RBAC: non-admin users only see their own complaints
    if (req.user.role !== 'admin') {
      filter.user = req.user._id;
    }

    if (typeof status === 'string' && ['Submitted', 'In Progress', 'Resolved'].includes(status)) {
      filter.status = status;
    }
    if (typeof category === 'string' && category !== 'All') {
      filter.category = category;
    }
    if (typeof priority === 'string' && priority !== 'All') {
      filter.priority = priority;
    }
    if (typeof search === 'string' && search.trim()) {
      const regex = new RegExp(escapeRegex(search.trim()), 'i');
      filter.$or = [{ title: regex }, { description: regex }, { location: regex }, { category: regex }];
    }

    const complaints = await Complaint.find(filter)
      .sort({ createdAt: -1 })
      .populate('user', 'name email role avatarUrl')
      .populate('assignedTo', 'name email role');

    res.json({ complaints });
  } catch (err) {
    next(err);
  }
};

export const updateComplaintStatus = async (req, res, next) => {
  try {
    const { status, adminNotes } = req.body;
    if (!['Submitted', 'In Progress', 'Resolved'].includes(status)) {
      return res.status(400).json({ message: 'Status must be Submitted, In Progress, or Resolved.' });
    }

    const existing = await Complaint.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ message: 'Complaint not found.' });
    }

    const updated = await Complaint.findByIdAndUpdate(
      req.params.id,
      {
        $set: {
          status,
          adminNotes: typeof adminNotes === 'string' ? adminNotes.trim() : existing.adminNotes,
          assignedTo: req.user._id,
          resolvedAt: status === 'Resolved' ? new Date().toISOString() : null,
        },
      },
      { new: true }
    )
      .populate('user', 'name email role avatarUrl')
      .populate('assignedTo', 'name email role');

    const ownerId = existing.user;
    const notif = await Notification.create({
      recipient: ownerId,
      type: 'complaint_status',
      title: `Complaint ${status}`,
      message: `Your complaint "${existing.title}" is now ${status}.`,
      link: '/complaints',
      relatedId: String(existing._id),
    });
    emitToUser(ownerId, 'notification:new', notif);

    const owner = await User.findById(ownerId).lean();
    if (owner?.email) {
      const tpl = complaintStatusEmailTemplate({
        name: owner.name,
        title: existing.title,
        status,
        adminNotes: typeof adminNotes === 'string' ? adminNotes.trim() : '',
      });
      sendEmail({ to: owner.email, ...tpl }).catch(() => {});
    }

    emitRecordUpdate('complaints', { action: 'updated', complaint: updated });
    res.json({ complaint: updated });
  } catch (err) {
    next(err);
  }
};

export const deleteComplaint = async (req, res, next) => {
  try {
    const existing = await Complaint.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ message: 'Complaint not found.' });
    }

    const isOwner = String(existing.user) === String(req.user._id);
    if (!isOwner && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Not authorized to delete this complaint.' });
    }

    if (existing.attachmentPublicId) {
      await deleteFromStorage(
        existing.attachmentPublicId,
        existing.attachmentType === 'pdf' ? 'raw' : 'image'
      );
    }

    await Complaint.findByIdAndDelete(req.params.id);
    emitRecordUpdate('complaints', { action: 'deleted', id: req.params.id });
    res.json({ message: 'Complaint deleted successfully.' });
  } catch (err) {
    next(err);
  }
};

import { sendEmail } from '../config/mail.js';
import Notification from '../model/Notification.js';
import User from '../model/User.js';
import Volunteer from '../model/Volunteer.js';
import { volunteerStatusEmailTemplate } from '../utils/emailTemplates.js';
import { emitRecordUpdate, emitToUser } from '../utils/socketEmitter.js';

const escapeRegex = (s = '') => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const registerVolunteer = async (req, res, next) => {
  try {
    if (req.user?.role === 'admin') {
      return res.status(403).json({ message: 'Administrators cannot submit volunteer registrations.' });
    }

    const { fullName, email, phone, event, eventDate, availability, skills, department, notes } = req.body;
    if (
      typeof fullName !== 'string' ||
      !fullName.trim() ||
      typeof email !== 'string' ||
      !email.trim() ||
      typeof event !== 'string' ||
      !event.trim() ||
      typeof availability !== 'string' ||
      !availability.trim()
    ) {
      return res.status(400).json({ message: 'Full name, email, event, and availability are required.' });
    }

    const volunteer = await Volunteer.create({
      user: req.user._id,
      fullName: fullName.trim(),
      email: email.trim().toLowerCase(),
      phone: typeof phone === 'string' ? phone.trim() : '',
      event: event.trim(),
      eventDate: eventDate ? new Date(eventDate) : null,
      availability: availability.trim(),
      skills: typeof skills === 'string' && skills.trim() ? skills.trim() : 'General Coordination',
      department: typeof department === 'string' ? department.trim() : req.user.department || '',
      notes: typeof notes === 'string' ? notes.trim() : '',
      status: 'Pending',
    });

    const populated = await Volunteer.findById(volunteer._id).populate('user', 'name email role avatarUrl');

    const admins = await User.find({ role: 'admin' }).lean();
    for (const admin of admins) {
      if (String(admin._id) === String(req.user._id)) continue;
      const notif = await Notification.create({
        recipient: admin._id,
        type: 'volunteer_status',
        title: 'New Volunteer Registration',
        message: `${volunteer.fullName} signed up for ${volunteer.event} (${volunteer.availability}).`,
        link: '/volunteers',
        relatedId: String(volunteer._id),
      });
      emitToUser(admin._id, 'notification:new', notif);
    }

    emitRecordUpdate('volunteers', { action: 'created', volunteer: populated });
    res.status(201).json({ volunteer: populated });
  } catch (err) {
    next(err);
  }
};

export const getVolunteers = async (req, res, next) => {
  try {
    const { event, status, search, mine } = req.query;
    const filter = {};

    // Non-admin users view their own volunteer registrations by default
    if (req.user.role !== 'admin' || mine === 'true') {
      filter.user = req.user._id;
    }

    if (typeof event === 'string' && event !== 'All') {
      filter.event = event;
    }
    if (typeof status === 'string' && ['Pending', 'Approved', 'Active', 'Completed'].includes(status)) {
      filter.status = status;
    }
    if (typeof search === 'string' && search.trim()) {
      const regex = new RegExp(escapeRegex(search.trim()), 'i');
      filter.$or = [{ fullName: regex }, { event: regex }, { availability: regex }, { skills: regex }];
    }

    const volunteers = await Volunteer.find(filter)
      .sort({ createdAt: -1 })
      .populate('user', 'name email role avatarUrl');

    res.json({ volunteers });
  } catch (err) {
    next(err);
  }
};

export const updateVolunteerStatus = async (req, res, next) => {
  try {
    const { status } = req.body;
    if (!['Pending', 'Approved', 'Active', 'Completed'].includes(status)) {
      return res.status(400).json({ message: 'Invalid volunteer status.' });
    }

    const existing = await Volunteer.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ message: 'Volunteer record not found.' });
    }

    const updated = await Volunteer.findByIdAndUpdate(
      req.params.id,
      { $set: { status, reviewedBy: req.user._id } },
      { new: true }
    ).populate('user', 'name email role avatarUrl');

    const notif = await Notification.create({
      recipient: existing.user,
      type: 'volunteer_status',
      title: 'Volunteer Status Updated',
      message: `Your registration for "${existing.event}" is now ${status}.`,
      link: '/volunteers',
      relatedId: String(existing._id),
    });
    emitToUser(existing.user, 'notification:new', notif);

    const tpl = volunteerStatusEmailTemplate({
      name: existing.fullName,
      event: existing.event,
      status,
    });
    sendEmail({ to: existing.email, ...tpl }).catch(() => {});

    emitRecordUpdate('volunteers', { action: 'updated', volunteer: updated });
    res.json({ volunteer: updated });
  } catch (err) {
    next(err);
  }
};

export const deleteVolunteer = async (req, res, next) => {
  try {
    const existing = await Volunteer.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ message: 'Volunteer record not found.' });
    }

    const isOwner = String(existing.user) === String(req.user._id);
    if (!isOwner && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Not authorized to remove this registration.' });
    }

    await Volunteer.findByIdAndDelete(req.params.id);
    emitRecordUpdate('volunteers', { action: 'deleted', id: req.params.id });
    res.json({ message: 'Volunteer registration removed.' });
  } catch (err) {
    next(err);
  }
};

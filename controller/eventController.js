import Event from '../model/Event.js';
import { emitRecordUpdate } from '../utils/socketEmitter.js';

export const DEFAULT_CAMPUS_EVENTS = [
  {
    id: 'evt-techfest',
    title: 'SMIT TechFest 2026',
    location: 'Main Auditorium',
    roles: 'Registration, Stage Support, Audio/Visual',
    subtitle: 'Main Auditorium · Registration Desk',
    month: 'Dec',
    day: '18',
    slotsNeeded: 25,
    isCustom: false,
  },
  {
    id: 'evt-hackathon',
    title: 'Web & Mobile Hackathon',
    location: 'Lab Block B',
    roles: 'Check-in Desk, Wi-Fi & Lab Runners',
    subtitle: 'Lab Block B · Mentor Support',
    month: 'Dec',
    day: '24',
    slotsNeeded: 18,
    isCustom: false,
  },
  {
    id: 'evt-orientation',
    title: 'Batch 15 Orientation',
    location: 'Campus Courtyard',
    roles: 'Campus Guides, Welcome Kit Distribution',
    subtitle: 'Campus Courtyard · Student Guides',
    month: 'Jan',
    day: '06',
    slotsNeeded: 30,
    isCustom: false,
  },
];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const formatEventRecord = (evt) => {
  const dt = evt.eventDate ? new Date(evt.eventDate) : new Date();
  const validDate = Number.isNaN(dt.getTime()) ? new Date() : dt;
  const month = MONTHS[validDate.getUTCMonth()];
  const day = String(validDate.getUTCDate()).padStart(2, '0');
  const location = evt.location || 'Main Campus';
  const roles = evt.roles || 'General Coordination';

  return {
    _id: String(evt._id),
    id: String(evt._id),
    title: evt.title,
    location,
    roles,
    description: evt.description || '',
    subtitle: `${location} · ${roles}`,
    month,
    day,
    eventDate: validDate.toISOString(),
    slotsNeeded: Number(evt.slotsNeeded) || 20,
    createdBy: evt.createdBy || null,
    createdAt: evt.createdAt,
    isCustom: true,
  };
};

export const getCombinedEvents = async () => {
  const customRows = await Event.find({}).sort({ createdAt: -1 }).lean();
  const formattedCustom = customRows.map(formatEventRecord);
  const customTitles = new Set(formattedCustom.map((e) => e.title.trim().toLowerCase()));

  const defaults = DEFAULT_CAMPUS_EVENTS.filter(
    (evt) => !customTitles.has(evt.title.trim().toLowerCase())
  );

  return [...formattedCustom, ...defaults];
};

export const getEvents = async (_req, res, next) => {
  try {
    const events = await getCombinedEvents();
    res.json({ events });
  } catch (err) {
    next(err);
  }
};

export const createEvent = async (req, res, next) => {
  try {
    const { title, eventDate, location, roles, description, slotsNeeded } = req.body;

    if (typeof title !== 'string' || !title.trim()) {
      return res.status(400).json({ message: 'Event title is required.' });
    }
    if (typeof location !== 'string' || !location.trim()) {
      return res.status(400).json({ message: 'Event location is required.' });
    }
    if (!eventDate || typeof eventDate !== 'string') {
      return res.status(400).json({ message: 'Event date is required.' });
    }

    const parsedDate = new Date(eventDate);
    if (Number.isNaN(parsedDate.getTime())) {
      return res.status(400).json({ message: 'Please provide a valid event date.' });
    }

    const parsedSlots =
      slotsNeeded !== undefined && slotsNeeded !== '' ? Number(slotsNeeded) : 20;
    if (!Number.isFinite(parsedSlots) || parsedSlots < 1 || parsedSlots > 1000) {
      return res.status(400).json({ message: 'Volunteer slots must be between 1 and 1000.' });
    }

    const created = await Event.create({
      title: title.trim().slice(0, 140),
      eventDate: parsedDate,
      location: location.trim().slice(0, 140),
      roles:
        typeof roles === 'string' && roles.trim()
          ? roles.trim().slice(0, 240)
          : 'General Coordination',
      description: typeof description === 'string' ? description.trim().slice(0, 500) : '',
      slotsNeeded: Math.round(parsedSlots),
      createdBy: req.user._id,
    });

    const formatted = formatEventRecord(created);
    emitRecordUpdate('events', { action: 'created', event: formatted });
    res.status(201).json({ event: formatted });
  } catch (err) {
    next(err);
  }
};

export const deleteEvent = async (req, res, next) => {
  try {
    const removed = await Event.findByIdAndDelete(req.params.id);
    if (!removed) {
      return res.status(404).json({ message: 'Event not found.' });
    }
    emitRecordUpdate('events', { action: 'deleted', id: String(req.params.id) });
    res.json({ message: 'Event removed.' });
  } catch (err) {
    next(err);
  }
};

import { deleteFromStorage, uploadToStorage } from '../config/cloudinary.js';
import LostFoundItem from '../model/LostFoundItem.js';
import Notification from '../model/Notification.js';
import { extractKeywords, runKeywordMatching } from '../utils/keywordMatcher.js';
import { emitRecordUpdate, emitToUser } from '../utils/socketEmitter.js';

const escapeRegex = (s = '') => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const createItem = async (req, res, next) => {
  try {
    const { type, title, description, category, location, dateOccurred, customKeywords } = req.body;
    if (!['lost', 'found'].includes(type)) {
      return res.status(400).json({ message: 'Type must be either "lost" or "found".' });
    }
    if (!title || typeof title !== 'string' || !description || typeof description !== 'string') {
      return res.status(400).json({ message: 'Title and description are required.' });
    }

    let imageUrl = '';
    let imagePublicId = '';
    if (req.file) {
      if (req.file.mimetype === 'application/pdf') {
        return res.status(400).json({ message: 'Item photo must be JPG, PNG, or WEBP.' });
      }
      const uploaded = await uploadToStorage(req.file, 'saylanihub/lost-found');
      imageUrl = uploaded.url;
      imagePublicId = uploaded.publicId;
    }

    const keywords = extractKeywords(title, description, category, customKeywords);

    const item = await LostFoundItem.create({
      user: req.user._id,
      type,
      title: title.trim(),
      description: description.trim(),
      category: category || 'Other',
      location: typeof location === 'string' && location.trim() ? location.trim() : 'Main Campus',
      dateOccurred: dateOccurred ? new Date(dateOccurred) : new Date(),
      keywords,
      imageUrl,
      imagePublicId,
      status: 'Pending',
    });

    const matchedIds = await runKeywordMatching(item);
    const populated = await LostFoundItem.findById(item._id)
      .populate('user', 'name email role avatarUrl')
      .populate('matchedItemIds', 'title type status location imageUrl user');

    emitRecordUpdate('lost_found', { action: 'created', item: populated, matchedCount: matchedIds.length });

    res.status(201).json({ item: populated, matchedCount: matchedIds.length });
  } catch (err) {
    next(err);
  }
};

export const getItems = async (req, res, next) => {
  try {
    const { type, status, category, mine, search } = req.query;
    const filter = {};

    if (typeof type === 'string' && ['lost', 'found'].includes(type)) {
      filter.type = type;
    }
    if (typeof status === 'string' && ['Pending', 'Matched', 'Found', 'Returned'].includes(status)) {
      filter.status = status;
    }
    if (typeof category === 'string' && category !== 'All') {
      filter.category = category;
    }
    if (mine === 'true') {
      filter.user = req.user._id;
    }
    if (typeof search === 'string' && search.trim()) {
      const regex = new RegExp(escapeRegex(search.trim()), 'i');
      filter.$or = [{ title: regex }, { description: regex }, { location: regex }, { category: regex }];
    }

    const items = await LostFoundItem.find(filter)
      .sort({ createdAt: -1 })
      .populate('user', 'name email role avatarUrl')
      .populate('matchedItemIds', 'title type status location imageUrl user');

    res.json({ items });
  } catch (err) {
    next(err);
  }
};

export const getItemById = async (req, res, next) => {
  try {
    const item = await LostFoundItem.findById(req.params.id)
      .populate('user', 'name email role avatarUrl')
      .populate('matchedItemIds', 'title type status location imageUrl user');

    if (!item) {
      return res.status(404).json({ message: 'Item not found.' });
    }
    res.json({ item });
  } catch (err) {
    next(err);
  }
};

export const updateItemStatus = async (req, res, next) => {
  try {
    const { status } = req.body;
    if (!['Pending', 'Matched', 'Found', 'Returned'].includes(status)) {
      return res.status(400).json({ message: 'Invalid status value.' });
    }

    const item = await LostFoundItem.findById(req.params.id);
    if (!item) {
      return res.status(404).json({ message: 'Item not found.' });
    }

    const isOwner = String(item.user) === String(req.user._id);
    if (!isOwner && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Only the item owner or an admin can update status.' });
    }

    const updated = await LostFoundItem.findByIdAndUpdate(
      req.params.id,
      {
        $set: {
          status,
          resolvedAt: ['Found', 'Returned'].includes(status) ? new Date().toISOString() : null,
        },
      },
      { new: true }
    )
      .populate('user', 'name email role avatarUrl')
      .populate('matchedItemIds', 'title type status location imageUrl user');

    if (!isOwner) {
      const notif = await Notification.create({
        recipient: item.user,
        type: 'lost_found_status',
        title: 'Lost & Found Status Updated',
        message: `Your post "${item.title}" has been marked as ${status}.`,
        link: '/lost-found',
        relatedId: String(item._id),
      });
      emitToUser(item.user, 'notification:new', notif);
    }

    emitRecordUpdate('lost_found', { action: 'updated', item: updated });
    res.json({ item: updated });
  } catch (err) {
    next(err);
  }
};

export const deleteItem = async (req, res, next) => {
  try {
    const item = await LostFoundItem.findById(req.params.id);
    if (!item) {
      return res.status(404).json({ message: 'Item not found.' });
    }

    const isOwner = String(item.user) === String(req.user._id);
    if (!isOwner && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'You are not authorized to delete this item.' });
    }

    if (item.imagePublicId) {
      await deleteFromStorage(item.imagePublicId, 'image');
    }

    await LostFoundItem.findByIdAndDelete(req.params.id);
    emitRecordUpdate('lost_found', { action: 'deleted', id: req.params.id });
    res.json({ message: 'Item deleted successfully.' });
  } catch (err) {
    next(err);
  }
};

import { sendEmail } from '../config/mail.js';
import LostFoundItem from '../model/LostFoundItem.js';
import Notification from '../model/Notification.js';
import User from '../model/User.js';
import { lostFoundMatchEmailTemplate } from './emailTemplates.js';
import { emitToUser } from './socketEmitter.js';

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of',
  'with', 'by', 'from', 'is', 'was', 'are', 'my', 'i', 'lost', 'found', 'item',
  'near', 'campus', 'lab', 'room', 'it', 'this', 'that', 'color', 'black',
]);

export const extractKeywords = (title = '', description = '', category = '', extra = '') => {
  const raw = `${title} ${description} ${category} ${extra}`
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  return Array.from(new Set(raw)).slice(0, 18);
};

export const runKeywordMatching = async (createdItem) => {
  try {
    const oppositeType = createdItem.type === 'lost' ? 'found' : 'lost';
    const candidates = await LostFoundItem.find({
      type: oppositeType,
      status: { $in: ['Pending', 'Matched'] },
    }).lean();

    const itemKeywords = new Set(createdItem.keywords || []);
    if (itemKeywords.size === 0) return [];

    const matched = [];
    for (const candidate of candidates) {
      if (String(candidate.user) === String(createdItem.user)) continue;
      const candKeywords = candidate.keywords || [];
      const overlap = candKeywords.filter((k) => itemKeywords.has(k));
      const sameCategory = candidate.category && candidate.category === createdItem.category;

      if (overlap.length >= 2 || (overlap.length >= 1 && sameCategory)) {
        matched.push({ candidate, score: overlap.length + (sameCategory ? 1 : 0) });
      }
    }

    if (matched.length === 0) return [];

    matched.sort((a, b) => b.score - a.score);
    const matchedIds = matched.slice(0, 5).map((m) => m.candidate._id);

    await LostFoundItem.findByIdAndUpdate(createdItem._id, {
      $addToSet: { matchedItemIds: { $each: matchedIds } },
      $set: { status: 'Matched' },
    });

    const owner = await User.findById(createdItem.user).lean();

    for (const { candidate } of matched.slice(0, 3)) {
      await LostFoundItem.findByIdAndUpdate(candidate._id, {
        $addToSet: { matchedItemIds: createdItem._id },
        $set: { status: 'Matched' },
      });

      const candNotification = await Notification.create({
        recipient: candidate.user,
        type: 'lost_found_match',
        title: 'Potential Lost & Found Match',
        message: `New ${createdItem.type} item "${createdItem.title}" matches keywords with your post "${candidate.title}".`,
        link: '/lost-found',
        relatedId: String(createdItem._id),
      });
      emitToUser(candidate.user, 'notification:new', candNotification);

      const candOwner = await User.findById(candidate.user).lean();
      if (candOwner?.email) {
        const tpl = lostFoundMatchEmailTemplate({
          name: candOwner.name,
          itemTitle: candidate.title,
          matchedTitle: createdItem.title,
          matchedType: createdItem.type,
        });
        sendEmail({ to: candOwner.email, ...tpl }).catch(() => {});
      }
    }

    const ownerNotification = await Notification.create({
      recipient: createdItem.user,
      type: 'lost_found_match',
      title: 'Potential Match Found',
      message: `Your ${createdItem.type} item "${createdItem.title}" matched ${matched.length} existing campus post(s).`,
      link: '/lost-found',
      relatedId: String(createdItem._id),
    });
    emitToUser(createdItem.user, 'notification:new', ownerNotification);

    if (owner?.email && matched[0]) {
      const tpl = lostFoundMatchEmailTemplate({
        name: owner.name,
        itemTitle: createdItem.title,
        matchedTitle: matched[0].candidate.title,
        matchedType: matched[0].candidate.type,
      });
      sendEmail({ to: owner.email, ...tpl }).catch(() => {});
    }

    return matchedIds;
  } catch (err) {
    console.error('[KeywordMatcher] Error:', err.message);
    return [];
  }
};

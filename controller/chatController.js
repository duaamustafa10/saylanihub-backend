import { uploadToStorage } from '../config/cloudinary.js';
import Conversation from '../model/Conversation.js';
import Message from '../model/Message.js';
import Notification from '../model/Notification.js';
import User from '../model/User.js';
import { emitToConversation, emitToUser, getOnlineUserIds } from '../utils/socketEmitter.js';

const getUnreadCountForUser = (unreadCounts, userId) => {
  if (!unreadCounts) return 0;
  if (typeof unreadCounts.get === 'function') {
    return Number(unreadCounts.get(String(userId)) || 0);
  }
  return Number(unreadCounts[String(userId)] || 0);
};

export const getChatUsers = async (req, res, next) => {
  try {
    const users = await User.find({}).sort({ name: 1 }).lean();
    const onlineSet = new Set(getOnlineUserIds());
    const others = users
      .filter((u) => String(u._id) !== String(req.user._id))
      .map((u) => ({
        _id: u._id,
        name: u.name,
        email: u.email,
        role: u.role,
        department: u.department,
        avatarUrl: u.avatarUrl || '',
        isOnline: onlineSet.has(String(u._id)),
      }));
    res.json({ users: others });
  } catch (err) {
    next(err);
  }
};

export const getConversations = async (req, res, next) => {
  try {
    const conversations = await Conversation.find({ participants: req.user._id })
      .sort({ updatedAt: -1 })
      .populate('participants', 'name email role avatarUrl department')
      .populate('lastMessage.sender', 'name role');

    const onlineSet = new Set(getOnlineUserIds());
    const formatted = conversations.map((c) => {
      const obj = typeof c.toObject === 'function' ? c.toObject() : { ...c };
      const participants = (obj.participants || []).map((p) => ({
        ...p,
        isOnline: onlineSet.has(String(p._id)),
      }));
      return {
        ...obj,
        participants,
        unreadCount: getUnreadCountForUser(obj.unreadCounts, req.user._id),
      };
    });

    res.json({ conversations: formatted });
  } catch (err) {
    next(err);
  }
};

export const createOrGetConversation = async (req, res, next) => {
  try {
    const { recipientId, contextType, contextId, contextTitle } = req.body;
    let targetId = recipientId;

    // If user requests campus helpdesk/admin without specifying an ID, pick the first admin
    if (!targetId) {
      const admin = await User.findOne({ role: 'admin' }).lean();
      if (!admin) {
        return res.status(404).json({ message: 'No campus coordinator account is available yet.' });
      }
      targetId = admin._id;
    }

    if (String(targetId) === String(req.user._id)) {
      return res.status(400).json({ message: 'Cannot open a conversation with yourself.' });
    }

    const targetUser = await User.findById(targetId).lean();
    if (!targetUser) {
      return res.status(404).json({ message: 'Recipient user not found.' });
    }

    const existingList = await Conversation.find({ participants: req.user._id }).lean();
    const matched = existingList.find((c) => {
      const pIds = (c.participants || []).map((p) => String(p));
      const samePair = pIds.includes(String(req.user._id)) && pIds.includes(String(targetId));
      if (!samePair) return false;
      if (contextId) return c.contextId === String(contextId);
      return c.contextType === (contextType || 'general');
    });

    if (matched) {
      const full = await Conversation.findById(matched._id).populate(
        'participants',
        'name email role avatarUrl department'
      );
      return res.json({ conversation: full });
    }

    const created = await Conversation.create({
      participants: [req.user._id, targetId],
      contextType: ['general', 'lost_found', 'complaint', 'volunteer'].includes(contextType)
        ? contextType
        : 'general',
      contextId: contextId ? String(contextId) : '',
      contextTitle: typeof contextTitle === 'string' ? contextTitle.trim() : '',
      unreadCounts: {
        [String(req.user._id)]: 0,
        [String(targetId)]: 0,
      },
    });

    const populated = await Conversation.findById(created._id).populate(
      'participants',
      'name email role avatarUrl department'
    );

    emitToUser(targetId, 'chat:conversation_created', populated);
    res.status(201).json({ conversation: populated });
  } catch (err) {
    next(err);
  }
};

export const getMessages = async (req, res, next) => {
  try {
    const conv = await Conversation.findById(req.params.id);
    if (!conv) {
      return res.status(404).json({ message: 'Conversation not found.' });
    }

    const isParticipant = (conv.participants || []).some((p) => String(p) === String(req.user._id));
    if (!isParticipant) {
      return res.status(403).json({ message: 'Access denied to this conversation.' });
    }

    const messages = await Message.find({ conversation: conv._id })
      .sort({ createdAt: 1 })
      .populate('sender', 'name email role avatarUrl');

    // Reset unread count for reader
    await Conversation.findByIdAndUpdate(conv._id, {
      $set: { [`unreadCounts.${String(req.user._id)}`]: 0 },
    });

    res.json({ messages });
  } catch (err) {
    next(err);
  }
};

export const sendMessage = async (req, res, next) => {
  try {
    const conv = await Conversation.findById(req.params.id);
    if (!conv) {
      return res.status(404).json({ message: 'Conversation not found.' });
    }

    const isParticipant = (conv.participants || []).some((p) => String(p) === String(req.user._id));
    if (!isParticipant) {
      return res.status(403).json({ message: 'Access denied to this conversation.' });
    }

    const { text } = req.body;
    if ((!text || !String(text).trim()) && !req.file) {
      return res.status(400).json({ message: 'Message text or file attachment is required.' });
    }

    let attachmentUrl = '';
    let attachmentPublicId = '';
    let attachmentType = '';
    if (req.file) {
      const uploaded = await uploadToStorage(req.file, 'saylanihub/chat');
      attachmentUrl = uploaded.url;
      attachmentPublicId = uploaded.publicId;
      attachmentType = req.file.mimetype === 'application/pdf' ? 'pdf' : 'image';
    }

    const message = await Message.create({
      conversation: conv._id,
      sender: req.user._id,
      text: typeof text === 'string' ? text.trim() : '',
      attachmentUrl,
      attachmentPublicId,
      attachmentType,
      readBy: [req.user._id],
    });

    const populatedMessage = await Message.findById(message._id).populate(
      'sender',
      'name email role avatarUrl'
    );

    const previewText = message.text || (attachmentType === 'pdf' ? 'Sent a PDF attachment' : 'Sent an image');
    const updateSet = {
      lastMessage: {
        text: previewText,
        sender: req.user._id,
        createdAt: new Date().toISOString(),
      },
    };

    const otherParticipants = (conv.participants || []).filter(
      (p) => String(p) !== String(req.user._id)
    );

    for (const otherId of otherParticipants) {
      const currentUnread = getUnreadCountForUser(conv.unreadCounts, otherId);
      updateSet[`unreadCounts.${String(otherId)}`] = currentUnread + 1;
    }

    await Conversation.findByIdAndUpdate(conv._id, { $set: updateSet });

    emitToConversation(conv._id, 'chat:message', {
      conversationId: String(conv._id),
      message: populatedMessage,
    });

    for (const otherId of otherParticipants) {
      emitToUser(otherId, 'chat:message', {
        conversationId: String(conv._id),
        message: populatedMessage,
      });

      const notif = await Notification.create({
        recipient: otherId,
        type: 'new_message',
        title: `New message from ${req.user.name}`,
        message: previewText.slice(0, 120),
        link: `/messages?c=${String(conv._id)}`,
        relatedId: String(conv._id),
      });
      emitToUser(otherId, 'notification:new', notif);
    }

    res.status(201).json({ message: populatedMessage });
  } catch (err) {
    next(err);
  }
};

export const markConversationRead = async (req, res, next) => {
  try {
    const conv = await Conversation.findById(req.params.id);
    if (!conv) {
      return res.status(404).json({ message: 'Conversation not found.' });
    }
    const isParticipant = (conv.participants || []).some((p) => String(p) === String(req.user._id));
    if (!isParticipant) {
      return res.status(403).json({ message: 'Access denied.' });
    }

    await Conversation.findByIdAndUpdate(conv._id, {
      $set: { [`unreadCounts.${String(req.user._id)}`]: 0 },
    });

    await Message.updateMany(
      { conversation: conv._id },
      { $addToSet: { readBy: req.user._id } }
    );

    emitToConversation(conv._id, 'chat:read', {
      conversationId: String(conv._id),
      readerId: String(req.user._id),
    });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
};

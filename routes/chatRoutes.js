import express from 'express';
import {
  createOrGetConversation,
  getChatUsers,
  getConversations,
  getMessages,
  markConversationRead,
  sendMessage,
} from '../controller/chatController.js';
import { protect } from '../middlewares/auth.js';
import { uploadSingleFile } from '../middlewares/upload.js';

const router = express.Router();

router.use(protect);

router.get('/users', getChatUsers);
router.get('/conversations', getConversations);
router.post('/conversations', createOrGetConversation);
router.get('/conversations/:id/messages', getMessages);
router.post('/conversations/:id/messages', uploadSingleFile('attachment'), sendMessage);
router.patch('/conversations/:id/read', markConversationRead);

export default router;

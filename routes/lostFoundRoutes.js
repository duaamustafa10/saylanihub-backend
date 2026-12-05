import express from 'express';
import {
  createItem,
  deleteItem,
  getItemById,
  getItems,
  updateItemStatus,
} from '../controller/lostFoundController.js';
import { protect } from '../middlewares/auth.js';
import { uploadSingleFile } from '../middlewares/upload.js';

const router = express.Router();

router.use(protect);

router.get('/', getItems);
router.post('/', uploadSingleFile('image'), createItem);
router.get('/:id', getItemById);
router.patch('/:id/status', updateItemStatus);
router.delete('/:id', deleteItem);

export default router;

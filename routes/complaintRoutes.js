import express from 'express';
import {
  createComplaint,
  deleteComplaint,
  getComplaints,
  updateComplaintStatus,
} from '../controller/complaintController.js';
import { authorize, protect } from '../middlewares/auth.js';
import { uploadSingleFile } from '../middlewares/upload.js';

const router = express.Router();

router.use(protect);

router.get('/', getComplaints);
router.post('/', uploadSingleFile('attachment'), createComplaint);
router.patch('/:id/status', authorize('admin'), updateComplaintStatus);
router.delete('/:id', deleteComplaint);

export default router;

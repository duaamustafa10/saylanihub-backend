import express from 'express';
import {
  deleteVolunteer,
  getVolunteers,
  registerVolunteer,
  updateVolunteerStatus,
} from '../controller/volunteerController.js';
import { authorize, protect } from '../middlewares/auth.js';

const router = express.Router();

router.use(protect);

router.get('/', getVolunteers);
router.post('/', authorize('student', 'staff'), registerVolunteer);
router.patch('/:id/status', authorize('admin'), updateVolunteerStatus);
router.delete('/:id', deleteVolunteer);

export default router;

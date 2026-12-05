import express from 'express';
import { getDashboardOverview } from '../controller/dashboardController.js';
import { protect } from '../middlewares/auth.js';

const router = express.Router();

router.get('/overview', protect, getDashboardOverview);

export default router;

import Complaint from '../model/Complaint.js';
import LostFoundItem from '../model/LostFoundItem.js';
import Volunteer from '../model/Volunteer.js';
import { getCombinedEvents } from './eventController.js';

export const getDashboardOverview = async (req, res, next) => {
  try {
    const isAdmin = req.user.role === 'admin';
    const userFilter = isAdmin ? {} : { user: req.user._id };

    const [allLostFound, complaints, volunteers, upcomingEvents] = await Promise.all([
      LostFoundItem.find({}).sort({ createdAt: -1 }).populate('user', 'name email role avatarUrl'),
      Complaint.find(userFilter).sort({ createdAt: -1 }).populate('user', 'name email role avatarUrl'),
      Volunteer.find(userFilter).sort({ createdAt: -1 }).populate('user', 'name email role avatarUrl'),
      getCombinedEvents(),
    ]);

    const myLostFound = allLostFound.filter((item) => String(item.user?._id || item.user) === String(req.user._id));

    const resolvedComplaints = complaints.filter((c) => c.status === 'Resolved').length;
    const inProgressComplaints = complaints.filter((c) => c.status === 'In Progress').length;
    const submittedComplaints = complaints.filter((c) => c.status === 'Submitted').length;

    const resolvedItems = allLostFound.filter((i) => ['Found', 'Returned'].includes(i.status)).length;
    const matchedItems = allLostFound.filter((i) => i.status === 'Matched').length;

    const totalTrackable = complaints.length + allLostFound.length;
    const totalCompleted = resolvedComplaints + resolvedItems;
    const resolutionRate = totalTrackable > 0 ? Math.round((totalCompleted / totalTrackable) * 100) : 0;

    const toDayKey = (val) => {
      if (!val) return '';
      const dt = new Date(val);
      return Number.isNaN(dt.getTime()) ? '' : dt.toISOString().slice(0, 10);
    };

    // Weekly activity comparison (last 7 days)
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const today = new Date();
    const weeklyStats = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const dayKey = d.toISOString().slice(0, 10);
      const label = dayNames[d.getDay()];

      const cCount = complaints.filter((c) => toDayKey(c.createdAt) === dayKey).length;
      const lfCount = allLostFound.filter((l) => toDayKey(l.createdAt) === dayKey).length;
      const vCount = volunteers.filter((v) => toDayKey(v.createdAt) === dayKey).length;

      weeklyStats.push({
        label,
        date: dayKey,
        complaints: cCount,
        lostFound: lfCount,
        volunteers: vCount,
        activeCases: cCount + lfCount,
        resolvedOrVolunteer:
          vCount +
          complaints.filter(
            (c) => c.status === 'Resolved' && toDayKey(c.resolvedAt || c.updatedAt) === dayKey
          ).length,
      });
    }

    // 6-Category breakdown matching Figma's 3x2 Breakdown grid
    const categories = ['Internet', 'Electricity', 'Water', 'Maintenance', 'Lab Equipment', 'Cleanliness'];
    const categoryBreakdown = categories.map((cat) => {
      const catList = complaints.filter((c) => c.category === cat);
      const openCount = catList.filter((c) => c.status !== 'Resolved').length;
      return {
        category: cat,
        total: catList.length,
        open: openCount,
        resolved: catList.length - openCount,
      };
    });

    // Recent unified activity feed
    const recentActivity = [
      ...allLostFound.slice(0, 6).map((item) => ({
        id: String(item._id),
        module: 'Lost & Found',
        title: item.title,
        subtitle: `${item.type === 'lost' ? 'Lost' : 'Found'} · ${item.location}`,
        author: item.user?.name || 'Campus Member',
        status: item.status,
        createdAt: item.createdAt,
        link: '/lost-found',
      })),
      ...complaints.slice(0, 6).map((comp) => ({
        id: String(comp._id),
        module: 'Complaint',
        title: comp.title,
        subtitle: `${comp.category} · ${comp.priority}`,
        author: comp.user?.name || 'Campus Member',
        status: comp.status,
        createdAt: comp.createdAt,
        link: '/complaints',
      })),
      ...volunteers.slice(0, 6).map((vol) => ({
        id: String(vol._id),
        module: 'Volunteer',
        title: vol.event,
        subtitle: `${vol.fullName} · ${vol.availability}`,
        author: vol.fullName,
        status: vol.status,
        createdAt: vol.createdAt,
        link: '/volunteers',
      })),
    ]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 12);

    res.json({
      summary: {
        totalLostFound: allLostFound.length,
        myLostFoundCount: myLostFound.length,
        matchedItems,
        resolvedItems,
        totalComplaints: complaints.length,
        submittedComplaints,
        inProgressComplaints,
        resolvedComplaints,
        totalVolunteers: volunteers.length,
        approvedVolunteers: volunteers.filter((v) => ['Approved', 'Active', 'Completed'].includes(v.status)).length,
        resolutionRate,
        totalCompleted,
        totalTrackable,
      },
      weeklyStats,
      categoryBreakdown,
      upcomingEvents,
      recentActivity,
    });
  } catch (err) {
    next(err);
  }
};

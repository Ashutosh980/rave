const express = require('express');
const { upload, uploadVideoHandler, streamVideoHandler } = require('../controllers/videoController');
const { rateLimitByIp } = require('../middleware/rateLimit');

const router = express.Router();

// 3 uploads at once, then 10 an hour per IP. Runs before multer, so a
// refused upload is never written to disk.
const uploadLimit = rateLimitByIp({
  capacity: 3,
  refillPerSecond: 10 / 3600,
  message: 'Too many uploads, try again later',
});

router.post('/rooms/:id/video', uploadLimit, upload.single('video'), uploadVideoHandler);
// Not limited: players make many range requests while seeking.
router.get('/videos/:roomId', streamVideoHandler);

module.exports = router;

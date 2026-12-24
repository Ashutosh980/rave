const express = require('express');
const { createRoomHandler, getRoomHandler } = require('../controllers/roomController');
const { rateLimitByIp } = require('../middleware/rateLimit');

const router = express.Router();

// 5 rooms at once, then one every 6 seconds (10 a minute) per IP.
const createRoomLimit = rateLimitByIp({
  capacity: 5,
  refillPerSecond: 10 / 60,
  message: 'Too many rooms created, try again shortly',
});

// Room lookups: generous for normal use, but slows guessing room codes.
const getRoomLimit = rateLimitByIp({
  capacity: 30,
  refillPerSecond: 1,
  message: 'Too many room lookups, try again shortly',
});

router.post('/', createRoomLimit, createRoomHandler);
router.get('/:id', getRoomLimit, getRoomHandler);

module.exports = router;

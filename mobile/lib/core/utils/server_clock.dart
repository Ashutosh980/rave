/// Estimates the offset between this device's clock and the server's clock,
/// so server timestamps (e.g. `PlaybackState.updatedAt`) can be compared with
/// local time even when the device clock is wrong.
///
/// Uses NTP-style sampling: for each request, offset = serverTime - midpoint
/// of the local send/receive times. The sample with the lowest round-trip
/// time is kept, since it has the smallest error bound (±RTT/2).
class ServerClock {
  ServerClock._();

  static final ServerClock instance = ServerClock._();

  int _offsetMs = 0;
  int? _bestRttMs;
  bool _syncing = false;

  /// Current estimated offset (server - local) in milliseconds.
  int get offsetMs => _offsetMs;

  /// Current time on the server clock, in epoch milliseconds.
  int now() => DateTime.now().millisecondsSinceEpoch + _offsetMs;

  /// Takes [samples] measurements using [request], which must return the
  /// server's `Date.now()` (or null on failure), and keeps the best one.
  Future<void> sync(
    Future<int?> Function() request, {
    int samples = 5,
  }) async {
    if (_syncing) return;
    _syncing = true;
    _bestRttMs = null; // network may have changed; start fresh
    try {
      for (var i = 0; i < samples; i++) {
        final t0 = DateTime.now().millisecondsSinceEpoch;
        final serverTime = await request();
        final t1 = DateTime.now().millisecondsSinceEpoch;
        if (serverTime == null) continue;
        final rtt = t1 - t0;
        if (_bestRttMs == null || rtt < _bestRttMs!) {
          _bestRttMs = rtt;
          _offsetMs = serverTime - (t0 + rtt ~/ 2);
        }
      }
    } finally {
      _syncing = false;
    }
  }
}

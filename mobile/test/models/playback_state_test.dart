import 'package:flutter_test/flutter_test.dart';
import 'package:rave_app/core/utils/server_clock.dart';
import 'package:rave_app/models/playback_state.dart';

void main() {
  group('PlaybackState.fromJson', () {
    test('reads every field', () {
      final s = PlaybackState.fromJson({
        'isPlaying': true,
        'currentTime': 12.5,
        'playbackRate': 1.5,
        'updatedAt': 1000,
      });
      expect(s.isPlaying, isTrue);
      expect(s.currentTime, 12.5);
      expect(s.playbackRate, 1.5);
      expect(s.updatedAt, 1000);
    });

    test('accepts whole numbers for double fields', () {
      final s = PlaybackState.fromJson({'currentTime': 12, 'playbackRate': 2});
      expect(s.currentTime, 12.0);
      expect(s.playbackRate, 2.0);
    });

    test('falls back to paused at 0, normal speed, when fields are missing', () {
      final s = PlaybackState.fromJson({});
      expect(s.isPlaying, isFalse);
      expect(s.currentTime, 0);
      expect(s.playbackRate, 1);
      expect(s.updatedAt, 0);
    });
  });

  group('authoritativeTime', () {
    const updatedAt = 1000000;

    test('stays put while paused', () {
      const s = PlaybackState(
        isPlaying: false, currentTime: 30, playbackRate: 1, updatedAt: updatedAt);
      expect(s.authoritativeTime(updatedAt + 10000), 30);
    });

    test('advances with elapsed time while playing', () {
      const s = PlaybackState(
        isPlaying: true, currentTime: 30, playbackRate: 1, updatedAt: updatedAt);
      expect(s.authoritativeTime(updatedAt + 2500), closeTo(32.5, 1e-9));
    });

    test('scales elapsed time by playback rate', () {
      const s = PlaybackState(
        isPlaying: true, currentTime: 10, playbackRate: 2, updatedAt: updatedAt);
      expect(s.authoritativeTime(updatedAt + 3000), closeTo(16, 1e-9));
    });

    test('uses the skew-corrected server clock by default', () async {
      // Pretend the server clock is 5 s ahead of this device.
      await ServerClock.instance.sync(
        () async => DateTime.now().millisecondsSinceEpoch + 5000,
        samples: 1,
      );
      final serverNow = DateTime.now().millisecondsSinceEpoch + 5000;
      final s = PlaybackState(
        isPlaying: true, currentTime: 0, playbackRate: 1, updatedAt: serverNow);

      // Without the offset this would be about -5 s.
      expect(s.authoritativeTime(), closeTo(0, 0.2));

      // Leave the shared clock as we found it for other tests.
      await ServerClock.instance.sync(
        () async => DateTime.now().millisecondsSinceEpoch,
        samples: 1,
      );
    });
  });

  test('copyWith changes only the given fields', () {
    const s = PlaybackState(isPlaying: false, currentTime: 1, playbackRate: 1, updatedAt: 5);
    final c = s.copyWith(isPlaying: true);
    expect(c.isPlaying, isTrue);
    expect(c.currentTime, 1);
    expect(c.updatedAt, 5);
  });
}

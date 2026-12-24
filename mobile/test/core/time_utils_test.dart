import 'package:flutter_test/flutter_test.dart';
import 'package:rave_app/core/utils/time_utils.dart';

void main() {
  group('formatDuration', () {
    test('shows minutes and seconds under an hour', () {
      expect(TimeUtils.formatDuration(0), '00:00');
      expect(TimeUtils.formatDuration(65), '01:05');
      expect(TimeUtils.formatDuration(3599), '59:59');
    });

    test('adds hours from one hour', () {
      expect(TimeUtils.formatDuration(3600), '01:00:00');
      expect(TimeUtils.formatDuration(3661), '01:01:01');
    });

    test('rounds fractions of a second down', () {
      expect(TimeUtils.formatDuration(59.99), '00:59');
    });
  });

  test('formatTimestamp shows local hours and minutes', () {
    final ms = DateTime(2026, 1, 1, 9, 5).millisecondsSinceEpoch;
    expect(TimeUtils.formatTimestamp(ms), '09:05');
  });
}

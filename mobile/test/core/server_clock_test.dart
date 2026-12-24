import 'package:flutter_test/flutter_test.dart';
import 'package:rave_app/core/utils/server_clock.dart';

int localNow() => DateTime.now().millisecondsSinceEpoch;

void main() {
  final clock = ServerClock.instance;

  tearDown(() async {
    // Reset to no offset so tests don't affect each other.
    await clock.sync(() async => localNow(), samples: 1);
  });

  test('measures how far ahead the server clock is', () async {
    await clock.sync(() async => localNow() + 3000);
    expect(clock.offsetMs, closeTo(3000, 20));
    expect(clock.now() - localNow(), closeTo(3000, 20));
  });

  test('measures a server clock that is behind', () async {
    await clock.sync(() async => localNow() - 7000);
    expect(clock.offsetMs, closeTo(-7000, 20));
  });

  test('keeps the sample with the shortest round trip', () async {
    var call = 0;
    await clock.sync(() async {
      call += 1;
      if (call == 1) {
        // Slow reply carrying a misleading time: should be discarded.
        await Future<void>.delayed(const Duration(milliseconds: 200));
        return localNow() + 60000;
      }
      return localNow() + 1000;
    }, samples: 3);
    expect(clock.offsetMs, closeTo(1000, 20));
  });

  test('ignores failed samples', () async {
    var call = 0;
    await clock.sync(() async {
      call += 1;
      return call.isOdd ? null : localNow() + 2000;
    }, samples: 4);
    expect(clock.offsetMs, closeTo(2000, 20));
  });

  test('keeps the previous offset when every sample fails', () async {
    await clock.sync(() async => localNow() + 4000, samples: 1);
    await clock.sync(() async => null);
    expect(clock.offsetMs, closeTo(4000, 20));
  });

  test('ignores a second sync started while one is running', () async {
    var secondCalled = false;
    final first = clock.sync(() async {
      await Future<void>.delayed(const Duration(milliseconds: 20));
      return localNow();
    }, samples: 2);
    await clock.sync(() async {
      secondCalled = true;
      return localNow() + 9999;
    });
    await first;
    expect(secondCalled, isFalse);
  });
}

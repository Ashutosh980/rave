import 'package:flutter_test/flutter_test.dart';
import 'package:rave_app/core/config/app_config.dart';

void main() {
  // These assume the tests run without --dart-define=API_BASE_URL.
  group('resolveServerUrl', () {
    test('uses the saved URL without trailing slashes or spaces', () {
      expect(AppConfig.resolveServerUrl('  https://my.server//  '), 'https://my.server');
    });

    test('falls back to the default when nothing is saved', () {
      expect(AppConfig.resolveServerUrl(null), AppConfig.emulatorDefault);
      expect(AppConfig.resolveServerUrl('   '), AppConfig.emulatorDefault);
    });
  });
}

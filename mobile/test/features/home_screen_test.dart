import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rave_app/app.dart';
import 'package:rave_app/core/config/app_config.dart';
import 'package:shared_preferences/shared_preferences.dart';

Future<void> pumpApp(WidgetTester tester) async {
  SharedPreferences.setMockInitialValues({});
  await tester.pumpWidget(const ProviderScope(child: RaveApp()));
  await tester.pumpAndSettle();
}

Finder field(String label) => find.widgetWithText(TextField, label);

void main() {
  testWidgets('shows the create and join actions', (tester) async {
    await pumpApp(tester);
    expect(find.text('Create Room'), findsOneWidget);
    expect(find.text('Join Room'), findsOneWidget);
    expect(field('Username'), findsOneWidget);
    expect(field('Room ID (to join)'), findsOneWidget);
  });

  testWidgets('asks for a username before creating a room', (tester) async {
    await pumpApp(tester);
    await tester.tap(find.text('Create Room'));
    await tester.pump();
    expect(find.text('Enter a username'), findsOneWidget);
  });

  testWidgets('asks for a username and room ID before joining', (tester) async {
    await pumpApp(tester);
    await tester.enterText(field('Username'), 'Ashu');
    await tester.tap(find.text('Join Room'));
    await tester.pump();
    expect(find.text('Enter username and room ID'), findsOneWidget);
  });

  testWidgets('limits the username to what the server accepts', (tester) async {
    await pumpApp(tester);
    await tester.enterText(field('Username'), 'x' * 50);
    final text = tester.widget<TextField>(field('Username')).controller!.text;
    expect(text.length, AppConfig.maxUsernameLength);
  });

  testWidgets('does not overflow when the keyboard leaves little height', (tester) async {
    // Same height the emulator had with the keyboard open (about 450 px).
    tester.view.physicalSize = const Size(1080, 1400);
    tester.view.devicePixelRatio = 2.6;
    addTearDown(tester.view.reset);

    await pumpApp(tester);
    expect(tester.takeException(), isNull);

    // The buttons can still be reached by scrolling.
    await tester.scrollUntilVisible(
      find.text('Join Room'),
      100,
      scrollable: find
          .descendant(
            of: find.byType(SingleChildScrollView),
            matching: find.byType(Scrollable),
          )
          .first,
    );
    expect(find.text('Join Room'), findsOneWidget);
  });
}

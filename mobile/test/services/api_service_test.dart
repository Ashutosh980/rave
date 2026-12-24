import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:fake_async/fake_async.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:rave_app/services/api_service.dart';

const base = 'https://api.example';

ApiService serviceReplying(
  Future<http.Response> Function(http.Request req) handler,
) =>
    ApiService(baseUrl: base, client: MockClient(handler));

void main() {
  group('createRoom', () {
    test('posts the username as JSON and reads the new room', () async {
      late http.Request sent;
      final api = serviceReplying((req) async {
        sent = req;
        return http.Response(
          jsonEncode({
            'roomId': 'ABCD1234',
            'hostId': 'h1',
            'hostToken': 'secret-host-token',
            'hostUsername': 'Ashu',
            'createdAt': 1,
          }),
          201,
        );
      });

      final room = await api.createRoom('Ashu');

      expect(sent.method, 'POST');
      expect(sent.url.toString(), '$base/api/rooms');
      expect(sent.headers['Content-Type'], startsWith('application/json'));
      expect(jsonDecode(sent.body), {'username': 'Ashu'});
      expect(room.roomId, 'ABCD1234');
      expect(room.hostId, 'h1');
      expect(room.hostToken, 'secret-host-token');
    });

    test('turns a server error into an ApiException with its message', () async {
      final api = serviceReplying((_) async => http.Response(
            jsonEncode({'error': 'RATE_LIMITED', 'message': 'Too many rooms created'}),
            429,
          ));
      await expectLater(
        api.createRoom('Ashu'),
        throwsA(isA<ApiException>()
            .having((e) => e.message, 'message', 'Too many rooms created')
            .having((e) => e.statusCode, 'statusCode', 429)),
      );
    });

    test('copes with an error body that is not JSON', () async {
      final api = serviceReplying((_) async => http.Response('<html>502</html>', 502));
      await expectLater(
        api.createRoom('Ashu'),
        throwsA(isA<ApiException>()
            .having((e) => e.message, 'message', 'Request failed')
            .having((e) => e.statusCode, 'statusCode', 502)),
      );
    });
  });

  group('network failures', () {
    test('gives up after the timeout instead of waiting forever', () {
      fakeAsync((async) {
        final api = serviceReplying((_) => Completer<http.Response>().future);
        Object? error;
        api.createRoom('Ashu').catchError((Object e) {
          error = e;
          return Future<Never>.error(e);
        }).ignore();
        async.elapse(ApiService.requestTimeout + const Duration(seconds: 1));
        expect(error, isA<ApiException>()
            .having((e) => e.message, 'message', contains('not responding')));
      });
    });

    test('explains when the server cannot be reached', () async {
      final api = serviceReplying((_) async => throw http.ClientException('Failed host lookup'));
      await expectLater(
        api.getRoom('ABCD1234'),
        throwsA(isA<ApiException>().having((e) => e.message, 'message', contains("Can't reach"))),
      );
    });
  });

  group('getRoom', () {
    test('returns the room summary', () async {
      final api = serviceReplying((req) async {
        expect(req.url.path, '/api/rooms/ABCD1234');
        return http.Response(jsonEncode({'roomId': 'ABCD1234', 'hasVideo': false}), 200);
      });
      expect((await api.getRoom('ABCD1234'))['roomId'], 'ABCD1234');
    });

    test('throws for a room that does not exist', () async {
      final api = serviceReplying((_) async => http.Response(
            jsonEncode({'error': 'ROOM_NOT_FOUND', 'message': 'Room not found'}),
            404,
          ));
      await expectLater(
        api.getRoom('NOPE'),
        throwsA(isA<ApiException>().having((e) => e.statusCode, 'statusCode', 404)),
      );
    });
  });

  test('uploadVideo sends the host token, through the injected client', () async {
    final dir = await Directory.systemTemp.createTemp('rave-upload-');
    final file = File('${dir.path}/clip.mp4')..writeAsBytesSync(List.filled(64, 1));
    addTearDown(() => dir.delete(recursive: true));

    late http.Request sent;
    final api = serviceReplying((req) async {
      sent = req;
      return http.Response(
        jsonEncode({'videoUrl': '/api/videos/ABCD1234', 'videoVersion': 7}),
        201,
      );
    });

    final res = await api.uploadVideo('ABCD1234', file, participantToken: 'secret-host-token');

    expect(sent.url.path, '/api/rooms/ABCD1234/video');
    expect(sent.headers['X-Participant-Token'], 'secret-host-token');
    // The public participant ID is no longer proof of being host.
    expect(sent.headers.containsKey('X-Participant-Id'), isFalse);
    expect(sent.headers['content-type'], startsWith('multipart/form-data'));
    expect(sent.body, contains('name="video"; filename="clip.mp4"'));
    expect(res.videoVersion, 7);
  });

  group('video URLs', () {
    final api = ApiService(baseUrl: base, client: MockClient((_) async => http.Response('', 500)));

    test('resolveVideoUrl prefixes relative paths with the server', () {
      expect(api.resolveVideoUrl('/api/videos/X'), '$base/api/videos/X');
      expect(api.resolveVideoUrl('https://cdn.example/v.mp4'), 'https://cdn.example/v.mp4');
      expect(api.resolveVideoUrl(null), '');
    });

    test('videoUrlWithVersion adds a cache-busting version', () {
      expect(api.videoUrlWithVersion('$base/v', 3), '$base/v?v=3');
      expect(api.videoUrlWithVersion('$base/v?a=1', 3), '$base/v?a=1&v=3');
      expect(api.videoUrlWithVersion('$base/v', 0), '$base/v');
    });
  });
}

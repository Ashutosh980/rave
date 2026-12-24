import 'package:flutter_test/flutter_test.dart';
import 'package:rave_app/models/chat_message.dart';
import 'package:rave_app/models/live_stream_info.dart';
import 'package:rave_app/models/participant.dart';
import 'package:rave_app/models/room_state.dart';

Map<String, dynamic> fullRoomJson() => {
      'roomId': 'ABCD1234',
      'hostId': 'h1',
      'hostUsername': 'Host',
      'hasVideo': true,
      'videoUrl': '/api/videos/ABCD1234',
      'videoVersion': 42,
      'participantCount': 2,
      'isHost': true,
      'participants': [
        {'id': 'h1', 'username': 'Host', 'joinedAt': 1},
        {'id': 'p2', 'username': 'Guest', 'joinedAt': 2},
      ],
      'playbackState': {
        'isPlaying': true,
        'currentTime': 5.5,
        'playbackRate': 1,
        'updatedAt': 100,
      },
      'chatMessages': [
        {'id': 'm1', 'username': 'Guest', 'content': 'hi', 'timestamp': 3},
      ],
      'createdAt': 99,
      'liveStream': {'active': true, 'source': 'screen'},
    };

void main() {
  group('RoomState.fromJson', () {
    test('reads a full server room_state', () {
      final r = RoomState.fromJson(fullRoomJson());
      expect(r.roomId, 'ABCD1234');
      expect(r.isHost, isTrue);
      expect(r.videoVersion, 42);
      expect(r.participants.map((p) => p.username), ['Host', 'Guest']);
      expect(r.playbackState.currentTime, 5.5);
      expect(r.chatMessages.single.content, 'hi');
      expect(r.liveStream.active, isTrue);
      expect(r.liveStream.isScreen, isTrue);
    });

    test('uses safe defaults for optional fields', () {
      final r = RoomState.fromJson({
        'roomId': 'ABCD1234',
        'hostId': 'h1',
        'hostUsername': 'Host',
      });
      expect(r.hasVideo, isFalse);
      expect(r.videoUrl, isNull);
      expect(r.videoVersion, 0);
      expect(r.participants, isEmpty);
      expect(r.chatMessages, isEmpty);
      expect(r.playbackState.isPlaying, isFalse);
      expect(r.liveStream.active, isFalse);
    });

    test('copyWith keeps the room ID and creation time', () {
      final r = RoomState.fromJson(fullRoomJson()).copyWith(hostId: 'p2', isHost: false);
      expect(r.hostId, 'p2');
      expect(r.isHost, isFalse);
      expect(r.roomId, 'ABCD1234');
      expect(r.createdAt, 99);
      expect(r.participants, hasLength(2));
    });
  });

  test('LiveStreamInfo treats null as not live', () {
    final info = LiveStreamInfo.fromJson(null);
    expect(info.active, isFalse);
    expect(info.isCamera, isFalse);
    expect(LiveStreamInfo.fromJson({'active': true, 'source': 'camera'}).isCamera, isTrue);
  });

  test('ChatMessage and Participant read server JSON', () {
    final m = ChatMessage.fromJson(
        {'id': 'm', 'username': 'u', 'content': 'c', 'timestamp': 7});
    expect([m.id, m.username, m.content, m.timestamp], ['m', 'u', 'c', 7]);
    final p = Participant.fromJson({'id': 'p', 'username': 'u', 'joinedAt': 8});
    expect([p.id, p.username, p.joinedAt], ['p', 'u', 8]);
  });

  test('UploadVideoResponse defaults a missing version and playback state', () {
    final u = UploadVideoResponse.fromJson({'videoUrl': '/api/videos/X'});
    expect(u.videoVersion, 0);
    expect(u.playbackState.isPlaying, isFalse);
  });
}

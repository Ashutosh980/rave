import 'dart:async';

import 'package:socket_io_client/socket_io_client.dart' as io;

import '../core/constants/socket_events.dart';
import '../core/utils/server_clock.dart';

typedef SocketCallback = void Function(dynamic data);

class SocketService {
  SocketService({required this.serverUrl});

  final String serverUrl;
  io.Socket? _socket;

  bool get isConnected => _socket?.connected ?? false;

  void connect() {
    if (_socket?.connected == true) return;

    _socket?.dispose();

    _socket = io.io(
      serverUrl,
      io.OptionBuilder()
          .setTransports(['websocket'])
          .disableAutoConnect()
          .enableReconnection()
          .setReconnectionAttempts(5)
          .build(),
    );

    // Re-measure clock offset on every (re)connect.
    _socket!.onConnect((_) => ServerClock.instance.sync(_timeSyncRequest));

    _socket!.connect();
  }

  Future<int?> _timeSyncRequest() {
    final socket = _socket;
    if (socket == null || !socket.connected) return Future.value(null);
    final completer = Completer<int?>();
    socket.emitWithAck(SocketEvents.timeSync, {}, ack: (response) {
      if (completer.isCompleted) return;
      final map = response is Map ? response : null;
      completer.complete((map?['serverTime'] as num?)?.toInt());
    });
    return completer.future
        .timeout(const Duration(seconds: 3), onTimeout: () => null);
  }

  void disconnect() {
    _socket?.disconnect();
    _socket?.dispose();
    _socket = null;
  }

  void on(String event, SocketCallback handler) {
    _socket?.on(event, handler);
  }

  void onReconnect(SocketCallback handler) {
    _socket?.on('reconnect', handler);
  }

  void off(String event) {
    _socket?.off(event);
  }

  void offReconnect() {
    _socket?.off('reconnect');
  }

  void emit(String event, dynamic data, [void Function(dynamic)? ack]) {
    if (ack != null) {
      _socket?.emitWithAck(event, data, ack: ack);
    } else {
      _socket?.emit(event, data);
    }
  }

  Future<Map<String, dynamic>> joinRoom({
    required String roomId,
    required String username,
    String? participantId,
    String? participantToken,
  }) async {
    return _emitWithAck(SocketEvents.joinRoom, {
      'roomId': roomId,
      'username': username,
      'participantId': ?participantId,
      'participantToken': ?participantToken,
    });
  }

  void leaveRoom(String roomId) {
    emit(SocketEvents.leaveRoom, {'roomId': roomId});
  }

  void sendChatMessage(String content) {
    emit(SocketEvents.chatMessage, {'content': content});
  }

  void notifyVideoReady() {
    emit(SocketEvents.videoReady, {});
  }

  void syncPlay({required double time, double? rate}) {
    emit(SocketEvents.syncPlay, {
      'time': time,
      'rate': ?rate,
    });
  }

  void syncPause({required double time}) {
    emit(SocketEvents.syncPause, {'time': time});
  }

  void syncSeek({required double time}) {
    emit(SocketEvents.syncSeek, {'time': time});
  }

  void syncRate({required double rate, required double time}) {
    emit(SocketEvents.syncRate, {'rate': rate, 'time': time});
  }

  void liveStreamStart({required String source}) {
    emit(SocketEvents.liveStreamStart, {'source': source});
  }

  void liveStreamStop() {
    emit(SocketEvents.liveStreamStop, {});
  }

  void sendWebRtcOffer({
    required String toParticipantId,
    required Map<String, dynamic> sdp,
  }) {
    emit(SocketEvents.webrtcOffer, {
      'toParticipantId': toParticipantId,
      'sdp': sdp,
    });
  }

  void sendWebRtcAnswer({
    required String toParticipantId,
    required Map<String, dynamic> sdp,
  }) {
    emit(SocketEvents.webrtcAnswer, {
      'toParticipantId': toParticipantId,
      'sdp': sdp,
    });
  }

  void sendWebRtcIceCandidate({
    required String toParticipantId,
    required Map<String, dynamic> candidate,
  }) {
    emit(SocketEvents.webrtcIceCandidate, {
      'toParticipantId': toParticipantId,
      'candidate': candidate,
    });
  }

  /// STUN/TURN servers for a new peer connection, in RTCPeerConnection
  /// `iceServers` format. TURN credentials may be short-lived, so ask again
  /// for each connection rather than caching.
  Future<List<Map<String, dynamic>>> getIceServers() async {
    final ack = await _emitWithAck(SocketEvents.getIceServers, {})
        .timeout(const Duration(seconds: 5));
    final servers = ack['iceServers'];
    if (servers is! List) throw SocketException('Invalid ICE server list');
    return servers
        .whereType<Map>()
        .map((s) => Map<String, dynamic>.from(s))
        .toList();
  }

  Future<Map<String, dynamic>> _emitWithAck(
    String event,
    Map<String, dynamic> data,
  ) async {
    final socket = _socket;
    if (socket == null) {
      throw StateError('Socket not connected');
    }

    final completer = Completer<Map<String, dynamic>>();

    socket.emitWithAck(event, data, ack: (response) {
      if (response is Map) {
        final map = Map<String, dynamic>.from(response);
        if (map['ok'] == false) {
          completer.completeError(
            SocketException(map['message'] as String? ?? 'Socket error'),
          );
        } else {
          completer.complete(map);
        }
      } else {
        completer.completeError(SocketException('Invalid ack response'));
      }
    });

    // socket.io holds messages until it connects; if the server can't be
    // reached the reply never comes, so don't wait forever.
    return completer.future.timeout(
      const Duration(seconds: 15),
      onTimeout: () => throw SocketException(
        "Can't connect to the server. Check your connection and try again.",
      ),
    );
  }
}

class SocketException implements Exception {
  SocketException(this.message);
  final String message;

  @override
  String toString() => message;
}

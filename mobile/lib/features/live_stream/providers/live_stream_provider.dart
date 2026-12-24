import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_background/flutter_background.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_webrtc/flutter_webrtc.dart' show Helper;
import 'package:livekit_client/livekit_client.dart' as lk;
import 'package:permission_handler/permission_handler.dart';

import '../../../core/constants/socket_events.dart';
import '../../../core/providers/app_providers.dart';
import '../../../services/socket_service.dart';
import '../../room/providers/room_provider.dart';

enum LiveStreamSource { camera, screen }

enum LiveStreamRole { none, host, viewer }

class LiveStreamState {
  const LiveStreamState({
    this.isActive = false,
    this.isConnecting = false,
    this.source,
    this.role = LiveStreamRole.none,
    this.localTrack,
    this.remoteTrack,
    this.hostId,
    this.error,
  });

  final bool isActive;
  final bool isConnecting;
  final LiveStreamSource? source;
  final LiveStreamRole role;

  /// The host's own camera or screen, shown as a preview.
  final lk.VideoTrack? localTrack;

  /// The host's video, as received by a viewer.
  final lk.VideoTrack? remoteTrack;
  final String? hostId;
  final String? error;

  lk.VideoTrack? get videoTrack => localTrack ?? remoteTrack;
  bool get showLiveVideo => videoTrack != null;

  LiveStreamState copyWith({
    bool? isActive,
    bool? isConnecting,
    LiveStreamSource? source,
    LiveStreamRole? role,
    lk.VideoTrack? localTrack,
    lk.VideoTrack? remoteTrack,
    String? hostId,
    String? error,
    bool clearRemoteTrack = false,
    bool clearError = false,
  }) {
    return LiveStreamState(
      isActive: isActive ?? this.isActive,
      isConnecting: isConnecting ?? this.isConnecting,
      source: source ?? this.source,
      role: role ?? this.role,
      localTrack: localTrack ?? this.localTrack,
      remoteTrack: clearRemoteTrack ? null : (remoteTrack ?? this.remoteTrack),
      hostId: hostId ?? this.hostId,
      error: clearError ? null : (error ?? this.error),
    );
  }
}

/// Live streaming through LiveKit. The host publishes their camera or screen
/// once to a LiveKit room, and LiveKit forwards it to every viewer, so the
/// host's upload speed no longer limits the audience. The Rave server only
/// says who is live and hands out LiveKit tokens.
class LiveStreamNotifier extends StateNotifier<LiveStreamState> {
  LiveStreamNotifier(this._ref) : super(const LiveStreamState()) {
    _registerSocketListeners();
    _ref.listen(roomSessionProvider, _onRoomSessionChanged);
    _ref.listen(
      roomSessionProvider.select((s) => s.roomState?.hostId),
      (prev, next) {
        if (prev != null && next != null && prev != next && state.role == LiveStreamRole.viewer) {
          unawaited(stopStream());
        }
      },
    );
  }

  final Ref _ref;
  lk.Room? _room;
  lk.EventsListener<lk.RoomEvent>? _roomListener;
  bool _listenersRegistered = false;
  bool _viewerConnecting = false;
  bool _backgroundEnabled = false;

  SocketService get _socket => _ref.read(socketServiceProvider);

  bool get _isAndroid => !kIsWeb && defaultTargetPlatform == TargetPlatform.android;

  void _registerSocketListeners() {
    if (_listenersRegistered) return;
    _listenersRegistered = true;

    _socket.on(SocketEvents.liveStreamAvailable, _onLiveStreamAvailable);
    _socket.on(SocketEvents.liveStreamEnded, _onLiveStreamEnded);
  }

  void _onRoomSessionChanged(RoomSessionState? prev, RoomSessionState next) {
    final room = next.roomState;
    if (room == null) return;

    // Joining a room where the host is already live.
    if (room.isHost || !room.liveStream.active) return;
    if (state.role == LiveStreamRole.viewer) return;

    unawaited(_connectAsViewer(room.hostId));
  }

  Future<void> startStream(LiveStreamSource source) async {
    final room = _ref.read(roomSessionProvider).roomState;
    if (room == null || !room.isHost) {
      state = state.copyWith(error: 'Only the host can start a live stream');
      return;
    }

    if (state.isActive || state.isConnecting) return;

    state = state.copyWith(isConnecting: true, clearError: true);

    try {
      if (source == LiveStreamSource.camera) {
        if (!(await Permission.camera.request()).isGranted) {
          throw Exception('Camera permission denied');
        }
      } else if (_isAndroid) {
        await _startAndroidScreenCapture();
      }

      final lkRoom = await _connect();

      final publication = source == LiveStreamSource.camera
          ? await lkRoom.localParticipant?.setCameraEnabled(true)
          : await lkRoom.localParticipant?.setScreenShareEnabled(true);
      final track = publication?.track;
      if (track is! lk.LocalVideoTrack) {
        throw Exception('Could not start ${source.name} video');
      }

      state = state.copyWith(
        isActive: true,
        isConnecting: false,
        role: LiveStreamRole.host,
        source: source,
        localTrack: track,
        hostId: _ref.read(roomSessionProvider).participantId,
        clearError: true,
      );

      _socket.liveStreamStart(
        source: source == LiveStreamSource.screen ? 'screen' : 'camera',
      );
    } catch (e) {
      await _cleanup();
      state = LiveStreamState(error: _describeError(e));
    }
  }

  /// Android 10+ only allows screen capture from a foreground service, after
  /// the user has agreed to the system "start recording?" prompt.
  Future<void> _startAndroidScreenCapture() async {
    final allowed = await Helper.requestCapturePermission();
    if (!allowed) throw Exception('Screen sharing permission denied');

    final initialized = await FlutterBackground.initialize(
      androidConfig: const FlutterBackgroundAndroidConfig(
        notificationTitle: 'Rave',
        notificationText: 'Sharing your screen',
        notificationIcon: AndroidResource(name: 'ic_launcher', defType: 'mipmap'),
        shouldRequestBatteryOptimizationsOff: false,
      ),
    );
    if (!initialized || !await FlutterBackground.enableBackgroundExecution()) {
      throw Exception('Could not start screen sharing');
    }
    _backgroundEnabled = true;
  }

  Future<void> stopStream() async {
    if (state.role == LiveStreamRole.host && state.isActive) {
      _socket.liveStreamStop();
    }
    await _cleanup();
    state = const LiveStreamState();
  }

  void _onLiveStreamAvailable(dynamic data) {
    if (data is! Map) return;
    final hostId = data['hostId'] as String?;
    if (hostId == null) return;

    final myId = _ref.read(roomSessionProvider).participantId;
    if (myId == hostId) return;

    unawaited(_connectAsViewer(hostId));
  }

  void _onLiveStreamEnded(dynamic data) {
    if (state.role != LiveStreamRole.viewer) return;
    unawaited(_cleanup());
    state = const LiveStreamState();
  }

  Future<void> _connectAsViewer(String hostId) async {
    if (_viewerConnecting || _room != null) return;
    if (state.role == LiveStreamRole.host) return;

    _viewerConnecting = true;
    state = state.copyWith(
      isConnecting: true,
      role: LiveStreamRole.viewer,
      hostId: hostId,
      clearError: true,
    );

    try {
      final lkRoom = await _connect();

      // The host may have published before we joined.
      for (final participant in lkRoom.remoteParticipants.values) {
        for (final pub in participant.videoTrackPublications) {
          final track = pub.track;
          if (track != null) _showRemoteTrack(track);
        }
      }
    } catch (e) {
      await _cleanup();
      state = LiveStreamState(error: _describeError(e));
    } finally {
      _viewerConnecting = false;
    }
  }

  void _showRemoteTrack(lk.VideoTrack track) {
    if (!mounted) return;
    state = state.copyWith(isActive: true, isConnecting: false, remoteTrack: track);
  }

  /// Gets a token from the Rave server and joins this room's LiveKit room.
  Future<lk.Room> _connect() async {
    final credentials = await _socket.getLiveKitToken();

    final lkRoom = lk.Room(
      roomOptions: const lk.RoomOptions(
        // Viewers receive a resolution that fits their screen, and the host
        // only sends the qualities someone is actually watching.
        adaptiveStream: true,
        dynacast: true,
      ),
    );
    final listener = lkRoom.createListener()
      ..on<lk.TrackSubscribedEvent>((event) {
        final track = event.track;
        if (track is lk.VideoTrack) _showRemoteTrack(track);
      })
      ..on<lk.TrackUnsubscribedEvent>((event) {
        if (!mounted) return;
        if (identical(event.track, state.remoteTrack)) {
          state = state.copyWith(clearRemoteTrack: true, isConnecting: true);
        }
      })
      ..on<lk.RoomDisconnectedEvent>((_) {
        if (!mounted || _room != lkRoom) return;
        unawaited(_cleanup());
        state = const LiveStreamState();
      });

    _room = lkRoom;
    _roomListener = listener;
    await lkRoom.connect(credentials.url, credentials.token);
    return lkRoom;
  }

  String _describeError(Object e) {
    var message = e.toString();
    if (message.startsWith('Exception: ')) {
      message = message.substring('Exception: '.length);
    }
    if (message.contains('not set up')) {
      return 'Live streaming is not available on this server yet';
    }
    return message;
  }

  Future<void> _cleanup() async {
    final lkRoom = _room;
    final listener = _roomListener;
    _room = null;
    _roomListener = null;

    await listener?.dispose();
    if (lkRoom != null) {
      try {
        await lkRoom.disconnect();
      } catch (e) {
        debugPrint('LiveKit disconnect failed: $e');
      }
      await lkRoom.dispose();
    }

    if (_backgroundEnabled) {
      _backgroundEnabled = false;
      try {
        await FlutterBackground.disableBackgroundExecution();
      } catch (e) {
        debugPrint('Could not stop background service: $e');
      }
    }
  }

  void teardownListeners() {
    if (!_listenersRegistered) return;
    _socket.off(SocketEvents.liveStreamAvailable);
    _socket.off(SocketEvents.liveStreamEnded);
    _listenersRegistered = false;
  }

  @override
  void dispose() {
    teardownListeners();
    unawaited(_cleanup());
    super.dispose();
  }
}

final liveStreamProvider =
    StateNotifierProvider.autoDispose<LiveStreamNotifier, LiveStreamState>(
  (ref) => LiveStreamNotifier(ref),
);

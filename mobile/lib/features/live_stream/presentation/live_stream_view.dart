import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:livekit_client/livekit_client.dart' as lk;

import '../providers/live_stream_provider.dart';

class LiveStreamView extends ConsumerWidget {
  const LiveStreamView({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final live = ref.watch(liveStreamProvider);
    final track = live.videoTrack;

    if (track == null && !live.isConnecting) {
      return const SizedBox.shrink();
    }

    return Stack(
      fit: StackFit.expand,
      children: [
        if (track != null)
          ColoredBox(
            color: Colors.black,
            child: lk.VideoTrackRenderer(
              track,
              // Keyed by track so a new stream gets a fresh renderer.
              key: ValueKey(track.sid ?? track.mediaStreamTrack.id),
              fit: lk.VideoViewFit.contain,
            ),
          )
        else
          const ColoredBox(
            color: Colors.black,
            child: Center(child: CircularProgressIndicator()),
          ),
        Positioned(
          top: 8,
          left: 8,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
            decoration: BoxDecoration(
              color: Colors.red.withValues(alpha: 0.85),
              borderRadius: BorderRadius.circular(4),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Icon(Icons.circle, color: Colors.white, size: 8),
                const SizedBox(width: 6),
                Text(
                  live.role == LiveStreamRole.host ? 'LIVE' : 'WATCHING LIVE',
                  style: const TextStyle(
                    color: Colors.white,
                    fontSize: 11,
                    fontWeight: FontWeight.bold,
                  ),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

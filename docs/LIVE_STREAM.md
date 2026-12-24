# Live streaming

The host of a room can broadcast their camera or screen (video only, no audio) to everyone in the room. Video goes through **LiveKit**, a media server: the host sends their video once, and LiveKit forwards it to every viewer. The host's upload speed therefore doesn't limit how many people can watch.

The Rave backend never touches the video. It tracks whether the host is live, and gives each participant a LiveKit token: the host's token allows publishing, everyone else's only allows watching.

## Setup (LiveKit Cloud)

Live streaming is off until these three variables are set on the Railway service.

1. Create a free project at [cloud.livekit.io](https://cloud.livekit.io).
2. In the project's **Settings → Keys**, create an API key.
3. Set on the Railway service:

| Variable | Example | Notes |
|----------|---------|-------|
| `LIVEKIT_URL` | `wss://rave-abc123.livekit.cloud` | The project URL shown in the LiveKit dashboard |
| `LIVEKIT_API_KEY` | `APIxxxxxxxx` | |
| `LIVEKIT_API_SECRET` | | Keep secret: anyone with it can create tokens for your project |

Then redeploy. The startup log shows `LiveKit: wss://...` when configured, or `LiveKit: not configured ... live streaming disabled` when not. It never prints the key or secret.

LiveKit Cloud includes TURN relays, so viewers on strict mobile or office networks can watch without any extra setup.

**Self-hosting instead:** run the open-source [LiveKit server](https://docs.livekit.io/home/self-hosting/deployment/) on a VPS with UDP ports open (Railway can't host it), and set the same three variables to its URL and keys. Nothing else changes.

## How it works

```mermaid
sequenceDiagram
  participant Host as Host app
  participant Rave as Rave server
  participant LK as LiveKit
  participant Viewer as Viewer app

  Host->>Rave: get_livekit_token
  Rave-->>Host: { url, token } (may publish)
  Host->>LK: connect, publish camera/screen
  Host->>Rave: live_stream_start { source }
  Rave->>Viewer: live_stream_available { hostId, source }
  Viewer->>Rave: get_livekit_token
  Rave-->>Viewer: { url, token } (watch only)
  Viewer->>LK: connect, subscribe
  LK-->>Viewer: host's video

  Host->>Rave: live_stream_stop
  Rave->>Viewer: live_stream_ended
  Host->>LK: disconnect
  Viewer->>LK: disconnect
```

Each Rave room maps to one LiveKit room, named `rave-<roomId>`. Someone who joins a Rave room while the host is live sees `liveStream.active` in `room_state` and connects straight away.

## Socket events

Implemented in [`backend/src/sockets/webrtcHandlers.js`](../backend/src/sockets/webrtcHandlers.js):

| Event | Direction | Payload |
|-------|-----------|---------|
| `get_livekit_token` | client → server (ack) | — → `{ ok, url, token, roomName }` |
| `live_stream_start` | client → server | `{ source: 'camera' \| 'screen' }` |
| `live_stream_stop` | client → server | — |
| `live_stream_available` | server → room | `{ hostId, source }` |
| `live_stream_ended` | server → room | `{ hostId }` |

The server checks:

- `get_livekit_token`: the sender has joined a room. Replies `LIVE_STREAM_UNAVAILABLE` if LiveKit isn't configured.
- `live_stream_start` and `live_stream_stop`: the sender is the room's host. `live_stream_start` also refuses if LiveKit isn't configured.

## Tokens

Created in [`backend/src/services/livekitService.js`](../backend/src/services/livekitService.js):

- **Identity:** the participant's Rave ID; **name:** their username.
- **Host:** may publish, only from the camera or a screen share.
- **Everyone else:** may watch, not publish anything (including data messages).
- **Lifetime:** 15 minutes. LiveKit checks the token only when connecting and keeps the session going after that, so a short lifetime is enough and limits the harm if one leaks.

When the host leaves and someone else becomes host, the stream ends; the new host gets publishing rights from their next token.

## App

In [`mobile/lib/features/live_stream/`](../mobile/lib/features/live_stream/), using the `livekit_client` package:

- `live_stream_provider.dart`: gets a token, connects, publishes (host) or subscribes (viewer), and cleans up on stop, on `live_stream_ended`, on host change and on leaving the room. Uses adaptive stream (viewers get a resolution that fits their screen) and dynacast (the host only sends qualities someone is watching).
- `live_stream_view.dart`: shows the video with `VideoTrackRenderer` and a LIVE / WATCHING LIVE badge.

**Screen sharing on Android** needs the system "start recording?" prompt and a foreground service (Android 10+). The app asks with `Helper.requestCapturePermission()` and runs the service with `flutter_background`; `AndroidManifest.xml` declares the `mediaProjection` service and permission. **On iOS**, sharing other apps' screens needs a broadcast extension, which isn't set up yet.

## Manual test (two phones)

1. Phone A: create a room, start a live stream (camera).
2. Phone B: join the room; video should appear within about 5 seconds.
3. Phone C (optional): join late, while A is live; video should appear too.
4. Phone A: stop the stream; B and C go back to the normal player.
5. Repeat with screen share on Android (accept the recording prompt; a "Sharing your screen" notification shows while live).
6. Put B on mobile data and A on Wi-Fi; video should still arrive (LiveKit's TURN).
7. With the LiveKit variables unset, starting a stream shows "Live streaming is not available on this server yet".

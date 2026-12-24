# Phase 2: Live Video Stream Design

This document outlines the planned architecture for **live camera / screen-share streaming** (video only, no audio) in Rave.

## Goals

- Host can broadcast a live video feed (camera or screen) to all room participants
- Coexist with the existing file-upload + HTTP sync watch-party flow
- No voice/audio call features

## Recommended stack

| Layer | Technology | Rationale |
|-------|------------|-----------|
| Signaling | Existing **Socket.IO** server | Already used for room/sync/chat; add `webrtc_offer`, `webrtc_answer`, `webrtc_ice_candidate` |
| Media (Flutter) | **flutter_webrtc** | Mature Flutter WebRTC bindings; supports camera + screen capture on Android |
| Media (future web) | **browser RTCPeerConnection** | Same signaling events from a web client |
| Multi-viewer scale | **mediasoup** or **LiveKit** SFU | Required if >2–3 viewers; 1:1 mesh is fine for MVP prototype |

## Signaling flow

```mermaid
sequenceDiagram
  participant Host as HostClient
  participant Server as SocketIO
  participant Viewer as ViewerClient

  Host->>Server: live_stream_start roomId
  Server->>Viewer: live_stream_available hostId

  Viewer->>Server: webrtc_offer to hostId
  Server->>Host: webrtc_offer from viewerId
  Host->>Server: webrtc_answer to viewerId
  Server->>Viewer: webrtc_answer from hostId

  Host->>Server: webrtc_ice_candidate to viewerId
  Server->>Viewer: webrtc_ice_candidate from hostId
  Viewer->>Server: webrtc_ice_candidate to hostId
  Server->>Host: webrtc_ice_candidate from viewerId

  Note over Host,Viewer: P2P video track flows directly

  Host->>Server: live_stream_stop
  Server->>Viewer: live_stream_ended
```

## Backend events

Implemented in [`backend/src/sockets/webrtcHandlers.js`](../backend/src/sockets/webrtcHandlers.js):

| Event | Direction | Payload |
|-------|-----------|---------|
| `live_stream_start` | client → server | `{ source: 'camera' \| 'screen' }` |
| `live_stream_stop` | client → server | — |
| `live_stream_available` | server → room | `{ hostId, source }` |
| `live_stream_ended` | server → room | `{ hostId }` |
| `webrtc_offer` | bidirectional via server | `{ toParticipantId, sdp }` |
| `webrtc_answer` | bidirectional via server | `{ toParticipantId, sdp }` |
| `webrtc_ice_candidate` | bidirectional via server | `{ toParticipantId, candidate }` |
| `get_ice_servers` | client → server (ack) | — → `{ ok, iceServers, ttlSeconds }` |

Server validates: sender is room host for `live_stream_start` and `live_stream_stop`; all WebRTC events require both parties in the same room, and the recipient gets `fromParticipantId` instead of `toParticipantId`; `get_ice_servers` requires the sender to have joined a room.

## Flutter implementation outline

1. Add `flutter_webrtc` dependency (Android first; iOS needs entitlements)
2. New feature module: `mobile/lib/features/live_stream/`
   - `live_stream_provider.dart` — host capture + peer connections
   - `live_stream_view.dart` — remote `RTCVideoView` overlay or replace file player
3. Host UI: toggle "Live stream" in `RoomScreen` app bar (camera / screen picker)
4. Viewers: auto-subscribe on `live_stream_available`; tear down on `live_stream_ended`
5. **No audio**: `getUserMedia` / `getDisplayMedia` with `audio: false`

## MVP vs production

| Approach | Pros | Cons | When to use |
|----------|------|------|-------------|
| Mesh (host ↔ each viewer) | No extra infra | Host upload bandwidth scales with N | ≤3 viewers, prototype |
| SFU (mediasoup/LiveKit) | Scales to many viewers | Extra service to deploy | Production |

## TURN (relay) servers

Phones first try to connect directly, using STUN to discover their public address. On strict mobile, office or hotel networks that fails, and the video has to go through a TURN relay. Without TURN, those viewers see a black screen.

Railway can't run a TURN server (it needs UDP ports Railway doesn't expose), so use a managed provider or a small VPS running coturn. The backend works with either; set these variables on the Railway service:

| Variable | Example | Notes |
|----------|---------|-------|
| `TURN_URLS` | `turn:turn.example.com:3478,turns:turn.example.com:5349` | Comma-separated. Include a `turns:` (TLS, port 443 or 5349) URL to get through firewalls that block everything else |
| `TURN_USERNAME` / `TURN_CREDENTIAL` | from your provider | Static credentials, e.g. Metered or Twilio |
| `TURN_SECRET` | coturn's `static-auth-secret` | coturn with `use-auth-secret`: the backend creates credentials that expire after `TURN_TTL_SECONDS` (default 3600). Takes priority over static credentials |
| `STUN_URLS` | `stun:stun.l.google.com:19302` | The default. Set it empty to turn STUN off |

With no `TURN_URLS`, only STUN is used, as before. The startup log says which mode is active, e.g. `TURN: 2 URL(s), shared-secret credentials`; it never prints secrets.

**How phones get the list:** before each peer connection the app sends `get_ice_servers`, and the server replies `{ ok, iceServers, ttlSeconds }`. Only sockets that have joined a room get an answer, so credentials aren't given to anyone who just connects. If the request fails (e.g. an older backend), the app falls back to Google STUN.

**Checking it works:** on one phone, switch to mobile data; on the other, use a restrictive Wi-Fi. If the viewer gets video, TURN is relaying. Your provider's dashboard should also show relay traffic.

## Manual E2E checklist (two devices)

Use after implementing Phase 2 client code:

1. Device A: create room, start live stream (camera)
2. Device B: join room, confirm video renders within 5s
3. Device A: stop stream → Device B shows "stream ended"
4. Repeat with screen share
5. Confirm file-upload playback still works when live stream is inactive

## Current status

- **Signaling**: implemented in [`backend/src/sockets/webrtcHandlers.js`](../backend/src/sockets/webrtcHandlers.js)
- **Room live stream state**: persisted on room, included in `room_state` on join
- **Flutter WebRTC client**: implemented in [`mobile/lib/features/live_stream/`](../mobile/lib/features/live_stream/)
- **SFU**: not started (mesh P2P for MVP)

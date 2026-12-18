# Batchlogg Connect

A separate Windows app that collects hydrometer readings and uploads them to Batchlogg. It is not part of the Batchlogg web or desktop app.

- **Bluetooth:** Tilt and Tilt Pro can broadcast readings near the PC, and a KegMaster KegScale KS-1 can weigh a keg or gas cylinder for the Taproom.
- **Wi‑Fi:** iSpindel and GravityMon can send readings to the local receiver. It also accepts gravity readings in Brewfather Custom Stream format.
- **BrewCam:** up to four USB cameras or experimental local RTSP cameras.
- **Account:** users log in with their Batchlogg account on launch, then land on the Connect dashboard. Like Batchlogg, the login screen is always English; the saved language applies after login.

## Status

Connect requires **Pro** access. Admins can grant the Pro tier manually. The Admin, Developer, legacy Owner, Moderator, Partner, Sponsor, and Founder membership statuses also grant Pro access without changing the saved account tier.

Working in the Tauri app:

- **Sign-in:** the password goes straight to Batchlogg's Supabase auth, never to the Batchlogg API. The resulting access token is exchanged for a revocable Connect token (`bcn_…`) stored in Windows Credential Manager, and the Supabase session is ended right away. Computers can be signed out from Settings on batchlogg.com; at most 10 computers can be signed in, and idle sign-ins expire after 90 days.
- **Accent color:** the dashboard uses the accent color saved in the user's Batchlogg profile. The login screen always uses Batchlogg green.
- **Upload queue:** readings are saved to `upload-queue.json` in the app data folder (max 10,000, oldest dropped first) and uploaded in batches of 100 every 30 seconds, backing off while Batchlogg is unreachable. The sync card shows the time since the last successful upload in hours, minutes, and seconds. Uploads are idempotent. Signing out discards queued readings.
- **Windows integration:** system tray icon, optional close-to-tray, optional start with Windows (starts hidden in the tray), single instance.
- **Wi‑Fi receiver:** listens on port 8085 on all network interfaces. It accepts iSpindel and GravityMon JSON at `/readings` (or `/`) and Brewfather Custom Stream JSON at `/stream?id=local`. The Brewfather `id` query value is accepted but ignored. Brewfather gravity is required; temperature is optional. SG and Plato gravity, Celsius/Fahrenheit/Kelvin temperatures, battery, and RSSI are supported. Brewfather readings are sampled at most once every 15 minutes per device, matching its documented limit. The dashboard shows both receiver addresses. Windows may ask to allow private network access the first time it starts. iSpindel does not report its gravity unit, so values above 1.2 are read as Plato and that unit is then remembered for the device; GravityMon sends `gravity-unit`.
- **Bluetooth scanner:** passively listens for Bluetooth advertisements with the Windows Bluetooth LE watcher and decodes Tilt and Tilt Pro iBeacons (`src-tauri/src/tilt.rs`) and KegScale KS-1 service data with UUID `0xE4BE` (`src-tauri/src/kegscale.rs`). No pairing is needed. The dashboard shows when Bluetooth is off or blocked, with a button to try again.
- **BrewCam:** the signed-in Connect dashboard can preview and share up to four cameras, each with its own batch. USB cameras request video only. Experimental Wi‑Fi cameras require a local IPv4 RTSP address and a browser-compatible H.264 stream; enter the camera username and password separately. Credentials are sent to the camera and are not saved. Plain RTSP is unencrypted on the local network; use RTSPS if the camera supports it. A Wi‑Fi camera may send audio to Connect, but Connect does not share or record it. RTSP preview and batch sharing have been tested with the iOS app IP Camera Server; other cameras and codecs are not verified.
- WebRTC sends video directly from the Connect PC to the browser when possible. When a direct connection is blocked, for example when the viewer is on a different network behind carrier NAT, video falls back to a Cloudflare TURN relay. Media stays DTLS‑SRTP encrypted end to end, so the relay cannot see it. Relayed video is capped at 1 Mbps and each relayed view ends after 30 minutes (the web viewer stops it; Connect closes it after 31 minutes as a backstop). Batchlogg handles authorization, temporary offer/answer signaling, and short-lived TURN credentials only; no video is stored or recorded. Without TURN configuration on the server, BrewCam falls back to direct (STUN-only) connections. Each camera allows one viewer at a time. Stop sharing in Connect to end a session.
- **ONVIF discovery (experimental):** BrewCam can search the local IPv4 network for ONVIF video devices on request. Discovery sends a multicast probe and lists responding service addresses; it does not obtain RTSP addresses or change camera settings. Some cameras and networks do not respond, including the phone used in the test. Enter the camera's RTSP address manually.
- Connect bundles MediaMTX as its local RTSP bridge, restricted to loopback with temporary credentials. The bridge stops with the preview, on sign-out, or when Connect exits; Windows also terminates it if Connect crashes. Builds download a pinned, SHA-256-verified MediaMTX release; its MIT license is bundled alongside the binary.
- **Devices:** every hydrometer that reports is saved to `devices.json` in the app data folder (max 50 devices, last 48 samples each), with its name and batch. A reading is queued for upload only when the device is assigned to a batch and someone is signed in; Wi‑Fi readings are kept at most once a minute and Bluetooth readings once every 15 minutes. The first reading after a device is assigned to a batch uploads right away. Signing out clears batch assignments.
- **Keg scales:** every KegScale that reports is saved to `scales.json` in the app data folder (max 20). Choose which Taproom keg or gas cylinder stands on each scale; its latest weight is sent straight to Batchlogg at most every 5 minutes, not through the upload queue. Batchlogg subtracts the container's empty weight to work out what is left, so containers without one are rejected and Connect asks you to add it. Keg scales appear only when the Taproom is available on the account. Signing out clears scale assignments.
- **RAPT Cloud (read-only):** Connect stores the RAPT username and API secret only in Windows Credential Manager, discovers temperature controllers, and lets the signed-in user assign a controller to an active batch. While Connect is running, it refreshes RAPT approximately every minute, including in the system tray; failures back off, and the controller's own reporting interval may be slower. Assigned temperature-only snapshots are stored separately from hydrometer gravity readings and shown on the batch page with the reported temperature, target, connection state, RAPT-reported last activity and last Connect sync time. The secret is sent only to RAPT, never to Batchlogg or browser storage. A stale-reading threshold is intentionally not set until telemetry cadence is verified. Temperature changes remain disabled until the actual KL22927 is validated and units, operating limits, API limits and command acknowledgement semantics are confirmed; no device settings are changed.

KegScale battery levels are shown as estimated percentages, using the reported cell voltage from 3.0 V (empty) to 4.2 V (full), clamped to 0–100%. The scale does not report a measured state of charge.

BrewCam keeps the camera shared if a viewer's connection fails, so the viewer can try again without restarting the camera in Connect. Brief interruptions to signaling are retried; if the share expires or access is revoked, sharing stops.

The server issues TURN credentials from `CLOUDFLARE_TURN_KEY_ID` and `CLOUDFLARE_TURN_KEY_API_TOKEN` (a Cloudflare Realtime TURN key ID and secret, set as Vercel environment variables) through `/api/brewcam/ice-servers` for viewers and `/api/connect/brewcam/ice-servers` for Connect. Credentials expire after one hour and are fetched for every connection.

The preview has a simulated Wi‑Fi GravityMon reading you can assign to a batch and send through the preview queue; simulated and sample readings are never uploaded. Opening `ui/index.html` in a plain browser runs a clickable preview where any login works.

To test Bluetooth without a Tilt, use an iBeacon simulator on a phone near the PC, such as Beacon Walker on iPhone. Add a beacon with UUID `A495BB10-C5B1-4B44-B512-1370F02D74DE` (Tilt Red; the fourth group of digits picks the colour, from `A495BB10` Red to `A495BB80` Pink), major `68` (temperature in °F) and minor `1046` (SG × 1000), and keep the simulator app open while it transmits. "Tilt Red" should appear in Connect within a few seconds.

To test the receiver without a hydrometer, run the app and post a reading the way an iSpindel does:

```powershell
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8085/readings -ContentType "application/json" -Body '{"name":"iSpindel002","ID":11795794,"temperature":17.6,"temp_units":"C","battery":4.16,"gravity":11.02,"interval":900,"RSSI":-85}'
```

To test the Brewfather Custom Stream format:

```powershell
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:8085/stream?id=local" -ContentType "application/json" -Body '{"name":"Brewfather Test","temp":20.32,"temp_unit":"C","gravity":1.042,"gravity_unit":"G"}'
```

On macOS or Linux:

```sh
curl -X POST http://127.0.0.1:8085/readings -H "Content-Type: application/json" -d '{"name":"iSpindel002","ID":11795794,"temperature":17.6,"temp_units":"C","battery":4.16,"gravity":11.02,"interval":900,"RSSI":-85}'
```

```sh
curl -X POST 'http://127.0.0.1:8085/stream?id=local' -H "Content-Type: application/json" -d '{"name":"Brewfather Test","temp":20.32,"temp_unit":"C","gravity":1.042,"gravity_unit":"G"}'
```

Set `BATCHLOGG_CONNECT_API_URL` (for example `http://localhost:3000`) to point the app at a local Batchlogg. Only HTTPS, or HTTP to localhost/127.0.0.1, is accepted.

## Development

```powershell
cd connect
npm install
npm run dev    # run the Tauri app
npm test       # UI logic tests
npm run build  # Windows installer (NSIS)
cd src-tauri; cargo test; cd ..  # queue, device, Wi-Fi receiver, Bluetooth, Tilt decoder and API client tests
```

The frontend in `ui/` is plain HTML, CSS and JavaScript with no build step. The Tauri project lives in `src-tauri/` and uses the identifier `com.batchlogg.connect`, so it installs and updates separately from the Batchlogg desktop app.

## Publishing

Push a `connect-v*` tag that matches the Connect version in `package.json`,
`src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml` (for example
`connect-v0.1.1`). The Connect workflow publishes the Windows x64 installer as
`Batchlogg-Connect-Windows-x64.exe` without marking it as the repository's
latest release. Batchlogg Desktop uses that latest release for its downloads
and updater.

The installer is not Authenticode signed, but its update is signed with the
same Tauri updater key as Desktop (`TAURI_SIGNING_PRIVATE_KEY` and
`TAURI_SIGNING_PRIVATE_KEY_PASSWORD` repository secrets). The workflow attaches
`latest.json` to the versioned release and then uploads the installer and
`latest.json` to the fixed `connect-updates` prerelease. Never delete or rename
that release or its tag: installed Connect apps read
`releases/download/connect-updates/latest.json`, and `/connect` links to
`releases/download/connect-updates/Batchlogg-Connect-Windows-x64.exe`.

Connect checks the feed five seconds after it starts and then every 15 minutes.
Failed checks are retried after one minute.
When a newer version is available, the dashboard shows an Install and restart
button; installing stops camera sharing, runs the installer in passive mode and
starts the new version. Queued readings are kept on disk. Connect 0.1.0 has no
updater, so those users must install 0.1.1 once by hand.

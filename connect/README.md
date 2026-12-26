# Batchlogg Connect

A separate Windows app that collects hydrometer readings and uploads them to Batchlogg. It is not part of the Batchlogg web or desktop app.

- **Bluetooth:** Tilt and Tilt Pro can broadcast readings near the PC, a KegMaster KegScale KS-1 can weigh a keg or gas cylinder for the Taproom, and a Kegtron Gen 1 can report the litres left in a keg.
- **Wi‑Fi:** iSpindel and GravityMon can send readings to the local receiver. It also accepts gravity readings in Brewfather Custom Stream format and temperatures from BrewPiLess.
- **Temperature controllers (experimental):** Connect reads an Inkbird ITC-308 Wi‑Fi and sensors on a Brewblox server over the local network. It never changes them.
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
- **Temperature controllers (experimental, not tested with real devices):** BrewPiLess posts JSON to `/brewpiless` on the Wi‑Fi receiver with the format shown on the card; null values are ignored and the beer counts before the fridge. Connect reads the Inkbird itself once a minute with the local Tuya protocol, version 3.4 or 3.3 (`src-tauri/src/tuya.rs`); its local key is kept in Windows Credential Manager. For Brewblox, Connect subscribes to `brewcast/history/#` over MQTT without a password (`src-tauri/src/mqtt.rs`) and uses the values whose name ends with `[degC]` or `[degF]`. Both are saved in `controllers.json` (max 10) and only contacted on private addresses. Readings are uploaded every 15 minutes with the target temperature. Without gravity, the server keeps one temperature an hour in `batch_temperatures`, like for RAPT controllers.
- **Tray menu:** shows the version, whether Batchlogg can be reached (checked every 30 seconds by opening a connection, without sending a request), the devices heard from lately (Bluetooth within 2 minutes, Wi‑Fi within 35 minutes) and the cameras being shared (`src-tauri/src/tray.rs`).
- **Grainfather G30 test:** a page for developers and moderators that records what a G30 sends over Bluetooth and shows the messages it understands. It only listens.
- **Bluetooth scanner:** actively scans, because a Kegtron only sends its volumes when asked. It listens for Bluetooth advertisements with the Windows Bluetooth LE watcher and decodes Tilt and Tilt Pro iBeacons (`src-tauri/src/tilt.rs`) and KegScale KS-1 service data with UUID `0xE4BE` (`src-tauri/src/kegscale.rs`), and Kegtron Gen 1 manufacturer data (`src-tauri/src/kegtron.rs`, not tested with a real one). No pairing is needed. The dashboard shows when Bluetooth is off or blocked, with a button to try again.
- **BrewCam:** the signed-in Connect dashboard can preview and share up to four cameras. A camera can only be turned on and shared in Connect; the batch that shows it is chosen in Batchlogg. Nobody can watch a camera without a batch. Batchlogg remembers a camera's batch by a key made from a random ID for this PC and the camera, so it returns to that batch the next time it is shared, and Connect shows the batch before sharing. Moving the camera to another batch disconnects its viewers. USB cameras request video only, at up to 1920 × 1080; a camera that cannot be opened at that size is opened at its default size. Wi‑Fi cameras are described below.
- **Signals:** while a camera is shared, Connect holds one connection to Supabase Realtime (`ui/signals.js`, in a worker) and is told when someone wants to watch or the camera is moved, so it sends Batchlogg nothing while nobody is watching, apart from one check a day. The signal carries no data; Connect then asks Batchlogg, which checks access. While someone is watching, or when the connection is lost, Connect checks every 15 seconds. The website uses `lib/brewcam/signal.ts`: such a camera stays shared for a week, but when someone opens its batch, Connect is asked to confirm, and a camera that does not answer is gone after a minute. Connect 0.1.8 and older always check.
- **Taskbar menu:** `src-tauri/src/jump_list.rs` shows the version, connection, active devices and Quit when the taskbar button is right-clicked, like the tray menu. Windows limits the number of rows, and hides the groups when recent items are turned off in Windows.
- WebRTC sends video directly from the Connect PC to the browser when possible. When a direct connection is blocked, for example when the viewer is on a different network behind carrier NAT, video falls back to a Cloudflare TURN relay. Media stays DTLS‑SRTP encrypted end to end, so the relay cannot see it. Relayed video is capped at 1 Mbps and each relayed view ends after 30 minutes (the web viewer stops it; Connect closes it after 31 minutes as a backstop). Batchlogg handles authorization, temporary offer/answer signaling, and short-lived TURN credentials only; no video is stored or recorded. Timelapse pictures are described below. Without TURN configuration on the server, BrewCam falls back to direct (STUN-only) connections. Each camera allows two viewers at a time, each with their own connection and video encoding on the PC. Connect frees the place of a viewer whose connection is gone. Stop sharing in Connect to end a session.
- **Timelapse:** off until it is turned on for a camera with the switch on its card; the choice is saved on this PC by the camera's key. While the camera is shared and on a batch, Connect sends a JPEG of at most 1280 pixels and 400 KB to `/api/connect/brewcam/sessions/{id}/picture` about once an hour, also while hidden in the tray. The server decides when the next one is due and stores it privately with the batch. A batch keeps at most 300 pictures; beyond that every second one is removed and the interval is doubled. Pictures that are too dark, and pictures that could not be sent, are tried again after five minutes. No pictures are taken while Connect or the PC is off, or while the camera is not shared.
- **Wi‑Fi cameras (experimental):** Connect finds ONVIF cameras on the local IPv4 network, logs in, and asks for the address of an H.264 stream of at most 2560 × 1440. A camera that is not found can be added by IP address (Tapo, Reolink, Imou) or by RTSP address. The login is only sent to private addresses. Connect checks the login and the video format before it starts the bridge, so it can say what is wrong. A camera may send audio to Connect, but Connect does not share or record it. Plain RTSP is unencrypted on the local network.
- **Saved Wi‑Fi cameras:** only when the user asks for it. The login is kept in Windows Credential Manager and the rest in `cameras.json`, for the Batchlogg account that saved it. A saved camera can start and share by itself when Connect opens. A camera that is lost is tried again until it is stopped, without ending the share; cameras that were found are looked up again, so a new IP address is not a problem. After three rejected logins in a row Connect stops trying, because cameras can lock the account.
- Tested with a simulated ONVIF camera and, before this was added, with the iOS app IP Camera Server. No real ONVIF camera has been tested.
- Connect bundles MediaMTX as its local RTSP bridge, restricted to loopback with temporary credentials. The bridge stops with the preview, on sign-out, or when Connect exits; Windows also terminates it if Connect crashes. Builds download a pinned, SHA-256-verified MediaMTX release; its MIT license is bundled alongside the binary.
- **Devices:** every hydrometer that reports is saved to `devices.json` in the app data folder (max 50 devices, last 48 samples each). While someone is signed in, readings from all of them are uploaded: Wi‑Fi readings at most once a minute, Bluetooth and Brewfather readings once every 15 minutes, and the first one after Connect starts or someone signs in right away. The batch is chosen on batchlogg.com, on the batch page or in Settings, from any network; Connect only shows it (`/api/connect/devices`, checked every minute). The server keeps when each device was connected to which batch (`connect_device_links`), so readings uploaded late still go to the right batch, and a finished batch frees its devices. For a device without a batch, only the latest reading is kept. Connect 0.1.4 and older chose the batch on the PC and still work: their choice is copied to Batchlogg and cannot be changed there until Connect is updated. Newer versions pass on the old choice as `initialBatchId` until the server has accepted it.
- **Keg scales:** every KegScale that reports is saved to `scales.json` in the app data folder (max 20). The latest weight of every scale is sent straight to Batchlogg at most every 5 minutes, not through the upload queue. Which keg or gas cylinder stands on a scale is chosen on the keg in the Taproom, and Connect shows that choice. A choice made in Connect 0.1.4 or older is copied to Batchlogg with the first weight. Batchlogg subtracts the container's empty weight to work out what is left, so a container without one gets no level and Connect asks you to add it. A Kegtron reports litres, so it needs no empty weight and can only be chosen for a keg. Keg scales appear only when the Taproom is available on the account.
- **RAPT:** the RAPT Pill and RAPT temperature controllers are set up on the RAPT card in Connect, but their readings do not go through the PC. RAPT Brew Data Streams post each reading to a private address on batchlogg.com (`/api/rapt/stream/<token>`), which the user creates on that card. Their batch is chosen on batchlogg.com like for other devices. The address is the only credential; it can only send readings in, and can be replaced or deleted. Deleting it also removes the RAPT devices but keeps gravity readings already saved to batches. RAPT does not document the message format, so the receiver (`lib/connect/raptStream.ts`) follows the format seen in a third-party integration and has not been tested with a real RAPT device. When a message cannot be read, the card shows its field names, never its values. Connect 0.1.3 and 0.1.4 polled RAPT Cloud with an API secret, which RAPT is retiring; newer versions delete the saved secret at startup. The `/api/connect/rapt/assignments` and `/api/connect/rapt/telemetry` routes remain only for those versions.

KegScale battery levels are shown as estimated percentages, using the reported cell voltage from 3.0 V (empty) to 4.2 V (full), clamped to 0–100%. The scale does not report a measured state of charge.

BrewCam keeps the camera shared if a viewer's connection fails, so the viewer can try again without restarting the camera in Connect. Brief interruptions to signaling are retried; if the share expires or access is revoked, sharing stops.

The server issues TURN credentials from `CLOUDFLARE_TURN_KEY_ID` and `CLOUDFLARE_TURN_KEY_API_TOKEN` (a Cloudflare Realtime TURN key ID and secret, set as Vercel environment variables) through `/api/brewcam/ice-servers` for viewers and `/api/connect/brewcam/ice-servers` for Connect. Credentials expire after one hour and are fetched for every connection.

The preview has a simulated Wi‑Fi GravityMon reading that goes through the preview queue; simulated and sample readings are never uploaded. Opening `ui/index.html` in a plain browser runs a clickable preview where any login works.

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

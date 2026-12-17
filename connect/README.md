# Batchlogg Connect

A separate Windows app that collects hydrometer readings and uploads them to Batchlogg. It is not part of the Batchlogg web or desktop app.

- **Bluetooth:** listens for devices such as Tilt that broadcast readings near the PC.
- **Wi‑Fi:** runs a receiver on the local network that devices such as iSpindel and GravityMon send readings to.
- **Account:** users log in with their Batchlogg account on launch, then land on the Connect dashboard. Like Batchlogg, the login screen is always English; the saved language applies after login.

## Status

Connect requires **Pro** access. Admins can grant the Pro tier manually. The Admin, Developer, legacy Owner, Moderator, Partner, Sponsor, and Founder membership statuses also grant Pro access without changing the saved account tier.

Working in the Tauri app:

- **Sign-in:** the password goes straight to Batchlogg's Supabase auth, never to the Batchlogg API. The resulting access token is exchanged for a revocable Connect token (`bcn_…`) stored in Windows Credential Manager, and the Supabase session is ended right away. Computers can be signed out from Settings on batchlogg.com; at most 10 computers can be signed in, and idle sign-ins expire after 90 days.
- **Accent color:** the dashboard uses the accent color saved in the user's Batchlogg profile. The login screen always uses Batchlogg green.
- **Upload queue:** readings are saved to `upload-queue.json` in the app data folder (max 10,000, oldest dropped first) and uploaded in batches of 100 every 30 seconds, backing off while Batchlogg is unreachable. The sync card shows the time since the last successful upload in hours, minutes, and seconds. Uploads are idempotent. Signing out discards queued readings.
- **Windows integration:** system tray icon, optional close-to-tray, optional start with Windows (starts hidden in the tray), single instance.
- **Wi‑Fi receiver:** listens on port 8085 on all network interfaces. It accepts iSpindel and GravityMon JSON at `/readings` (or `/`) and Brewfather Custom Stream JSON at `/stream?id=local`. The Brewfather `id` query value is accepted but ignored. Brewfather gravity is required; temperature is optional. SG and Plato gravity, Celsius/Fahrenheit/Kelvin temperatures, battery, and RSSI are supported. Brewfather readings are sampled at most once every 15 minutes per device, matching its documented limit. The dashboard shows both receiver addresses. Windows may ask to allow private network access the first time it starts. iSpindel does not report its gravity unit, so values above 1.2 are read as Plato and that unit is then remembered for the device; GravityMon sends `gravity-unit`.
- **Bluetooth scanner:** passively listens for Bluetooth advertisements with the Windows Bluetooth LE watcher and decodes Tilt and Tilt Pro iBeacons (`src-tauri/src/tilt.rs`). No pairing is needed. The dashboard shows when Bluetooth is off or blocked, with a button to try again.
- **BrewCam:** the signed-in Connect dashboard can preview up to four USB cameras attached to this PC at once. Each camera has its own slot and can share live video with its own batch, and a batch page shows every camera shared to it. Camera access starts only after the user clicks Start and requests video only, never audio. WebRTC sends video directly from the Connect PC to the browser. Batchlogg handles authorization and temporary offer/answer signaling only; no video is uploaded, relayed, or recorded. The connection uses STUN but no TURN relay, so some networks will block viewing. Each camera allows one viewer at a time. Stop sharing in Connect to end a session.
- **Devices:** every hydrometer that reports is saved to `devices.json` in the app data folder (max 50 devices, last 48 samples each), with its name and batch. A reading is queued for upload only when the device is assigned to a batch and someone is signed in; Wi‑Fi readings are kept at most once a minute and Bluetooth readings once every 15 minutes. The first reading after a device is assigned to a batch uploads right away. Signing out clears batch assignments.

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

Push a `connect-v*` tag that matches the Connect version (for example
`connect-v0.1.0`). The Connect workflow publishes the unsigned Windows x64
installer as `Batchlogg-Connect-Windows-x64.exe` without marking it as the
repository's latest release. Batchlogg Desktop uses that latest release for
its downloads and updater. Verify the Connect installer is public before
updating the download link on `/connect`.

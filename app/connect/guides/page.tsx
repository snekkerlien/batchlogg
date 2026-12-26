import type { Metadata } from "next";
import Link from "next/link";
import PublicPageNavigation from "@/app/components/PublicPageNavigation";
import TranslatedText from "@/app/components/TranslatedText";

export const metadata: Metadata = {
  title: "Batchlogg Connect setup guides",
  description:
    "Step-by-step guides for connecting Tilt, RAPT, iSpindel, GravityMon, Inkbird, BrewPiLess, Brewblox, KegScale, Kegtron and cameras to Batchlogg Connect.",
  alternates: { canonical: "/connect/guides" },
};

// Batchlogg Connect links to these ids, so keep them stable.
const guides = [
  {
    id: "tilt",
    title: "Tilt and Tilt Pro",
    connection: "Bluetooth",
    intro: "Connect listens for the readings a Tilt broadcasts. You do not need to pair it with Windows.",
    steps: [
      "Turn on Bluetooth on the PC and check that the Bluetooth card in Connect says Scanning.",
      "Place the Tilt in the fermenter. It turns on when it floats at an angle and sleeps when it stands upright or lies on its side.",
      "Wait about a minute. The Tilt appears under Devices, named after its color.",
      "Open the batch in Batchlogg, select Connect a device and choose it there.",
    ],
    help: "Not showing up? Move the PC closer to the fermenter. Stainless steel shortens the Bluetooth range.",
  },
  {
    id: "rapt",
    title: "RAPT temperature controllers",
    connection: "RAPT Data Stream",
    intro: "RAPT sends the temperature straight to Batchlogg, so the PC does not need to be on after setup. The batch graph shows the temperature over time. Batchlogg cannot change the temperature or other settings on the controller.",
    steps: [
      "Check that the controller is online in RAPT Brew.",
      "Find the RAPT card in Connect. Select Create RAPT address, then Copy RAPT address.",
      "Sign in at brew.rapt.io. Select your profile picture, then Manage Account and My Integrations.",
      "Under RAPT Brew Data Stream, select Create Stream and then Custom. Choose the device and paste the address from Connect.",
      "Wait for the first reading. The device then appears on the RAPT card in Connect.",
      "Open the batch in Batchlogg, select Connect a device and choose it there.",
    ],
    help: "Create one Data Stream for each device, all with the same address. RAPT allows only one per device, so a device that already streams to another service cannot also send to Batchlogg.",
  },
  {
    id: "rapt-pill",
    title: "RAPT Pill",
    connection: "RAPT Data Stream",
    intro: "RAPT sends gravity and temperature straight to Batchlogg, so the PC does not need to be on after setup.",
    steps: [
      "Check that RAPT Brew shows recent readings from the Pill.",
      "Find the RAPT card in Connect. Select Create RAPT address, then Copy RAPT address.",
      "Sign in at brew.rapt.io. Select your profile picture, then Manage Account and My Integrations.",
      "Under RAPT Brew Data Stream, select Create Stream and then Custom. Choose the device and paste the address from Connect.",
      "Wait for the first reading. The device then appears on the RAPT card in Connect.",
      "Open the batch in Batchlogg, select Connect a device and choose it there.",
    ],
    help: "A Pill on Wi-Fi sends a reading every 60 minutes unless you change the interval in RAPT Brew. RAPT allows only one Data Stream per device, so a Pill that already streams to another service cannot also send to Batchlogg.",
  },
  {
    id: "ispindel",
    title: "iSpindel",
    connection: "Wi-Fi",
    intro: "An iSpindel sends its readings straight to the PC over your local network. The field names below are from the original iSpindel firmware.",
    steps: [
      "Connect the PC to the same network as the iSpindel will use. If Windows asks, allow Connect on private networks.",
      "Find the address under Send readings to on the Wi-Fi card in Connect. It looks like http://192.168.1.20:8085/readings.",
      "Press the reset button on the iSpindel to start its configuration portal. Join the iSpindel’s own Wi-Fi network with a phone or PC and open the configuration page.",
      "Select your Wi-Fi network and enter its password. Then choose HTTP as Service Type.",
      "In Server Address, enter only the numbers from the address in Connect, for example 192.168.1.20. Enter 8085 as Server Port and /readings as Path / URI.",
      "Set Update Interval, for example 900 seconds for a reading every 15 minutes, and save.",
      "After the first reading, the iSpindel appears under Devices. Open the batch in Batchlogg, select Connect a device and choose it there.",
    ],
    help: "If readings stop, check whether the PC has a new IP address. Reserving a fixed address for the PC in your router prevents this.",
  },
  {
    id: "gravitymon",
    title: "GravityMon",
    connection: "Wi-Fi",
    intro: "GravityMon sends its readings straight to the PC over your local network.",
    steps: [
      "Connect the PC to the same network as the GravityMon device. If Windows asks, allow Connect on private networks.",
      "Select Copy receiver address on the Wi-Fi card in Connect.",
      "Place the GravityMon device flat and press its reset button once to enter configuration mode. Then open its web page in a browser.",
      "Open the HTTP Post settings under Push targets and paste the whole address as HTTP URL. Keep the default iSpindel data format.",
      "Save the settings and return the device to normal use.",
      "After the first reading, the device appears under Devices. Open the batch in Batchlogg, select Connect a device and choose it there.",
    ],
    help: "If readings stop, check whether the PC has a new IP address. Reserving a fixed address for the PC in your router prevents this.",
  },
  {
    id: "brewfather-stream",
    title: "Devices with Brewfather Custom Stream",
    connection: "Wi-Fi",
    intro: "Some other hydrometers and bridges can send Brewfather Custom Stream data. They work with Connect if you can change the address they send to.",
    steps: [
      "Copy the Brewfather Custom Stream URL from the Wi-Fi card in Connect.",
      "In the device settings, replace the Brewfather address with the URL from Connect.",
      "Save and wait for the next reading. Then open the batch in Batchlogg, select Connect a device and choose it there.",
    ],
    help: "The device must send gravity. Temperature is optional. Connect keeps at most one reading every 15 minutes from each device.",
  },
  {
    id: "inkbird",
    title: "Inkbird ITC-308 Wi-Fi (experimental)",
    connection: "Wi-Fi",
    intro: "Connect reads the temperature and the target over your local network. It never changes the temperature or other settings.",
    steps: [
      "Set up the controller in the Smart Life or Tuya Smart app, on the same network as the PC.",
      "Find the device ID and local key. This takes some technical experience: create a free developer account at iot.tuya.com, make a Cloud Project, link it to your app account and run the wizard in the free tool TinyTuya. It lists both.",
      "Find the controller’s IP address in your router and reserve it, so it does not change.",
      "On the Temperature controllers card in Connect, select Add a controller and choose Inkbird ITC-308 Wi-Fi. Enter the IP address, device ID and local key, and select Add.",
      "Open the batch in Batchlogg, select Connect a device and choose it there.",
    ],
    help: "No answer? Close other programs that read the controller over the local network. The local key changes when the controller is set up again in the app.",
  },
  {
    id: "brewpiless",
    title: "BrewPiLess (experimental)",
    connection: "Wi-Fi",
    intro: "BrewPiLess sends the temperature, the target and any gravity to the PC over your local network. Connect never changes the temperature.",
    steps: [
      "On the Temperature controllers card in Connect, select Add a controller and choose BrewPiLess. The card shows an address and a format.",
      "Open the web page of BrewPiLess and go to its logging settings. Choose generic HTTP logging with POST, and paste the address and the format from Connect.",
      "Set the data type to application/json and the log time period to 900 seconds. If BrewPiLess uses °F, change the C after tempUnit in the format to F. With more than one BrewPiLess, give each its own name in the format.",
      "Save and wait for the first reading. BrewPiLess then appears under Devices.",
      "Open the batch in Batchlogg, select Connect a device and choose it there.",
    ],
    help: "Connect uses the beer temperature, or the fridge temperature when there is no beer sensor. If readings stop, check whether the PC has a new IP address.",
  },
  {
    id: "brewblox",
    title: "Brewblox (experimental)",
    connection: "Wi-Fi",
    intro: "Connect listens to the temperatures that your Brewblox server publishes on the local network. It never changes the temperature.",
    steps: [
      "Connect the PC to the same network as the Brewblox server.",
      "On the Temperature controllers card in Connect, select Add a controller and choose Brewblox. Enter the IP address of the server and select Find sensors.",
      "Choose the sensor in the beer. You can also choose the setpoint, which is shown as the target. Then select Add.",
      "Open the batch in Batchlogg, select Connect a device and choose it there.",
    ],
    help: "Connect uses port 1883. If your server uses another port, write it after the address, for example 192.168.1.30:1884.",
  },
  {
    id: "kegscale",
    title: "KegMaster KegScale KS-1",
    connection: "Bluetooth",
    intro: "The scale updates the level of a keg or gas cylinder in your Taproom. It does not need to be paired with Windows.",
    steps: [
      "Add the keg or gas cylinder in the Taproom and fill in Empty weight (kg). The weight is often stamped on the container.",
      "Hold the power button on the scale until it plays a tune. Then place the keg or gas cylinder on it.",
      "Wait up to a minute for the scale to appear under Keg scales in Connect.",
      "Open the keg or gas cylinder in the Taproom and choose the scale under Keg scale.",
    ],
    help: "Not showing up? Press the function button on the scale briefly. It then broadcasts every second, which makes it easier to find.",
  },
  {
    id: "kegtron",
    title: "Kegtron Gen 1 (experimental)",
    connection: "Bluetooth",
    intro: "The flow meter updates how many litres are left in a keg in your Taproom. It works with the Kegtron KT-100 and KT-200, and does not need to be paired with Windows.",
    steps: [
      "Set the keg size and the start volume of each tap in the Kegtron app.",
      "Turn on Bluetooth on the PC and keep it near the Kegtron. It appears under Keg scales in Connect, with one entry for each tap.",
      "Open the keg in the Taproom and choose the Kegtron under Keg scale or flow meter.",
    ],
    help: "Not showing up? A tap must be set up in the Kegtron app before Connect can see it. When you change the keg, reset the volume there too.",
  },
  {
    id: "usb-camera",
    title: "USB camera",
    connection: "BrewCam",
    intro: "Show live video from the brewery on the batch page. Connect can use up to four cameras at the same time.",
    steps: [
      "Plug the camera into the PC and close other apps that use it.",
      "Choose the camera on the BrewCam card in Connect and select Start camera. Allow camera access if Windows asks.",
      "Select Share with Batchlogg.",
      "Open the batch in Batchlogg, select Choose a camera and choose it there.",
    ],
    help: "Two people can watch each camera at the same time. Video is never stored or recorded.",
  },
  {
    id: "wifi-camera",
    title: "Wi-Fi camera (experimental)",
    connection: "BrewCam",
    intro: "Connect can find and open cameras on your local network that support ONVIF or RTSP and send H.264 video. Not all cameras work.",
    steps: [
      "Connect the camera to the same network as the PC, and turn on ONVIF or RTSP in the camera’s own app. For a Tapo camera, create a Camera Account under Advanced Settings in the Tapo app.",
      "On the BrewCam card in Connect, choose Add a Wi-Fi camera (experimental) as the camera. Connect searches the network. Select Find cameras to search again.",
      "Choose the camera and enter its username and password. For Tapo, use the Camera Account and not your TP-Link account.",
      "Tick Remember this camera if you want Connect to save the login. Then select Start camera. A saved camera can also start and share by itself when Connect opens.",
      "Select Share with Batchlogg. Then open the batch in Batchlogg, select Choose a camera and choose it there.",
    ],
    help: "Not found? Choose how to add it in the same list: by IP address for Tapo, Reolink and Imou, or by RTSP address for other cameras.",
  },
];

const cardClassName = "rounded-2xl border border-white/10 bg-black/30 p-5 sm:p-7";
const linkClassName = "text-green-300 underline underline-offset-2 hover:text-green-200";

export default function ConnectGuidesPage() {
  return (
    <main className="flex min-h-screen justify-center px-4 py-8 text-white sm:px-6 sm:py-12">
      <article className="relative h-fit w-full max-w-4xl rounded-3xl border border-white/10 bg-zinc-950/85 p-4 pt-16 shadow-2xl backdrop-blur-md sm:p-8 sm:pt-16">
        <div className="absolute left-4 right-4 top-4 sm:left-8 sm:right-8">
          <PublicPageNavigation current="connect" />
        </div>

        <header className="mt-6 text-center">
          <h1 className="text-3xl font-bold tracking-tight text-green-300 sm:text-4xl">
            <TranslatedText text="Connect your devices" />
          </h1>
          <p className="mx-auto mt-3 max-w-2xl leading-7 text-white/70">
            <TranslatedText text="Step-by-step guides for every device Batchlogg Connect supports." />
          </p>
        </header>

        <nav aria-labelledby="guide-list-heading" className="mt-8">
          <h2 id="guide-list-heading" className="mb-3 text-center text-lg font-semibold">
            <TranslatedText text="Choose your device" />
          </h2>
          <ul className="grid gap-2 sm:grid-cols-2">
            {guides.map((guide) => (
              <li key={guide.id}>
                <a
                  href={`#${guide.id}`}
                  className="flex min-h-11 items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2.5 transition hover:border-green-300/40 hover:bg-white/[0.08]"
                >
                  <span className="font-medium"><TranslatedText text={guide.title} /></span>
                  <span className="shrink-0 text-sm text-white/60">{guide.connection}</span>
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <section aria-labelledby="before-you-start" className="mt-8 rounded-2xl border border-green-200/20 bg-green-300/[0.06] p-5 sm:p-7">
          <h2 id="before-you-start" className="text-xl font-semibold text-green-200">
            <TranslatedText text="Before you start" />
          </h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 leading-7 text-white/80">
            <li>
              <TranslatedText text="Install Batchlogg Connect on a Windows PC and log in with an account that has Pro access." />{" "}
              <Link href="/connect" className={linkClassName}><TranslatedText text="Download Batchlogg Connect" /></Link>
            </li>
            <li><TranslatedText text="Start a batch in Batchlogg, so you have an active batch to connect devices to." /></li>
            <li><TranslatedText text="Keep the PC on and Connect running. In Settings, you can let it start with Windows and keep running when you close the window." /></li>
          </ul>
        </section>

        <div className="mt-8 space-y-6">
          {guides.map((guide) => (
            <section key={guide.id} id={guide.id} aria-labelledby={`${guide.id}-heading`} className={`scroll-mt-6 ${cardClassName}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id={`${guide.id}-heading`} className="text-xl font-semibold text-green-200">
                  <TranslatedText text={guide.title} />
                </h2>
                <span className="rounded-full border border-white/15 px-3 py-1 text-xs text-white/70">{guide.connection}</span>
              </div>
              <p className="mt-2 leading-7 text-white/70"><TranslatedText text={guide.intro} /></p>
              <ol className="mt-4 list-decimal space-y-2 pl-6 leading-7 text-white/90 [overflow-wrap:anywhere] marker:font-semibold marker:text-green-300">
                {guide.steps.map((step) => (
                  <li key={step} className="pl-1"><TranslatedText text={step} /></li>
                ))}
              </ol>
              <p className="mt-4 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-sm leading-6 text-white/75">
                <TranslatedText text={guide.help} />
              </p>
            </section>
          ))}
        </div>

        <p className="mt-8 text-center text-white/70">
          <TranslatedText text="Still stuck, or missing a device?" />{" "}
          <Link href="/contact" className={linkClassName}><TranslatedText text="Contact us" /></Link>
        </p>
      </article>
    </main>
  );
}

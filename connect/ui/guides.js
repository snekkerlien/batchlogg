// Setup guides shown in Connect. The same text is on batchlogg.com/connect/guides; guides.test.mjs keeps them in step.
export const GUIDES = {
  "en": [
    {
      "id": "tilt",
      "title": "Tilt and Tilt Pro",
      "connection": "Bluetooth",
      "intro": "Connect listens for the readings a Tilt broadcasts. You do not need to pair it with Windows.",
      "steps": [
        "Turn on Bluetooth on the PC and check that the Bluetooth card in Connect says Scanning.",
        "Place the Tilt in the fermenter. It turns on when it floats at an angle and sleeps when it stands upright or lies on its side.",
        "Wait about a minute. The Tilt appears under Devices, named after its color.",
        "Open the batch in Batchlogg, select Connect a device and choose it there."
      ],
      "help": "Not showing up? Move the PC closer to the fermenter. Stainless steel shortens the Bluetooth range."
    },
    {
      "id": "rapt",
      "title": "RAPT temperature controllers",
      "connection": "RAPT Data Stream",
      "intro": "RAPT sends the temperature straight to Batchlogg, so the PC does not need to be on after setup. The batch graph shows the temperature over time. Batchlogg cannot change the temperature or other settings on the controller.",
      "steps": [
        "Check that the controller is online in RAPT Brew.",
        "Find the RAPT card in Connect. Select Create RAPT address, then Copy RAPT address.",
        "Sign in at brew.rapt.io. Select your profile picture, then Manage Account and My Integrations.",
        "Under RAPT Brew Data Stream, select Create Stream and then Custom. Choose the device and paste the address from Connect.",
        "Wait for the first reading. The device then appears on the RAPT card in Connect.",
        "Open the batch in Batchlogg, select Connect a device and choose it there."
      ],
      "help": "Create one Data Stream for each device, all with the same address. RAPT allows only one per device, so a device that already streams to another service cannot also send to Batchlogg."
    },
    {
      "id": "rapt-pill",
      "title": "RAPT Pill",
      "connection": "RAPT Data Stream",
      "intro": "RAPT sends gravity and temperature straight to Batchlogg, so the PC does not need to be on after setup.",
      "steps": [
        "Check that RAPT Brew shows recent readings from the Pill.",
        "Find the RAPT card in Connect. Select Create RAPT address, then Copy RAPT address.",
        "Sign in at brew.rapt.io. Select your profile picture, then Manage Account and My Integrations.",
        "Under RAPT Brew Data Stream, select Create Stream and then Custom. Choose the device and paste the address from Connect.",
        "Wait for the first reading. The device then appears on the RAPT card in Connect.",
        "Open the batch in Batchlogg, select Connect a device and choose it there."
      ],
      "help": "A Pill on Wi-Fi sends a reading every 60 minutes unless you change the interval in RAPT Brew. RAPT allows only one Data Stream per device, so a Pill that already streams to another service cannot also send to Batchlogg."
    },
    {
      "id": "ispindel",
      "title": "iSpindel",
      "connection": "Wi-Fi",
      "intro": "An iSpindel sends its readings straight to the PC over your local network. The field names below are from the original iSpindel firmware.",
      "steps": [
        "Connect the PC to the same network as the iSpindel will use. If Windows asks, allow Connect on private networks.",
        "Find the address under Send readings to on the Wi-Fi card in Connect. It looks like http://192.168.1.20:8085/readings.",
        "Press the reset button on the iSpindel to start its configuration portal. Join the iSpindel’s own Wi-Fi network with a phone or PC and open the configuration page.",
        "Select your Wi-Fi network and enter its password. Then choose HTTP as Service Type.",
        "In Server Address, enter only the numbers from the address in Connect, for example 192.168.1.20. Enter 8085 as Server Port and /readings as Path / URI.",
        "Set Update Interval, for example 900 seconds for a reading every 15 minutes, and save.",
        "After the first reading, the iSpindel appears under Devices. Open the batch in Batchlogg, select Connect a device and choose it there."
      ],
      "help": "If readings stop, check whether the PC has a new IP address. Reserving a fixed address for the PC in your router prevents this."
    },
    {
      "id": "gravitymon",
      "title": "GravityMon",
      "connection": "Wi-Fi",
      "intro": "GravityMon sends its readings straight to the PC over your local network.",
      "steps": [
        "Connect the PC to the same network as the GravityMon device. If Windows asks, allow Connect on private networks.",
        "Select Copy receiver address on the Wi-Fi card in Connect.",
        "Place the GravityMon device flat and press its reset button once to enter configuration mode. Then open its web page in a browser.",
        "Open the HTTP Post settings under Push targets and paste the whole address as HTTP URL. Keep the default iSpindel data format.",
        "Save the settings and return the device to normal use.",
        "After the first reading, the device appears under Devices. Open the batch in Batchlogg, select Connect a device and choose it there."
      ],
      "help": "If readings stop, check whether the PC has a new IP address. Reserving a fixed address for the PC in your router prevents this."
    },
    {
      "id": "brewfather-stream",
      "title": "Devices with Brewfather Custom Stream",
      "connection": "Wi-Fi",
      "intro": "Some other hydrometers and bridges can send Brewfather Custom Stream data. They work with Connect if you can change the address they send to.",
      "steps": [
        "Copy the Brewfather Custom Stream URL from the Wi-Fi card in Connect.",
        "In the device settings, replace the Brewfather address with the URL from Connect.",
        "Save and wait for the next reading. Then open the batch in Batchlogg, select Connect a device and choose it there."
      ],
      "help": "The device must send gravity. Temperature is optional. Connect keeps at most one reading every 15 minutes from each device."
    },
    {
      "id": "inkbird",
      "title": "Inkbird ITC-308 Wi-Fi (experimental)",
      "connection": "Wi-Fi",
      "intro": "Connect reads the temperature and the target over your local network. It never changes the temperature or other settings.",
      "steps": [
        "Set up the controller in the Smart Life or Tuya Smart app, on the same network as the PC.",
        "Find the device ID and local key. This takes some technical experience: create a free developer account at iot.tuya.com, make a Cloud Project, link it to your app account and run the wizard in the free tool TinyTuya. It lists both.",
        "Find the controller’s IP address in your router and reserve it, so it does not change.",
        "On the Temperature controllers card in Connect, select Add a controller and choose Inkbird ITC-308 Wi-Fi. Enter the IP address, device ID and local key, and select Add.",
        "Open the batch in Batchlogg, select Connect a device and choose it there."
      ],
      "help": "No answer? Close other programs that read the controller over the local network. The local key changes when the controller is set up again in the app."
    },
    {
      "id": "brewpiless",
      "title": "BrewPiLess (experimental)",
      "connection": "Wi-Fi",
      "intro": "BrewPiLess sends the temperature, the target and any gravity to the PC over your local network. Connect never changes the temperature.",
      "steps": [
        "On the Temperature controllers card in Connect, select Add a controller and choose BrewPiLess. The card shows an address and a format.",
        "Open the web page of BrewPiLess and go to its logging settings. Choose generic HTTP logging with POST, and paste the address and the format from Connect.",
        "Set the data type to application/json and the log time period to 900 seconds. If BrewPiLess uses °F, change the C after tempUnit in the format to F. With more than one BrewPiLess, give each its own name in the format.",
        "Save and wait for the first reading. BrewPiLess then appears under Devices.",
        "Open the batch in Batchlogg, select Connect a device and choose it there."
      ],
      "help": "Connect uses the beer temperature, or the fridge temperature when there is no beer sensor. If readings stop, check whether the PC has a new IP address."
    },
    {
      "id": "brewblox",
      "title": "Brewblox (experimental)",
      "connection": "Wi-Fi",
      "intro": "Connect listens to the temperatures that your Brewblox server publishes on the local network. It never changes the temperature.",
      "steps": [
        "Connect the PC to the same network as the Brewblox server.",
        "On the Temperature controllers card in Connect, select Add a controller and choose Brewblox. Enter the IP address of the server and select Find sensors.",
        "Choose the sensor in the beer. You can also choose the setpoint, which is shown as the target. Then select Add.",
        "Open the batch in Batchlogg, select Connect a device and choose it there."
      ],
      "help": "Connect uses port 1883. If your server uses another port, write it after the address, for example 192.168.1.30:1884."
    },
    {
      "id": "kegscale",
      "title": "KegMaster KegScale KS-1",
      "connection": "Bluetooth",
      "intro": "The scale updates the level of a keg or gas cylinder in your Taproom. It does not need to be paired with Windows.",
      "steps": [
        "Add the keg or gas cylinder in the Taproom and fill in Empty weight (kg). The weight is often stamped on the container.",
        "Hold the power button on the scale until it plays a tune. Then place the keg or gas cylinder on it.",
        "Wait up to a minute for the scale to appear under Keg scales in Connect.",
        "Open the keg or gas cylinder in the Taproom and choose the scale under Keg scale."
      ],
      "help": "Not showing up? Press the function button on the scale briefly. It then broadcasts every second, which makes it easier to find."
    },
    {
      "id": "kegtron",
      "title": "Kegtron Gen 1 (experimental)",
      "connection": "Bluetooth",
      "intro": "The flow meter updates how many litres are left in a keg in your Taproom. It works with the Kegtron KT-100 and KT-200, and does not need to be paired with Windows.",
      "steps": [
        "Set the keg size and the start volume of each tap in the Kegtron app.",
        "Turn on Bluetooth on the PC and keep it near the Kegtron. It appears under Keg scales in Connect, with one entry for each tap.",
        "Open the keg in the Taproom and choose the Kegtron under Keg scale or flow meter."
      ],
      "help": "Not showing up? A tap must be set up in the Kegtron app before Connect can see it. When you change the keg, reset the volume there too."
    },
    {
      "id": "usb-camera",
      "title": "USB camera",
      "connection": "BrewCam",
      "intro": "Show live video from the brewery on the batch page. Connect can use up to four cameras at the same time.",
      "steps": [
        "Plug the camera into the PC and close other apps that use it.",
        "Choose the camera on the BrewCam card in Connect and select Start camera. Allow camera access if Windows asks.",
        "Select Share with Batchlogg.",
        "Open the batch in Batchlogg, select Choose a camera and choose it there."
      ],
      "help": "Two people can watch each camera at the same time. Video is never stored or recorded."
    },
    {
      "id": "wifi-camera",
      "title": "Wi-Fi camera (experimental)",
      "connection": "BrewCam",
      "intro": "Connect can find and open cameras on your local network that support ONVIF or RTSP and send H.264 video. Not all cameras work.",
      "steps": [
        "Connect the camera to the same network as the PC, and turn on ONVIF or RTSP in the camera’s own app. For a Tapo camera, create a Camera Account under Advanced Settings in the Tapo app.",
        "On the BrewCam card in Connect, choose Add a Wi-Fi camera (experimental) as the camera. Connect searches the network. Select Find cameras to search again.",
        "Choose the camera and enter its username and password. For Tapo, use the Camera Account and not your TP-Link account.",
        "Tick Remember this camera if you want Connect to save the login. Then select Start camera. A saved camera can also start and share by itself when Connect opens.",
        "Select Share with Batchlogg. Then open the batch in Batchlogg, select Choose a camera and choose it there."
      ],
      "help": "Not found? Choose how to add it in the same list: by IP address for Tapo, Reolink and Imou, or by RTSP address for other cameras."
    }
  ],
  "nb": [
    {
      "id": "tilt",
      "title": "Tilt og Tilt Pro",
      "connection": "Bluetooth",
      "intro": "Connect lytter etter målingene som Tilt sender ut. Du trenger ikke å pare den med Windows.",
      "steps": [
        "Slå på Bluetooth på PC-en, og sjekk at det står Skanner på Bluetooth-kortet i Connect.",
        "Legg Tilt i gjæringskaret. Den slår seg på når den flyter på skrå, og går i dvale når den står rett opp eller ligger på siden.",
        "Vent omtrent ett minutt. Tilt vises under Enheter med navn etter fargen sin.",
        "Åpne batchen i Batchlogg, velg Koble til en enhet, og velg enheten der."
      ],
      "help": "Vises den ikke? Flytt PC-en nærmere gjæringskaret. Rustfritt stål gir kortere Bluetooth-rekkevidde."
    },
    {
      "id": "rapt",
      "title": "RAPT-temperaturkontrollere",
      "connection": "RAPT Data Stream",
      "intro": "RAPT sender temperaturen rett til Batchlogg, så PC-en trenger ikke å stå på etter oppsettet. Grafen på batchen viser temperaturen over tid. Batchlogg kan ikke endre temperaturen eller andre innstillinger på kontrolleren.",
      "steps": [
        "Sjekk at kontrolleren er tilkoblet i RAPT Brew.",
        "Finn RAPT-kortet i Connect. Velg Opprett RAPT-adresse, og deretter Kopier RAPT-adressen.",
        "Logg inn på brew.rapt.io. Velg profilbildet ditt, deretter Manage Account og My Integrations.",
        "Velg Create Stream under RAPT Brew Data Stream, og deretter Custom. Velg enheten, og lim inn adressen fra Connect.",
        "Vent på den første målingen. Enheten vises deretter på RAPT-kortet i Connect.",
        "Åpne batchen i Batchlogg, velg Koble til en enhet, og velg enheten der."
      ],
      "help": "Opprett én Data Stream for hver enhet, alle med samme adresse. RAPT tillater bare én per enhet, så en enhet som allerede sender til en annen tjeneste, kan ikke også sende til Batchlogg."
    },
    {
      "id": "rapt-pill",
      "title": "RAPT Pill",
      "connection": "RAPT Data Stream",
      "intro": "RAPT sender SG og temperatur rett til Batchlogg, så PC-en trenger ikke å stå på etter oppsettet.",
      "steps": [
        "Sjekk at RAPT Brew viser nye målinger fra Pill-en.",
        "Finn RAPT-kortet i Connect. Velg Opprett RAPT-adresse, og deretter Kopier RAPT-adressen.",
        "Logg inn på brew.rapt.io. Velg profilbildet ditt, deretter Manage Account og My Integrations.",
        "Velg Create Stream under RAPT Brew Data Stream, og deretter Custom. Velg enheten, og lim inn adressen fra Connect.",
        "Vent på den første målingen. Enheten vises deretter på RAPT-kortet i Connect.",
        "Åpne batchen i Batchlogg, velg Koble til en enhet, og velg enheten der."
      ],
      "help": "En Pill på Wi-Fi sender en måling hvert 60. minutt, med mindre du endrer intervallet i RAPT Brew. RAPT tillater bare én Data Stream per enhet, så en Pill som allerede sender til en annen tjeneste, kan ikke også sende til Batchlogg."
    },
    {
      "id": "ispindel",
      "title": "iSpindel",
      "connection": "Wi-Fi",
      "intro": "En iSpindel sender målingene rett til PC-en over lokalnettverket. Feltnavnene nedenfor er fra den originale iSpindel-fastvaren.",
      "steps": [
        "Koble PC-en til det samme nettverket som iSpindel skal bruke. Hvis Windows spør, må du tillate Connect på private nettverk.",
        "Finn adressen under Send målinger til på Wi-Fi-kortet i Connect. Den ser slik ut: http://192.168.1.20:8085/readings.",
        "Trykk på reset-knappen på iSpindel for å starte oppsettsportalen. Koble en telefon eller PC til iSpindel sitt eget Wi-Fi-nettverk, og åpne oppsettssiden.",
        "Velg Wi-Fi-nettverket ditt, og skriv inn passordet. Velg deretter HTTP som Service Type.",
        "Skriv bare inn tallene fra adressen i Connect i Server Address, for eksempel 192.168.1.20. Skriv 8085 i Server Port og /readings i Path / URI.",
        "Angi Update Interval, for eksempel 900 sekunder for en måling hvert 15. minutt, og lagre.",
        "Etter den første målingen vises iSpindel under Enheter. Åpne batchen i Batchlogg, velg Koble til en enhet, og velg den der."
      ],
      "help": "Hvis målingene stopper, bør du sjekke om PC-en har fått en ny IP-adresse. Du unngår dette ved å reservere en fast adresse til PC-en i ruteren."
    },
    {
      "id": "gravitymon",
      "title": "GravityMon",
      "connection": "Wi-Fi",
      "intro": "GravityMon sender målingene rett til PC-en over lokalnettverket.",
      "steps": [
        "Koble PC-en til det samme nettverket som GravityMon-enheten. Hvis Windows spør, må du tillate Connect på private nettverk.",
        "Velg Kopier mottakeradressen på Wi-Fi-kortet i Connect.",
        "Legg GravityMon-enheten flatt, og trykk én gang på reset-knappen for å starte oppsettsmodus. Åpne deretter nettsiden dens i en nettleser.",
        "Åpne HTTP Post-innstillingene under Push targets, og lim inn hele adressen i HTTP URL. Behold standardformatet for iSpindel-data.",
        "Lagre innstillingene, og ta enheten i vanlig bruk igjen.",
        "Etter den første målingen vises enheten under Enheter. Åpne batchen i Batchlogg, velg Koble til en enhet, og velg den der."
      ],
      "help": "Hvis målingene stopper, bør du sjekke om PC-en har fått en ny IP-adresse. Du unngår dette ved å reservere en fast adresse til PC-en i ruteren."
    },
    {
      "id": "brewfather-stream",
      "title": "Enheter med Brewfather Custom Stream",
      "connection": "Wi-Fi",
      "intro": "Noen andre hydrometre og broer kan sende data i formatet Brewfather Custom Stream. De fungerer med Connect hvis du kan endre adressen de sender til.",
      "steps": [
        "Kopier URL for Brewfather Custom Stream fra Wi-Fi-kortet i Connect.",
        "Bytt ut Brewfather-adressen med adressen fra Connect i innstillingene på enheten.",
        "Lagre, og vent på neste måling. Åpne deretter batchen i Batchlogg, velg Koble til en enhet, og velg den der."
      ],
      "help": "Enheten må sende SG. Temperatur er valgfritt. Connect beholder høyst én måling hvert 15. minutt fra hver enhet."
    },
    {
      "id": "inkbird",
      "title": "Inkbird ITC-308 Wi-Fi (eksperimentelt)",
      "connection": "Wi-Fi",
      "intro": "Connect leser temperaturen og måltemperaturen over lokalnettverket. Den endrer aldri temperaturen eller andre innstillinger.",
      "steps": [
        "Sett opp kontrolleren i appen Smart Life eller Tuya Smart, på samme nettverk som PC-en.",
        "Finn enhets-ID-en og den lokale nøkkelen. Dette krever litt teknisk erfaring: opprett en gratis utviklerkonto på iot.tuya.com, lag et Cloud Project, koble det til appkontoen din og kjør veiviseren i gratisverktøyet TinyTuya. Den viser begge.",
        "Finn IP-adressen til kontrolleren i ruteren, og reserver den så den ikke endrer seg.",
        "Velg Legg til en kontroller på kortet Temperaturkontrollere i Connect, og velg Inkbird ITC-308 Wi-Fi. Skriv inn IP-adressen, enhets-ID-en og den lokale nøkkelen, og velg Legg til.",
        "Åpne batchen i Batchlogg, velg Koble til en enhet, og velg enheten der."
      ],
      "help": "Får du ikke svar? Lukk andre programmer som leser kontrolleren over lokalnettverket. Den lokale nøkkelen endres når kontrolleren settes opp på nytt i appen."
    },
    {
      "id": "brewpiless",
      "title": "BrewPiLess (eksperimentelt)",
      "connection": "Wi-Fi",
      "intro": "BrewPiLess sender temperaturen, måltemperaturen og eventuell SG til PC-en over lokalnettverket. Connect endrer aldri temperaturen.",
      "steps": [
        "Velg Legg til en kontroller på kortet Temperaturkontrollere i Connect, og velg BrewPiLess. Kortet viser en adresse og et format.",
        "Åpne nettsiden til BrewPiLess, og gå til loggeinnstillingene. Velg generisk HTTP-logging med POST, og lim inn adressen og formatet fra Connect.",
        "Sett datatypen til application/json og loggeintervallet til 900 sekunder. Hvis BrewPiLess bruker °F, endrer du C etter tempUnit i formatet til F. Har du flere BrewPiLess, gir du hver sitt navn i formatet.",
        "Lagre, og vent på den første målingen. BrewPiLess vises deretter under Enheter.",
        "Åpne batchen i Batchlogg, velg Koble til en enhet, og velg enheten der."
      ],
      "help": "Connect bruker øltemperaturen, eller kjøleskapstemperaturen når det ikke er noen ølsensor. Hvis målingene stopper, bør du sjekke om PC-en har fått en ny IP-adresse."
    },
    {
      "id": "brewblox",
      "title": "Brewblox (eksperimentelt)",
      "connection": "Wi-Fi",
      "intro": "Connect lytter til temperaturene som Brewblox-serveren din sender ut på lokalnettverket. Den endrer aldri temperaturen.",
      "steps": [
        "Koble PC-en til det samme nettverket som Brewblox-serveren.",
        "Velg Legg til en kontroller på kortet Temperaturkontrollere i Connect, og velg Brewblox. Skriv inn IP-adressen til serveren, og velg Finn sensorer.",
        "Velg sensoren i ølet. Du kan også velge settpunktet, som vises som måltemperatur. Velg deretter Legg til.",
        "Åpne batchen i Batchlogg, velg Koble til en enhet, og velg enheten der."
      ],
      "help": "Connect bruker port 1883. Hvis serveren din bruker en annen port, skriver du den etter adressen, for eksempel 192.168.1.30:1884."
    },
    {
      "id": "kegscale",
      "title": "KegMaster KegScale KS-1",
      "connection": "Bluetooth",
      "intro": "Vekten oppdaterer nivået på et fat eller en gassflaske i Taproom. Den trenger ikke å pares med Windows.",
      "steps": [
        "Legg til fatet eller gassflasken i Taproom, og fyll inn Egenvekt (kg). Vekten er ofte stemplet på beholderen.",
        "Hold inne av/på-knappen på vekten til den spiller en melodi. Sett deretter fatet eller gassflasken på den.",
        "Vent opptil ett minutt til vekten vises under Fatvekter i Connect.",
        "Åpne fatet eller gassflasken i Taproom, og velg vekten under Fatvekt."
      ],
      "help": "Vises den ikke? Trykk kort på funksjonsknappen på vekten. Da sender den hvert sekund og er lettere å finne."
    },
    {
      "id": "kegtron",
      "title": "Kegtron Gen 1 (eksperimentelt)",
      "connection": "Bluetooth",
      "intro": "Strømningsmåleren oppdaterer hvor mange liter som er igjen på et fat i Taproom. Den fungerer med Kegtron KT-100 og KT-200, og trenger ikke å pares med Windows.",
      "steps": [
        "Angi fatstørrelsen og startvolumet for hver kran i Kegtron-appen.",
        "Slå på Bluetooth på PC-en, og ha den i nærheten av Kegtron. Den vises under Fatvekter i Connect, med én oppføring for hver kran.",
        "Åpne fatet i Taproom, og velg Kegtron under Fatvekt eller strømningsmåler."
      ],
      "help": "Vises den ikke? En kran må være satt opp i Kegtron-appen før Connect kan se den. Når du bytter fat, må du også nullstille volumet der."
    },
    {
      "id": "usb-camera",
      "title": "USB-kamera",
      "connection": "BrewCam",
      "intro": "Vis direktevideo fra bryggeriet på batchsiden. Connect kan bruke opptil fire kameraer samtidig.",
      "steps": [
        "Koble kameraet til PC-en, og lukk andre apper som bruker det.",
        "Velg kameraet på BrewCam-kortet i Connect, og velg Start kamera. Gi tilgang til kameraet hvis Windows spør.",
        "Velg Del med Batchlogg.",
        "Åpne batchen i Batchlogg, velg Velg et kamera, og velg kameraet der."
      ],
      "help": "To personer kan se på hvert kamera samtidig. Video blir aldri lagret eller tatt opp."
    },
    {
      "id": "wifi-camera",
      "title": "Wi-Fi-kamera (eksperimentelt)",
      "connection": "BrewCam",
      "intro": "Connect kan finne og åpne kameraer på lokalnettverket som støtter ONVIF eller RTSP og sender H.264-video. Ikke alle kameraer fungerer.",
      "steps": [
        "Koble kameraet til samme nettverk som PC-en, og slå på ONVIF eller RTSP i kameraets egen app. For et Tapo-kamera oppretter du en kamerakonto (Camera Account) under Advanced Settings i Tapo-appen.",
        "Velg Legg til et Wi-Fi-kamera (eksperimentelt) som kamera på BrewCam-kortet i Connect. Connect søker på nettverket. Velg Finn kameraer for å søke på nytt.",
        "Velg kameraet, og skriv inn brukernavnet og passordet. For Tapo bruker du kamerakontoen og ikke TP-Link-kontoen din.",
        "Kryss av for Husk dette kameraet hvis du vil at Connect skal lagre påloggingen. Velg deretter Start kamera. Et lagret kamera kan også starte og deles av seg selv når Connect åpnes.",
        "Velg Del med Batchlogg. Åpne deretter batchen i Batchlogg, velg Velg et kamera, og velg kameraet der."
      ],
      "help": "Ikke funnet? Velg hvordan du legger det til i den samme listen: med IP-adresse for Tapo, Reolink og Imou, eller med RTSP-adresse for andre kameraer."
    }
  ]
};

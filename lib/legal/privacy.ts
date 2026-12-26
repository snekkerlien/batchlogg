import type { LegalText } from "./document";
import { OPERATOR } from "./operator";

const { name, email } = OPERATOR;

export const PRIVACY: Record<"en" | "nb", LegalText> = {
  en: {
    updated: "26 December 2026",
    sections: [
      { title: "1. Who is responsible", blocks: [
        `${name} in Norway is responsible for the personal data in Batchlogg (the data controller). Send privacy questions to ${email}.`,
      ] },
      { title: "2. What we collect", blocks: [
        "Your account: email address, username, sign-in details, profile picture, and settings such as language and units.",
        "Your brewing data: recipes, vessels, batches, measurements, planned brews, inventory, shopping lists, taproom information, label designs, notes and pictures.",
        "Community content: forum posts, comments, messages, friendships, product reviews, Brew Days, and reports you send or that concern you.",
        "Connected devices, only if you connect them:",
        { list: [
          "gravity and temperature readings, and the names of your devices",
          "the names of your cameras, and of the computer they are connected to",
          "small pictures for the timelapse of a batch, if you switch this on in Batchlogg Connect",
        ] },
        "Payments: your plan, subscription status and refund requests. Stripe handles your payment. We do not receive or store your full card number.",
        "Messages to us: feedback, support requests and appeals.",
        "Bug reports you send from an error page: the error, the page you were on, your last steps on the site (pages you opened, buttons and links you pressed, and whether saving worked, but not what you typed), errors on the site, your browser, window size, language and time zone, what you write, and your account if you are signed in. You can see the report before you send it. When a page fails on our server, we save the error message.",
        "Use of the site:",
        { list: [
          "daily page-view counts by section of the site, and counts of successful sign-ins",
          "when you last used Batchlogg, linked to your account",
          "a broad category for how you found us, such as search or social",
          "visits to products in the business directory, counted without saving who visited",
        ] },
        "We do not save IP addresses or full page addresses for these statistics. Our hosting providers may process IP addresses in technical logs to deliver and protect the service.",
      ] },
      { title: "3. Why we use it, and the legal basis", blocks: [
        { table: [
          ["Purpose", "Legal basis under the GDPR"],
          ["Run your account, store your brewing data and provide the features you use", "Agreement with you, Article 6(1)(b)"],
          ["Handle payments, subscriptions and refunds", "Agreement with you, Article 6(1)(b)"],
          ["Keep accounting records", "Legal obligation, Article 6(1)(c)"],
          ["Prevent abuse, moderate content and keep the service secure", "Legitimate interest in a safe service, Article 6(1)(f)"],
          ["Understand how Batchlogg is used, and improve it", "Legitimate interest in improving the service, Article 6(1)(f)"],
          ["Send emails about your account and refund requests", "Agreement with you, Article 6(1)(b)"],
        ] },
        "You need an email address and a password to have an account. Everything else is your choice.",
      ] },
      { title: "4. What other people can see", blocks: [
        "You decide what you share. New profiles and vessels are private until you change it. These choices make information visible to others:",
        { list: [
          "Public profile, recipes and vessels: what you make public can be seen by anyone. A public vessel can show its current batch, ingredients, measurements and log entries.",
          "Shared vessels: people you add can see and work with the batch in the vessel, including its recipe details, measurements, notes, activity, timelapse pictures and any live camera connected to it. If you plan a brew in the vessel, they see that it is reserved and the date, but not the recipe name or volume.",
          "Brew Days: people who join can see the recipe and what is added during the Brew Day, such as notes, measurements and pictures. The host can save this to their batch.",
          "Friends: friends can see your profile even when it is private.",
          "Community: forum posts and reviews are visible to other members or the public. Messages are visible to the people in the conversation. We may read reported content to handle the report.",
          "Tap list: if you publish a tap list, anyone with the link can see it.",
          "Pictures in batch notes have long, random web addresses. Anyone who is given the address can open the picture.",
        ] },
        "Only invite people you trust. When you remove someone's access, they may still have what they already saw or saved.",
      ] },
      { title: "5. Live cameras", blocks: [
        "Live BrewCam video is only sent while someone with access is watching. It goes directly between your computer and the viewer when possible, and otherwise through a relay run by Cloudflare. Batchlogg does not record the live video. Timelapse pictures are separate, are only taken if you switch them on, and are deleted with the batch.",
        "Point cameras at your equipment, not at people. If a camera can capture other people, you are responsible for informing them and for following the rules that apply.",
      ] },
      { title: "6. Who we share data with", blocks: [
        "We do not sell your data. These companies help us run Batchlogg:",
        { table: [
          ["Company", "What it does"],
          ["Supabase", "Database, sign-in and file storage"],
          ["Vercel", "Hosting of the website"],
          ["Stripe", "Payments, subscriptions, tax and refunds"],
          ["Resend", "Sending email"],
          ["Cloudflare", "Relaying live camera video when a direct connection is not possible"],
        ] },
        `The database and files are stored in Paris, France. Some of these companies may process data outside the EU/EEA, for example in the USA. That is only allowed with a valid transfer basis, such as the EU-US Data Privacy Framework or the EU Standard Contractual Clauses. Write to ${email} if you want to know which one applies or have a copy.`,
        "We may also share information when the law requires it, or when it is necessary to protect Batchlogg or its members.",
      ] },
      { title: "7. Cookies and storage in your browser", blocks: [
        "We use cookies and browser storage to run Batchlogg and remember your choices: keeping you signed in, your language, units and accent color, unsaved drafts, which business account you are using, that you have opened the dashboard before, and your last steps on the site until you close the tab, in case you send a bug report. During a visit we also remember the broad category for how you found us, in case you create an account.",
        "We do not use advertising or third-party tracking cookies. Stripe may set its own cookies on its payment pages.",
        "Batchlogg does not show third-party advertisements. If that changes, we will update this policy first.",
      ] },
      { title: "8. How long we keep it", blocks: [
        { list: [
          "Account and brewing data: until you delete it or your account.",
          "Timelapse pictures: until the batch is deleted.",
          "Payment, refund and accounting records: as long as accounting law requires, normally five years after the end of the financial year.",
          "Reports and moderation decisions: two years after the case is closed, or for as long as a ban or mute lasts.",
          "Feedback and support messages: two years after the last message.",
          "Bug reports: one year. Error messages from our server: 30 days.",
        ] },
        "When you delete your account, we delete your profile, recipes, vessels, batches, inventory, forum posts, and the pictures you uploaded. Some records may be kept where the law requires it, or to handle abuse or a legal claim. A paid subscription is ended when you delete your account.",
      ] },
      { title: "9. Your rights", blocks: [
        "You have the right to:",
        { list: [
          "see the personal data we have about you",
          "have it corrected or deleted",
          "limit how we use it, or object to use based on legitimate interest",
          "receive your data in a format you can take elsewhere",
          "withdraw a consent you have given",
        ] },
        `You can download your data and delete your account in Settings. For anything else, contact ${email}. We answer within one month.`,
        "If you think we handle your data wrongly, please contact us first so we can fix it. You can also complain to the Norwegian Data Protection Authority, Datatilsynet (datatilsynet.no), or to the authority in the country where you live.",
      ] },
      { title: "10. Age limit", blocks: ["Batchlogg is about brewing, including alcoholic drinks. You must be at least 18 to have an account."] },
      { title: "11. Security", blocks: ["We use encrypted connections and access controls, and limit who can reach your data. No service is completely secure. If a breach is likely to put you at high risk, we will tell you."] },
      { title: "12. Changes", blocks: ["We update the date at the top when this policy changes. We tell you in Batchlogg or by email before important changes take effect."] },
    ],
  },
  nb: {
    updated: "26. desember 2026",
    sections: [
      { title: "1. Hvem som er ansvarlig", blocks: [
        `${name} i Norge er ansvarlig for personopplysningene i Batchlogg (behandlingsansvarlig). Send spørsmål om personvern til ${email}.`,
      ] },
      { title: "2. Hva vi samler inn", blocks: [
        "Kontoen din: e-postadresse, brukernavn, innloggingsopplysninger, profilbilde og innstillinger som språk og enheter.",
        "Bryggedataene dine: oppskrifter, kar, batcher, målinger, planlagte brygg, beholdning, handlelister, opplysninger om tappekraner, etikettdesign, notater og bilder.",
        "Innhold i fellesskapet: foruminnlegg, kommentarer, meldinger, vennskap, produktanmeldelser, bryggedager, og rapporter du sender eller som gjelder deg.",
        "Tilkoblede enheter, bare hvis du kobler dem til:",
        { list: [
          "målinger av tetthet og temperatur, og navnene på enhetene dine",
          "navnene på kameraene dine og på datamaskinen de er koblet til",
          "små bilder til timelapsen av en batch, hvis du slår dette på i Batchlogg Connect",
        ] },
        "Betalinger: abonnementet ditt, status og refusjonsforespørsler. Stripe tar seg av betalingen. Vi mottar eller lagrer ikke hele kortnummeret ditt.",
        "Meldinger til oss: tilbakemeldinger, henvendelser om hjelp og klager.",
        "Feilrapporter du sender fra en feilside: feilen, siden du var på, det siste du gjorde på nettstedet (sider du åpnet, knapper og lenker du trykket på, og om lagring fungerte, men ikke det du skrev), feil som oppsto på nettstedet, nettleseren din, vindusstørrelse, språk og tidssone, det du skriver, og kontoen din hvis du er logget inn. Du kan se rapporten før du sender den. Når en side feiler på serveren vår, lagrer vi feilmeldingen.",
        "Bruk av nettstedet:",
        { list: [
          "daglig antall sidevisninger per del av nettstedet, og antall vellykkede innlogginger",
          "når du sist brukte Batchlogg, knyttet til kontoen din",
          "en grov kategori for hvordan du fant oss, for eksempel søk eller sosiale medier",
          "besøk på produkter i bedriftsoversikten, telt uten å lagre hvem som besøkte dem",
        ] },
        "Vi lagrer ikke IP-adresser eller fullstendige sideadresser til denne statistikken. Leverandørene som drifter nettstedet, kan behandle IP-adresser i tekniske logger for å levere og beskytte tjenesten.",
      ] },
      { title: "3. Hvorfor vi bruker opplysningene, og rettslig grunnlag", blocks: [
        { table: [
          ["Formål", "Rettslig grunnlag etter personvernforordningen (GDPR)"],
          ["Drive kontoen din, lagre bryggedataene dine og levere funksjonene du bruker", "Avtale med deg, artikkel 6 nr. 1 bokstav b"],
          ["Håndtere betalinger, abonnementer og refusjoner", "Avtale med deg, artikkel 6 nr. 1 bokstav b"],
          ["Oppbevare regnskapsmateriale", "Rettslig plikt, artikkel 6 nr. 1 bokstav c"],
          ["Hindre misbruk, moderere innhold og holde tjenesten sikker", "Berettiget interesse i en trygg tjeneste, artikkel 6 nr. 1 bokstav f"],
          ["Forstå hvordan Batchlogg brukes, og forbedre tjenesten", "Berettiget interesse i å forbedre tjenesten, artikkel 6 nr. 1 bokstav f"],
          ["Sende e-post om kontoen din og refusjonsforespørsler", "Avtale med deg, artikkel 6 nr. 1 bokstav b"],
        ] },
        "Du må oppgi e-postadresse og passord for å ha en konto. Alt annet velger du selv.",
      ] },
      { title: "4. Hva andre kan se", blocks: [
        "Du bestemmer hva du deler. Nye profiler og kar er private til du endrer det. Disse valgene gjør opplysninger synlige for andre:",
        { list: [
          "Offentlig profil, oppskrifter og kar: alle kan se det du gjør offentlig. Et offentlig kar kan vise den aktive batchen, ingredienser, målinger og loggføringer.",
          "Delte kar: personer du legger til, kan se og jobbe med batchen i karet, inkludert oppskriftsdetaljer, målinger, notater, aktivitet, timelapse-bilder og eventuelle direktekameraer som er koblet til den. Hvis du planlegger et brygg i karet, ser de at det er reservert og datoen, men ikke navnet på oppskriften eller volumet.",
          "Bryggedager: de som blir med, kan se oppskriften og det som legges til under bryggedagen, som notater, målinger og bilder. Verten kan lagre dette i batchen sin.",
          "Venner: venner kan se profilen din selv om den er privat.",
          "Fellesskapet: foruminnlegg og anmeldelser er synlige for andre medlemmer eller for alle. Meldinger er synlige for dem som er med i samtalen. Vi kan lese innhold som er rapportert, for å behandle rapporten.",
          "Tappeliste: hvis du publiserer en tappeliste, kan alle med lenken se den.",
          "Bilder i batchnotater har lange, tilfeldige nettadresser. Alle som får adressen, kan åpne bildet.",
        ] },
        "Inviter bare personer du stoler på. Når du fjerner tilgangen til noen, kan de fortsatt ha det de allerede har sett eller lagret.",
      ] },
      { title: "5. Direktekameraer", blocks: [
        "Direktevideo fra BrewCam sendes bare mens noen med tilgang ser på. Den går rett mellom datamaskinen din og seeren når det er mulig, og ellers gjennom en videreformidler som drives av Cloudflare. Batchlogg tar ikke opp direktevideoen. Timelapse-bilder er noe eget, tas bare hvis du slår dem på, og slettes sammen med batchen.",
        "Rett kameraer mot utstyret, ikke mot personer. Hvis et kamera kan fange opp andre, er du ansvarlig for å informere dem og følge reglene som gjelder.",
      ] },
      { title: "6. Hvem vi deler opplysninger med", blocks: [
        "Vi selger ikke opplysningene dine. Disse selskapene hjelper oss med å drive Batchlogg:",
        { table: [
          ["Selskap", "Hva de gjør"],
          ["Supabase", "Database, innlogging og fillagring"],
          ["Vercel", "Drift av nettstedet"],
          ["Stripe", "Betalinger, abonnementer, avgifter og refusjoner"],
          ["Resend", "Utsending av e-post"],
          ["Cloudflare", "Videreformidling av direktevideo når en direkte forbindelse ikke er mulig"],
        ] },
        `Databasen og filene er lagret i Paris i Frankrike. Noen av selskapene kan behandle opplysninger utenfor EU/EØS, for eksempel i USA. Det er bare tillatt med et gyldig overføringsgrunnlag, som EU-US Data Privacy Framework eller EUs standard personvernbestemmelser. Skriv til ${email} hvis du vil vite hvilket som gjelder, eller få en kopi.`,
        "Vi kan også dele opplysninger når loven krever det, eller når det er nødvendig for å beskytte Batchlogg eller medlemmene.",
      ] },
      { title: "7. Informasjonskapsler og lagring i nettleseren", blocks: [
        "Vi bruker informasjonskapsler og lagring i nettleseren for å drive Batchlogg og huske valgene dine: at du er logget inn, språk, enheter og aksentfarge, utkast du ikke har lagret, hvilken bedriftskonto du bruker, at du har åpnet dashbordet før, og det siste du gjorde på nettstedet til du lukker fanen, i tilfelle du sender en feilrapport. Under et besøk husker vi også den grove kategorien for hvordan du fant oss, i tilfelle du oppretter en konto.",
        "Vi bruker ikke informasjonskapsler til reklame eller sporing fra tredjeparter. Stripe kan bruke egne informasjonskapsler på betalingssidene sine.",
        "Batchlogg viser ikke annonser fra tredjeparter. Hvis det endrer seg, oppdaterer vi denne erklæringen først.",
      ] },
      { title: "8. Hvor lenge vi oppbevarer opplysningene", blocks: [
        { list: [
          "Konto og bryggedata: til du sletter dem eller kontoen din.",
          "Timelapse-bilder: til batchen slettes.",
          "Betalings-, refusjons- og regnskapsmateriale: så lenge regnskapsreglene krever, vanligvis fem år etter regnskapsårets slutt.",
          "Rapporter og modereringsavgjørelser: to år etter at saken er avsluttet, eller så lenge en utestengelse eller demping varer.",
          "Tilbakemeldinger og henvendelser om hjelp: to år etter siste melding.",
          "Feilrapporter: ett år. Feilmeldinger fra serveren vår: 30 dager.",
        ] },
        "Når du sletter kontoen, sletter vi profilen, oppskriftene, karene, batchene, beholdningen, foruminnleggene og bildene du har lastet opp. Noe kan bli oppbevart når loven krever det, eller for å håndtere misbruk eller et rettslig krav. Et betalt abonnement avsluttes når du sletter kontoen.",
      ] },
      { title: "9. Rettighetene dine", blocks: [
        "Du har rett til å:",
        { list: [
          "se personopplysningene vi har om deg",
          "få dem rettet eller slettet",
          "begrense hvordan vi bruker dem, eller protestere mot bruk som bygger på berettiget interesse",
          "få opplysningene dine i et format du kan ta med deg",
          "trekke tilbake et samtykke du har gitt",
        ] },
        `Du kan laste ned opplysningene dine og slette kontoen i Innstillinger. For alt annet kan du kontakte ${email}. Vi svarer innen én måned.`,
        "Hvis du mener at vi behandler opplysningene dine feil, kan du gjerne kontakte oss først, så vi kan rette det. Du kan også klage til Datatilsynet (datatilsynet.no) eller til tilsynsmyndigheten i landet der du bor.",
      ] },
      { title: "10. Aldersgrense", blocks: ["Batchlogg handler om brygging, også av alkoholholdig drikke. Du må være minst 18 år for å ha en konto."] },
      { title: "11. Sikkerhet", blocks: ["Vi bruker krypterte forbindelser og tilgangskontroll, og begrenser hvem som kan nå opplysningene dine. Ingen tjeneste er helt sikker. Hvis et brudd sannsynligvis gir høy risiko for deg, sier vi fra."] },
      { title: "12. Endringer", blocks: ["Vi oppdaterer datoen øverst når denne erklæringen endres. Vi sier fra i Batchlogg eller på e-post før viktige endringer trer i kraft."] },
    ],
  },
};

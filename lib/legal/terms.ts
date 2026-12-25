import type { LegalText } from "./document";

export const TERMS: Record<"en" | "nb", LegalText> = {
  en: {
    updated: "26 December 2026",
    sections: [
      { title: "1. About these terms", blocks: [
        `These terms are an agreement between you and the person who runs Batchlogg ("we", "Batchlogg"). Our Privacy Policy says who that is and how to contact us. The terms apply to the website, the desktop app and Batchlogg Connect. By creating an account, you accept them. The Privacy Policy also explains how we handle personal data.`,
      ] },
      { title: "2. Your account", blocks: [{ list: [
        "You must be at least 18.",
        "Give correct information, keep your password private and do not use other people's accounts.",
        "You are responsible for what happens through your account. Tell us if you think someone else has used it.",
        "You are responsible for following the laws on making, serving and selling alcohol where you live.",
      ] }] },
      { title: "3. Your content", blocks: [
        "You own the recipes, notes, pictures and other content you add. You let us store, process and show it as needed to run Batchlogg, and to show it to the people you share it with. This permission ends when the content is deleted, except for copies other members have already made.",
        "Only add content you have the right to use. Do not add anything illegal, harmful or abusive, or anything that violates other people's rights or privacy. Do not use Batchlogg to advertise alcoholic drinks. We may remove content that breaks these terms.",
      ] },
      { title: "4. Sharing vessels and Brew Days", blocks: [{ list: [
        "You choose who gets access to your vessels, and you can remove them at any time.",
        "The vessel owner controls the vessel. Only the owner can start or cancel a batch, move it to another vessel, manage sharing or delete the vessel.",
        "People with access can change the active batch, for example by adding readings and notes, moving it to another stage, or finishing it. We are not responsible for changes made by people you invited.",
        "Access to a shared vessel ends when its batch is finished or cancelled.",
        "If you connect a camera, people with access to the batch can watch it. You are responsible for what it shows.",
      ] }] },
      { title: "5. Acceptable use", blocks: [
        "Do not:",
        { list: [
          "try to break into, disrupt or overload Batchlogg",
          "get around access limits or security",
          "upload malware",
          "harass others, or use Batchlogg for anything illegal",
        ] },
        `You are welcome to report security problems to the email address in our Privacy Policy.`,
      ] },
      { title: "6. Plans and payment", blocks: [
        "Free, Premium and Pro: the Premium page shows what each plan includes and whether it can be bought. Business accounts have their own plans. The full price, including any VAT, is shown before you pay. Stripe handles the payment.",
        "Automatic renewal: paid plans renew automatically for the same period until you cancel. The payment method you chose is charged at each renewal.",
        "Cancelling: you can cancel at any time from the Premium page. You keep access until the end of the period you have paid for. Your data is not deleted, but the limits of the free plan apply again.",
        "Changing plan: when you go from Premium to Pro, the change happens right away and you pay the difference for the rest of the period.",
        "Price changes: we tell you at least 30 days before a new price applies to you, so that you can cancel first.",
      ] },
      { title: "7. Right of withdrawal and refunds", blocks: [
        `If you are a consumer in Norway or the EU/EEA, you normally have the right to withdraw from the purchase within 14 days without giving a reason. Tell us by using the refund form on the Premium page or by writing to the email address in our Privacy Policy.`,
        "If you expressly asked for the plan to start before the 14 days are over, we may keep a part of the price that matches the time you used it, as far as the law allows.",
        "We review other refund requests case by case. A refund request does not cancel your subscription, so cancel it separately. Nothing in these terms limits the rights you have by law.",
      ] },
      { title: "8. Brewing calculations and devices", blocks: [
        "Calculations, estimates, reminders and readings are meant as help. Alcohol, gravity, carbonation, temperature and stock levels can be wrong, for example because of incorrect input, a faulty device or a lost connection. Check important values yourself before you bottle, serve or sell anything. Too much pressure can make bottles and kegs burst.",
        "Do not use Batchlogg as the only safety control for equipment, and do not rely on it alone for legally required labelling or tax.",
      ] },
      { title: "9. Availability, changes and backups", blocks: [
        "We work to keep Batchlogg available and your data safe, but we cannot promise that it always works without interruption or errors. Keep your own copies of important data. You can download it in Settings.",
        "We may add, change or remove features. If a change makes a paid plan clearly worse for you, we tell you beforehand, and you can cancel and get back what you paid for the remaining time.",
      ] },
      { title: "10. Suspension and closing accounts", blocks: [
        "You can delete your account in Settings at any time. This also ends a paid subscription right away.",
        "We may limit or close an account that seriously or repeatedly breaks these terms, or that is a security risk. We explain why unless the law or security prevents it, and you can appeal in Batchlogg.",
      ] },
      { title: "11. Responsibility", blocks: [
        "We are responsible for losses you suffer because we act negligently, as far as the law says. As far as the law allows, we are not responsible for indirect losses, ruined batches, or losses caused by wrong input, your equipment, people you invited or events outside our control. These limits do not apply to intent, gross negligence or rights you have as a consumer.",
      ] },
      { title: "12. Changes to these terms", blocks: [
        "We tell you in Batchlogg or by email at least 30 days before important changes apply. If you do not accept them, you can cancel and delete your account.",
      ] },
      { title: "13. Law and complaints", blocks: [
        `Norwegian law applies. If you are a consumer living in another country, you also keep the protection of the mandatory rules there. Contact us first if you are unhappy. Consumers in Norway can also contact Forbrukertilsynet (forbrukertilsynet.no). Disputes can be brought before the ordinary courts.`,
      ] },
    ],
  },
  nb: {
    updated: "26. desember 2026",
    sections: [
      { title: "1. Om vilkårene", blocks: [
        `Vilkårene er en avtale mellom deg og den som driver Batchlogg («vi», «Batchlogg»). Personvernerklæringen sier hvem det er og hvordan du kontakter oss. Vilkårene gjelder nettstedet, skrivebordsappen og Batchlogg Connect. Du godtar dem når du oppretter en konto. Personvernerklæringen forklarer også hvordan vi behandler personopplysninger.`,
      ] },
      { title: "2. Kontoen din", blocks: [{ list: [
        "Du må være minst 18 år.",
        "Oppgi riktige opplysninger, hold passordet hemmelig og ikke bruk andres kontoer.",
        "Du er ansvarlig for det som skjer gjennom kontoen din. Si fra til oss hvis du tror at noen andre har brukt den.",
        "Du er ansvarlig for å følge lovene om tilvirkning, servering og salg av alkohol der du bor.",
      ] }] },
      { title: "3. Innholdet ditt", blocks: [
        "Du eier oppskriftene, notatene, bildene og annet innhold du legger til. Du lar oss lagre, behandle og vise det så langt det trengs for å drive Batchlogg, og vise det til dem du deler det med. Tillatelsen opphører når innholdet slettes, bortsett fra for kopier andre medlemmer allerede har laget.",
        "Legg bare til innhold du har rett til å bruke. Ikke legg til noe som er ulovlig, skadelig eller krenkende, eller som bryter andres rettigheter eller personvern. Ikke bruk Batchlogg til å reklamere for alkoholholdig drikke. Vi kan fjerne innhold som bryter vilkårene.",
      ] },
      { title: "4. Deling av kar og bryggedager", blocks: [{ list: [
        "Du velger hvem som får tilgang til karene dine, og kan fjerne dem når som helst.",
        "Eieren styrer karet. Bare eieren kan starte eller avbryte en batch, flytte den til et annet kar, styre delingen eller slette karet.",
        "De som har tilgang, kan endre den aktive batchen, for eksempel ved å legge til målinger og notater, flytte den til et annet stadium eller fullføre den. Vi er ikke ansvarlige for endringer gjort av personer du har invitert.",
        "Tilgangen til et delt kar opphører når batchen er fullført eller avbrutt.",
        "Hvis du kobler til et kamera, kan de som har tilgang til batchen, se på det. Du er ansvarlig for det kameraet viser.",
      ] }] },
      { title: "5. Akseptabel bruk", blocks: [
        "Du skal ikke:",
        { list: [
          "prøve å bryte deg inn i, forstyrre eller overbelaste Batchlogg",
          "omgå tilgangsbegrensninger eller sikkerhet",
          "laste opp skadelig programvare",
          "trakassere andre, eller bruke Batchlogg til noe ulovlig",
        ] },
        `Du kan gjerne melde fra om sikkerhetsproblemer til e-postadressen i personvernerklæringen.`,
      ] },
      { title: "6. Abonnementer og betaling", blocks: [
        "Gratis, Premium og Pro: Premium-siden viser hva hvert abonnement inneholder, og om det kan kjøpes. Bedriftskontoer har egne abonnementer. Hele prisen, inkludert eventuell merverdiavgift, vises før du betaler. Stripe tar seg av betalingen.",
        "Automatisk fornyelse: betalte abonnementer fornyes automatisk for en like lang periode til du sier dem opp. Betalingsmåten du valgte, belastes ved hver fornyelse.",
        "Oppsigelse: du kan si opp når som helst fra Premium-siden. Du beholder tilgangen ut perioden du har betalt for. Dataene dine slettes ikke, men grensene i gratisversjonen gjelder igjen.",
        "Bytte av abonnement: når du går fra Premium til Pro, skjer endringen med en gang, og du betaler mellomlegget for resten av perioden.",
        "Prisendringer: vi sier fra minst 30 dager før en ny pris gjelder for deg, slik at du kan si opp først.",
      ] },
      { title: "7. Angrerett og refusjon", blocks: [
        `Hvis du er forbruker i Norge eller EU/EØS, har du vanligvis rett til å angre kjøpet innen 14 dager uten å oppgi noen grunn. Si fra med refusjonsskjemaet på Premium-siden eller ved å skrive til e-postadressen i personvernerklæringen.`,
        "Hvis du uttrykkelig ba om at abonnementet skulle starte før de 14 dagene var gått, kan vi beholde en del av prisen som tilsvarer tiden du brukte det, så langt loven tillater det.",
        "Andre forespørsler om refusjon vurderes hver for seg. En refusjonsforespørsel sier ikke opp abonnementet, så det må du si opp for seg. Ingenting i vilkårene begrenser rettighetene du har etter loven.",
      ] },
      { title: "8. Bryggeberegninger og enheter", blocks: [
        "Beregninger, anslag, påminnelser og målinger er ment som hjelp. Alkohol, tetthet, karbonering, temperatur og beholdning kan være feil, for eksempel på grunn av feil inndata, en defekt enhet eller brutt forbindelse. Kontroller viktige verdier selv før du tapper, serverer eller selger noe. For høyt trykk kan få flasker og fat til å sprekke.",
        "Ikke bruk Batchlogg som eneste sikkerhetskontroll for utstyr, og ikke stol på Batchlogg alene for lovpålagt merking eller avgifter.",
      ] },
      { title: "9. Tilgjengelighet, endringer og sikkerhetskopier", blocks: [
        "Vi jobber for å holde Batchlogg tilgjengelig og dataene dine trygge, men kan ikke love at alt alltid virker uten avbrudd eller feil. Ta egne kopier av viktige data. Du kan laste dem ned i Innstillinger.",
        "Vi kan legge til, endre eller fjerne funksjoner. Hvis en endring gjør et betalt abonnement klart dårligere for deg, sier vi fra på forhånd, og du kan si opp og få tilbake det du har betalt for resten av tiden.",
      ] },
      { title: "10. Sperring og avslutning av kontoer", blocks: [
        "Du kan slette kontoen din i Innstillinger når som helst. Da avsluttes også et betalt abonnement med en gang.",
        "Vi kan begrense eller stenge en konto som bryter vilkårene alvorlig eller gjentatte ganger, eller som er en sikkerhetsrisiko. Vi forklarer hvorfor, med mindre loven eller sikkerheten hindrer det, og du kan klage i Batchlogg.",
      ] },
      { title: "11. Ansvar", blocks: [
        "Vi er ansvarlige for tap du får fordi vi opptrer uaktsomt, så langt loven sier det. Så langt loven tillater det, er vi ikke ansvarlige for indirekte tap, ødelagte batcher, eller tap som skyldes feil inndata, utstyret ditt, personer du har invitert, eller hendelser utenfor vår kontroll. Begrensningene gjelder ikke ved forsett, grov uaktsomhet eller for rettigheter du har som forbruker.",
      ] },
      { title: "12. Endringer i vilkårene", blocks: [
        "Vi sier fra i Batchlogg eller på e-post minst 30 dager før viktige endringer gjelder. Hvis du ikke godtar dem, kan du si opp og slette kontoen.",
      ] },
      { title: "13. Lovvalg og klager", blocks: [
        `Norsk lov gjelder. Hvis du er forbruker og bor i et annet land, beholder du også vernet i de ufravikelige reglene der. Kontakt oss først hvis du er misfornøyd. Forbrukere i Norge kan også kontakte Forbrukertilsynet (forbrukertilsynet.no). Tvister kan bringes inn for de alminnelige domstolene.`,
      ] },
    ],
  },
};

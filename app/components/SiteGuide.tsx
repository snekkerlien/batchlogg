"use client";

import Link from "next/link";
import PageGuide, { type PageGuideIllustration, type PageGuideSection } from "@/app/components/PageGuide";
import { useTranslation } from "@/lib/i18n/useTranslation";

type Guide = {
  illustration: PageGuideIllustration;
  buttonLabel: string;
  eyebrow: string;
  title: string;
  description: string;
  sectionHeading: string;
  sections: PageGuideSection[];
  footer: string;
  footerHref?: string;
};

const GUIDES = {
  taproom: {
    illustration: "keg",
    buttonLabel: "Taproom guide",
    eyebrow: "From fermenter to glass",
    title: "Know what's left in every keg.",
    description: "Keep track of your kegs and gas cylinders, log what you pour, and show guests what's on tap.",
    sectionHeading: "Using your taproom",
    sections: [
      { title: "Add kegs and gas", description: "Add a keg and link it to a batch, or add a gas cylinder. Kegged batches are suggested for you." },
      { title: "Log what you pour", description: "Log each glass, and the level goes down by itself." },
      { title: "Write down how it tastes", description: "Select Add tasting note under a keg that is linked to a batch. The note is saved with the batch." },
      { title: "Weigh to get the level", description: "Enter the empty weight and the weight now, and Batchlogg works out what is left. The empty weight is stamped on most kegs." },
      { title: "Use a KegScale", description: "A KegMaster KegScale updates the level for you while Batchlogg Connect is running." },
      { title: "Share your tap list", description: "Open Share my tap list for a link and a QR code. You choose whether guests can log their own glass, and a new link stops the old one." },
      { title: "Look back at your kegs", description: "Mark a keg as kicked to save it in the keg history. You see the history with Premium." },
    ],
    footer: "Anyone with the tap list link can see what's on tap.",
  },
  brewDays: {
    illustration: "people",
    buttonLabel: "Brew Days guide",
    eyebrow: "Better together",
    title: "Brew together, wherever you are.",
    description: "Plan a Brew Day around a recipe, invite friends, and follow the brew in one shared workspace.",
    sectionHeading: "How a Brew Day works",
    sections: [
      { title: "Plan and invite", description: "Choose a recipe and a start time, or use a brew you have already planned. Invite friends now or later, also after the Brew Day has started or ended. They must be friends with you in Batchlogg." },
      { title: "Brew in the workspace", description: "It opens at the start time. Everyone who joins can tick off steps, run timers, and add notes, measurements and photos." },
      { title: "Start or link a batch", description: "As the host, start a batch from the recipe in a free vessel, or link one you already have. If you use your inventory for batches, the ingredients are taken when the Brew Day starts, and not again with the batch." },
      { title: "Save it to the batch", description: "Use Import to batch to copy the notes, measurements and photos. You can do it again without getting duplicates." },
      { title: "Share the vessel", description: "With Premium, the crew can follow the batch afterwards. Their access ends when the batch is finished or cancelled." },
      { title: "End the Brew Day", description: "The workspace can then be read, but not changed." },
    ],
    footer: "The free plan includes one Brew Day at a time, with up to 3 friends.",
  },
  newRecipe: {
    illustration: "recipe",
    buttonLabel: "New recipe guide",
    eyebrow: "Plan it before you brew it",
    title: "Write a recipe you can brew again.",
    description: "Start with a name, a volume and your ingredients. You can fill in the rest later.",
    sectionHeading: "Good to know",
    sections: [
      { title: "What you must fill in", description: "The form tells you if something required is missing. Everything else is optional." },
      { title: "Volume matters", description: "The volume is needed to scale the recipe later, for a smaller or larger batch." },
      { title: "Name ingredients as in your inventory", description: "Then Batchlogg can check your stock and make a shopping list for you." },
      { title: "Hops and dry hops", description: "Boil time and alpha acid are used to estimate the bitterness. Dry hops are added during fermentation." },
      { title: "All-grain beer", description: "You can add mash temperatures, water, efficiency and fermentation temperatures. Gravity is estimated from the malt, and you can type your own numbers instead." },
      { title: "Private until you share it", description: "Only you can see a new recipe. You can make it public in My recipes." },
    ],
    footer: "Changed your mind? You can edit the recipe at any time.",
  },
  connect: {
    illustration: "device",
    buttonLabel: "Connect guide",
    eyebrow: "Let your equipment do the logging",
    title: "From device to batch in four steps.",
    description: "Batchlogg Connect is a Windows app that sends readings and live video from your equipment to your batches. It requires Pro.",
    sectionHeading: "Getting started",
    sections: [
      { title: "1. Install and sign in", description: "Download Connect on this page and sign in with your Batchlogg account." },
      { title: "2. Set up the device", description: "Follow the setup guide for your device. Bluetooth devices must be near the computer." },
      { title: "3. Choose the batch", description: "Open the batch in Batchlogg and connect the device to it. Readings are not saved to a batch before you do this." },
      { title: "4. Leave Connect running", description: "The computer must be on. If the internet goes down, readings are kept and sent later." },
    ],
    footer: "Find the setup guide for your device",
    footerHref: "/connect/guides",
  },
  notes: {
    illustration: "notes",
    buttonLabel: "Notes guide",
    eyebrow: "Your own brewing notebook",
    title: "A private place for your ideas.",
    description: "Write down ideas, lists and lessons that don't belong to one batch.",
    sectionHeading: "Using your notes",
    sections: [
      { title: "Write and find", description: "Create a note with a title and text, and use the search to find it again." },
      { title: "Link recipes and batches", description: "Type @r for a recipe or @b for a batch, and choose it from the list." },
      { title: "Add pictures", description: "Upload JPEG, PNG or WebP pictures up to 5 MB each." },
      { title: "Only for you", description: "Other members can't see these notes. Notes about one brew are better kept on the batch." },
    ],
    footer: "Deleting a note also deletes its pictures.",
  },
  community: {
    illustration: "people",
    buttonLabel: "Community guide",
    eyebrow: "Meet other brewers",
    title: "Ask, share and brew together.",
    description: "Use the forum to talk with everyone, and messages to talk with friends.",
    sectionHeading: "Finding your way around",
    sections: [
      { title: "Forum", description: "Start a discussion or reply to one. You can attach pictures, recipes and active batches. Don't post anything you want to keep private." },
      { title: "Community recipes", description: "Share one of your public recipes in the forum, and others can make their own version of it." },
      { title: "Friends", description: "Find brewers and send friend requests. Friends can see your profile, even when it is private." },
      { title: "Messages", description: "Send private messages to your friends. Conversations with support are listed separately." },
      { title: "Stay in control", description: "Turn off friend requests, or block someone, on the Friends page." },
      { title: "Report a problem", description: "Report posts or messages that break the rules, and we look at them." },
    ],
    footer: "Be kind. Everyone brewed their first batch once.",
  },
  business: {
    illustration: "shop",
    buttonLabel: "Business guide",
    eyebrow: "Show what you sell",
    title: "Get your products in front of brewers.",
    description: "Fill in your business page, add products, and see how many people visit them.",
    sectionHeading: "Managing your business",
    sections: [
      { title: "Add products", description: "Open the product catalogue and add brewing kits, beverages or other products, with details, price and picture." },
      { title: "Import from your shop", description: "Write the address of your online shop and choose what to add, or upload a CSV file. Products you already have are hidden. Check the details before you publish." },
      { title: "Publish and share", description: "Only published products are shown on your business page. Each one has a QR code you can download." },
      { title: "Select several at once", description: "Choose Select products to delete several together. Their reviews and statistics are deleted too." },
      { title: "Follow the statistics", description: "See page visits, QR scans and clicks to your shop. We count visits, not who the visitors are." },
    ],
    footer: "Members can rate and review published products.",
  },
} satisfies Record<string, Guide>;

/** The guide button and window of a page. The texts are translated here. */
export default function SiteGuide({ page }: { page: keyof typeof GUIDES }) {
  const { t } = useTranslation();
  const guide: Guide = GUIDES[page];
  return (
    <PageGuide
      buttonLabel={t(guide.buttonLabel)}
      eyebrow={t(guide.eyebrow)}
      title={t(guide.title)}
      description={t(guide.description)}
      sectionHeading={t(guide.sectionHeading)}
      sections={guide.sections.map((section) => ({ title: t(section.title), description: t(section.description) }))}
      illustration={guide.illustration}
      footer={guide.footerHref
        ? <Link href={guide.footerHref} className="font-semibold text-green-200 underline underline-offset-2">{t(guide.footer)}</Link>
        : t(guide.footer)}
    />
  );
}

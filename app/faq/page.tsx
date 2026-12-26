import type { Metadata } from "next";
import Link from "next/link";
import PublicPageNavigation from "@/app/components/PublicPageNavigation";
import TranslatedText from "@/app/components/TranslatedText";

export const metadata: Metadata = {
  title: "Batchlogg FAQ",
  description: "Answers to common questions about Batchlogg, brewing tools, accounts, subscriptions, and refunds.",
  alternates: { canonical: "/faq" },
};

const topics = [
  {
    id: "getting-started",
    title: "Getting started",
    questions: [
      {
        question: "What is Batchlogg, and who is it for?",
        answers: ["Batchlogg is a brewing workspace for planning recipes, tracking batches, managing ingredients, and learning from your results. It is for brewers of all experience levels."],
        links: [{ href: "/about", label: "About Batchlogg" }],
      },
      {
        question: "How do I create and track my first batch?",
        answers: ["Add a vessel on your dashboard and open it to start a batch. Choose a batch type and enter its details. You can then add measurements and notes as it progresses."],
        links: [{ href: "/dashboard", label: "Dashboard" }],
      },
      {
        question: "Can I use Batchlogg on my phone or computer?",
        answers: ["Yes. Use Batchlogg in a browser on your phone or computer, add it to your phone’s home screen, or download the Windows or macOS desktop app. The desktop app requires an internet connection."],
        links: [
          { href: "/install", label: "Phone installation guide" },
          { href: "/download-app", label: "Download desktop app" },
        ],
      },
    ],
  },
  {
    id: "brewing",
    title: "Brewing and sharing",
    questions: [
      {
        question: "How do I create or find a recipe?",
        answers: ["Create a recipe in My recipes, or browse recipes shared by other members in the public recipe directory."],
        links: [{ href: "/my-recipes", label: "My recipes" }, { href: "/recipes", label: "Recipes" }],
      },
      {
        question: "Can I export my recipes?",
        answers: ["Open a recipe in My recipes and export it as JSON, CSV, or BeerJSON. BeerXML export is available for beer and braggot recipes. Recipe export is available on every plan."],
        links: [{ href: "/my-recipes", label: "My recipes" }],
      },
      {
        question: "Can I import recipes from another brewing app?",
        answers: ["Open My recipes and choose Import a recipe. You can import BeerXML or BeerJSON files. CSV imports must use Batchlogg recipe export columns. Imported recipes are private, and plan limits apply."],
        links: [{ href: "/my-recipes", label: "My recipes" }],
      },
      {
        question: "How do I manage my ingredients and inventory?",
        answers: ["Open Inventory to add and organize your ingredients and supplies and keep track of what you have."],
        links: [{ href: "/inventory", label: "Inventory" }],
      },
      {
        question: "How do I plan a brew?",
        answers: ["Open My recipes and choose Plan brew on a recipe. Pick a date and a volume, and a vessel if you like. The vessel is then shown as reserved on your dashboard. If you use inventory when creating batches, the ingredients are reserved and you can see what is missing. Choose Start batch on the planned brew when it is time to brew. The free plan includes one planned brew at a time."],
        links: [{ href: "/my-recipes", label: "My recipes" }, { href: "/calendar", label: "Calendar" }],
      },
      {
        question: "Can I brew a different volume than the recipe?",
        answers: ["Yes. Choose the volume when you start a batch from a recipe, plan a brew or add a recipe to your shopping list. Malt, hops and other main ingredients follow the volume. Yeast and additives keep the amounts in the recipe, so check them yourself. The recipe must have a volume, and the saved recipe is not changed."],
        links: [{ href: "/my-recipes", label: "My recipes" }, { href: "/shopping-list", label: "Shopping list" }],
      },
      {
        question: "How do I track ingredients used in a batch?",
        answers: ["Enable Use inventory when creating batches in Settings. Add your ingredients to Inventory, then select the items and amounts when creating a batch. Selected amounts are deducted from your stock. Dry hops for beer are reserved, and deducted when you check them off on the batch."],
        links: [{ href: "/settings#notifications", label: "Settings" }, { href: "/inventory", label: "Inventory" }, { href: "/dashboard", label: "Dashboard" }],
      },
      {
        question: "How do I add gravity readings to a batch?",
        answers: ["Open an active batch from your dashboard. Expand Gravity & temperature, enter a gravity, a temperature, or both, and choose Save reading. Readings are available on every plan. The graph and current ABV are Premium features."],
        links: [{ href: "/dashboard", label: "Dashboard" }, { href: "/premium", label: "View plans and billing" }],
      },
      {
        question: "How do I set reminders for a batch?",
        answers: ["Open an active batch from your dashboard and expand Reminders. Choose a date and time, enter what you want to be reminded about, and select Set reminder."],
        links: [{ href: "/dashboard", label: "Dashboard" }],
      },
      {
        question: "How do I finish and bottle a batch?",
        answers: ["Open the active batch from your dashboard and expand Finish & Bottle. Enter the final gravity, finished volume, and storage method, then choose Finish & Bottle. You can find the finished batch in Batch history."],
        links: [{ href: "/dashboard", label: "Dashboard" }, { href: "/batch-history", label: "Batch history" }],
      },
      {
        question: "Where can I write tasting notes?",
        answers: ["Open a finished batch in Batch history or its results page and choose Add tasting note. In the Taproom you can add one under a keg that is linked to a batch. Each note has a date, so you can follow how the taste changes, and you can edit or delete it later. Open the recipe to compare the notes from all its batches. Only you can see them, except the note written when finishing the batch if you choose to share it."],
        links: [{ href: "/batch-history", label: "Batch history" }, { href: "/taproom", label: "Taproom" }],
      },
      {
        question: "How does the brew calendar work?",
        answers: ["The calendar shows batch milestones and reminders. The free plan includes an agenda for the upcoming seven days. Premium adds a full calendar and calendar export."],
        links: [{ href: "/calendar", label: "Brew calendar" }, { href: "/premium", label: "View plans and billing" }],
      },
      {
        question: "How do I use the shopping list?",
        answers: ["With Premium, open the shopping list to add items yourself or add all ingredients from a saved recipe. Change the volume before you add a recipe, and the amounts follow. Select Subtract what I have in inventory to see only what you need to buy. Check items off as you shop."],
        links: [{ href: "/shopping-list", label: "Shopping list" }, { href: "/premium", label: "View plans and billing" }],
      },
      {
        question: "What are brewing insights?",
        answers: ["Brewing insights show private trends from your logged batches so you can review and learn from your results. This is a Premium feature."],
        links: [{ href: "/brew-insights", label: "Brewing insights" }, { href: "/premium", label: "View plans and billing" }],
      },
      {
        question: "Can I share recipes or batches with other members?",
        answers: ["You can choose to make recipes public and share vessels with friends. Public recipes are listed when your profile is public. Shared vessels let members collaborate on a batch."],
        links: [{ href: "/my-recipes", label: "My recipes" }, { href: "/dashboard", label: "Dashboard" }],
      },
      {
        question: "How do shared vessels work?",
        answers: ["With Premium, open a vessel with an active batch and choose Share vessel with friends under Vessel settings, at the bottom of the page. Friends can work with the batch, and add notes and gravity readings. Only the vessel owner can start or cancel a batch, manage sharing or delete the vessel. Friends are removed from the vessel when the batch is finished or cancelled."],
        links: [{ href: "/dashboard", label: "Dashboard" }, { href: "/premium", label: "View plans and billing" }],
      },
    ],
  },
  {
    id: "premium",
    title: "Premium and refunds",
    questions: [
      {
        question: "What’s included in the free plan versus Premium?",
        answers: ["The free plan includes brewing tools, recipes, and up to two vessels. Premium adds room for more vessels, custom menu shortcuts, shopping lists, recipe history, brewing insights, and collaboration tools. See the Premium page for details and pricing."],
        links: [{ href: "/premium", label: "View plans and billing" }],
      },
      {
        question: "How do I cancel Premium?",
        answers: ["Open the Premium page to cancel through Stripe. Cancellation timing depends on your subscription and Stripe settings. Cancellation does not automatically refund a payment."],
        links: [{ href: "/premium", label: "View plans and billing" }],
      },
      {
        question: "What happens to my data if I cancel Premium?",
        answers: ["Your saved vessels, batches, and recipes are not deleted when your subscription ends. If your account returns to the free plan, its limits apply and Premium features are no longer available. You cannot add more vessels or recipes while you are at or above the free limit."],
        links: [{ href: "/premium", label: "View plans and billing" }, { href: "/dashboard", label: "Dashboard" }, { href: "/my-recipes", label: "My recipes" }],
      },
      {
        question: "When does my Premium subscription renew?",
        answers: ["Open the Premium page and choose Manage subscription to review your subscription and billing details in Stripe. Your next billing date depends on your subscription."],
        links: [{ href: "/premium", label: "View plans and billing" }],
      },
      {
        question: "How do I request a refund?",
        answers: [
          "Open the Premium page and select the payment and reason for your refund request. If your payment is missing, contact us through Settings.",
          "Refund requests are reviewed case by case. Applicable consumer rights are not affected.",
          "Requesting a refund does not cancel your subscription. Cancel separately to stop future renewals.",
        ],
        links: [{ href: "/premium", label: "View plans and billing" }, { href: "/settings", label: "Settings" }],
      },
      {
        question: "How can I track a refund request?",
        answers: ["Your request status appears on the Premium page. We also send a notification in Batchlogg when it changes, and an email when email notifications are enabled."],
        links: [{ href: "/premium", label: "View plans and billing" }],
      },
    ],
  },
  {
    id: "account",
    title: "Account and support",
    questions: [
      {
        question: "Who can see my recipes and profile?",
        answers: ["Recipes are private unless you make them public in My recipes. Public recipes are listed when your profile is public. You can change profile visibility in My Account or Settings. Friends can access private profiles."],
        links: [{ href: "/my-recipes", label: "My recipes" }, { href: "/my-account", label: "My Account" }, { href: "/settings#sharing-privacy", label: "Settings" }],
      },
      {
        question: "Can I change the language or appearance of Batchlogg?",
        answers: ["Yes. Open Settings to choose your language and site accent color."],
        links: [{ href: "/settings", label: "Settings" }],
      },
      {
        question: "How do I change measurement units?",
        answers: ["Open Settings and choose metric or imperial units under Units. Your choice changes how volumes and weights are displayed."],
        links: [{ href: "/settings#appearance-units", label: "Settings" }],
      },
      {
        question: "How can I customize the navigation menu?",
        answers: ["With Premium, you can choose which six pages sit at the top of your menu and hide pages you don’t use. Open the menu and select Edit menu at the bottom. Without Premium, your current menu stays as it is, but you can’t change it."],
        links: [
          { href: "/menu-customization", label: "Edit menu" },
          { href: "/premium", label: "Explore Premium" },
        ],
      },
      {
        question: "How do I manage friend requests and messages?",
        answers: ["Open Friends to find brewers, manage requests, and control whether you accept new requests. Open Messages to view private conversations with accepted friends."],
        links: [{ href: "/community/friends", label: "Friends" }, { href: "/community/messages", label: "Messages" }],
      },
      {
        question: "Can I export my account data?",
        answers: ["Open Settings and choose Download my data under Your data. The ZIP archive contains account data and personal images. Some information is not included, such as passwords, forum posts, and friendships. See Settings for the full details."],
        links: [{ href: "/settings#data", label: "Settings" }],
      },
      {
        question: "How do I reset my password?",
        answers: ["Open the password reset page and enter your account email. Follow the reset link sent to that address."],
        links: [{ href: "/auth/forgot", label: "Reset password" }],
      },
      {
        question: "How do I delete my account and data?",
        answers: ["In Settings, choose Delete my account and confirm with your password. Deletion is permanent, and a paid subscription ends right away."],
        links: [{ href: "/settings", label: "Settings" }, { href: "/premium", label: "View plans and billing" }],
      },
      {
        question: "How can I contact support or suggest a feature?",
        answers: ["Visit the Contact page to send feedback or report a problem. You can also use Feedback in Settings."],
        links: [{ href: "/contact", label: "Contact" }, { href: "/settings", label: "Settings" }],
      },
    ],
  },
];

export default function FAQPage() {
  return (
    <main className="flex min-h-screen justify-center px-4 py-12 text-white sm:px-6">
      <article className="h-fit w-full max-w-3xl rounded-2xl border border-white/10 bg-zinc-950/90 p-5 shadow-xl backdrop-blur-md sm:p-8">
        <PublicPageNavigation current="faq" />
        <header className="mx-auto max-w-2xl pb-8 pt-3 text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-green-200/65">
            <TranslatedText text="Help center" />
          </p>
          <h1 className="mt-3 text-3xl font-bold tracking-tight text-green-300 sm:text-4xl">
            <TranslatedText text="Frequently asked questions" />
          </h1>
          <p className="mt-4 text-sm leading-6 text-white/65 sm:text-base">
            <TranslatedText text="Find answers about brewing, your account, and Premium. Choose a topic or open a question below." />
          </p>
        </header>

        <h2 id="faq-topics-heading" className="mb-3 text-xs font-semibold uppercase tracking-[0.16em] text-white/50">
          <TranslatedText text="Browse by topic" />
        </h2>
        <nav aria-labelledby="faq-topics-heading" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {topics.map((topic) => (
            <a key={topic.id} href={`#${topic.id}`} className="flex min-h-12 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-center text-sm font-medium text-white/75 transition hover:border-green-300/30 hover:bg-green-300/[0.06] hover:text-green-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-300">
              <TranslatedText text={topic.title} />
            </a>
          ))}
        </nav>

        <div className="mt-10 space-y-10">
          {topics.map((topic) => (
            <section key={topic.id} id={topic.id} aria-labelledby={`${topic.id}-heading`} className="scroll-mt-6">
              <h2 id={`${topic.id}-heading`} className="mb-4 text-lg font-semibold text-green-200">
                <TranslatedText text={topic.title} />
              </h2>
              <div className="space-y-2">
                {topic.questions.map((item) => (
                  <details key={item.question} className="group rounded-xl border border-white/10 bg-white/[0.035] open:border-green-300/20 open:bg-white/[0.06]">
                    <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 rounded-xl px-4 py-4 text-sm font-semibold text-white/90 transition hover:text-green-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-300 sm:px-5 sm:text-base [&::-webkit-details-marker]:hidden">
                      <span><TranslatedText text={item.question} /></span>
                      <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-5 w-5 shrink-0 text-green-200/70 transition-transform group-open:rotate-180">
                        <path d="m5 7.5 5 5 5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </summary>
                    <div className="space-y-3 px-4 pb-5 text-sm leading-6 text-white/70 sm:px-5">
                      {item.answers.map((answer) => <p key={answer}><TranslatedText text={answer} /></p>)}
                      <div className="flex flex-wrap gap-2 pt-1">
                        {item.links.map((link) => (
                          <Link key={link.href} href={link.href} className="inline-flex min-h-10 items-center rounded-lg border border-green-300/20 bg-green-300/[0.07] px-3 py-2 text-sm font-semibold text-green-200 transition hover:bg-green-300/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-300">
                            <TranslatedText text={link.label} />
                            <span aria-hidden="true" className="ml-2">→</span>
                          </Link>
                        ))}
                      </div>
                    </div>
                  </details>
                ))}
              </div>
            </section>
          ))}
        </div>
      </article>
    </main>
  );
}

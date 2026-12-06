// The welcome tour: a few slides, each with a picture, shown to somebody the
// first time they sign in and again whenever they ask from their profile. Each
// kind of login gets only what it will use, and a part of the product the
// company has switched off is left out.
//
// The pictures are taken from the made-up demo company by
// scripts/marketing/tour.mjs, into public/tour/. Each slide's picture is named
// after it. Keep the words true to what the pages really do.

import type { Modules } from "@/lib/onboarding";

export type TourRole = "ADMIN" | "OFFICE" | "CLEANER" | "LINEN";

export type TourSlide = {
  title: string;
  text: string;
  // File name in public/tour, without the ending.
  image: string;
  // The picture in words, for anyone who cannot see it.
  alt: string;
};

// "phone" pictures are tall (taken at a phone's width), "screen" ones wide.
export type TourShape = "phone" | "screen";

export const TOUR_SHAPE: Record<TourRole, TourShape> = {
  ADMIN: "screen",
  OFFICE: "screen",
  CLEANER: "phone",
  LINEN: "phone",
};

function officeSlides(admin: boolean, modules: Modules): TourSlide[] {
  return [
    {
      title: "Your week at a glance",
      text: "The home page shows the numbers that matter and every clean this week. Tap any of them to open it.",
      image: "office-home",
      alt: "The home page, with totals along the top and this week's cleans underneath.",
    },
    {
      title: "Everything about a property",
      text: "Open Properties to add a place and keep its address, access codes, cleaning checklist and photos together.",
      image: "office-property",
      alt: "A property page showing how to get in and the property's details.",
    },
    {
      title: "See only what you look after",
      text: "On Properties, make your own list of places and the main pages show just those. Nobody else's view changes.",
      image: "office-list",
      alt: "A list of properties with boxes to tick the ones to see.",
    },
    {
      title: "Book and assign cleans",
      text: "Under Turnovers, add a clean, choose the property, date and cleaner, and follow it from not started to complete.",
      image: "office-cleans",
      alt: "The list of cleans, each showing its property, cleaner and status.",
    },
    {
      title: "Know who is free",
      text: "The Calendar tab shows each day's cleans, and the days your cleaners have said they cannot work.",
      image: "office-calendar",
      alt: "A month calendar with cleans and unavailable cleaners marked on it.",
    },
    ...(modules.stock
      ? [
          {
            title: "Stock before it runs out",
            text: "Cleaners record what is left on each visit. The Stock tab shows which properties need topping up.",
            image: "office-stock",
            alt: "The stock page listing items that are running low at each property.",
          },
        ]
      : []),
    {
      title: "Tasks for the team",
      text: "Under Operations, create a task, give it to someone and set a date. Type @ in an update to get a colleague's attention.",
      image: "office-tasks",
      alt: "The task list, showing who each task is with and when it is due.",
    },
    {
      title: "Health and safety dates",
      text: "Record certificates and checks on each property. Anything due or overdue is gathered on the Health & safety tab.",
      image: "office-safety",
      alt: "The health and safety page listing checks that are overdue or due soon.",
    },
    ...(admin
      ? [
          {
            title: "Invite your team",
            text: "Go to Operations, then People, to add cleaners and office staff. Send each their invite link and they choose their own password.",
            image: "office-people",
            alt: "The People page, with the form for adding a team member.",
          },
        ]
      : []),
  ];
}

function cleanerSlides(modules: Modules): TourSlide[] {
  return [
    {
      title: "Your cleans",
      text: "My cleans lists the work given to you, soonest first. Tap one to open it.",
      image: "cleaner-home",
      alt: "The My cleans list on a phone.",
    },
    {
      title: "Before you set off",
      text: "Open the clean and confirm what time you will arrive. The way in and any instructions are there too.",
      image: "cleaner-arrival",
      alt: "A clean, with the box for confirming an arrival time and the access details.",
    },
    {
      title: "Check in when you arrive",
      text: "Say how many of you are cleaning, then tap I've arrived. The app then takes you through the visit one step at a time.",
      image: "cleaner-check-in",
      alt: "The number of people cleaning and the check in button.",
    },
    {
      title: "Photos when you finish",
      text: "Once you have finished, take photos of the result. If you find the place in a bad state or something damaged, photograph it first and report it.",
      image: "cleaner-photos",
      alt: "The step asking for photos of the finished clean.",
    },
    ...(modules.stock
      ? [
          {
            title: "Quick stock count",
            text: "Look at each item and tap how much is left. The items come in the order you would walk past them.",
            image: "cleaner-stock",
            alt: "A stock item with buttons for how much is left.",
          },
        ]
      : []),
    {
      title: "Spotted a problem?",
      text: "Open Report a problem at any point in a clean, say what is wrong and add a photo. The office is told.",
      image: "cleaner-problem",
      alt: "The form for reporting a problem.",
    },
    {
      title: "Days you cannot work",
      text: "In the Calendar, tap a day and then Block this day, so the office knows.",
      image: "cleaner-calendar",
      alt: "The cleaner's calendar with the button for blocking a day.",
    },
    {
      title: "Hear about changes",
      text: "The bell shows what has changed on your cleans. On that page you can turn on alerts. On an iPhone, add the app to your home screen first.",
      image: "cleaner-alerts",
      alt: "The notifications page listing changes to cleans.",
    },
  ];
}

function linenSlides(): TourSlide[] {
  return [
    {
      title: "Your delivery schedule",
      text: "Each day lists the properties needing linen, how long each clean should take and when the linen should be there.",
      image: "linen-schedule",
      alt: "A week of linen deliveries on a phone.",
    },
    {
      title: "Say when you will arrive",
      text: "At each stop you can choose your arrival time within the window shown.",
      image: "linen-arrival",
      alt: "A delivery stop with the box for choosing an arrival time.",
    },
    {
      title: "Flag a problem",
      text: "If something is wrong at a stop, report it there and the office is told.",
      image: "linen-problem",
      alt: "A delivery stop with the form for reporting a problem.",
    },
    {
      title: "Hear about changes",
      text: "The bell tells you when a clean is moved or cancelled. On that page you can turn on alerts. On an iPhone, add the app to your home screen first.",
      image: "linen-alerts",
      alt: "The alerts page listing changes to the delivery schedule.",
    },
  ];
}

export function tourSlides(role: TourRole, modules: Modules): TourSlide[] {
  if (role === "CLEANER") return cleanerSlides(modules);
  if (role === "LINEN") return linenSlides();
  return officeSlides(role === "ADMIN", modules);
}

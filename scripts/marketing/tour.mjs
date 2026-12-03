// Takes the pictures for the welcome tour (src/lib/tour.ts) from the running
// app, signed in to the made-up company, and puts them in public/tour/.
//
//   npm run dev -- -p 3100                       (in another window)
//   npx tsx scripts/marketing/demo-data.ts --tour
//   node scripts/marketing/tour.mjs
//   npx tsx scripts/marketing/demo-data.ts --remove
//
// Take them again after a page they show has changed. Give picture names to
// retake only those: node scripts/marketing/tour.mjs office-home cleaner-stock
import { mkdir } from "fs/promises";
import path from "path";
import sharp from "sharp";
import { demoPassword, launch, sleep } from "./browser.mjs";

const OUT = path.join(process.cwd(), "public", "tour");
const ONLY = process.argv.slice(2);

// Both frames match the ones in src/components/Tour.tsx.
const PHONE = { width: 390, height: 460, mobile: true, scale: 2 };
const WIDE = { width: 800, height: 500, mobile: false, scale: 1.5 };

// Scrolls so the first element of this kind containing the words sits just
// under the top of the picture.
const to = (selector, words, gap = 16) => `(() => {
  const found = [...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => e.textContent.trim().startsWith(${JSON.stringify(words)}));
  if (!found) return false;
  window.scrollTo(0, found.getBoundingClientRect().top + window.scrollY - ${gap});
  return true;
})()`;

const press = (words) => `(() => {
  const found = [...document.querySelectorAll("button, summary")].find((e) => e.textContent.trim().startsWith(${JSON.stringify(words)}));
  found?.click();
  return !!found;
})()`;

// Each picture: its name, the page, and what to do there first. "bar" keeps the
// top bar in, for the pictures that introduce the app.
// The first two boxes ticked, so "My list" shows what choosing looks like.
const tickTwo = `(() => {
  const boxes = [...document.querySelectorAll("main input[type=checkbox]")].slice(0, 2);
  boxes.forEach((b) => b.click());
  return boxes.length > 0;
})()`;

// A day later this week with nothing on it, where there is a button to block it.
const free = new Date();
free.setDate(free.getDate() + 2);
const freeMonth = `${free.getFullYear()}-${String(free.getMonth() + 1).padStart(2, "0")}`;
const freeDay = `${freeMonth}-${String(free.getDate()).padStart(2, "0")}`;

const OFFICE = [
  { name: "office-home", url: "/admin" },
  { name: "office-property", url: "/admin/properties/showcase-riverside" },
  { name: "office-list", url: "/admin/properties/mine", steps: [tickTwo] },
  { name: "office-cleans", url: "/admin/cleans" },
  { name: "office-calendar", url: "/admin/cleans/calendar" },
  { name: "office-stock", url: "/admin/stock" },
  { name: "office-tasks", url: "/admin/team/tasks" },
  { name: "office-safety", url: "/admin/safety" },
  { name: "office-people", url: "/admin/team", steps: [press("+ Add team member")] },
];

const PRIYA = [
  { name: "cleaner-home", url: "/cleaner", bar: true },
  { name: "cleaner-arrival", url: "/cleaner/cleans/showcase-c4" },
  { name: "cleaner-check-in", url: "/cleaner/cleans/showcase-c4", steps: [to("h2", "How many of you", 110)] },
  { name: "cleaner-calendar", url: `/cleaner/calendar?month=${freeMonth}&day=${freeDay}`, steps: [to("button", "Block this day", 408)] },
  { name: "cleaner-alerts", url: "/cleaner/notifications", bar: true, steps: [to("h1", "Notifications", 76)] },
];

const MARCUS = [
  { name: "cleaner-photos", url: "/cleaner/cleans/showcase-tour-photos", steps: [to("p", "Checked in", 60)] },
  { name: "cleaner-stock", url: "/cleaner/cleans/showcase-tour-stock", steps: [to("p", "Just you", 12)] },
  { name: "cleaner-problem", url: "/cleaner/cleans/showcase-tour-photos", steps: [press("Report a problem"), to("summary", "Report a problem")] },
];

const LINEN = [
  { name: "linen-schedule", url: "/linen", bar: true },
  { name: "linen-arrival", url: "/linen", steps: [to("ol > li", "", 12)] },
  { name: "linen-problem", url: "/linen", steps: [press("Flag a problem"), to("button", "Cancel", 380)] },
  { name: "linen-alerts", url: "/linen/notifications", bar: true, steps: [to("h1", "Notifications", 76)] },
];

const SESSIONS = [
  ["showcase.admin@evostays.test", OFFICE, [["", PHONE], ["-wide", WIDE]]],
  ["showcase.priya@evostays.test", PRIYA, [["", PHONE]]],
  ["showcase.marcus@evostays.test", MARCUS, [["", PHONE]]],
  ["showcase.linen@evostays.test", LINEN, [["", PHONE]]],
];

await mkdir(OUT, { recursive: true });
const password = await demoPassword();
const browser = await launch(9334);
try {
  for (const [email, shots, views] of SESSIONS) {
    const wanted = shots.filter((s) => ONLY.length === 0 || ONLY.includes(s.name));
    if (wanted.length === 0) continue;
    await browser.setView(PHONE);
    await browser.signIn(email, password);
    for (const [ending, view] of views) {
      await browser.setView(view);
      for (const shot of wanted) {
        await browser.open(shot.url, 2000);
        if (!shot.bar) {
          await browser.run(`(() => {
            const style = document.createElement("style");
            style.textContent = "header{display:none!important} main{padding-top:1.25rem!important}";
            document.head.appendChild(style);
            window.scrollTo(0, 0);
          })()`);
        }
        for (const step of shot.steps ?? []) {
          if (!(await browser.run(step))) console.warn(`  ${shot.name}: nothing to press or scroll to`);
          await sleep(900);
        }
        await browser.tidy();
        await sleep(500);
        const file = path.join(OUT, `${shot.name}${ending}.webp`);
        await sharp(await browser.shot()).webp({ quality: 82 }).toFile(file);
        console.log(path.basename(file));
      }
    }
  }
} finally {
  await browser.close();
}

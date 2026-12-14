/**
 * The retreat weekend's tentative schedule, as it was posted in the channel,
 * for its page (pages/unlisted/retreat.astro) and that page's forecast
 * (pages/api/retreat-forecast.ts), which is the weather over its place.
 *
 * Times are written as the schedule writes them; each reading counts from or
 * to that day's crossing (lib/agenda.ts). To change the plan, change it here.
 */
import type { Agenda } from "@/lib/agenda";

export const RETREAT: Agenda = {
  // The Airbnb on Sherman Avenue NW.
  place: { latitude: 38.92503, longitude: -77.02442 },
  timeZone: "America/New_York",
  days: [
    {
      date: "2026-12-11",
      items: [
        {
          kind: "milestone",
          title: "Norm, Yatú & Corey land",
          at: "0:45 tilset",
          when: "by ~0:45 tilset",
        },
        {
          kind: "span",
          title: "Check in at the Airbnb",
          from: "0:45 tilset",
          to: "2:13 pastset",
          when: "after 0:45 tilset",
          notes: [
            "Drop off gear, meet, and plan the walk over to dinner",
            "Order groceries, or walk to get them?",
            "Printed Primer passed out to everyone",
          ],
        },
        {
          kind: "milestone",
          title: "Melissa lands at DCA",
          at: "1:12 pastset",
        },
        {
          kind: "span",
          title: "Arrival dinner at Aaron & Josh's",
          from: "2:13 pastset",
          to: "4:58 pastset",
          when: "2:13 – ~4:58 pastset",
          notes: [
            "At their home, 1909 13th St NW, in place of the China Chilcano reservation",
            "Home-cooked: tell Aaron & Josh about any dietary restrictions",
          ],
        },
        {
          kind: "span",
          title: "Walk, talk, wander",
          from: "4:58 pastset",
          to: "7:12 pastset",
          when: "after dinner",
          tentative: true,
          notes: ["Around DC and the Mall, down to the Potomac?"],
        },
        {
          kind: "span",
          title: "Home to bed",
          from: "7:12 pastset",
          to: "sunrise",
          when: "from 7:12 pastset",
          rest: true,
        },
      ],
    },
    {
      date: "2026-12-12",
      items: [
        {
          kind: "span",
          title: "Morning",
          from: "sunrise",
          to: "2:42 pastrise",
          notes: ["1-1s, breakfast (self serve), coffee"],
        },
        {
          kind: "span",
          title: "First session",
          from: "2:42 pastrise",
          to: "solar noon",
          notes: [
            "Welcome, the Primer, why we are here",
            "The day's sessions, and how we hold the time container for the weekend",
          ],
        },
        {
          kind: "span",
          title: "Communal lunch at the house",
          from: "solar noon",
          to: "3:46 tilset",
        },
        {
          kind: "span",
          title: "Mini-sessions",
          from: "3:46 tilset",
          to: "1:46 tilset",
          parts: [
            { title: "Call Diane (?), intro both ways", minutes: 20 },
            { title: "Research", minutes: 40 },
            { title: "Software", minutes: 20 },
            { title: "Aesthetics / Design / ID", minutes: 20 },
            { title: "Conference", minutes: 20 },
          ],
          notes: [
            "These feed into the main sessions (Granola to Pari and back?)",
            "A ~1 hr field trip may fit into the afternoon; the idea's coming Thursday",
          ],
        },
        {
          kind: "span",
          title: "Workshop session #1",
          from: "1:30 tilset",
          to: "0:25 tilset",
          notes: ["Grammar of Paragonday", "Call Diane again?"],
        },
        {
          kind: "span",
          title: "Sunset at the Lincoln Memorial",
          from: "0:25 tilset",
          to: "0:30 pastset",
        },
        {
          kind: "span",
          title: "Dinner at Busboys & Poets",
          from: "0:30 pastset",
          to: "2:15 pastset",
          notes: [
            "2021 14th St NW, by the Green Line to U Street",
            "Not too heavy, with the second session after",
          ],
        },
        {
          kind: "span",
          title: "Workshop session #2",
          from: "2:15 pastset",
          to: "4:33 pastset",
          notes: [
            "Commitments, Time Design for 2027 Q1–Q2, what is our process of discovery and…",
            "Call Diane again?",
          ],
        },
        {
          kind: "span",
          title: "1-1s, tinkering, hardware, walks, wildin' out",
          from: "4:45 pastset",
          to: "7:12 pastset",
        },
      ],
    },
    {
      date: "2026-12-13",
      items: [
        {
          kind: "span",
          title: "Sunrise at Cardozo High School?",
          from: "0:50 tilrise",
          to: "0:45 pastrise",
          tentative: true,
          notes: [
            "The vista over the city from 1248 Florida Ave NW, a short walk from the house",
            "Or Saturday morning instead",
          ],
        },
        {
          kind: "span",
          title: "Micro lightning sessions over breakfast?",
          from: "1:00 pastrise",
          to: "3:00 pastrise",
          tentative: true,
        },
        {
          kind: "span",
          title: "Pack up",
          from: "3:00 pastrise",
          to: "3:31 pastrise",
        },
        {
          kind: "milestone",
          title: "Check out",
          at: "3:31 pastrise",
          when: "by 3:31 pastrise",
        },
        {
          kind: "span",
          title: "Field trip",
          from: "3:31 pastrise",
          to: null,
          when: "after check-out",
          tentative: true,
          notes: ["Depending on when people leave"],
        },
      ],
    },
  ],
};

/**
 * The retreat weekend's schedule, as the team's own retreat page lays it out
 * (Paragonday's "DC Retreat"), for its page (pages/unlisted/retreat.astro)
 * and that page's forecast (pages/api/retreat-forecast.ts), which is the
 * weather over its place.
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
          title: "Check in to the Airbnb",
          from: "0:45 tilset",
          to: "1:12 pastset",
          when: "after 0:45 tilset",
          notes: [
            "Drop off gear, meet, and make our way to Aaron's",
            "Bags can stay at Aaron's during dinner if you'd rather go straight there",
            "Groceries for the weekend come by delivery, so no store run",
            "Diane may join too; she is still deciding",
          ],
          link: {
            label: "Airbnb listing",
            href: "https://www.airbnb.com/l/tC4ihwQr?s=67&unique_share_id=c5c3d8bf-0f47-43be-9c77-a60321a91b79",
          },
        },
        {
          kind: "milestone",
          title: "Melissa lands at DCA",
          at: "1:12 pastset",
        },
        {
          kind: "span",
          title: "Dinner at AZL's (Aaron Z. Lewis) house",
          lead: "Hosted by Aaron & Josh",
          from: "2:13 pastset",
          to: "4:58 pastset",
          when: "2:13 – ~4:58 pastset",
          place: { address: "1909 13th St NW, Washington, DC" },
          notes: [
            "We cook together",
            "Toward the end, at the table: the Opener. A few words, introductory questions and intentions, Printed Primers passed out, the weekend's materials brought out",
          ],
        },
        {
          kind: "span",
          title: "Walk, talk, wander under twilight",
          from: "4:58 pastset",
          to: "7:12 pastset",
          when: "after dinner",
          tentative: true,
          notes: ["Around DC and the Mall, to the Potomac?"],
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
        /* The hill is the sunrise itself, and the walk sets off from it:
           a minute's span keeps the two apart, as spans must be, and the
           card stretches its row to fit. */
        {
          kind: "span",
          title: "Sunrise walk up the big hill",
          lead: "Aaron & James",
          from: "sunrise",
          to: "0:01 pastrise",
          when: "sunrise",
          place: { address: "1248 Florida Ave NW, Washington, DC" },
          notes: [
            "The hill at Cardozo High School, between the Airbnb and Aaron's: Aaron's favorite view in the city, the biggest sky",
            "The opener spark for the day",
            "Meeting time to come",
          ],
        },
        {
          kind: "span",
          title: "Clock Tower Walk",
          lead: "Aaron & James",
          from: "0:01 pastrise",
          to: "1:30 pastrise",
          when: "0:00 – ~1:30 pastrise",
          notes: [
            "A pilgrimage around the territory, about 90 minutes, on a loop James mapped",
            "The neighborhood's public clocks, many on its historic institutions",
            "Ways of being in time, telling time, sharing time, demonstrating time, broadcasting time",
            "Easy pace, room for quiet. Ends at a breakfast spot; we bring food back",
            "The walk is a session of its own: Aaron and James bring prompts, and what comes up carries into breakfast and Session 1",
          ],
        },
        {
          kind: "span",
          title: "Breakfast at the Airbnb",
          from: "1:45 pastrise",
          to: "2:42 pastrise",
          when: "~1:45 – 2:42 pastrise",
          notes: ["Coffee, 1-1s"],
        },
        {
          kind: "span",
          title: "First session",
          lead: "Norm, Yatú & Melissa",
          from: "2:42 pastrise",
          to: "4:27 pastrise",
          notes: [
            "Welcome, why we are here",
            "How we hold the time: hourglass flips, not small boxes",
            "Session 1: Conference, one full flip",
          ],
        },
        {
          kind: "span",
          title: "Lunch at the house",
          from: "4:27 pastrise",
          to: "3:31 tilset",
          notes: [
            "Around solar noon",
            "Aaron steps out for a planning meeting (about 90 minutes) and swings back right after",
          ],
        },
        {
          kind: "span",
          title: "Session 2: System",
          lead: "Norm, Yatú & Melissa",
          from: "3:31 tilset",
          to: "2:15 tilset",
          notes: [
            "One full flip",
            "Grammar of Paragonday and the language around Horizon Time",
            "The Primer, guides and onboarding: what is missing",
            "Role-play what a guide would need, e.g. for a retreat center",
            "Language is the original augmented reality (Aaron)",
          ],
        },
        {
          kind: "span",
          title: "Session 3: Conference",
          lead: "Norm, Yatú & Melissa",
          from: "2:00 tilset",
          to: "0:45 tilset",
          notes: [
            "One full flip",
            "Strategy for the year: commitments, Time Design for 2027 Q1–Q2",
            "Building the audience: education, then stories, then the conference",
          ],
        },
        {
          kind: "span",
          title: "Uber XL to the Lincoln Memorial",
          from: "0:45 tilset",
          to: "0:05 tilset",
          when: "0:45 tilset",
          notes: [
            "Under 15 minutes; we allow 30",
            "The ride is part of the program, not a break",
          ],
        },
        {
          kind: "span",
          title: "Sunset at the Lincoln Memorial",
          from: "sunset",
          to: "0:10 pastset",
          when: "sunset",
          place: { address: "Lincoln Memorial, Washington, DC" },
          notes: [
            "From the neighborly to the monumental: Friday and Saturday morning are residential DC, the sunset is the capital",
          ],
        },
        {
          kind: "span",
          title: "Walk back and talk",
          from: "0:10 pastset",
          to: "1:00 pastset",
          when: "after sunset",
        },
        {
          kind: "span",
          title: "Dinner and Cabaret at the Airbnb",
          lead: "Melissa leads the Cabaret",
          from: "1:00 pastset",
          to: "4:33 pastset",
          when: "~1:00 – 4:33 pastset",
          notes: [
            "We cook together; cabaret prep happens while dinner is made (about 30 minutes)",
            "Dinner theater: about an hour of play, remixing the last 24 hours through comedy",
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
          title: "Sunrise expedition",
          from: "0:50 tilrise",
          to: "0:45 pastrise",
          tentative: true,
          notes: [
            "A fire? A closing ceremony that bookends Saturday's pilgrimage",
          ],
        },
        {
          kind: "span",
          title: "Micro lightning sessions over breakfast",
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
          title: "Leave for Mass",
          from: "solar noon",
          to: "4:16 tilset",
          when: "~solar noon",
        },
        {
          kind: "span",
          title: "Gospel choir Mass",
          from: "4:16 tilset",
          to: "2:46 tilset",
          notes: [
            "At the Black Catholic church in Aaron's neighborhood",
            "Everyone welcome, no obligation. Yatú moved their flight to come",
            "It is Advent, so it may not be the full gospel choir",
          ],
        },
      ],
    },
  ],
};

/** What the schedule's page sets under it: how the weekend is held, and
    what it needs, each a list that opens on a tap. */
export const RETREAT_NOTES: { heading: string; rows: string[] }[] = [
  {
    heading: "Who leads what",
    rows: [
      "Aaron & James: Friday's arrival dinner, Saturday's sunrise and Clock Tower Walk",
      "Norm, Yatú & Melissa: the Friday Opener (Aaron helps with intentions) and the three Saturday sessions; Aaron & James ride shotgun",
      "Melissa: the Cabaret",
    ],
  },
  {
    heading: "How we hold the time",
    rows: [
      "Two focuses: the conference, and the time system that supports it",
      "Two or three big themes, each one hourglass flip, instead of many small sessions",
      "We mix ideas like paint: try things, get messy on paper, then clean up and extract",
      "Keep the fire going: we stay together, and moving between places is part of the program; Aaron & James help herd",
      "Buffer between everything, so nothing gets crunchy for a group our size",
      "Sessions stay at the Airbnb, in three spaces: living room (anything that needs a screen), back porch, front lawn",
      "The aim is not answers: turn our unknowns into known unknowns we can work on in the new year",
    ],
  },
  {
    heading: "In the stew",
    rows: [
      "A small run of 10–20 e-ink watches for a cohort of timekeepers who host a Horizon Time experience where they live (like Norm's USB Club stewards)",
      "Beautifully made packets, a picnic basket for practicing Paragonday and Horizon Time (Melissa brings examples: the Ethereum Foundation protocols kit, Dream Machines, Stripe Press zines). Defining Paragonday as a place lets us lead people while we are still finding our footing; pairs with local stewards",
      "Retreat centers as stewards; Paragonday as a publisher",
    ],
  },
  {
    heading: "Logistics",
    rows: [
      "Recording: please opt in to recording our sessions in person, as on our calls",
      "Hourglasses: Aaron has a full hour, a 30-minute and a mini",
      "Hats: landing at James's house by USPS on Thursday",
      "Video camera: Norm's is at home in California; James has a DSLR; there's a pawn shop near Aaron's",
    ],
  },
];

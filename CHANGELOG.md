# Changelog

## 0.4.1 (2026-12-30)

- **Play works with reduced motion.** In Journeys and the Clock ladder's race the button did nothing when your system asks for less motion. Both now start paused there, and play when you press it.

## 0.4.0 (2026-12-30)

- **Frontiers names the right spacecraft and paper.** The Shapiro delay shown is for a signal between Earth and Cassini, not Mars, and the MESSENGER bound comes from Park et al. 2017. The numbers were already right.
- **The fall into a black hole starts from rest far away,** not from rest at 30 M. The text now says what the engine computes.
- **The Hawking guide** no longer points to a button that isn't there.
- **Repeated code in the labs is shared.** Small helpers that had been copied between pages now live in one place. Nothing looks or works differently.
- **The engine says no to requests it can't answer.** A Doppler shift at or above c, a twin trip with no speed, a geodesic with one turning point and a cosmology with no valid point used to come back as successes full of gaps. Each now gives an error.
- **`capabilities` lists the operations that exist:** `galaxy.where` and `units` are in, and `galaxy.density`, which never answered, is out.
- **The command line** answers every line it is given, even after one that isn't UTF-8, and a broken Unicode escape no longer swallows the character after it.
- **Unused code left the engine:** five functions nothing called and several second copies of the same small maths. Every operation answers exactly as before.

In the labs, small things that didn't do what they said:

- **The film's sound follows the picture.** A press while it is paused no longer starts the music, going back after the end brings the chapter's music back, and the first chord lands with the picture when the browser holds the sound until you touch the page.
- **Escape and Enter do the expected thing.** In How we move, Escape closes the open card before it leaves. In Perihelion it pauses the game instead of quitting, and Enter presses the button you have focused.
- **Workbench:** editing a preset waits for Run, and a logarithmic axis within one decade has numbers.
- **Event horizon:** Fall again always starts from the top, and the falling beacon plays when you press play with reduced motion on.
- **Space:** Left from the whole sky opens the last picture, not the one before it.
- **Speed:** the rapidity bar stays on its scale for two speeds close to c.
- **Earth & GPS and the map:** the trip table is compact again, so more of it fits a phone, and the notes under the worlds no longer run off a phone's screen.

Under the hood:

- **The first versions of the labs are gone from the code.** They were replaced by today's labs and no link reached them. Pages look and work the same, and the stylesheets visitors download are 15% smaller.

## 0.3.2 (2026-12-21)

Faster to load and smoother on phones, tablets and older laptops.

- **Planet and sky maps are 45% smaller** (9.4 MB to 5.2 MB) at the same resolution: re-encoded as progressive JPEG at quality 86 instead of near-lossless.
- **Low-end devices draw at 1.5 device pixels per CSS pixel at most.** Phones, tablets and machines with four cores or less no longer ray-trace the black hole and the other full-screen views at 2x. Desktops that keep up are unchanged.
- **README** reorganised into the standard layout shared by all rakshak.dev projects, and the repository's website
  link now points at gravity.rakshak.dev.

## 0.3.1 (2026-12-09)

A fix to how the worlds turn in How we move.

- **Uranus and its moons now turn the same way.** The engine placed Uranus's moons about its IAU north pole, about which Uranus spins retrograde, so they went round backwards. It now uses each planet's spin pole, and every regular moon goes round the way its planet turns.
- **Neptune no longer spins the wrong way.** Its axis was taken from Triton's orbit, which runs against Neptune's spin. Each planet's axis now comes from the engine (`pole` on each moon in `zoom.planets`).
- **Venus and Pluto turn retrograde** about poles that point below the ecliptic, and rotation periods are the sidereal values to five figures.

The speeds were already right: Jupiter turns in 9.9 hours while Io takes 1.8 days to go round, and only Phobos outruns its planet's day.

## 0.3.0 (2026-12-07)

Gravity is live at [gravity.rakshak.dev](https://gravity.rakshak.dev), with a new look, a game and two new journeys.

- **Ink-print space:** every lab is redrawn in a dark ink-print style, and the landing is a map of labs over a contoured spacetime.
- **Perihelion:** a game on the map. Fly a comet through orbits, black-hole jets, pulsars and wormholes; it fits a phone.
- **Explorable black hole:** the Black holes lab ray-traces the exact Kerr geometry and lets you fly round it and fall in.
- **How we move:** one zoom from your own spin to the expansion of the universe.
- **Space:** rebuilt from real photographs.
- **Deployment:** a Cloudflare Worker built on every push to `main`, with security headers, `/version.json` and a reload notice when a new version is live.

## 0.2.0 (2026-11-15)

The first tagged release.

- Ten labs (Speed, Journeys, Earth & GPS, Clock ladder, Gravity wells, Black holes, Event horizon, Cosmos, Frontiers, Workbench), each with a sourced "How this works" sheet.
- Spacetime, a guided film with live scenes and an original synthesised score.
- The engine: protocol 1.0 with 43 operations, in the browser as WebAssembly, from the command line and from TypeScript.
- The slowed-dial logo, MIT licence, CONTRIBUTING.md and CI.

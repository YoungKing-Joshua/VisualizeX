# Legal review checklist

The Privacy Policy and Terms of Use describe only what the app actually does. Everything else is marked on the
pages: placeholders in square brackets, and highlighted "Needs legal review" boxes. Before launch, resolve every item
below and remove the draft notice from both pages.

## Placeholders (owner to supply)
| Item | Where |
|---|---|
| Legal entity name | Privacy ("Who we are"), Terms ("About these terms") |
| Contact email | Privacy (twice), Terms |
| Minimum age | Privacy ("Children"), Terms |
| Name of the waitlist sign-up service | Privacy ("The waitlist"). Also set `NEXT_PUBLIC_WAITLIST_ENDPOINT`. |

## For a lawyer
- **Privacy, waitlist:**
  - how long details are kept;
  - the legal basis for collecting them;
  - transfers outside Ghana, if the sign-up service stores data abroad;
  - obligations under Ghana's Data Protection Act, 2012 (Act 843), including whether registration with the Data
    Protection Commission is required.
- **Privacy, hosting:** describe what the chosen host logs (IP addresses etc.) and how long it keeps the logs.
- **Privacy, your rights:** access, correction and deletion rights, and how to exercise them.
- **Terms, acceptance:** how users accept the terms; minimum age.
- **Terms, your data and charts:** who owns them; acceptable-use rules.
- **Terms:** warranties disclaimer and limitation of liability.
- **Terms, governing law:** intended to be Ghana; confirm the wording and where disputes are heard.

## Facts the pages rely on (keep true, or update the pages)
- Files are processed in the browser and never uploaded. Nothing from them is persisted.
- No cookies, analytics, advertising or third-party scripts. Fonts and icons are self-hosted.
- The only data that leaves the browser is the waitlist submission, sent to `NEXT_PUBLIC_WAITLIST_ENDPOINT`.

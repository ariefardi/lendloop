# Test cases

## Automated

Run `npm test`. The backend rules run against an in-memory Convex, and n8n is replaced by a stub.

| Area | What is checked | File |
| --- | --- | --- |
| Visitors | See name and category only, cannot list, create or request | `convex/access.test.ts` |
| Privacy | Emails never reach clients, loan lists show only your own loans | `convex/access.test.ts` |
| Listings | Owner-only edits, text limits, category filter, removal | `convex/access.test.ts` |
| Loans | Owner-only answers, no double lending, date rules, decline, return | `convex/access.test.ts` |
| Admin | Remove any listing, Trusted Lender, admin-only lists, no lending or borrowing | `convex/access.test.ts` |
| Notices | Right recipient, minimal signed payload, retries, final failure | `convex/automation.test.ts` |
| Reminders | One per loan per day, none for returned loans or loans due today | `convex/automation.test.ts` |
| Endpoints | Wrong, old and reused signatures are rejected | `convex/automation.test.ts` |

## Manual

These cover what the automated tests cannot: the screens, Clerk sign-in and the real n8n workflows. Start the app, n8n and the tunnel as described in the README, and load the sample data. Use the member account, except for cases marked **Admin**.

### Sign-in and public page

| ID | Steps | Expected result | Pass |
| --- | --- | --- | --- |
| M1 | Open the app signed out | Available tools show name and category only: no owner, description or request button | [ ] |
| M2 | Sign in | The tabs appear, with All tools open | [ ] |
| M3 | Sign out | The public page returns and the tabs are gone | [ ] |

### Listings

| ID | Steps | Expected result | Pass |
| --- | --- | --- | --- |
| M4 | My listings, List a tool, fill in the form, save | The form closes and the tool appears as Available | [ ] |
| M5 | List a tool with an empty name | The browser asks for a name and nothing is saved | [ ] |
| M6 | Edit your tool, change its name, save | The new name shows without a page reload | [ ] |
| M7 | Remove your tool and confirm | The tool disappears from My listings and All tools | [ ] |
| M8 | In All tools, choose each category, then All | Only matching tools show, and All shows every tool | [ ] |
| M25 | With more than 8 tools listed, use Next and Previous in All tools | Each page shows up to 8 tools, none repeat, and a category filter starts at page 1 | [ ] |

### Borrowing

| ID | Steps | Expected result | Pass |
| --- | --- | --- | --- |
| M9 | Request a neighbor's available tool | "Request sent" shows, and My requests lists it as Waiting for an answer | [ ] |
| M10 | Request the same tool again after a page reload | An error says you already have a pending request | [ ] |
| M11 | Look at your own tool and at a tool on loan | Neither has a Request to borrow button | [ ] |
| M12 | Incoming requests, Approve one | It becomes On loan, the tool is marked On loan, and the tab's number goes down by one | [ ] |
| M13 | Incoming requests, Decline one | It becomes Declined and the tool stays Available | [ ] |
| M14 | Mark an active loan as returned | It becomes Returned and the tool is Available again | [ ] |

### Admin

| ID | Steps | Expected result | Pass |
| --- | --- | --- | --- |
| M15 | **Admin**: switch Trusted Lender on for a neighbor | The badge appears on that neighbor's tools | [ ] |
| M16 | **Admin**: remove a neighbor's tool from All tools | It disappears for everyone | [ ] |
| M17 | Sign in as a member | There is no Admin tab, and no Remove button on other people's tools | [ ] |
| M26 | **Admin**: with more than 8 loans, use Next and Previous under All loans | Each page shows up to 8 loans, and none repeat | [ ] |
| M18 | **Admin**: look at the tabs and at any available tool | Only All tools and Admin show, with no Request to borrow button | [ ] |

### Automation

| ID | Steps | Expected result | Pass |
| --- | --- | --- | --- |
| M19 | Do M9, then open Mailpit | The tool's owner got one email, and the loan shows "Request notice sent" | [ ] |
| M20 | Do M12, then open Mailpit | The borrower got one email | [ ] |
| M21 | In n8n, use Run now on the overdue reminders workflow, twice | Each overdue loan gets one email that day, not two | [ ] |
| M22 | Stop n8n, request a tool, start n8n within 10 minutes | The email arrives once, after a retry | [ ] |

### Layout

| ID | Steps | Expected result | Pass |
| --- | --- | --- | --- |
| M23 | Open every tab at phone width | Nothing is cut off, and only the tab bar scrolls sideways | [ ] |
| M24 | Do M9 with the keyboard only | Every control can be reached, and the focused one is clearly visible | [ ] |

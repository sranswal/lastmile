# Security and access

Firebase Authentication proves who someone is. LASTMILE's own PostgreSQL memberships decide what they may see and do. A signed-in account with no membership reaches nothing.

## Identity and sessions

- People sign in with Google or with an email and password. Account creation, the verification email (60-second resend cooldown), and password reset all use Firebase; LASTMILE stores no passwords.
- An unverified email never gets a session. The server verifies a fresh Firebase ID token with the Admin SDK and issues an HTTP-only, `SameSite=Lax` session cookie (8 hours), `Secure` everywhere except plain-http local development. Session creation refuses cross-origin requests.
- Every request re-verifies the session cookie (including revocation) and re-reads the account status and memberships from PostgreSQL, so a disabled account or a removed role takes effect on the next request, even while the Firebase session is still open.

## Roles and workspaces

| Role                   | Scope                  | Typical work                                                                   |
| ---------------------- | ---------------------- | ------------------------------------------------------------------------------ |
| Network administrator  | Whole workspace        | Sets up the network, policy, and access; acts across all facilities            |
| Facility administrator | One facility           | Manages one facility's people and transfer requests                            |
| Inventory operator     | One facility           | Records receipts, dispensing, counts, holds; dispatches and receives transfers |
| Transfer approver      | One facility           | Approves transfers out of their facility, never their own submissions          |
| Procurement officer    | One facility per grant | Plans and confirms orders; a second officer confirms what one requests         |
| Read-only analyst      | One facility per grant | Reviews forecasts, plans, and reports                                          |

- Two persistent workspaces, **operational** (real records) and **exploration** (synthetic), are isolated by database constraints: no record can link master data from different workspaces, and an exploration grant gives no operational access.
- Every role except network administrator is bound to a facility; a person can hold several grants.
- Every privileged action is authorized on the server. Hidden buttons are never the security boundary.

## Access lifecycle

1. A visitor creates an account (email verification required) or continues with Google.
2. A verified account without a membership sees **Get access to LASTMILE**: accept an invitation link, request access (name, organization, optional facility, intended role, and reason; the email comes from the verified sign-in), follow or withdraw a pending request, switch to the read-only demo, or sign out. Nothing about any workspace's facilities, members, or administrators is shown there. Requests are limited to 3 per person per day.
3. Under **Members**, a network administrator reviews the request, chooses the workspace role and facility scope, and approves or declines it. Approval never grants network administration, nobody decides their own request, and the membership, decision, and audit record are written in one transaction. Invitations remain a direct alternative.
4. A network administrator can disable an account under **Members**; access ends on its next request.

The first network administrator of each workspace is created once with `pnpm admin:bootstrap` (see [deployment.md](deployment.md)); it refuses once the workspace has one.

## Read-only demo (guest sessions)

With `GUEST_ACCESS_ENABLED=true` and a `GUEST_SESSION_SECRET` of at least 32 random characters, the landing page and the sign-in page offer **Explore the demo** to visitors without an account. **Exit demo** ends the session and returns to the landing page. Starting the demo from an account without access first ends that account's session, so the two never coexist.

- A guest session is a signed, HTTP-only cookie with a random id that expires after two hours. There is no account, membership, or database row for a guest.
- Guests see the synthetic Aaranya network built in memory from the same seed and reference date as the exploration workspace's initial records. They never write to the database. Pages that list transfers and orders run read-only queries for the `guest` workspace, which the database's workspace constraints keep permanently empty, so guests cannot see operational or exploration records and no guest can affect another. Guest pages therefore still need the database to be reachable.
- Guests can use Pulse, Briefing, Network, Foresight, Rescue, Lifeline and Source recommendations, facility scores, and Ask Lastmile with the built-in summary only (never Gemini).
- Guest Sandbox runs are unsaved previews limited to 20 demand paths and 28 days, 5 runs per guest per 10 minutes and 6 per minute across all guests. A run occupies the server process while it computes, so guest runs are also limited by their measured duration: once they have used 20% of the last 10 minutes, new guest runs are refused until time frees up. This adapts to the host: about 3 seconds per run on one vCPU, but 15 to 60 seconds on a 0.1 CPU instance, where only a few guest runs fit in 10 minutes.
- New guest sessions are limited to 120 per server instance per hour. A per-address limit (10 per hour) applies only when `GUEST_CLIENT_IP_HEADER` names a header your platform sets and overwrites with the caller's single address. Forwarded headers such as `X-Forwarded-For` can contain client-supplied values, so they are not trusted by default.
- Admin, Data, Members, exports, saved runs, and every server action require a member session; guests are refused.

These limits are held in memory per server instance, so they reset on restart and each instance counts separately. A public deployment should add edge protection, such as rate limiting at a CDN or load balancer in front of the service.

**Exploration options.** There are two persistent workspaces, operational and exploration, plus the in-memory guest network:

| Who                                         | Data                                   | Can change records                  | Gemini |
| ------------------------------------------- | -------------------------------------- | ----------------------------------- | ------ |
| Guest (no account)                          | In-memory simulated network            | No; Sandbox previews only, unsaved  | No     |
| Invited member of the exploration workspace | Seeded simulated network in PostgreSQL | Yes, by role; shared by all members | Yes    |
| Invited member of the operational workspace | Real records                           | Yes, by role                        | Yes    |

Members of the exploration workspace share one simulated network; there are no private per-person training copies. To start the exploration workspace over, restore it from a backup or rebuild a separate database with `pnpm db:seed`.

## Ask Lastmile and Gemini

Ask Lastmile works without Gemini, using a deterministic summary that is labelled as such. To enable Gemini, set `GEMINI_API_KEY` and `GEMINI_MODEL` in `.env`, then check them:

```bash
pnpm ai:check          # confirms the model exists and supports content generation
pnpm ai:check --ping   # also sends one minimal generation request
```

The key stays on the server.

- **Context:** each request carries the signed-in user's workspace, whether its data is simulated, the evaluation date, and the user's roles and facilities, taken from the server session. Questions about "my facility" resolve to the user's own scope, and follow-up questions reuse the facility and medicine asked about earlier (up to six turns).
- **Tools:** the model can call only read-only tools that return figures computed by LASTMILE: policy, network overview, facilities, medicines, stockout forecasts, redistribution options with rejected donors, procurement recommendations, shortages, expiry exposure, and transfer details.
- **Grounding:** every figure must come from a tool result; answers that state figures without consulting a tool are replaced by the deterministic summary.
- **Limits:** questions are limited per user per minute, tool rounds and the whole request time are bounded, and rate-limit errors are retried once.
- **Fallback:** if Gemini is disabled, fails, or states figures without consulting the tools, the deterministic summary answers from the same tools and says why. Every answer is labelled with which of the two produced it.
- **No changes:** the assistant cannot approve, reserve, order, or change anything.

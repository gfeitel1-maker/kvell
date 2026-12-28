# The hand checklist: what a person or a read-only command checks

Some security requirements can't be proved by Kvell's tests or code scanners: they live in a
center's own Salesforce, Cloudflare or Windows settings, or in what its people do. This file turns
the 194 such requirements in [by-hand-requirements.json](by-hand-requirements.json) (168 from OWASP
ASVS 5.0.0, 26 from the OWASP API Security Top 10 2023) into one short list per platform. Each line
is one setting or one habit, and names the requirements it answers. The ASVS requirement texts are
OWASP's, under CC BY-SA 4.0 (credit in [SKILL.md](SKILL.md)). The API entries hold no OWASP text:
only an ID (the API Top 10 risk, then a P number for the prevention item) and a short Kvell note
describing the OWASP API Security Top 10 2023 prevention item. Requirements Kvell's own design
already answers, or that don't apply, are in [the appendix](#appendix-every-requirement-and-where-it-went).

Step 7 of [SKILL.md](SKILL.md) runs this list. Everything here is a check: **nothing in this file
changes anything.** A line that finds something wrong is reported; fixing it is section 2 to 4 of
the skill, or the person's own decision, asked separately.

## How to read a line

- **(a) setting** or **(d) habit**: a setting to look at, or something the center's people must keep
  doing (watching logs, replacing keys, handling leavers).
- **[agent-read]**: a read-only command the agent runs. Rules 1 to 3 of SKILL.md hold: name the org
  (`--target-org <alias>`) or account (`CLOUDFLARE_ACCOUNT_ID=<id>`), one job at a time on an org,
  and never print a key, a full Kvell email address or a token. A Cloudflare API read (the `curl`
  lines) runs **in the person's own terminal, not the agent's**: the person makes a read-only token,
  puts it in their own shell as `CLOUDFLARE_API_TOKEN`, runs the line as written (it only ever says
  `$CLOUDFLARE_API_TOKEN`) and shows the agent what came back. The agent never receives, reads or
  stores the token ([skills/README.md](../../README.md), rule 1). Without such a token, the line is
  the person's, on the screen named.
- **[person]**: which screen to open, and what it should show.
- **Should be**: what passes. Anything else is a fail, with what was seen. A line not checked is
  reported as not checked, never as a pass.
- Retrieved settings go to the agent's scratchpad (`<scratch>`), never into this repository, and are
  deleted after.

## Salesforce

### SF-1 Who holds power over the whole org (a)

Covers: V6.3.2, V13.2.2 (2)

- [agent-read] Everyone active with View All Data or Modify All Data, through a profile or a
  permission set:
  `sf data query --target-org <alias> --query "SELECT Assignee.Username, Assignee.Name, PermissionSet.Name, PermissionSet.IsOwnedByProfile FROM PermissionSetAssignment WHERE Assignee.IsActive = true AND (PermissionSet.PermissionsModifyAllData = true OR PermissionSet.PermissionsViewAllData = true)"`.
  And every active person's user, by name:
  `sf data query --target-org <alias> --query "SELECT Name, Username, UserType, LastLoginDate FROM User WHERE IsActive = true AND UserType = 'Standard' ORDER BY Name"`.
- [person] Should be: only the people the center means to run Salesforce; each a named person,
  none shared or generic ("admin", "office", "it"), none unused for months. The email service's
  run-as user (SF-7) holds no more than Kvell Admin and, with several locations, Kvell Overseer;
  in a center moved over to People and access, no more than Kvell Admin.

### SF-2 Kvell's own access, as designed (a)

Covers: V8.4.1 (1)

- [agent-read] Who holds each Kvell permission set:
  `sf data query --target-org <alias> --query "SELECT PermissionSet.Name, Assignee.Name, Assignee.UserType, Assignee.IsActive FROM PermissionSetAssignment WHERE PermissionSet.Name IN ('Kvell_Admin','Kvell_Overseer','Kvell_Time_Off_Form') ORDER BY PermissionSet.Name"`.
  Should be: Kvell Admin only the admin team, all active; Kvell Overseer only the people the center
  named (section 2), and nobody in a center moved over to People and access; Kvell Time Off Form only the site's guest (`UserType` `Guest`), never a person
  (ACCESS-1).
- [agent-read] Nothing sees past a location:
  `sf data query --target-org <alias> --query "SELECT Parent.Name, Parent.IsOwnedByProfile, SobjectType FROM ObjectPermissions WHERE SobjectType IN ('Kvell_Absence__c','Kvell_Access__c','Kvell_Access_Entry__c','Kvell_Age_Group__c','Kvell_Calendar_Event__c','Kvell_Center__c','Kvell_Change__c','Kvell_Cover__c','Kvell_Daily_Count__c','Kvell_Day_Change__c','Kvell_Form_Link__c','Kvell_Meeting__c','Kvell_Message_Template__c','Kvell_Message__c','Kvell_Override__c','Kvell_Person_Job__c','Kvell_Program_Day__c','Kvell_Program__c','Kvell_Request__c','Kvell_Room_Age_Group__c','Kvell_Room__c','Kvell_Special_Day_Room__c','Kvell_Special_Day__c','Kvell_Support_Log__c','Kvell_Teacher__c','Kvell_Usual_Block__c') AND (PermissionsViewAllRecords = true OR PermissionsModifyAllRecords = true)"`.
  Should be: Kvell_Overseer on `Kvell_Center__c`, and profiles of the people in SF-1; nothing else (ACCESS-40).
- [agent-read] Sharing defaults:
  `sf data query --target-org <alias> --query "SELECT QualifiedApiName, InternalSharingModel, ExternalSharingModel FROM EntityDefinition WHERE QualifiedApiName LIKE 'Kvell%'"`.
  Should be: `Kvell_Center__c` Private inside and outside; the others `ControlledByParent`, apart from
  the history, support log, form link, the two access objects and who has several jobs (Private), whatever the deployed metadata says (ACCESS-42).
- [person] Setup, Sharing Settings, Kvell Center's row: if the org uses roles, the center has decided
  whether "Grant Access Using Hierarchies" stays ticked (SECURITY.md, "What this doesn't cover").

### SF-3 How people sign in: multi-factor, and every way in (a)

Covers: V6.1.3, V6.3.3, V6.3.6, V6.4.3, V6.6.1, V7.1.3, V7.5.1, V7.6.1, API2-P5, API2-P6, API2-P7 (11)

- [person] Setup, Identity Verification. Should be: multi-factor authentication required for all
  direct logins to the user interface (Salesforce turns this on for most orgs); in the verification
  methods, email is not offered as a second factor and text messages (SMS) are off, or the center
  wrote down why. If the center signs in through its own identity provider (Setup, Single Sign-On
  Settings, or My Domain's Authentication Configuration), that provider's MFA policy is on for these
  users, and its session lifetime is written next to SF-5's.
- [agent-read] Who has a second factor registered:
  `sf data query --target-org <alias> --query "SELECT User.Name, HasSalesforceAuthenticator, HasTotp, HasU2F FROM TwoFactorMethodsInfo WHERE User.IsActive = true"`.
  This read works only for a user with the "Manage Multi-Factor Authentication in API" permission;
  without it Salesforce answers that the object is not supported. Then it is the person's: the
  Identity Verification Methods report (Reports, New Report, "Identity Verification Methods").
  Should be: every Kvell admin has one (an authenticator app or a security key).
- [person] Setup, Session Settings, Identity Verification. Should be: "Require identity
  verification for email address changes" ticked, if the org shows it; if it doesn't, say so
  (V7.5.1, API2-P5).
- [person] The ways into Kvell are exactly: Salesforce's login (as above), the Salesforce CLI's own
  login for the connector (SF-8, API-1), the email service (SF-7) and, if turned on, the form's site
  (SF-6). Should be: no other (no extra login page, community or connected app for Kvell). A
  password reset goes through identity verification, so it doesn't skip MFA.

### SF-4 Password policies (a)

Covers: V6.1.1, V6.2.1, V6.2.5, V6.2.10, V6.4.2, API2-P9 (6)

- [agent-read] From a project folder outside the repository (the repository's own project file stops a retrieve run in it; `node salesforce/skills/deploy-to-org/deploy-copy.mjs make <scratch>/project` makes one, which has none of its stop folder): `sf project retrieve start --target-org <alias> --metadata Settings:Security --output-dir <scratch>/security`,
  then read `passwordPolicies` in the retrieved `Security.settings-meta.xml`.
- [person] Or Setup, Password Policies. Should be: minimum length at least 8 (12 or more if the
  center accepts it); complexity "No restriction"; "User passwords expire in" Never expires;
  maximum invalid login attempts 10 or fewer, with a lockout period; no password hint. Where the
  org still asks a security question for resets, the center notes it as a known gap (V6.4.2).

### SF-5 Session settings (a)

Covers: V3.4.1, V3.4.6, V7.1.1, V7.1.2, V7.3.1 (5)

- [agent-read] The same retrieve as SF-4; read `sessionSettings`.
- [person] Or Setup, Session Settings. Should be: Timeout value 2 hours or less (the center writes
  the value down, with why); "Force logout on session timeout" ticked; "Lock sessions to the IP
  address from which they originated" ticked if the admins work from one network, else the center's
  reason; clickjack protection on for Setup pages, non-Setup Salesforce pages and customer
  Visualforce pages; "Require HttpOnly attribute" ticked; CSRF protection on GET and POST ticked;
  HSTS for Sites and Experience Builder sites ticked. Salesforce sets no limit on parallel sessions;
  the center records that it allows them.

### SF-6 The form's site and its guest user (a, only with the form on)

Covers: API3-P6 (1)

- [agent-read] The site and its guest:
  `sf data query --target-org <alias> --query "SELECT Name, Status, GuestUserId FROM Site WHERE Name = 'Kvell_Time_Off'"`,
  then what the guest holds:
  `sf data query --target-org <alias> --query "SELECT PermissionSet.Name, PermissionSet.IsOwnedByProfile FROM PermissionSetAssignment WHERE AssigneeId = '<GuestUserId>'"`
  and what that gives it:
  `sf data query --target-org <alias> --query "SELECT Parent.Name, SobjectType, PermissionsRead, PermissionsCreate, PermissionsEdit, PermissionsDelete FROM ObjectPermissions WHERE ParentId IN (SELECT PermissionSetId FROM PermissionSetAssignment WHERE AssigneeId = '<GuestUserId>')"`.
  Should be: the site's own profile and Kvell_Time_Off_Form only; read and create on
  `Kvell_Request__c`, read on `Kvell_Center__c`, nothing else, no edit or delete (ACCESS-28).
- [agent-read] In the same project folder outside the repository: `sf project retrieve start --target-org <alias> --metadata CustomSite:Kvell_Time_Off --output-dir <scratch>/site`.
  Should be: `clickjackProtectionLevel` SameOriginOnly, `contentSniffingProtection` true, the
  standard pages, lookups and search false, as in `salesforce/skills/deploy-to-org/time-off-site`.
- [person] Setup, Sites, Kvell Time Off, Public Access Settings: the guest profile has no object
  permissions of its own. Setup, Sharing Settings: "Secure guest user record access" ticked.

### SF-7 The email service (a, only with forwarded mail)

Covers: V12.1.1 (1)

- [agent-read] `sf data query --target-org <alias> --query "SELECT FunctionName, IsActive, IsAuthenticationRequired, IsTlsRequired, AttachmentOption, AuthenticationFailureAction FROM EmailServicesFunction WHERE FunctionName = 'Kvell_Requests'"`
  and section 1 step 5's read of its addresses.
  Should be: authentication required, failures discarded, attachments None (ACCESS-26, ACCESS-49);
  one active address per location that takes mail, each running as a Kvell admin. Kvell ships
  `IsTlsRequired` false, so mail from a server without TLS is still taken; the check reports the
  value, and changing it is the center's decision (Setup, Email Services, Kvell_Requests, "TLS
  Required"), asked as a separate change.

### SF-8 The command line's OAuth login (a)

Covers: V10.2.3, V10.4.4, V10.4.5, V10.4.6, V10.4.8, V10.4.9, V10.4.11, V10.7.3 (8)

Kvell ships no connected app; the connector uses the Salesforce CLI's own login (API-1).

- [agent-read] Which apps hold tokens, and for whom:
  `sf data query --target-org <alias> --query "SELECT AppName, User.Name, UseCount, LastUsedDate FROM OauthToken ORDER BY LastUsedDate"`.
  Should be: only apps the center uses; no token for someone who left or hasn't used it in months.
- [person] Setup, OAuth and OpenID Connect Settings. Should be: "Allow OAuth Username-Password
  Flows" and "Allow OAuth User-Agent Flows" off. Setup, Connected Apps OAuth Usage: for the
  Salesforce CLI, if the center manages it (Install, then Manage Policies), the refresh token
  policy expires an unused token (for example after 90 days), not "valid until revoked". Each admin
  can see and revoke their own in their personal settings (Connected Apps).

### SF-9 Nothing reaches out (a)

Covers: V13.1.1, V13.2.5, API9-P2 (3)

- [agent-read] `sf data query --target-org <alias> --use-tooling-api --query "SELECT SiteName, EndpointUrl, IsActive FROM RemoteProxy"`,
  `sf data query --target-org <alias> --query "SELECT DeveloperName, Endpoint FROM NamedCredential"` and
  `sf data query --target-org <alias> --use-tooling-api --query "SELECT DeveloperName, EndpointUrl FROM CspTrustedSite"`.
  Should be: nothing for Kvell (Kvell makes no callouts and loads nothing from elsewhere); anything
  listed belongs to something else the center runs, and is noted as such.

### SF-10 When someone leaves, or loses a factor (d)

Covers: V6.4.4, V6.4.6, V6.5.6, V7.4.2, V7.4.5 (5)

- [person] The center's leaver steps, done the same day: Setup, Users, the person, Freeze, then
  Deactivate; their Kvell permission sets removed; on Cloudflare too (CF-9). Setup, Session
  Management: end their sessions. Connected Apps OAuth Usage: revoke their tokens. A lost
  authenticator is disconnected on their user record and a new one is set up only after the person
  is identified as at first sign-up. Admins use Reset Password, never set one.
- [agent-read] Anyone inactive or frozen still holding a Kvell set:
  `sf data query --target-org <alias> --query "SELECT PermissionSet.Name, Assignee.Name FROM PermissionSetAssignment WHERE PermissionSet.Name LIKE 'Kvell%' AND Assignee.IsActive = false"`.
  Should be: none.

### SF-11 Logs someone reads (d)

Covers: V6.3.5, V16.1.1, V16.2.3, V16.2.4, V16.3.1, V16.3.3, V16.4.3 (7)

- [agent-read] Sign-ins in the last week (Salesforce can't filter on `Status`, so the failed ones
  are picked out by eye, every `Status` other than `Success`):
  `sf data query --target-org <alias> --query "SELECT LoginTime, Status, LoginType, Application FROM LoginHistory WHERE LoginTime = LAST_N_DAYS:7 ORDER BY LoginTime DESC"`;
  recent setup changes:
  `sf data query --target-org <alias> --query "SELECT CreatedDate, CreatedBy.Name, Section, Action FROM SetupAuditTrail ORDER BY CreatedDate DESC LIMIT 50"`;
  Kvell's own flags, without their detail:
  `sf data query --target-org <alias> --query "SELECT Where__c, CreatedDate FROM Kvell_Support_Log__c WHERE Where__c IN ('Suspicious mail','Kvell email address') ORDER BY CreatedDate DESC LIMIT 50"`.
- [person] Should be: someone named at the center reads these at a set interval (monthly at least)
  and knows what "Suspicious mail" means (ACCESS-51). The logs stay in Salesforce (Login History and
  Setup Audit Trail keep about six months); if the center wants them kept apart from the org, it
  exports them on that same interval. Where they go is written down with that name.

### SF-12 Keys and secret addresses: who sees them, when they're replaced (d)

Covers: V11.1.1, V11.1.2, V13.1.4, V13.3.2, V13.3.4 (5)

- [agent-read] Who could read the form keys (the Kvell Form Link setting):
  `sf data query --target-org <alias> --query "SELECT Assignee.Name, PermissionSet.Name FROM PermissionSetAssignment WHERE Assignee.IsActive = true AND (PermissionSet.PermissionsViewAllCustomSettings = true OR PermissionSet.PermissionsCustomizeApplication = true)"`.
  Should be: only the people in SF-1.
- [person] The center's list of its secrets, and when each is replaced: each location's form key
  and Kvell email address (section 6 of SKILL.md), replaced when they may have reached someone and
  at least once a year; the link kept only in the center's password manager. Should be: written,
  with a name and a date of the last replacement.

### SF-13 Keeping Kvell up to date (d)

Covers: V15.1.1, API9-P8 (2)

- [agent-read] When Kvell was last deployed:
  `sf data query --target-org <alias> --use-tooling-api --query "SELECT Name, LastModifiedDate FROM ApexClass WHERE Name LIKE 'Kvell%' ORDER BY LastModifiedDate DESC LIMIT 1"`.
- [person] Should be: the center knows who tells it of a new Kvell release and deploys it
  (deploy-to-org), within 30 days for a security fix.

### SF-14 Data, incidents and providers (d)

Covers: V14.1.1, V14.1.2, V14.2.4, V14.2.7, API9-P7, API10-P1 (6)

- [person] Should be written down, with a name: who to call if something looks wrong (and that
  they replace links and addresses as section 6 says); which Kvell data the center counts as
  sensitive (absence reasons, teachers' contact details) and who may see it; how long time-off
  requests and absences are kept before someone deletes them; that sandboxes and tests use only
  made-up data; that the center has read Salesforce's own security and trust terms.
- [agent-read] How much old data there is:
  `sf data query --target-org <alias> --query "SELECT COUNT() FROM Kvell_Request__c WHERE CreatedDate < LAST_N_DAYS:365"`.

## Cloudflare

Reads below use `https://api.cloudflare.com/client/v4` as `$CF`, and
`-H "Authorization: Bearer $CLOUDFLARE_API_TOKEN"`. `<app>` is the Kvell Access application's id
from CF-1's first read.

### CF-1 The Access application in front of Kvell (a)

Covers: V7.1.1, V7.1.2, V7.1.3, V7.3.1, V7.4.1, V7.4.4, V7.6.1, V8.3.2 (8)

- [agent-read] `curl -s -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" "$CF/accounts/<id>/access/apps"`
  (find the Kvell one by its domain; read `domain`, `destinations` or `self_hosted_domains`,
  `session_duration`), then the account's reusable policies, with what each allows and how many
  applications use it:
  `curl -s -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" "$CF/accounts/<id>/access/policies"`
  (read `name`, `decision`, `include`, `app_count`; the Kvell application's screen names which of
  them it uses).
- [person] Or Zero Trust, Access controls, Applications, the Kvell application. Should be: it covers Kvell's
  whole address (every path); the only public paths are the form's two, and only once the center
  turned the form on (SKILL.md section 4 step 6); its one Allow policy includes named emails or a
  named group, never "Everyone" or a whole email domain the center doesn't control; session
  duration 24 hours or less, written down with why. Kvell's screens on Cloudflare get a Sign out
  button of their own (D250, planned); until D250 ships, admins sign out at
  `<address>/cdn-cgi/access/logout` and are told this address (V7.4.4).

### CF-2 The identity provider and multi-factor (a)

Covers: V6.1.1, V6.1.2, V6.1.3, V6.2.1, V6.2.2, V6.2.3, V6.2.4, V6.2.5, V6.2.9, V6.2.10, V6.2.11, V6.2.12, V6.3.3, V6.3.6, V6.3.7, V6.4.2, V6.4.3, V6.4.6, V6.6.1, V7.4.3, V7.5.1, V7.5.2, API2-P5, API2-P6, API2-P7, API2-P9 (26)

- [agent-read] `curl -s -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" "$CF/accounts/<id>/access/identity_providers"`
  (the names and types of the login methods only).
- [person] Zero Trust, Integrations, Identity providers (the Login methods card). Should be: the center's own
  identity provider (such as Microsoft or Google), not "One-time PIN" (a code sent by email, which
  makes email the only factor); in that provider's own admin screens, multi-factor required for
  everyone allowed into Kvell, no text-message codes, passwords at least 8 characters with no
  character rules and no forced expiry, breached-password checks on, notices on changed sign-in
  details, and a recovery process that identifies the person. If the center must use One-time PIN,
  the Access policy requires something more ("Require" a second rule) and the reason is written.

### CF-3 Who can change Kvell on Cloudflare (a)

Covers: V6.3.2, V6.4.5, V13.2.2, V13.3.2, V16.4.2 (5)

- [agent-read] `curl -s -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" "$CF/accounts/<id>/members"`
  (names and roles only).
- [person] Manage Account, Members, and My Profile, API Tokens. Should be: only named people, each
  with the least role they need (who can deploy or read secrets is who can take Kvell over), every
  member with two-factor login on Cloudflare; each API token scoped to what it does, with an
  expiry date, and none left from someone who left.

### CF-4 The address's TLS and HTTPS (a)

Covers: V3.7.4, V4.1.2, V12.1.1, V12.1.2 (4)

On a `workers.dev` address these are Cloudflare's own: `.dev` names are all on the browsers' HSTS
preload list, and only HTTPS is answered. Pass, and say so. On the center's own domain:

- [agent-read] `curl -s -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" "$CF/zones?name=<domain>"` for `<zone>`, then
  `"$CF/zones/<zone>/settings/min_tls_version"`, `".../settings/tls_1_3"`,
  `".../settings/always_use_https"`, `".../settings/security_header"` and `".../settings/ciphers"`.
- [person] Or the domain's SSL/TLS, Edge Certificates. Should be: minimum TLS 1.2; TLS 1.3 on;
  Always Use HTTPS on; HSTS on with a max-age of at least a year (12 months), subdomains included
  once the center has checked they all use HTTPS, and preload only if it means to list the domain
  at hstspreload.org; cipher suites left at Cloudflare's modern default.

### CF-5 No second way in (a)

Covers: V3.5.4, API9-P6 (2)

- [agent-read] `curl -s -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" "$CF/accounts/<id>/workers/workers/kvell"`
  (read `subdomain.enabled` and `subdomain.previews_enabled`) and `"$CF/accounts/<id>/workers/domains"`.
- [person] Should be: every address that reaches the Worker `kvell` is behind the Access
  application in CF-1. If Kvell runs on the center's own domain, its `workers.dev` address is off.
  Preview addresses are off (`preview_urls: false` in `cloudflare/wrangler.jsonc`). The trial site
  is a different Worker, `kvell-try`, on its own address (CLOUD-580).

### CF-6 The Worker's secrets, and replacing them (d)

Covers: V11.1.1, V11.1.2, V13.1.4, V13.3.4 (4)

- [agent-read] In `cloudflare/`: `CLOUDFLARE_ACCOUNT_ID=<id> npx wrangler secret list` (names only).
  Should be: `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` there (or set as variables in the dashboard);
  `KVELL_OVERSEERS` there, but gone in a center moved over to People and access; no `KVELL_FORM_KEY` (each location's form key is made and kept by Kvell
  itself, CLOUD-552; one left from an older Kvell is no longer read, and is deleted as SKILL.md
  section 4 says).
- [person] The center's list of its secrets and when each is replaced: each location's form link,
  replaced in Setup (Make a new link) when it may have reached someone and at least once a year
  (section 6 of SKILL.md), kept only in its password manager. Should be: written, with a name and
  the date last replaced.

### CF-7 Logs someone reads (d)

Covers: V6.3.5, V16.1.1, V16.2.3, V16.2.4, V16.3.1, V16.3.3, V16.4.3 (7)

- [agent-read] Sign-ins to Kvell:
  `curl -s -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" "$CF/accounts/<id>/access/logs/access_requests"`;
  account changes: `"$CF/accounts/<id>/audit_logs"`. The Worker's own log, for a minute:
  `CLOUDFLARE_ACCOUNT_ID=<id> npx wrangler tail kvell` (it prints requests, not secrets).
- [person] Or Zero Trust, Insights, Logs, Access authentication logs; Manage Account, Audit Log; Workers & Pages, kvell, Logs.
  Should be: someone named reads them at a set interval (monthly at least), including any
  "KVELL_OVERSEERS must list admins' emails" line (CLOUD-8). Cloudflare's free plan keeps these
  only a short time; if the center wants them longer or apart from Cloudflare, it exports them on
  that interval. Where they go is written down.

### CF-8 Limits, spending and automated traffic (d)

Covers: API4-P4, API4-P7, API6-P2, API6-P6 (4)

- [person] Workers & Pages, Plans: the account is on the free plan (CLOUD-6), so nothing can be
  charged; if it isn't, Billing has a notification for usage. With the form on and Kvell on the
  center's own domain, the center has decided whether to add a rate-limiting rule for `/form/`
  (Security, WAF, put-kvell-on-cloudflare) and whether to block anonymising networks. Should be: a
  written yes or no for each.

### CF-9 When someone leaves (d)

Covers: V6.4.4, V6.5.6, V7.4.2, V7.4.5, V10.4.9 (5)

- [person] The same day: they are taken out of the identity provider or the Access policy's list
  (CF-1); Zero Trust, Team & Resources, Users, tick the person, Action, Revoke, Revoke sessions; out of `KVELL_OVERSEERS`
  (SKILL.md section 2); removed from the account's Members (CF-3). A lost factor is reset in the
  identity provider only after identifying the person.
- [agent-read] `curl -s -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" "$CF/accounts/<id>/access/users"`:
  should list no one who left.

### CF-10 Updates, data, incidents and providers (d)

Covers: V14.1.1, V14.1.2, V14.2.4, V14.2.7, V15.1.1, API9-P7, API9-P8, API10-P1 (8)

- [agent-read] In `cloudflare/`: `CLOUDFLARE_ACCOUNT_ID=<id> npx wrangler deployments list` (when Kvell was last put there).
- [person] Should be written down, with a name: who puts a new Kvell release on Cloudflare
  (put-kvell-on-cloudflare), within 30 days for a security fix; which data the center counts as
  sensitive and who may see it; how long requests and absences are kept, and that a Kvell file
  saved as a backup (FILE) is kept as carefully as Kvell itself; that tests use only made-up data;
  who to call if something looks wrong; that the center has read Cloudflare's own security terms.

## Windows

Kvell on one computer answers only that computer (DESK-1), so almost everything is the computer's own.

### WIN-1 The computer itself (a)

Covers: V6.3.3, V7.3.1, V7.4.2, V14.2.4, API2-P7 (5)

- [person] Windows Settings, Accounts, Sign-in options: the admin's account needs a password, PIN
  or Windows Hello, and nobody else uses that account. Privacy & security, Device encryption (or
  BitLocker): on. Screen lock after a few minutes away. A leaver's Windows account is removed or
  its password changed.
- [agent-read] On that computer, if the agent runs there: `netstat -ano -p tcp | findstr LISTENING`
  shows Kvell's port on `127.0.0.1` only.

### WIN-2 The Kvell file and its backups (d)

Covers: V14.1.1, V14.1.2, V14.2.7, API9-P7 (4)

- [agent-read] On that computer: `icacls "%LOCALAPPDATA%\Kvell"`: only the person's own account,
  SYSTEM and Administrators.
- [person] Should be written down: which data is sensitive; where backups (Kvell files, FILE) are
  kept and who can open them; how long old records are kept; that no real data is copied to
  another computer for testing.

### WIN-3 Updates (d)

Covers: V15.1.1, API9-P8 (2)

- [person] Should be: Windows updates on; a new Kvell release installed within 30 days of a
  security fix, by whoever the center named.

## Appendix: every requirement and where it went

Each requirement, and what it means for Kvell on each platform: a checklist line above (a setting
or a habit), **b** answered by Kvell's design or code (cited; treat it as done unless that code
changes), or **c** not applicable, with why. "b (gap)" marks a design answer that doesn't yet meet
the requirement: a code change, not a setting. The full text of each ASVS
requirement, and a short Kvell note for each API one, is in [by-hand-requirements.json](by-hand-requirements.json). `scripts/handChecklist.test.js` fails if
any requirement is missing here.

| Requirement | Salesforce | Cloudflare | Windows |
| --- | --- | --- | --- |
| V1.1.1 | b: input is parsed once as JSON, then checked (FORM-4, KvellTimeOffForm.cls) | b: JSON parsed once, then checked by the record keeper (CLOUD-550) | b: the same door (DESK-6) |
| V1.1.2 | b: Lightning escapes text; screens show text as text (SECURITY.md, FORM-4 row) | b: the same screens (CLOUD intro, DESK-6) | b: the same screens (DESK-6) |
| V1.3.1 | c: no rich-text editor anywhere | c: no rich-text editor anywhere | c: no rich-text editor anywhere |
| V1.3.3 | b: lengths, ranges and control characters checked on the server (FORM-4) | b: FORM-4 in the record keeper (CLOUD-550) | b: the same door (DESK-6) |
| V1.3.4 | c: no SVG is ever taken in | c: no SVG is ever taken in | c: no SVG is ever taken in |
| V1.3.11 | b: Kvell mails only addresses on its own records: messages an admin sends (MSG-15) and LEAVE-51's reply, in fixed words, to an admin's own address, sent without review; form input is never mailed (FORM-3) | b: sends no email (CLOUD-5) | b: sends no email (DESK-5) |
| V1.4.2 | b: numbers checked to ranges (FORM-4, IMPORT-10) | b: numbers checked to ranges in the record keeper (FORM-4, CLOUD-550) | b: the same door (DESK-6) |
| V1.5.3 | b: one record keeper everywhere; its differences from Salesforce are listed (CLOUD-7) | b: CLOUD-7 | b: DESK-6 |
| V2.1.1 | b: docs/protocol (FORM-4, IMPORT-10) | b: docs/protocol (FORM-4, IMPORT-10) | b: docs/protocol (IMPORT-10) |
| V2.1.2 | b: docs/rules.md, FORM-4, ACCESS-38 | b: docs/rules.md, FORM-4 | b: docs/rules.md |
| V2.1.3 | b: FORM-9, FORM-10, API-14 | b: FORM-9, FORM-10 (CLOUD-550) | b: docs/protocol |
| V2.2.1 | b: FORM-4, API-5, API-10 | b: FORM-4 (CLOUD-550) | b: DESK-6 |
| V2.2.2 | b: every field checked on the server too (FORM-4); the door checks every change | b: the record keeper checks (CLOUD-550) | b: DESK-6 |
| V2.2.3 | b: ACCESS-38, FORM-4 | b: FORM-4 | b: DESK-6 |
| V2.3.1 | b: an ask-first change goes ahead only with the code from its own first answer, with nothing changed since (API-13, API-14); an import saves phase by phase, each only after the last one's answer (IMPORT-11) | b: IMPORT-11 | b: IMPORT-11 |
| V2.3.2 | b: FORM-9, FORM-10, each tested | b: FORM-9, FORM-10 (CLOUD-550) | b: DESK-6 |
| V2.3.4 | b: no change writes over a newer save (HIST-3) | b: one keeper, one call at a time (CLOUD-3) | b: HIST-3, one call at a time in one process (windows/server.ts) |
| V2.3.5 | b: a request does nothing until an admin accepts it (FORM-3); sending asks the person (API-13) | b: FORM-3 | c: one person on their own computer and no form, so there is no second person to approve (DESK-1) |
| V2.4.2 | b: FORM-8 (3-second fill time) | b: FORM-8 | c: no form on one computer (FORM intro) |
| V3.1.1 | b (gap): the headers asked for are written down (FORM-11, FORM-25), but not what happens in a browser without them (V3.7.5: no fallback is promised) | b (gap): the headers are written down (CLOUD-10, CLOUD-11, CLOUD-12, CLOUD-550, CLOUD-551, front.ts), but not what happens in a browser without them | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V3.2.1 | b: the site's content-sniffing protection is on (FORM-11, salesforce/skills/deploy-to-org/time-off-site) | b: nosniff on every answer the Worker gives, the place's included (CLOUD-10, front.ts:29), and on every /apex answer (CLOUD-11, front.ts:38) | b: nosniff, typed answers (windows/server.ts:140) |
| V3.2.3 | b: Lightning Web Components, each in its own module (core/screens) | b (gap): the screens are the same modules, but the page sets one global, window.KVELL_ME (front.ts:263); a code change if wanted | b (gap): the same global (windows/server.ts:102) |
| V3.3.5 | c: Kvell sets no cookie; Salesforce's are its own | c: Kvell sets no cookie; Access's is Cloudflare's | c: no cookie; the key travels in a header (DESK-1) |
| V3.4.1 | SF-5 | b: every answer the Worker gives, the place's included, carries HSTS for a year with subdomains (CLOUD-10, front.ts:30); the domain's own TLS and HTTPS settings are CF-4 | c: plain http on 127.0.0.1, never leaves the computer (DESK-1) |
| V3.4.4 | b: content-sniffing protection on the site (FORM-11); Salesforce's pages set it | b: every answer, the place's /apex answers included, carries nosniff (CLOUD-10, CLOUD-11; front.ts:29, front.ts:38) | b: windows/server.ts:140 |
| V3.4.5 | b: FORM-25; the site's referrer policy (FORM-11) | b: no-referrer on the Worker's own answers (front.ts:15) and on every /apex answer (CLOUD-11, front.ts:38) | b: no-referrer (windows/server.ts:140) |
| V3.4.6 | SF-5 | b: frame-ancestors 'none' on the Worker's own answers (front.ts:20) and on every /apex answer (CLOUD-11, front.ts:38) | c: only reachable from the same computer, and calls need the page's key (DESK-1) |
| V3.4.7 | c: Salesforce writes its own CSP | b: every policy reports to the Worker's own /csp-report address, which logs only the directive broken (CLOUD-12; front.ts:20, front.ts:65) | c: local page only (DESK-1) |
| V3.4.8 | c: Salesforce's own headers | b: Cross-Origin-Opener-Policy: same-origin on every answer the Worker makes itself (CLOUD-12, front.ts:23) | c: local page only (DESK-1) |
| V3.5.4 | c: Salesforce's own domains | CF-5 | c: one program on one address |
| V3.5.7 | b: data only through Apex calls, never in script files (KvellApi.cls, core/screens) | b: app.js is built code; data only through POST calls (front.ts) | b: the same (windows/server.ts) |
| V3.5.8 | c: Salesforce's own | b: what a GET answers (the page, app.js, the rules) holds no records; records come only from calls that need the X-Kvell header, which another site's page can't send without the browser asking Kvell first; an Origin, when sent, must be Kvell's own (front.ts:282, CLOUD-1) | b: calls need the page's key (DESK-1, windows/server.ts:157) |
| V3.7.1 | b: Lightning and JavaScript only (core/screens) | b: JavaScript only (front.ts, core/screens) | b: JavaScript only (windows/server.ts, core/screens) |
| V3.7.3 | c: Kvell sends no one to an outside address | c: Kvell sends no one to an outside address | c: Kvell sends no one to an outside address |
| V3.7.4 | c: Salesforce's own domains | CF-4 | c: local address |
| V3.7.5 | c: no browser fallback is promised; Salesforce's supported browsers apply | c: no browser fallback is promised | c: no browser fallback is promised |
| V4.1.1 | c: Salesforce writes its answers' types | b (gap): JSON answers (front.ts:213, front.ts:225, front.ts:287, place.ts:169) and the SVG mark (front.ts:274) name no charset; a code change | b (gap): text/plain answers (windows/server.ts:145, :152, :154, :157), JSON answers and the SVG mark (windows/server.ts:140) name no charset; a code change |
| V4.1.2 | c: Salesforce's own | CF-4 | c: local http only |
| V4.1.4 | b: KvellApi takes only GET and POST (KvellApi.cls) | b: other methods get 405 or 404 (front.ts) | b: other methods get 404 (windows/server.ts) |
| V4.1.5 | c: no message crosses systems beyond TLS | b: Access's signed note is verified on every request (signin.ts) | c: nothing crosses systems |
| V4.2.5 | c: Kvell makes no outbound calls (SF-9 confirms) | b: its only outbound call is Access's keys, at most every 5 minutes (signin.ts) | c: no outbound calls |
| V4.3.1 | c: no GraphQL or query language reaches Kvell | c: no GraphQL or query language reaches Kvell | c: no GraphQL or query language reaches Kvell |
| V4.3.2 | c: no GraphQL or query language reaches Kvell | c: no GraphQL or query language reaches Kvell | c: no GraphQL or query language reaches Kvell |
| V4.4.3 | c: no WebSockets | c: no WebSockets | c: no WebSockets |
| V4.4.4 | c: no WebSockets | c: no WebSockets | c: no WebSockets |
| V5.1.1 | b (gap): each upload's kinds of file are written down (IMPORT-2, SETUP-43, LEAVE-13, FILE-4) and mail attachments are refused (ACCESS-26); only LEAVE-13 states a largest size (1 MB); none is stated for a sheet, a calendar or a Kvell file | b (gap): the same uploads and the same missing sizes (IMPORT-2, SETUP-43, LEAVE-13, FILE-4) | b (gap): the same (IMPORT-2, SETUP-43, LEAVE-13, FILE-4) |
| V5.2.2 | b: each upload refuses a kind of file it doesn't take, and checks what it reads (IMPORT-2, SETUP-43, LEAVE-13, FILE-4) | b: IMPORT-2, SETUP-43, LEAVE-13, FILE-4 | b: IMPORT-2, SETUP-43, LEAVE-13, FILE-4 |
| V5.2.4 | c: Kvell keeps no uploaded file; a sheet, calendar, message or Kvell file is read in the browser and only its values are saved (IMPORT-1, SETUP-43, LEAVE-13, FILE-4), and mail attachments are refused (ACCESS-26) | c: Kvell keeps no uploaded file; a sheet, calendar, message or Kvell file is read in the browser and only its values are saved (IMPORT-1, SETUP-43, LEAVE-13, FILE-4); this platform takes no mail | c: Kvell keeps no uploaded file; a sheet, calendar, message or Kvell file is read in the browser and only its values are saved (IMPORT-1, SETUP-43, LEAVE-13, FILE-4); this platform takes no mail |
| V5.2.5 | b: the workbook is unzipped in the browser, reading only its named parts (IMPORT-1) | b: IMPORT-1 | b: IMPORT-1 |
| V5.2.6 | c: no images are taken in | c: no images are taken in | c: no images are taken in |
| V5.3.1 | c: Kvell keeps no uploaded file; a sheet, calendar, message or Kvell file is read in the browser and only its values are saved (IMPORT-1, SETUP-43, LEAVE-13, FILE-4), and mail attachments are refused (ACCESS-26) | c: Kvell keeps no uploaded file; a sheet, calendar, message or Kvell file is read in the browser and only its values are saved (IMPORT-1, SETUP-43, LEAVE-13, FILE-4); this platform takes no mail | c: Kvell keeps no uploaded file; a sheet, calendar, message or Kvell file is read in the browser and only its values are saved (IMPORT-1, SETUP-43, LEAVE-13, FILE-4); this platform takes no mail |
| V5.4.1 | b: a chosen file's name is kept only as text and shown as text, never used as a path (IMPORT-15; kvellLeave.ts:1501); downloads are made in the browser and named by Kvell (docs/protocol/file.md), so no Content-Disposition is sent | b: the same (IMPORT-15, kvellLeave.ts) | b: the same (IMPORT-15, kvellLeave.ts) |
| V5.4.3 | c: Kvell keeps no uploaded file; a sheet, calendar, message or Kvell file is read in the browser and only its values are saved (IMPORT-1, SETUP-43, LEAVE-13, FILE-4), and mail attachments are refused (ACCESS-26) | c: Kvell keeps no uploaded file; a sheet, calendar, message or Kvell file is read in the browser and only its values are saved (IMPORT-1, SETUP-43, LEAVE-13, FILE-4); this platform takes no mail | c: Kvell keeps no uploaded file; a sheet, calendar, message or Kvell file is read in the browser and only its values are saved (IMPORT-1, SETUP-43, LEAVE-13, FILE-4); this platform takes no mail |
| V6.1.1 | SF-4 | CF-2 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V6.1.2 | c: Salesforce has no list of banned words to set; Kvell keeps no passwords | CF-2 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V6.1.3 | SF-3 | CF-2 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V6.2.1 | SF-4 | CF-2 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V6.2.2 | c: Salesforce's own sign-in, which Kvell doesn't change and which has no setting for it | CF-2 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V6.2.3 | c: Salesforce's own sign-in, which Kvell doesn't change and which has no setting for it | CF-2 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V6.2.4 | c: Salesforce's own sign-in, which Kvell doesn't change and which has no setting for it | CF-2 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V6.2.5 | SF-4 | CF-2 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V6.2.9 | c: Salesforce's own sign-in, which Kvell doesn't change and which has no setting for it | CF-2 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V6.2.10 | SF-4 | CF-2 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V6.2.11 | c: Salesforce's own sign-in, which Kvell doesn't change and which has no setting for it | CF-2 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V6.2.12 | c: Salesforce's own sign-in, which Kvell doesn't change and which has no setting for it | CF-2 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V6.3.2 | SF-1 | CF-3 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V6.3.3 | SF-3 | CF-2 | WIN-1 |
| V6.3.5 | SF-11 | CF-7 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V6.3.6 | SF-3 | CF-2 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V6.3.7 | c: Salesforce's own sign-in, which Kvell doesn't change and which has no setting for it (it emails the user on such changes) | CF-2 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V6.3.8 | c: Salesforce's own sign-in, which Kvell doesn't change and which has no setting for it | c: Access and the identity provider own sign-in; Kvell only checks Access's signed note (signin.ts) | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V6.4.2 | SF-4 | CF-2 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V6.4.3 | SF-3 | CF-2 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V6.4.4 | SF-10 | CF-9 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V6.4.5 | c: Kvell uses no expiring certificate or credential of its own | CF-3 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V6.4.6 | SF-10 | CF-2 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V6.5.1 | c: Kvell issues no sign-in codes; its ask-first code is single-use, 5 minutes, keyed to the session (API-14) | c: Access and the identity provider own sign-in; Kvell only checks Access's signed note (signin.ts) | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V6.5.4 | c: Kvell issues no sign-in codes; its ask-first code is single-use, 5 minutes, keyed to the session (API-14) | c: Access and the identity provider own sign-in; Kvell only checks Access's signed note (signin.ts) | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V6.5.5 | c: Kvell issues no sign-in codes; its ask-first code is single-use, 5 minutes, keyed to the session (API-14) | c: Access and the identity provider own sign-in; Kvell only checks Access's signed note (signin.ts) | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V6.5.6 | SF-10 | CF-9 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V6.6.1 | SF-3 | CF-2 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V6.6.2 | c: Kvell issues no sign-in codes; its ask-first code is single-use, 5 minutes, keyed to the session (API-14) | c: Access and the identity provider own sign-in; Kvell only checks Access's signed note (signin.ts) | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V6.8.4 | c: Salesforce's own sign-in, which Kvell doesn't change and which has no setting for it | b: Kvell needs no step-up; it trusts only Access's signed note (signin.ts, CLOUD-1) | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V7.1.1 | SF-5 | CF-1 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V7.1.2 | SF-5 | CF-1 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V7.1.3 | SF-3 | CF-1 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V7.2.2 | c: Salesforce's own sign-in, which Kvell doesn't change and which has no setting for it | b: each request carries Access's signed, expiring note, not a fixed key (signin.ts) | c: no sessions: one person on their own computer; the page key, made new each start (windows/server.ts:101), only shows a call came from Kvell's own page (DESK-1) |
| V7.2.4 | c: Salesforce's own sign-in, which Kvell doesn't change and which has no setting for it | c: Access and the identity provider own sign-in; Kvell only checks Access's signed note (signin.ts) | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V7.3.1 | SF-5 | CF-1 | WIN-1 |
| V7.4.1 | c: Salesforce's own sign-in, which Kvell doesn't change and which has no setting for it | CF-1 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V7.4.2 | SF-10 | CF-9 | WIN-1 |
| V7.4.3 | c: Salesforce's own sign-in, which Kvell doesn't change and which has no setting for it | CF-2 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V7.4.4 | c: Salesforce's header has Log Out | CF-1 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V7.4.5 | SF-10 | CF-9 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V7.5.1 | SF-3 | CF-2 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V7.5.2 | c: Salesforce's own sign-in, which Kvell doesn't change and which has no setting for it | CF-2 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V7.5.3 | c: no transaction warrants step-up; large changes and sending ask first (API-13, API-14) | c: no transaction warrants step-up | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V7.6.1 | SF-3 | CF-1 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V7.6.2 | c: Salesforce's own sign-in, which Kvell doesn't change and which has no setting for it | c: Access and the identity provider own sign-in; Kvell only checks Access's signed note (signin.ts) | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V8.1.1 | b: docs/protocol/access.md (ACCESS-1 to ACCESS-51) | b: CLOUD-1, CLOUD-4, ACCESS-42 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V8.1.2 | b: ACCESS-2 (every field), ACCESS-28, ACCESS-43 | b: the same door, with each location private (ACCESS-42, CLOUD-3, CLOUD-4) | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V8.1.3 | b: the only such attributes are the form's: how long it was open (FORM-8) and how many requests came today from an address and at a location (FORM-9, FORM-10); an admin's access uses no time, place, IP or device | b: the same form rules (FORM-8, FORM-9, FORM-10, CLOUD-550) | b: the computer's own address only (DESK-1) |
| V8.1.4 | c: no risk-based decisions | c: no risk-based decisions | b: DESK-1 |
| V8.3.2 | b: permission and sharing changes apply at once, and a save after losing a location is refused at once; only getting access back shows within half a minute (ACCESS-47) | CF-1 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V8.4.1 | SF-2 | b: ACCESS-42 through the one door (CLOUD-3, CLOUD-4) | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V9.2.2 | c: Kvell accepts no tokens itself | b: checks the note's signer, issuer, audience and expiry (signin.ts) | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V9.2.4 | c: Kvell issues no tokens | b: Access tags each note with this Kvell's audience, checked against ACCESS_AUD (signin.ts) | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V10.1.2 | c: Kvell is neither an OAuth client nor a server; sign-in is Salesforce's (the CLI's own login, API-1) or Access's | c: Kvell is neither an OAuth client nor a server; Access signs people in (CLOUD-1) | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V10.2.2 | c: Kvell is neither an OAuth client nor a server; sign-in is Salesforce's (the CLI's own login, API-1) or Access's | c: Kvell is neither an OAuth client nor a server; Access signs people in (CLOUD-1) | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V10.2.3 | SF-8 | c: Kvell is neither an OAuth client nor a server; Access signs people in (CLOUD-1) | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V10.3.2 | b: KvellApi runs as the signed-in admin (API-2) | b: the person comes from the note's email alone (signin.ts, CLOUD-4) | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V10.3.4 | c: Kvell is neither an OAuth client nor a server; sign-in is Salesforce's (the CLI's own login, API-1) or Access's | c: Kvell is neither an OAuth client nor a server; Access signs people in (CLOUD-1) | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V10.4.4 | SF-8 | c: Kvell is neither an OAuth client nor a server; Access signs people in (CLOUD-1) | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V10.4.5 | SF-8 | c: Kvell is neither an OAuth client nor a server; Access signs people in (CLOUD-1) | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V10.4.6 | SF-8 | c: Kvell is neither an OAuth client nor a server; Access signs people in (CLOUD-1) | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V10.4.8 | SF-8 | c: Kvell is neither an OAuth client nor a server; Access signs people in (CLOUD-1) | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V10.4.9 | SF-8 | CF-9 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V10.4.10 | c: Kvell is neither an OAuth client nor a server; sign-in is Salesforce's (the CLI's own login, API-1) or Access's; the CLI is a public client | c: Kvell is neither an OAuth client nor a server; Access signs people in (CLOUD-1) | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V10.4.11 | SF-8 | c: Kvell is neither an OAuth client nor a server; Access signs people in (CLOUD-1) | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V10.4.16 | c: Kvell is neither an OAuth client nor a server; sign-in is Salesforce's (the CLI's own login, API-1) or Access's | c: Kvell is neither an OAuth client nor a server; Access signs people in (CLOUD-1) | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V10.5.1 | c: Kvell is neither an OAuth client nor a server; sign-in is Salesforce's (the CLI's own login, API-1) or Access's | c: Kvell is neither an OAuth client nor a server; Access signs people in (CLOUD-1) | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V10.5.3 | c: Kvell is neither an OAuth client nor a server; sign-in is Salesforce's (the CLI's own login, API-1) or Access's | c: Kvell is neither an OAuth client nor a server; Access signs people in (CLOUD-1) | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V10.7.3 | SF-8 | c: Kvell is neither an OAuth client nor a server; Access signs people in (CLOUD-1) | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V11.1.1 | SF-12 | CF-6 | c: the page key is made new each start (windows/server.ts:101) and written only to a running file in the person's own folder (windows/server.ts:188, mode 0600 where the system honours it; on Windows the folder's own permissions, WIN-2), removed when Kvell stops; it has no other key |
| V11.1.2 | SF-12 | CF-6 | c: the page key is made new each start (windows/server.ts:101) and written only to a running file in the person's own folder (windows/server.ts:188, mode 0600 where the system honours it; on Windows the folder's own permissions, WIN-2), removed when Kvell stops; it has no other key |
| V11.1.4 | b (gap): Kvell uses SHA-256 to compare form keys (KvellTimeOffForm.cls:169), HMAC-SHA-256 for ask-first codes (KvellApi.cls:332), compared by their SHA-256 in constant time (KvellApi.cls:324, API-14) and Salesforce's random numbers for support codes (KvellAnswers.cls:77); TLS and storage encryption are the platform's; no plan for newer standards is written | b (gap): RS256 checks Access's note (signin.ts:58), SHA-256 makes ids (front.ts:98) and compares form keys, in constant time (place.ts:33, place.ts:48, CLOUD-551); no plan for newer standards is written | b (gap): random bytes make the page key, compared in constant time (windows/server.ts:101, :157); no plan for newer standards is written |
| V11.2.2 | b: a form key is replaced at once (FORM-27); an email address by a new one (ACCESS-50) | b: Setup's Make a new link replaces a location's key at once (FORM-27, CLOUD-551, CLOUD-552) | b: new key each start (DESK-1) |
| V11.2.5 | b: keys compared by digest in constant time; nothing decrypted (FORM-25) | b: CLOUD-551 | b: timingSafeEqual (windows/server.ts) |
| V11.3.5 | c: Kvell does no encryption of its own; TLS and storage encryption are the platform's | c: Kvell does no encryption of its own; TLS and storage encryption are the platform's | c: Kvell does no encryption of its own; TLS and storage encryption are the platform's |
| V11.7.2 | b: the form loads nothing (FORM-2); reasons stay on Time off (ACCESS-7) and are blanked over the API (API-6) | b: FORM-2, CLOUD-550 | b: ACCESS-7 |
| V12.1.1 | SF-7 | CF-4 | c: local only |
| V12.1.2 | c: Salesforce sets its own ciphers | CF-4 | c: local only |
| V12.1.3 | c: no mutual TLS | c: no mutual TLS | c: no mutual TLS |
| V12.3.5 | c: one platform, no internal services | b: the Worker reaches its Durable Object by binding only (worker.ts, wrangler.jsonc) | c: one process |
| V13.1.1 | SF-9 | b: its only outside service is Access's keys (signin.ts) | b: none (windows/server.ts) |
| V13.1.2 | c: Salesforce's own limits | b (gap): the place answers one call at a time (CLOUD-3); Access's keys are fetched at most every 5 minutes (signin.ts:38), but no limit or behaviour for that fetch is written down | c: one process |
| V13.1.3 | b: 60-second limit, then say it can't tell (API-12) | b (gap): Access's keys are asked at most every 5 minutes (signin.ts:38), but the fetch has no timeout (signin.ts:39); a code change | c: no outside service |
| V13.1.4 | SF-12 | CF-6 | c: the page key is made new each start (windows/server.ts:101) and written only to a running file in the person's own folder (windows/server.ts:188, mode 0600 where the system honours it; on Windows the folder's own permissions, WIN-2), removed when Kvell stops; it has no other key |
| V13.2.2 | SF-1 | CF-3 | c: one process, one person |
| V13.2.5 | SF-9 | b: fetches only the team's keys; the form's page may connect only to itself (signin.ts, front.ts) | c: makes no requests |
| V13.2.6 | c: no outside connections | b (gap): the one connection, to Access's keys, has no timeout (signin.ts:39); a code change | c: none |
| V13.3.2 | SF-12 | CF-3 | c: the page key is made new each start (windows/server.ts:101) and written only to a running file in the person's own folder (windows/server.ts:188, mode 0600 where the system honours it; on Windows the folder's own permissions, WIN-2), removed when Kvell stops; it has no other key |
| V13.3.4 | SF-12 | CF-6 | c: the page key is made new each start (windows/server.ts:101) and written only to a running file in the person's own folder (windows/server.ts:188, mode 0600 where the system honours it; on Windows the folder's own permissions, WIN-2), removed when Kvell stops; it has no other key |
| V13.4.7 | c: Salesforce serves only what is deployed | b: every request goes through the Worker first, which serves only named files (wrangler.jsonc run_worker_first, front.ts) | b: serves only named files (windows/server.ts) |
| V14.1.1 | SF-14 | CF-10 | WIN-2 |
| V14.1.2 | SF-14 | CF-10 | WIN-2 |
| V14.2.2 | c: Salesforce's own | b: no-store on the Worker's own answers (front.ts:15) and on every /apex answer (CLOUD-11, front.ts:38) | b: no-store (windows/server.ts:140) |
| V14.2.4 | SF-14 | CF-10 | WIN-1 |
| V14.2.5 | c: Salesforce's own | b: unknown paths get 404 (front.ts:280), and every /apex answer carries Cache-Control: no-store (CLOUD-11, front.ts:38) | c: local, nothing cached |
| V14.2.7 | SF-14 | CF-10 | WIN-2 |
| V14.2.8 | c: Kvell keeps no uploaded file; a sheet, calendar, message or Kvell file is read in the browser and only its values are saved (IMPORT-1, SETUP-43, LEAVE-13, FILE-4), and mail attachments are refused (ACCESS-26) | c: Kvell keeps no uploaded file; a sheet, calendar, message or Kvell file is read in the browser and only its values are saved (IMPORT-1, SETUP-43, LEAVE-13, FILE-4); this platform takes no mail | c: Kvell keeps no uploaded file; a sheet, calendar, message or Kvell file is read in the browser and only its values are saved (IMPORT-1, SETUP-43, LEAVE-13, FILE-4); this platform takes no mail |
| V15.1.1 | SF-13 | CF-10 | WIN-3 |
| V15.1.3 | b: big changes ask first (API-14); imports save in parts of at most 40 records, one after another (IMPORT-11); a call Salesforce doesn't answer in 60 seconds says so (API-12) | b: a call is at most 10 MB (front.ts:14), answered one at a time (CLOUD-3) | b: IMPORT-11; a call is at most 50 MB (windows/server.ts:41) |
| V15.1.4 | b: no outside library is shipped but Salesforce's own Lightning framework (lwc in package.json), which is Salesforce's platform here | b: lwc, bundled into cloudflare/app.ts by its build (cloudflare/rollup.config.mjs); package.json otherwise holds build tools | b: lwc, bundled into windows/app.ts (windows/rollup.config.mjs) |
| V15.1.5 | b: the form's Guarded class is the one place past the guest's access (KvellTimeOffForm.cls:16, ACCESS-29, SECURITY.md) | b: the public form (SECURITY.md, CLOUD-550) | b (gap): starting the browser runs a program (windows/server.ts:209); not yet written down as dangerous functionality |
| V15.2.5 | b: the Guarded class does five narrow jobs and returns nothing it read except a refusal's words, which are the center's own (KvellTimeOffForm.cls:16, FORM-23) | b: the form's call is its own and reaches no admin call (CLOUD-550) | b: the browser is started only with Kvell's own address, never with anything a request sent (windows/server.ts:209, :245) |
| V15.3.7 | b: the form is an @AuraEnabled method with typed arguments (KvellTimeOffForm.cls:74); KvellApi's POST takes one JSON body and its GET reads named query parameters, each once (KvellApi.cls:57) | b: JSON body only (CLOUD-550) | b: JSON body only (windows/server.ts:169) |
| V15.4.2 | b: checked as it saves (HIST-3) | b: one keeper, one call at a time (CLOUD-3) | b: HIST-3, one call at a time in one process (windows/server.ts) |
| V16.1.1 | SF-11 | CF-7 | c: no log beyond Kvell's own history (HIST-6) |
| V16.2.1 | b: history and support log keep who and when (HIST-6, HIST-10) | b: the same (CLOUD-3) | b: the same history (HIST-6) |
| V16.2.3 | SF-11 | CF-7 | c: no log beyond the history |
| V16.2.4 | SF-11 | CF-7 | c: no log beyond the history |
| V16.3.1 | SF-11 | CF-7 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| V16.3.3 | SF-11 | CF-7 | c: no attacker-facing path (DESK-1) |
| V16.4.1 | b: ACCESS-51's lines are fixed words plus an address; every other support-log line keeps only the kind of error and where in Kvell's code it happened, never its message or stack trace (HIST-10; KvellAnswers.cls:125, KvellAnswers.cls:135) | b (gap): the Worker's own log lines are fixed words: the overseers' setting (CLOUD-8), refusals with the path and /form masked (CLOUD-9, front.ts:85) and blocked-policy reports naming only the directive (CLOUD-12, front.ts:65); but nothing guards what else is logged; a code change if wanted | c: no log beyond the history (HIST-6) |
| V16.4.2 | b: history and support log can't be edited or deleted (ACCESS-20, ACCESS-21) | CF-3 | c: no log beyond the history |
| V16.4.3 | SF-11 | CF-7 | c: no log beyond the history |
| V16.5.2 | b: says when it can't tell (API-12) | b: keeps nothing half done (CLOUD-2); Access down means nobody is answered (signin.ts) | b: DESK-2 |
| API2-P10 | c: no API key is used | b: no API key; who is asking comes from Access's note (signin.ts) | b: the page key is no identity; one person (DESK-1) |
| API2-P2 | b: the connector uses the CLI's own login, which is the admin (API-1, API-2) | b: CLOUD-1 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| API2-P5 | SF-3 | CF-2 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| API2-P6 | SF-3 | CF-2 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| API2-P7 | SF-3 | CF-2 | WIN-1 |
| API2-P9 | SF-4 | CF-2 | c: one person on their own computer, no sign-in: Kvell answers only 127.0.0.1 and its page's key (DESK-1) |
| API3-P5 | b: KvellApi answers { ok, kind, message } (API-2); the form answers an outcome (FORM-2) | b: { outcome, errors, message } (CLOUD-550) | b: DESK-6 |
| API3-P6 | SF-6 | b: the form answers only the outcome (CLOUD-550) | c: one person |
| API4-P4 | b: FORM-9, FORM-10 | CF-8 | c: one person |
| API4-P7 | c: nothing Kvell does is metered on Salesforce | CF-8 | c: nothing metered |
| API6-P1 | b: the form and forwarded mail are named (SECURITY.md) | b: the form (SECURITY.md, CLOUD-550) | c: no public flow |
| API6-P2 | b: SECURITY.md table | CF-8 | c: no public flow |
| API6-P4 | b (gap): no CAPTCHA yet; whether to add one is an open question for the project's owner (SECURITY.md, "What these protections don't cover") | b (gap): the same open question (SECURITY.md) | c: no public flow |
| API6-P6 | c: Salesforce's own network | CF-8 | c: local only |
| API7-P1 | c: no outbound calls | b: a Worker has no local network; its only outside call is Access's keys (signin.ts) | c: no outbound calls |
| API7-P4 | c: Kvell fetches no address anyone gives it | c: Kvell fetches no address anyone gives it | c: Kvell fetches no address anyone gives it |
| API7-P7 | b: FORM-4, API-5 | b: FORM-4 (CLOUD-550) | b: DESK-6 |
| API7-P8 | c: Kvell passes on no outside answer | c: Kvell passes on no outside answer | c: Kvell passes on no outside answer |
| API9-P2 | SF-9 | b: one Worker, one Durable Object, Access (worker.ts, wrangler.jsonc) | c: none |
| API9-P3 | b: docs/protocol/api.md | b: the form's call (CLOUD-550); the admin calls are the screens' own, answered as Salesforce's are (CLOUD-1, docs/protocol/cloud.md) | c: no API |
| API9-P5 | c: Kvell's source is published under the PolyForm Noncommercial licence (source-available, LICENSE.md); its docs are public on purpose and hold no secret | c: the same (LICENSE.md) | c: the same (LICENSE.md) |
| API9-P6 | b: one REST version, /kvell/v1 (KvellApi.cls) | CF-5 | c: one local address |
| API9-P7 | SF-14 | CF-10 | WIN-2 |
| API9-P8 | SF-13 | CF-10 | WIN-3 |
| API10-P1 | SF-14 | CF-10 | c: no outside provider |
| API10-P3 | b: Kvell takes in no outside service's data (SF-9 confirms no callouts) | b: only Access's keys, used only to verify (signin.ts) | c: none |

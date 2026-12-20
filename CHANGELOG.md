# Changelog

All notable changes to `agience-chorus` are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [0.5.11] - 2026-12-20

### Added

- An open Telegram or Slack group whose binding names an answer key now answers each message in its thread: it looks up the message's words in the binding's public collections on that key alone, whoever asked, and quotes what it found with the title and id of each source, or says it does not know. The message is only ever a search, so nothing it asks for is done.
- A Telegram or Slack binding can name an outbox: each update in it is posted to the group by the bot itself, once, and a restart posts nothing twice. An update reaches the outbox only when the operator approves the Inbox item that proposes it.
- Iris can hold a Telegram group or chat in Agience, as it does a Slack conversation: the bot reads messages through the Bot API and posts an agent's reply in answer to the message it replies to. A group can be bound as open: a message from someone with no linked account is kept in the group's collection, marked as outside text with who sent it, written on a key that can only add there. Each poster in an open group is held to a size cap, a rate limit and no repeated text. The bot token is a sealed credential released for the Bot API only and is kept out of the logs.
- A grant request waiting on a person who administers its resource now shows in the Inbox under Needs you, with Approve and Decline in place. Approve proves the grant it writes in the person's Origin session and sends the proof with it; Decline refuses it. Only requests Mantle lists for the person are shown.
- Where a node keeps each person's key in their own custody, a new passkey whose secret opens nothing yet asks once for the person's recovery code, opens the key with it, and wraps the key under the new passkey too, so it opens the key from then on. A code of the wrong length is refused plainly, a wrong code says so and can be tried again, and skipping leaves the key closed.
- Where a node keeps each person's key in their own custody and one secret alone opens it, the app makes a recovery code at sign-in, shows it once until the person confirms they saved it, and wraps the key under it too. The code is kept nowhere in the browser; a person whose key two secrets already open is not asked.

### Changed

- Local development reaches Origin at its own address (`http://localhost:8080`), as a deployment does; the dev server proxies nothing. Origin's `FACET_URI` names the dev server, so Origin answers it cross-origin.
- A work item's queue takes P0 before P4, then the oldest, lets a claimer narrow a claim to one role, and holds a claim an hour from its last renewal. Its priority is one of P0 to P4.
- Where a node keeps each person's key in their own custody, the app opens it for the sign-in it is used in and names no holder: the node serves the key to that sign-in alone, and signing out closes it.
- A job approved at Origin (a timer, a run) gets its own key at the node that runs it, opening only what it reaches. On the hosted node the app first asks once whether the server may hold that key until the job ends; without that, the job is not armed or run.

### Fixed

- In local development the dev server sends Origin's job-grant, key, slip and approvals pages to Origin, so arming a timer or opening a key opens Origin's page, not an empty app route.

## [0.5.10] - 2026-12-18

### Fixed
- The workflow view keeps saying a run waits for approval at Origin, and shows the run's result, when the app sends the workflow again during the run: a read that answers takes back only what a read said.
- A paste of text copied out of an artifact is recorded as pasted from that artifact, where it was recorded as pasted from the clipboard, so the claim check counts a paste of the author's own text as theirs and an export names the source artifact. The editors note which artifact a copy or cut came from; any other paste is still from the clipboard.
- The Share dialog names a member of a workspace who joined by an invite the owner sent, by their name (else their address), where it showed an id.

### Added
- A permission slip opens in its own window: what it lets someone do, on what and until when, and an Approve button. Approving shows those terms once more, then the person signs it with their own passkey at Origin, and the signed slip is saved on the slip.
- An artifact edited in two places says so in its window: who wrote the other version and when. Compare shows both side by side, and a person who can edit keeps either one or writes a merge, which settles the two with a version naming both.

### Changed
- An approval can be withdrawn as well as approved or declined.

### Fixed
- A person who holds Share on an item, such as a Collaborator, can invite from its Share dialog. The dialog reads the right to invite from the person's own actions on the item, not from whether they may read the full list of who has access.
- An invite to more than you hold is refused with what it would grant on an item the core holds too, as it already was elsewhere: the invite Mantle narrowed is revoked before any mail goes out.

## [0.5.9] - 2026-12-12

### Fixed
- The workflow view gives each read (the catalogue, and the operator and item names) 30 seconds. A read that does not answer in that time is named in the view, where before it read for ever; a run keeps no deadline. An artifact the host never sends is reported after the same wait, and a catalogue that is not an object is a failed read.

### Changed
- Comments and test notes state each rule as the rule, with no internal ids. The bundles that embed Crystal's workflow code are rebuilt to match it.

## [0.5.8] - 2026-12-12

### Fixed
- A picker's search box finds a listed collection from part of its name ("Boar" finds "Board"): the collections whose title holds the typed text come first, then those the search finds.
- A session that ends while an edit is on its way brings the person back where they were once they are signed in again, including when the identity provider signs them in at once with no page: the page and its open artifact windows come back, the refused edit is sent again, and a notice says the session ended and whether the edit was saved. The provider's sign-in page is told why the person is there, for a session that ended and for a sign-out, which before reached it with no reason.
- The invitation page names the item by the name its owner confirmed and the role the invite grants, from the actions a core-only invite's mail carries. The Share dialog, showing the list kept from its last open, says "Loading changes…" until the fresh read answers, so an invite accepted meanwhile reads as pending only until then.

## [0.5.7] - 2026-12-09

### Added

- The user menu (and More on a narrow screen) has Approvals, which opens the approvals page, where a person approves or declines what was asked of them.

### Changed

- Sharing an item made on the core asks Mantle for its preview and who has access, and makes, changes and revokes its grants there. Origin is asked only for an invite's address and its mail.
- Each artifact window's close button, and the editor's, is named Close and the artifact's title.
- Every way to assign an artifact to collections opens one picker, titled "Assign 1 artifact to collections" (or the count), with a confirm button that reads Assign.
- A workspace made by dropping artifacts on the header is named from them (the first one's name, and how many more), and one made from an untitled workspace artifact from that artifact, so no workspace is made unnamed.
- An empty workspace offers only what fills it: New artifact, Upload, or drop a file. Create a workspace is offered only when no workspace is open.
- A new artifact named after its type (Untitled Markdown) takes its name from its first line when it is saved with one. A name the person gives is never replaced.
- A workspace tab reads its name alone; only workspaces that share a name add the day or the minute they were made, and no label shows seconds.
- Adding an artifact to collections has one name, Assign to collections, in the right-click menu, the selection toolbar (which read Collect) and the open artifact's window (which read Collections).
- In an artifact's right-click menu, Archive, Remove from workspace and Delete each carry a short line saying what they do, and Delete sits apart from the other two.

### Removed

- The Dark mode button in the header and the Dark mode item in More, which flipped their own icon and changed nothing else: no dark theme exists for them to turn on.

## [0.5.6] - 2026-12-06

### Changed
- The create list opens on the everyday types (Markdown, Plain text, Collection, Chat), each declared by its type, with the rest under one More group.
- The preview before an invite names the item and its parents by title, the person reading it as You (and an item they made as made by you), each other person by name with their role (the actions on hover), and counts in the singular or plural.
- The first backlog item in a collection with no Number provider asks for the provider's name and prefix, makes it in the collection and links it, then creates the item; no link name or id is typed. A type names what a create needs set up in its `ui.setup`, per link.
- An artifact window fits the screen's width on a phone, with Close on screen, and a window dragged or resized past the right edge comes back in.
- A Show chip that is on can be turned off when its count drops to 0, and each Show chip says whether it is on to a screen reader.
- History says which version is chosen and which is current to a screen reader, and a list or version that could not be loaded offers Try again.
- On a phone the More menu offers Workspace details, by the name the wide header gives it.
- A right-click or a long touch on a workspace tab opens a menu with the workspace's full name, Rename, Close tab and Delete workspace, so a phone can rename a workspace and a delete is always chosen from the menu.
- The web app shows an error when an artifact's content cannot be loaded: a content URI that answers 403 or 404, or a content URL that cannot be signed, no longer shows the error page as the artifact's text or a blank viewer. Whether content is embedded as an image, audio, video or PDF comes from the type registry, and one hook reads the signed content URL for every viewer.
- Archiving a selection in the web app shows one notice, with one Undo that restores every artifact archived. Adding tags to a selection says how many artifacts refused the change, instead of passing over a refusal.

### Fixed
- An artifact archived from anywhere (its menu, the selection toolbar, the open artifact) is counted by the Archived chip at once, without a reload, and the All and Archived chips say which one is on.
- The command palette's Create Workspace and Create Collection make what they name: a workspace is named in the same dialog as the New workspace button, and a collection is made in the open workspace.
- The Bulk Tags dialog takes a tag typed without Enter, names each tag's remove button, says when the tags are saved, and asks before Replace with no tags clears every tag.
- The workflow view names each step's buttons (Move Step 2 up, Remove Step 2), disables up on the first step and down on the last, says when a move is saved or why it failed, keeps focus on the moved step, and names its schedule fields. An artifact window opens within the screen on a phone.
- A workspace's Filters button opens the drawer that holds the state filters, Sort and View, which had no control to open it; on a narrow screen the drawer wraps onto a second row instead of cutting Sort and View off.
- Assign to collections lists what Search finds for the name typed, shows the last list at once while it reads again, never offers "No collections yet" for a selection already in a collection, says whether each row is ticked, and names its search box.
- A drop onto a collection in a list adds through the same path as a drop on the open collection, in the person's own session, so a collaborator can open what was dropped. A type's drop names the native target its op dispatches to, and the web app takes that path itself for the platform's add.
- A timer can run on changes in a collection from its own view: Runs offers "When something changes in a collection", the collection is chosen by title, and the changes are named in words (an artifact added, changed or removed).
- The New workspace dialog's Create reads Creating… and cannot be pressed again while the workspace is made, a refused create is explained in the dialog, which stays open with what was typed, and the Description box is named by its label.
- The header's Ask anything box keeps the question when its chat cannot be made, so it can be sent again, and is named Ask anything for a screen reader.
- A refused drop on an artifact names the server's reason instead of the request's status code, and an item a drop did not take says why: the server's reason when it gives one, else that it could not be read with the drop or the artifact does not take its type.
- A collection created from the collection picker is ticked beside those already ticked and shows at once in the sidebar and every list. The picker lists collections and workspaces in one call and says so when that call fails.
- An artifact's editor and its dialog change its collections in one membership call. A refused change is shown, and the content edit saved with it is kept.
- A persona tool whose answer reports a failure sets `isError` on its result and keeps the same JSON body. A refused document write also carries the server's reason as `detail`.
- Caps opentelemetry-api below 1.46, whose keyword-only `get_logger` breaks every request through fastapi's request telemetry.

## [0.5.5] - 2026-12-02

### Changed
- Lumen's synthesis labels each cited pair whether it lies inside or outside the cone, and a collection that no source cites joins no pair.
- The web app's dev server serves `/config.js` from `AGIENCE_DEV_CONFIG_JS` when it is set.

### Fixed
- Saving a workflow whose step grant Origin refuses tells the person which item, which action and why, in a notice and in the save's reply, instead of saying OK.
- Caps opentelemetry-api below 1.46, whose keyword-only `get_logger` breaks every request through fastapi's request telemetry.
- A timer names an untitled target the way the person reads it, and takes the target's title from the person's context.
- Confirming an invite waits for Origin's preview before it sends.
- A collection view saves the members it holds when it saves.

## [0.5.4] - 2026-11-29

### Added
- Backlog items carry an assignee, role, kind, reference and note, with a chip for each later state.
- The Markdown editor records what you paste, saves through the document writer, and exports a document.

### Changed
- Facet lists workspaces from Mantle, and the share dialogue and dock menus are steadier.
- Invites name the role they grant.

### Fixed
- Facet sends titles exactly as they are shown, and numbers new items against the shown titles.

## [0.5.3] - 2026-11-18

### Added
- Approval levels are artifacts; requests, approvals and messages carry the level they were made at.
- Budget and spend types, and a role type for the roles collection.
- The Inbox reads invites, and accepting one opens the shared item.
- Timers fire on changes in a container, keep their titles, and show and take their times in local time.
- Deleting a workspace moves it to the trash, with undo and restore.
- A key artifact issues its own token and shows it once.
- The sidebar lists each workspace as a link to it.

### Changed
- Facet creates, saves, updates, trashes and lists through Crystal, and shows only the actions Mantle allows.
- Pickers and search choices run the platform search; Sage runs a search artifact.
- The share dialog and invites show members and roles as Mantle lists them.
- The phone layout shows one panel with a folded top bar.
- Dates read day first with 24-hour times; empty states, labels and tabs use sentence case.
- Visible text says artifact throughout.

### Fixed
- Workspace lists keep the newest read, retry the first read, and follow access changes.
- Clearing a search ends it, and late answers are dropped.
- An empty search says what was searched and where; an empty workflow says why nothing can be added or run.
- Escape closes the top window, and back closes dialogs.
- Arrow keys move between tabs, and search popovers open in the top layer.

## [0.5.2] - 2026-11-16

### Breaking
- `APP_RELEASE` for the web build now accepts a candidate id, `YYYYMM.DD.N-rc.M`, in addition to `YYYYMM.DD.N` and `YYYY.MM.N`. Other suffixes such as `-rc` or `-rehearsal` are still refused.

### Added
- The web build (`plugins/css-urls.ts`) now fails when the built CSS names a file the build did not emit, rather than shipping a stylesheet whose fonts or images would not load.
- `scripts/ci-web.sh <app>` runs the web app's CI in one command: it checks the Node major named in the workflow, then does a clean install, the production build, the tests where the app has a suite, and lint. The `web` job in `ci.yml` runs this script.
- Creating a workspace with `+` now opens a name prompt, offering the first free "Untitled workspace" number. Workspaces created by drop also take a free name.
- Workspaces with the same name are told apart in the tab bar, the workspace list and the command palette by the day they were made, for example "Untitled workspace · Nov 3".
- "Add to workspace" now asks which workspace to link the artifact to, from the artifact menu and the artifact views.
- Every artifact's context menu offers "Copy ID", in workspaces, in search results and on types that declare their own actions.
- A pending email invite in the share dialog shows the address it was sent to and when it was sent.
- "Resend" for a pending invite is now confirmed inline in the share dialog, with "Confirm and resend" and "Cancel", rather than through native browser dialogs.

### Changed
- A refusal from Origin on a job grant now ends the wait at once and shows Origin's own reason.
- Removing an artifact from a workspace shows the server's explanation when it is refused.
- Removal and creation messages say "artifact".
- The bundled DM Sans font files in `fonts.css` are referenced by a path relative to the stylesheet, so the build emits them as assets and the app serves them.

## [0.5.2] - 2026-11-15

### Added
- `ShareDialog` lists a pending email invite's address and the date it was sent, and `listGrants` carries both from Origin's `invited_address` and `sent_at` fields.
- Every artifact's context menu, in workspaces and in search results, offers "Copy ID", which copies the artifact's id to the clipboard.
- "Add to workspace" in the browser and the search panel asks which workspace to add the artifact to.
- The `[+]` button in the browser header asks for a name and description before creating a workspace, offering the first free "Untitled workspace" number.
- `scripts/ci-web.sh <app>` runs the web app's CI in one command: it checks the Node major named in `ci.yml`, installs from the lockfile, builds, runs tests where the app has a suite, and lints.
- The web build fails if the built CSS contains a `url()` naming a file the build did not emit (`plugins/css-urls.ts`).

### Changed
- Workspaces with the same name are told apart by the day they were created, in the tabs, the undocked-workspace menu and the command palette.
- "Resend" on a pending invite in `ShareDialog` is confirmed inline with "Confirm and resend", with Origin's preview, in place of a native browser confirm dialog.
- A refusal from Origin while waiting on a job grant ends the wait at once and shows Origin's own reason.
- Removing an artifact from a workspace that the server refuses shows the server's reason in an error toast.
- Invite refusals in `ShareDialog`, including the unverified-sender 403, are shown in Origin's own words.
- The `web` job in `.github/workflows/ci.yml` runs `scripts/ci-web.sh`, so GitHub and the internal gate run the same steps.
- The DM Sans font files in `fonts.css` are referenced by a path relative to the stylesheet, so the build emits them as assets and the app serves them.

## [0.5.1] - 2026-11-14

### Security
- The web app serves DM Sans from its own build (`@fontsource-variable/dm-sans`: latin and latin-ext, normal and italic, the weight and optical-size axes), loaded first from `index.tsx` through `src/fonts.css` (FR-023). A page load reaches no font host, so no third party learns the app's address or who opens it.

## [0.5.0] - 2026-11-14

### Breaking
- API keys are minted on Origin's own `/key` page, in the person's Origin session (`createKeyOver`). The app receives the key's id, never the token, so the returned key carries no `key` value.
- A key's term is at most 90 days: `keyExpiry` refuses a later expiry, and the `create_api_key` tool asks for `expires_at` within 90 days.
- `deleteAPIKey` revokes a key through Origin's `/key` page.

### Added
- Any artifact can be shared (FR-030). Share… is on every live artifact's context menu and in its window's header, and opens the share dialog for that artifact's own id.
- The share dialog loads the artifact's title from the store by its id, shows a preview and which parents it inherits access from, and for a container notes that access reaches everything inside. It refuses an artifact the store does not return.
- A link to one artifact that is not a workspace (`/<id>`) opens it in its own window when the person can read it, and is refused as a workspace link is otherwise.
- `askOrigin` (`api/jobGrants`) opens any of Origin's own pages, `/job-grant` by default.

## [0.4.1] - 2026-11-13

### Fixed
- A collection lists every item it holds. `getList` (`api/api.ts`) and `listWorkspaceArtifacts` (`api/workspaces.ts`) ask for 500 rows a page and follow `has_more` to the end, up to 40 pages; each row appears once, by `id`. The Backlog's Closed chip counts every closed item.

## [0.4.0] - 2026-11-13

### Breaking
- `create_api_key` (the host tool views call) now requires `expires_at`, a time within the next year; a call without it is refused. Affects any view or persona calling `create_api_key`.

### Added
- Invites addressed to the signed-in person appear in their Inbox with Accept and Decline (`IncomingInvites`), so an invite can be answered without the mailed link, which still works. Accept waits for access to reach the store, up to 20 seconds, then opens the shared item. If access has not arrived by then, a toast says it is on its way.
- `api/authority` adds `incomingInvites`, `acceptInvite` and `declineInvite`, which call `/invites/incoming`, `/invites/{id}/accept` and `/invites/{id}/decline`.
- `ShareDialog` lists an invite declined in the app as "invite declined", with no Resend button. Revoked invites stay out of the list.
- Backlog items (`application/vnd.agience.backlog-item+json`) have a `closed` state and a `closed_in` field naming the release they closed in. Their record window edits `state`, `priority` and `size` as selects limited to the type's values, and `closed_in` as text.
- Closed Backlog items, and Markdown reports whose `Status:` line starts with "closed", leave the open Backlog. A Closed chip appears in the filter chips when there are any, and shows them alone. Search results still include closed items.
- The record viewer supports a `select` field editor with an `options` list. A stored value outside the list is shown as is, and nothing new can be typed.
- New content type `application/vnd.agience.agent-memory+json`, for an agent's memory facts. Its `kind` is feedback, project, reference or user, and it has `name`, `summary`, `agent` and `title` fields.

### Changed
- Keys made through `createKeyOver` carry `expires_at`; the Key artifact asks for 1 to 365 days (30 by default) and shows the expiry, and the `application/vnd.agience.mcp-client+json` view asks for keys that expire a year from creation.
- `ShareDialog` shows invite failures inside the dialog. An unverified sender is told to verify their email address and then send the invite again. Other refusals show the reason Origin gave.
- A refused `create_api_key` call returns the server's own reason, such as where keys are made, instead of a bare HTTP error.
- The `application/vnd.agience.mcp-server+json` edit form has labels tied to its inputs, and its transport buttons expose their pressed state.

## [0.3.0] - 2026-11-12

### Breaking
- `APP_RELEASE` for the `astra` web build now takes a daily release id, `YYYYMM.DD.N` (from 2026-11-12), alongside the earlier `YYYY.MM.N`. Any other value, such as `202611.12`, fails the build.

### Added
- `_egress` accepts a new `IRIS_TEST_EGRESS_ALLOW` setting: a comma-separated list of exact host names that may resolve to local addresses, honoured only when `AGIENCE_PLANE` is `home`. Patterns and addresses are ignored, and every use is logged as a warning.
- `iris` has a new `use_server_tool` tool that runs one tool on an MCP server artifact with `tools/call`, through the same egress guard and the server's own key. A workflow's "Use a server tool" step runs it.
- The `application/vnd.agience.mcp-server+json` type has `url` and `access_key` fields. The key is sealed with the server artifact and sent as a Bearer token to that server only, and the view can set it and shows whether it is set.
- The MCP server view has a "List tools" button, backed by a new `server_tools` call in `McpAppHost` that relays `tools/list` through `iris` for the hosted server artifact only.
- A new `application/vnd.agience.backlog-item+json` type in `lumen` carries a `state` (`open`, `working`, `in_cut`, `validated`, `shipped`), a `size` (`S`, `M`, `L`), `raised_by`, `commits` and `release`.
- The `HelpDialog` has a "Get started" tab with five first steps and a "Send feedback" link to `connect@agience.ai`.

### Changed
- `call_mcp_server` reads a server artifact's `access_key` first, then falls back to the secret named by `transport.secret_id`. The secret is released only for that endpoint.
- `McpAppHost` now passes `artifact.updated` events to an open view, which receives the refreshed artifact, so changes made elsewhere, such as a timer recording a run, appear without a reload.
- The help dialog opens on "Get started" instead of the glossary, and its glossary text uses "an" before vowel-initial nouns.

### Fixed
- The shipped `fetch` bundle is rebuilt from source, so it carries the egress test allowance it ships with. Iris declares `use_server_tool` in its manifest and README, as it registers it.

## [0.2.28] - 2026-11-11

### Fixed
- A create refused from the artifact editor is shown, with the server's reason, instead of only logged to the console.

## [0.2.27] - 2026-11-10

### Fixed
- Sage's `ask` answers from what a linked collection or workspace holds, each item cited, rather than citing the container alone with no text.
- "New workspace" opens the workspace it makes, and a second click while the first is on its way makes no second one. The selection kept falling back to the Inbox before the preference that docks the new tab came back.
- The workflow editor names each linked item by its title, not its id; separates each value it shows; and refuses a step whose operator's inputs it can't read, rather than adding it with no values. The app's host answers `describe_items` (title and type of up to 100 items the person can read) for it.

## [0.2.26] - 2026-11-10

### Fixed
- Sage's `ask` answers from an item a workflow step links (`evidence`) and takes a step's earlier `input` as its question; a question is required.
- The workflow editor refuses a step missing a required value, as it did a missing item; shows each step's values beside its links; reads a run's result as one line per step; and says "Waiting for your approval at Origin…" while a Run now waits, and "Not run." when it is declined.

## [0.2.25] - 2026-11-10

### Changed
- "Run now" in the workflow editor asks for a one-shot grant: the app shows what the run reaches (the workflow, its steps' operators and the items they link, the links read in the person's session), the person approves that one run at Origin, and Lumen (`run_workflow_now`) runs it through the gateway on that grant, so a step can read the person's sealed items within it. `workflow_reach` names the reach.
- A timer's reach takes the target workflow's links as the person's session lists them: a persona cannot list a link to an item it cannot open, so a linked note was left out of the grant and its step failed.

## [0.2.24] - 2026-11-10

### Fixed
- Sage's "List my collections" asks for collections only; it read every artifact the caller reached.

## [0.2.23] - 2026-11-10

### Changed
- A workflow's invoke is the gateway's `workflow` dispatch: its steps run in Crystal, each on its own persona, so "Run now" and a timer reach steps served by other personas. A single step still runs in Lumen.

## [0.2.22] - 2026-11-10

### Fixed
- A workflow runs from its editor. "Run now" goes through Crystal as the person, the path a timer's firing takes, so each step reaches the persona that serves it; a person's Lumen delegation passes nothing on to another persona. The editor sends the workflow as the person's session reads it (`invoke_self`: the view's own artifact only), and Lumen uses it only when it cannot read the workflow's sealed steps itself, so a timer's run is unchanged. The workflow's Runs collection is made by the person, beside it; a run goes ahead without one.
- A timer aimed at a workflow with no steps is refused when armed: the editor's "No steps yet" holds a run block with an empty step list, which passed as something to run.

## [0.2.21] - 2026-11-10

### Fixed
- The workflow editor names each operator and recipe, and shows its description and input form. They are sealed under their owners' keys, so Lumen's catalogue called every one "Operator"; the app reads them in the person's session (`describe_operators`: operators only, title, description and input form only, at most 100 at once).
- The workflow editor adds, removes and runs steps of a person's own workflow. Its steps, Runs collection and title are sealed under the person's key, which Lumen's persona delegation does not open, so Lumen read none of them and its write was refused (403). The editor now sends Lumen the context it already holds in the person's session; Lumen checks the operator, makes the typed links and returns the steps, and the editor saves them as the person. Running from the editor and listing a workflow's steps read the same context. Lumen still confirms the person can read the workflow, and every step runs on their own grants.

## [0.2.20] - 2026-11-10

### Fixed
- A timer whose target has nothing to run is refused when it is armed, in words, before anything is approved at Origin. Armed on an empty workflow or transform, it failed every run. A run block under `transform` or `order`, where the runner also looks, counts.
- Manage Collections and Assign to Collections tick every container an artifact is in, workspaces included, and a change is made against that list. A workspace now offered there showed as not held, and checking it added the artifact again. Two workspaces of one name are told apart: one someone else owns reads "Workspace · shared with you".

## [0.2.19] - 2026-11-10

### Fixed
- A once-timer saved for a later time while armed runs again at that time. Its first run was taken as its only one, and an armed timer's artifact was read only when its last-read schedule said it was due, so an edit made after arming was never seen. An armed timer's artifact is now read again every 15 minutes, and a once-timer runs whenever its time is after its last run.

## [0.2.18] - 2026-11-10

### Fixed
- An artifact dropped on a workspace's tab goes into that workspace, and out of the open one when it came from it. The drop fell through to the tab bar, which made a new "Untitled Workspace" of it, so the artifact seemed moved and the workspace named never held it.
- Assign to Collections offers the workspaces the person may add to, marked as workspaces, after the collections: an artifact can be placed into a workspace shared with them.
- Docked tabs are no longer lost to another tab or device. The server replaces the docked list whole, and each page wrote it from what it last read, so one holding an older copy undocked what was docked since. A change is now applied as that page's additions and removals, to the server's list as it is now.
- A workspace can be deleted: right-click its tab. After a confirmation it goes for everyone it is shared with; what it holds is detached, not deleted. The Inbox is never offered.

## [0.2.17] - 2026-11-10

### Fixed
- Every workspace a person reaches can be docked: a Dock menu in the tab bar lists by name each one, their own and those shared with them, not yet a tab, and docks the one chosen. With nothing docked the bar says so and offers them all; before, it pointed to search, which returns no workspace, so an empty tab bar had no way out but a direct link or Ctrl+K.

## [0.2.16] - 2026-11-10

### Fixed
- A timer can be armed and run: its settings are sealed under its owner's key, which only its job grant opens for Lumen. Before the grant, `timer_reach` names what it needs to read (`need`) and the host reads those in the person's own session and asks again with their contexts, taken only for items Mantle shows the person can read; the list that results is what the person approves at Origin. Once approved, Lumen reads the timer's schedule on the grant's own delegation.

## [0.2.15] - 2026-11-10

### Changed
- A timer is armed on a job grant its owner approves at Origin, over what it runs and never its workspace. The host lists what the timer reaches, opens Origin's page, and hands Lumen the grant's id; Lumen keeps no key, and asks Origin for a firing's delegations only when the timer is due. Disarming stops the timer at once and offers to stop its grant at Origin. A refusal reads as a sentence, not a transport error. A timer armed on a key before is dropped and armed again.

### Fixed
- Ask anything answers from the person's own notes: a Chat asks the host's `ask_notes`, which calls Sage's grounded `ask` on the app's delegation for Sage and returns cited extracts, or says why nothing answers it. No model writes the reply, and no view but a Chat may ask. A tool's failure is shown in its own words; it was parsed as JSON and shown as "Something went wrong".

## [0.2.14] - 2026-11-10

### Fixed
- Requires agience-prism 0.1.11, whose sign-in bounds poller no longer refuses the first call a persona takes after a restart (Iris answered 401 to it).

## [0.2.13] - 2026-11-10

### Fixed
- A press in a dialog, menu or popover a window opened leaves the selection bar hidden: those are rendered outside the window, and "Select" in an artifact window's Manage Collections dialog counted as a press on the grid, so the bar came back while the window was in use.
- A window's Collections panel keeps showing a change until the artifact it holds does. The change patched the memberships but not `container_ids`, which the panel lists, and a reload of the window's artifact that had not caught up brought the old list back.

## [0.2.12] - 2026-11-10

### Fixed
- The workspace's selection bar stands aside while the person works in a floating window. It acts on the workspace grid's selection, and a right-click on an artifact in a collection window showed "1 selected" for the collection selected behind it: "Assign to Collections" then nested that collection instead of the artifact clicked. A press inside a window (`data-floating-window`) hides it; a press on the grid, or closing the window, brings it back (`hooks/useWindowInUse`).
- "Assign to collections…" works in a collection window: the window's artifacts had no handler, so the menu item did nothing. It opens the collection picker for that artifact.
- A window's Collections panel shows the memberships a change made at once, where it kept the old ones until a reload. The window, the collection window and the change itself share one helper (`api/collections.setArtifactCollections`), which tries every add and removal, reports a partial failure with what did change, and returns the memberships held afterwards.

## [0.2.11] - 2026-11-09

### Fixed
- Persona views run on production: a view is no longer a `srcdoc` frame, which inherits the app page's CSP (`script-src 'self'`), so every view's inline script and handler was refused, and timers could not be armed nor Inbox items approved. `McpAppHost` loads `view-host.html` from the app's own origin into the same frame, sandboxed without `allow-same-origin` (an opaque origin), and sends it the view's HTML, the view's CSP meta tag first, once it says it is ready; the host page becomes that document under the policy the edge gives its path alone. Checked in Chromium under both production policies: the view's inline module script and handler run and its messages reach the app, where the `srcdoc` frame is refused with production's error.

## [0.2.10] - 2026-11-09

### Fixed
- GitHub CI is green: the suite installs agience-origin with the other siblings, which `src/agience_chorus/tests/_origin_for_tests.py` imports to issue real delegations.

## [0.2.10] - 2026-11-09

### Changed
- The web app's footer shows the platform release it was built for and the agience-chorus commit it was built from, as GitHub shows them: `2026.11.4 · 6da03e5`, the release linked to its `platform/<id>` tag on agience-chorus and the commit to the commit. A build that is not a platform release shows `dev · <commit>`. The release comes from `APP_RELEASE` (YYYY.MM.N; any other value stops the build), which the publish workflow sets from a `release/<id>` branch; `package.json`'s `version` is no longer displayed. `/version.json` carries the same release (`dev` when there is none), commit and build time.

## [0.2.10] - 2026-11-09

### Fixed
- "Sign in again" (`OriginSessionNotice`) reaches Origin's sign-in form. Origin can still accept a stored token at `/auth/userinfo` after the session it was issued in has ended (the person was deactivated, or their Origin session ended first), while refusing `narrow` and `mantle-token` with 401. The button reloaded the app with that token, and on a service-provider deployment Origin's `/login` handed its own stale token straight back (silent SSO), so the same notice returned. Signing in again (`signInAgain` in the AuthProvider) now ends the local session first: the stored token, the held token for Mantle and the cached person. It then asks Origin's sign-in page for a fresh sign-in (`prompt=login`), or, on Origin's own deployment, goes to its authorization form. A live Origin session may still hand back a new token; the stale one is gone.

## [0.2.10] - 2026-11-08

### Removed
- The retired Lumen chat UI (`astra/web/src/legacy-lumen-ui/`). The sign-in page no longer lists `lumen.agience.ai` as a service provider or narrows a token for it to `ember`; the persona `lumen` is unchanged.

### Fixed
- The suite runs against a store and a node key of its own (`src/conftest.py`): a fresh empty shard and keys folder under the session's temp folder (`EMBER_SQLITE_DIR`, `EMBER_STORE_KEYS_DIR`), and a generated data key, also written into the session's `KEYS_DIR` for child interpreters. The sage tests read WordNet through the host's default store, which was the developer's `~/genesis-shard`, and blinded terms under `/data/keys/encryption.key`; on a machine with neither, 23 of them failed. Those that need WordNet's geometry build it from nltk's corpus.
- Facet's production build type-checks again: the sign-in tests stub `location.href` as one getter and setter pair instead of a value plus a setter of the same name (`tsc -b`, TS2300).

### Fixed (local check, 2026-11-08)
- The web app's sign-in page sends people to Origin's own sign-in page (`/auth/authorize`: a password, a mailed code, a new account or a provider), which starts their Origin session; it posts no password or code itself. A waiting service provider is returned to after the sign-in.
- With no Origin session, or one for another person, the app says so and offers to sign in again (`OriginSessionNotice`), rather than showing an empty workspace. A service-provider deployment (`idpUri` on another host, as in production) signs in again at the IdP's page.
- One request for the token for Mantle is shared by every caller while it is in flight, and the token is kept until shortly before it expires. The request names the person signed in (`expect_sub`), and a token for anyone else, or Origin's 409, is refused: nothing is kept and the person is asked to sign in again.
- Opening a workspace (by its tab, on load, by creating one) puts its id in the route, so Share in the header names the workspace that is open. `/` and `/:artifactId` are one route.
- After an invite is accepted, the claim page says "Setting up access" until Mantle opens the item, then opens it. The wait stops when the page is left, and when Origin holds no session (the page then asks to sign in again).
- The Share dialog drops an invite whose claims are spent, and names members and preview grantees by their display name at Origin, or "Someone" with the start of their id. The collection dialog shows a spent invite as accepted.
- The claim page asks a person whose address is not verified to verify it first, with a button that sends the link, rather than saying the invite is for a different account.
- The dev server proxies Origin's `/login`, `/passkey`, `/account`, `/logout` and `/web/*`, and leaves `/auth/callback` to the web app. A 401 from Mantle returns to the app's root, which routes to its sign-in page.
- Sign-in with no provider named (the invite page's "Sign in to continue") goes to Origin's own chooser, not to Google. Origin's address is used without a trailing slash, so `originUri: '/'` in local development reaches `/auth/authorize` and `/auth/token` on this host.

### Changed (review 31)
- The `agience-prism[wire,trust]` floor is 0.1.9.

### Changed (review 23)
- The web app narrows every token in the person's Origin session (`auth/sessionToken.ts`), and calls Mantle, its events socket and uploads on the token Origin addresses to Mantle (`auth/mantleToken.ts`); the person's own token goes to Origin's routes alone.

### Fixed (tester, 2026-10-31)
- A shift-click selects the run between two artifacts as the grid or list shows them, in the archived view too.
- The bulk toolbar offers Restore when the selection holds archived artifacts.
- The Share dialog's invite controls are off, with the reason shown, for someone who may not share.
- The bulk collection picker shows a collection some of the selection belongs to as mixed. A click cycles it through all, none and back to mixed, and a mixed collection left as is changes nothing.

### Changed (review 22)
- `use_secret` sends a fresh nonce in `/use` and opens the copy only when Origin's verdict names it, that copy's digest and the endpoint list's as Mantle served them.
- Test fixture `origin_issuer.answer` builds Mantle's `/use` answer per request.

### Changed (review 21)
- A persona opens a sealed secret only on Origin's verdict (`prism.trust.use_verdict`), matched to the Origin delegation it acts on, proven as its own; a grant key uses no secret and Mantle is not asked (`_secrets.use_secret`). Seraph reads no credential on a grant key.
- Ophan's billing mail reads a billed person's address through Origin's `/internal/billing-recipients/{id}`, and records billing there on activation and on a plan change.
- Test fixture `origin_issuer` mints through Origin's own issuers under a throwaway key.

### Changed (review 19)
- Seraph's token check lists no Mantle-signed delegation class.

### Changed (review 17)
- The preview shows the item itself (who made it, when, and how many members and grants it has).

### Changed (review 16)
- Origin's preview shows each parent's creator and creation date beside its id.

### Changed (review 15)
- The unused `createGrant` in `api/artifacts.ts` and `resendInvite` in `api/collections.ts` are removed: every invite or grant goes through `collections.createGrant` with Origin's preview.
- Before an invite or a grant is sent, Facet shows Origin's preview of the item (its parent chain and who already holds it). The owner confirms it, and the make names its digest. A resend confirms a fresh preview.

### Changed (review 14)
- The share dialog takes the item from the open route, never from Mantle's object, and refuses when they differ. The owner confirms the item by name and id before an invite is sent, Facet sends that name, and Facet shows Origin's echo of the item, name and address. An echo naming another item is refused.
- The collection detail view confirms an invite the same way and shows Origin's echo.
- The "Require Identity" checkboxes are removed from the grant dialog.

### Changed (round 13)
- Facet reads the grants on a resource from Origin's own record (`GET /auth/me/authority/grants`) and names only those in a change: a revocation or change goes to Origin by Origin's grant id, and Origin builds the entry from its own row. A row Mantle listed is refused before anything is sent, and a new grant's id is Origin's.
- An invite is made at Origin for one email address, which Origin mails (`POST /auth/me/authority/invites`); Facet never holds the link and shows "Invite sent to <address>". No invite is made without an address. A resend asks the owner for the address again.
- The claim page reads an invite's context from Origin in the person's Origin session (`POST /auth/me/authority/invite-context`); the token never reaches Mantle.

- Facet claims an invite at Origin, in the claimant's Origin session, from its token alone (`POST /auth/me/authority/claim`), never through Mantle.

### Changed (review 12)
- Facet makes every grant, invite, change and revocation at Origin, in the person's Origin session (`api/authority.ts`: `POST {ORIGIN_URI}/auth/me/authority/entries`, `credentials: 'include'`, `X-Origin-Session`), never at Mantle's `/grants`. An invite's claim token is made in the browser and Origin holds only its digest; the share dialog gives the owner the link to pass on, and a new link is a new invite with the old one revoked.
- Lumen reaches Sage for a person by a per-hop exchange at Origin (`agience_chorus._hop`): its own narrowed delegation exchanged (RFC 8693, `audience=sage`, its own key as client assertion) for one narrowed to Sage. It asks for no other hop.
- Astra's `GET /stream/sessions` takes only the stream's own key; a person's token is refused and never forwarded to Mantle.
- A credential's endpoint path is percent-decoded until stable (at most 8 rounds) before it is matched.

### Changed (review 11)
- Lumen never passes a person's request on to another persona: a person reaches each persona only through the delegation Origin narrows to it; a grant key still runs a cross-persona workflow.
- A credential's endpoint is matched as the sender reaches it: the path is percent-decoded and its `.` and `..` segments resolved, and an endpoint with a user part, a backslash, whitespace, control characters or a host that is not plain ASCII is refused.
- The web app exchanges the person's token at Origin before every call to Crystal or a persona (`auth/narrowed.ts`): a delegation narrowed to the persona called, or to Crystal. Its secrets API writes a credential with `allowed_endpoints` and rewrites an older one (written again with its endpoints, the old one removed).

### Fixed (review 11)
- Two tests asserted old behaviour or depended on run order: Ember's share test (Ember shares nothing now), and Lumen's grounding-budget test, which read a module an earlier test had loaded; it reads Lumen's source now. Neither was a product regression.

### Changed (review 10)
- A persona sends a credential's secret only to an endpoint the credential itself names (`_secrets.use_secret(..., endpoint=)`): the list is sealed with the secret and must equal the one Mantle's `/use` returns. Iris resolves an MCP server's endpoint before it asks for the secret; the Gmail exchange uses the token endpoint; Lumen the provider's own address. A credential that names no endpoint is sent nowhere.

### Fixed
- A persona opens the credential copy Mantle hands it under the credential's id, as it was sealed (`_secrets.use_secret`); it opened it under `<secret>|<artifact>`, which no copy was sealed under, so every use failed.

### Changed (review 8)
- Facet's sign-in hands a service provider other than the platform's own app (Ember at lumen.agience.ai, any persona page) only a delegation Origin narrows to it (RFC 8693 token exchange at `/auth/token`, `audience` `ember` or the page's origin), never the person's full token; if Origin issues none, the provider gets nothing.

### Changed
- Facet runs no passkey ceremony: "Sign in with passkey" sends the person to Origin's own sign-in page (`auth/originSignIn.ts`), and the app's passkey sign-in and registration helpers are gone. Origin verifies every WebAuthn assertion against its own address.
- Facet reaches Mantle at Mantle's own address, deployed and in local development alike: the dev server no longer proxies `/api` to Mantle, and `public/config.js` names Mantle's port for local runs.

## [0.2.9] - 2026-10-31

### Changed
- The corpus index mirror (`corpus_fts`) keeps sealed rows out, as ember's does, so sage's content search covers the public corpus only.

## [0.2.8] - 2026-10-30

### Changed
- A created artifact is always kept. Closing a new artifact's window without typing into it no longer discards it a second later, which read as an artifact that disappeared.

## [0.2.7] - 2026-10-30

### Changed
- The corpus index mirror (`corpus_fts`, `corpus_stats`) holds keyed tokens, never words, as ember's does: sage's content search matches tokens of the query's stems. Requires `agience-mantle>=0.1.9`.

## [0.2.6] - 2026-10-29

### Added
- The `Release` workflow (`.github/workflows/publish.yml`) also runs on pushes to `release/**` branches: it builds and checks the package and keeps the files as the `dist` artifact, and builds the web app stamped with the commit's short sha as the `facet` artifact. The platform release deploys exactly these files. Nothing is published from these branches.
- The context menu on an archived search result offers Restore.

### Changed
- Assign to Collections, from the toolbar or an artifact's menu, opens with the collections that already hold every chosen artifact checked, as the artifact window's Change does. Checking a collection adds the artifacts to it; unchecking a checked one removes them from it.
- An artifact's menu acts on the whole selection when the artifact is one of several selected (Trash, Remove, Archive, Assign to collections, Restore); on any other artifact it acts on that artifact alone.
- A change refused on an artifact or workspace on screen says "You can view this but not change it." instead of the store's "not found". Other failures keep the server's reason.

### Fixed
- A right-click on an artifact that is one of several selected collapsed the selection to it, so the menu acted on that artifact alone. It keeps the selection; on an artifact outside it, it selects that one alone.
- An artifact created in a workspace, typed into and closed was deleted a second later when its last edit had not reached the server yet. It is now deleted only when no edit was sent before the delay ends.
- Artifact windows covered the Settings modal, dialogs and menus. They now sit in one layer beneath every overlay, and Settings renders into the page body, as the other dialogs do, rather than inside the header's own stacking context.
- A workspace created as an artifact, or a renamed workspace or collection, appears in tabs, Ctrl+K, Open as tab and the pickers without a reload.
- An artifact restored elsewhere appears in the open workspace without a reload.
- Restoring one of several archived search results removed the others from the results too.
- A change to an archived or trashed artifact arriving from the change feed was read back through `GET /artifacts/{id}`, which answers 404 for it; it is no longer read.

### Removed
- Seraph's `provide_aws_credentials`, which returned a decrypted AWS secret access key to its caller. A credential is decrypted only inside the operator that makes the call it authorises. Nothing in the platform called the tool.

## [0.2.5] - 2026-10-28

### Added
- Version history for an artifact: `api/history` can list an artifact's earlier versions (`GET /artifacts/{id}/versions`), read one, and restore one as a new current version, with nothing lost. The `HistoryPanel` window shows them.
- `api/artifacts` can take an artifact out of Trash (`POST /artifacts/{id}/untrash`), returning it to the live or archived state it had.
- `ShareDialog` lists who has access to a workspace and lets an owner revoke access. Pending invites can be sent again (`POST /grants/{id}/resend`) with a new link, and the link sent before stops working.
- `ShareDialog` reports whether an invite email was sent. When it was not, the dialog shows the invite link to pass on, and the dialog stays open.
- The artifact context menu offers `Open as tab` on a workspace shown as an artifact, so it can be opened as a main tab and shared.
- `AdvancedSearch` shows a notice inside its panel when Apply is pressed with no search text, and the panel stays open.
- Uploaded text files are created with the file's own content type, so they render as that type and match a `type:` filter.

### Changed
- Workspaces and collections store their title in the artifact `context` (`context.title`) when created or renamed through `api/workspaces` and `api/collections`. `name` is still sent alongside it.
- Artifacts, pickers, the command palette and collection lists show the title held in the artifact context in preference to the filename. Untitled workspaces and collections appear as `Untitled workspace` and `Untitled collection`.
- The command palette opens a chosen workspace as a tab.
- An artifact archived from a workspace leaves the live view immediately, and an open `CollectionArtifactViewer` window updates its members when an artifact is changed, restored or archived elsewhere in the app.
- Remove labels name the container by its title, for example "Remove from REG-WS", in the toolbar and artifact menu.
- The artifact context menu no longer has a separate `Edit` action; `Open` opens the artifact in an editable window.
- The `AdvancedSearch` tag match options are labelled `is (any case)` and `is exactly` with explanatory tooltips, and the panel uses a single column in the compact sidebar.
- Bulk move-to-Trash shows one announcement for the whole selection.
- Primary-colour classes in `FilterBar` use the shared `primary` colour.

### Removed
- The unused `loadDemoData` helper in `api/agent`, which called Lumen's `load_demo_data`.

## [0.2.4] - 2026-10-17

### Changed
- Lumen's `synthesize` returns evidence and nothing else: it no longer runs the numeric forecaster (`op.reason`) on a series pasted into the question, a different job from answering from what the caller holds. The forecaster stays an operator of its own.
- An artifact created or updated in another tab arrives with its title: the change feed carries no title any more (it is sealed with the content), so the app completes each descriptor with an authorized read before showing it.
- An artifact view's save keeps what was written to the artifact while the view was open: each key the view changed takes the view's value, every other key keeps the stored one. Disarming a timer from its artifact wrote the view's copy back whole and erased Lumen's record of its runs.
- A workspace tab opened while the previous workspace was still loading shows its own artifacts. The previous workspace's list arrived after the switch and replaced them, so the Inbox tab could show another workspace's artifacts.
- A workflow step whose tool refused (a Transform passing on its tool's result, `isError` inside) fails the workflow, and its timer records the run as failed. A step naming a tool its persona does not have answered "Unknown tool" inside a result marked successful, and the workflow reported completion.
- Platform mail (plan receipts and usage warnings) is Iris's own operation (`/iris/platform-mail`), open to the chorus host's platform identity only. Ophan resolves the address and asks Iris; Iris obtains the platform-mail system delegation as itself and has the platform authorizer's secrets released sealed to its own key. Ophan invoked the email operator on Mantle (which serves no operations) under a delegation addressed to Mantle, which Iris refused, and the system principal held `read` on the secrets: no receipt or usage warning was ever sent.
- A workflow step, `chain_tasks` and Lumen's grounding call another persona with the caller's own token, not Lumen's delegation; every cross-persona step answered 401. A step whose result carries an error fails the workflow, and a timer records the run as failed (`timer_state.last_ok`); both were reported as successes.
- Workflow tool steps and `chain_tasks` call a persona by name (or a person's MCP server by id) through Crystal's `/personas` routes. They posted to `/artifacts/<name>/op/invoke`, which names no artifact, and every step answered 404. An MCP server artifact's resources are read the same way; its three operations that named a removed Mantle importer are gone.
- The Key artifact issues a key over the collections it names, read only or read and write, and can revoke it. It sent the retired `scopes` and `resource_filters`, which Mantle does not read, so every key made from a Key artifact reached nothing; and it had no way to revoke. An MCP client artifact's key is likewise a grant on the client's workspace.
- Artifact viewers open: a type's view is read from the persona that serves it, and the view's tools are called on that persona, through Crystal's `/personas` routes. Every `vnd.agience.*` viewer (Key, Chat, Account and the rest) said its server was not running, because the app looked the persona up as an MCP-server artifact and none exists. The Tools and Resources panels and the sidebar list the personas with their tools and resources, beside any MCP-server artifacts.
- A new artifact is added to the workspace once: its "created" event can arrive before the create request answers, and both added it.
- The Archived filter in a workspace or collection loads its archived artifacts from the server, counts them, and shows them read-only with Restore and Delete. Restore returns the artifact to the live list.
- Search's Advanced panel is applied: the tag, the type (now including Markdown and Plain text), Exact words, and a new option to search archived artifacts instead are written into the recall request. A filter with no search text says that filters narrow a search. Search results keep recall's order instead of the view's sort.
- Right-click "Assign to collections…" opens the same picker as the toolbar, and an artifact's collection indicator updates as soon as it is assigned.
- Removing an artifact from a workspace or collection keeps it removed: the artifact no longer came back from the workspace's own list, or, in a container's artifact window, from the artifacts that still listed it. Failed removals say so.
- A workspace opened as an artifact window says workspace in its labels and has a New artifact button that creates the artifact there.
- A collection's artifact window no longer shows archived artifacts the workspace still holds.
- A link to a workspace this account cannot open says so instead of opening the Inbox.
- The Help glossary describes artifacts, workspaces, collections, versions and archiving as they work now.
- A removal that archived the artifact (it was in no other workspace or collection) says so, and points to the Archived filter.
- New artifacts take numbered default titles ("Untitled Search 2") when the plain one is taken.
- A new artifact closed with no content and its default title is discarded.
- An edit still waiting on its autosave when an artifact window closes is saved rather than lost.
- The search panel shows the query it sent, with each applied filter as a chip, and Clear filters runs the search again.
- Double-clicking an archived artifact opens it read-only with Restore.
- Removing an artifact offers Undo.
- The multi-select toolbar's Drop reads "Remove from <workspace or collection>", and removes through the workspace, so a bulk removal stays removed.
- An artifact with a blank title shows the first line of its content.
- An artifact's Type in the Info panel is read-only.
- Every type inherits from Artifact (`*/*`): an artifact whose type nothing declares shows as an Artifact, never as a File, and an Agience or `+json` data type never falls to File. File is the catch-all for file formats only.
- An artifact's Collections panel lists every container it is in, workspaces included, and names a container it has not loaded by reading it.
- A container opened as an artifact shows its own name and description.
- The web app's build reads the builtin types from `agience-crystal/src/crystal/types`.
- The Inbox is the person's oldest own workspace, as Mantle provisions it, not their user id. With no workspace tab open, a new artifact was sent to the user id and refused as not found.
- Delete moves an artifact to Trash instead of deleting it: the confirmation says so, and a toast offers Undo and View Trash. A bulk delete announces once.
- Trash, from the trash button in the header: what you deleted in the last 30 days, when each goes for good, with Restore and Delete permanently. The Help glossary describes it.
- A new artifact closed untouched is still deleted for good, not moved to Trash.
- A new artifact is discarded on close only when the server still holds it empty under its default title, and an edited artifact is never a new artifact again. An artifact edited just before its window closed was deleted from a stale local copy.
- The bundle check's control corrupts a copy of the tree instead of the shipped payloads, which other suites read while it runs.
- A workflow is built from operators, not tools: the builder offers the operators the person may invoke, grouped as the platform's, their own and ones shared with them; each step names its operator and is invoked through its grant. An argument naming an artifact is chosen with the app's picker and kept as a typed link from the workflow (`@link.<key>.<argument>`), shown on the step by the linked artifact's name; it can instead take what an earlier step returned. The recipes are the platform's own operators. An artifact that ran a tool directly offers to be rebuilt as steps.
- The app's picker offers the content types an argument accepts (collections when it names none), and answers with the role it was opened for and the chosen artifact's name.
- Arming a timer asks Lumen what its key must reach (`timer_reach`): its workspace and target, where it records and raises, and each operator and linked artifact of the workflow it runs. The person approves that list.
- A timer on an artifact made before steps were operators reaches the platform operator behind each tool it calls directly, so the platform's gate lets its key through.
- Running a tool or prompt on an MCP server a person added (Iris's `call_mcp_server`, `tools/call` and `prompts/get`) needs `invoke` on the server's artifact; seeing what it offers needs `read`. An artifact shared to be seen also let its reader run every tool on the server.
- Removing a step from a workflow (Lumen's `remove_workflow_step`, the builder's Remove) removes the links it kept to the artifacts it works on; the artifacts are untouched.
- An artifact's History names each reader by the name its owner gave the grant that reaches them, on the artifact or on a container it is in (an invitation's name is kept when it is claimed), instead of "Someone else" and an id. Only the owner reads the access log and lists grants, so nobody learns a name they did not give.
- A workspace has an Upload button beside New artifact: files chosen there arrive as a drop would bring them, so a phone, which cannot drag, can add a photo (its picker offers the camera). The "More" button beside it, which did nothing, is gone.
- Three controls that led nowhere are gone: "Send to AI Agent" on a multi-artifact selection (an alert saying it was coming), Settings' empty General tab, and the admin page's empty Integrations tab.
- The share dialog offers the `contributor` role: adds, and changes nothing of others.
- History and the collection dialog no longer show commits, which are not part of the model: each change is a new version of the same root. History shows the access record; the dialog, the collection's sharing.

### Added
- Lumen's `synthesize` grounds on Sage's new `retrieve` tool (op.retrieve) through Crystal, under the asker's own grants. Its corpus leg was dark in every deployment: no host ever wired the retrieval reach.
- Iris's `call_mcp_server` reaches an MCP server a person added: the artifact is read as the caller, only an HTTP endpoint is reached, through the egress guard (now with a guarded POST that follows no redirect), and the caller's credential is never sent; a server that needs one names a secret.
- Timers: a Timer artifact (Lumen) runs an artifact's operation — a workflow, an operator — every N minutes, daily, or once, and records each run. The owner arms it from the artifact, which issues the grant key it acts on over the timer's workspace; disarming revokes the key. Lumen keeps armed keys sealed with the node's chorus key (`LUMEN_TIMERS_DIR`). `schedule_action` creates a Timer artifact instead of refusing.
- An LLM connection artifact can be invoked: Lumen's `invoke_connection` reads the artifact on the caller's grant and has its key released for the one call through Mantle's `use` route, sealed to Lumen's own key and opened only at the call (the caller needs `invoke` on the artifact and the key, not `read`), sends the conversation to the model it names (Anthropic, OpenAI or Mistral) through the egress guard, and returns the reply. An artifact whose endpoint is not the provider's own address is refused, because the request carries the key. A platform connection is an ordinary artifact and key the platform grants; there is no separate resolution mode.
- Iris uses an authorizer's secrets, and a person's MCP server's secret, only as released for that artifact and sealed to Iris's own key (`agience_chorus._secrets`); it read them in plaintext on the caller's `read`. Lumen and Iris each sign their delegation exchange with their own key, so the secret is released to a proven persona.
- A workflow's Runs collection is made by the person building or scheduling it (saving it in the builder, `prepare_runs`, `schedule_action`), and a timer scheduled on it records there: a timer's key creates nothing top-level, so a workflow scheduled before its first run recorded its runs in the workspace.
- Every workflow run is a Run artifact (`vnd.agience.run+json`, with its view) in the workflow's Runs collection, made on its first run: status, and each step's status, output and error. A step's inputs can take what an earlier step returned (`$.previous`, `$.steps.<name>`, and a field inside either); the builder offers that as a choice on each input, lists the recent runs, and has a schedule record into the Runs collection. A step could take only the values fixed when it was built, and nothing showed what a run had done.
- The Transform type is called "Workflow" in the app, which is what a person looks for in New artifact.
- A workflow is built in its artifact. The Transform view is a builder: start from a recipe (reconcile accounts, answer from my notes, raise an Inbox item), pick a tool from any persona you can use, fill the form made from its own inputs, add steps in order, Run now (the tool's own answer, unwrapped), and create a Timer with failures to your Inbox. Lumen's `workflow_catalog` and `add_workflow_step` serve it. The view was read-only and pointed to a palette mounted nowhere.
- Lumen's `reconcile`: several accounts of one event compared by the facts they state (`Label: value`); writes what all agree on, where they differ (each version with its accounts and evidence) and what only one states, and raises each difference as an Inbox item. No account is changed.
- Inbox items: an Inbox item artifact (Lumen, `vnd.agience.inbox-item+json`) holds what needs a person — why, what it came from, and optionally an action — and moves new → triaged → resolved, each move recorded with who made it. `raise_item` places one on the caller's own credential; `set_item_state` moves it; `approve_item` runs its action on the approver's credential, records what it returned, and resolves it (an action that fails leaves it open). A Timer with `inbox_to` raises a failed run there, carrying the routine as its action so approving reruns it; arming a timer issues its key over that place too.
- An artifact's window has a History panel: what was added to and removed from what the artifact holds (its commits), for anyone who can read it, and its access log — who reached it (a person, a key, or a persona or client acting for a person), what they did, allowed or denied — for those who administer it.
- Sage declares the `text/x-wordnet` type once: its describer (`offer_template`, `field_source`) and its `offer`, which names a synset's lemmas as its names so Mantle indexes them.
- `sage.offer.declared_types()` and `declared_describer(ct)` read the types the personas declare in `<persona>/ui/<top>/<sub>/type.json`. Retrieval renders a hit with its type's declared describer, and reads a `type.<ct>` store row only for a type no type.json declares.

### Removed
- The search panel's precision slider, which recall never read, and its Custom filters block, which promised filtering recall does not do.

## [0.2.3] - 2026-10-12

### Changed
- An archived artifact opens read-only in the web app: its window offers no edit mode and no title or context editing, says it is archived, and has a Restore button; the side preview offers no Edit. The workspace store refuses any edit to an archived artifact other than restoring it, with a notice. Mantle answers such an edit with 404, and the artifact used to vanish with the edit lost.
- Archiving an artifact says so, with an Undo that restores it: an archived artifact leaves the workspace's listing.
- A failed save shows an error instead of silently reloading the workspace.
- Signing out as a service provider replaces the app with a "Signing out…" screen while the page goes to the IdP, so the workspace no longer shows in between.
- The open workspace's create button is labelled "New artifact", where it was an unlabelled "+" beside the tab bar's "+" for a new workspace.

## [0.2.2] - 2026-10-11

### Changed
- The header's Logout in the web app signs out through the auth provider, so as a service provider it also ends the IdP's session. It previously cleared only the app's own token and reloaded, and the IdP signed the person straight back in.
- As a service provider, signing out leaves the app's signed-in state as it is while the page goes to the IdP's `/logout`. Clearing it first started the app's own sign-in redirect, which replaced the navigation to `/logout` and left the IdP's session in place.

## [0.2.1] - 2026-10-11

### Changed
- Signing out of the web app when it is a service provider (`idpUri` set) also ends the IdP's session, through the IdP's `/logout`, so the next visit asks to sign in instead of signing straight back in.

## [0.2.0] - 2026-10-09

### Breaking

- Artifacts are stored with state `live` instead of `committed`. Operators registered by `aria` identity, `web_bff`, `fetch` and `astra.doc_index` use `live`, and `astra` reading units are always written `live`, with the draft/real distinction carried by their `condensed` and mass fields. Stored data and queries that use `committed` need updating.
- The minimum dependency versions are now `agience-prism>=0.1.4` and `agience-mantle>=0.1.3`.
- `POST /api/contact` in the `aria` web BFF requires the signed token from `GET /api/contact/nonce`, sent as `X-Agience-Challenge`. Tokens are signed with `BFF_NONCE_SECRET` and expire after 30 minutes. Requests without a valid token get 403. Over-limit requests get 429, and bodies over 16 KB get 413.
- `GET /stream/sessions` in `astra` now lists one source's sessions and needs a Bearer token that can read that source.
- `GET /healthz` in the `aria` web BFF no longer returns `lead_to` or `lead_from`.
- The `astra` `sync_source` result no longer includes `committed` or `indexed`. `market_ingest.commit_series` is removed.

### Added

- `agience_chorus._egress`, a shared outbound-fetch guard with `fetch`, `check_url`, `address_refused`, `host_refused` and `require_token_endpoint`. It uses only the standard library and travels inside bundles as a sibling module.

### Changed

- `lumen/reading/operator_respond.py` uses the installed instrument package instead of a workspace checkout on `sys.path`.
- `POST /api/chat` in the `aria` web BFF reads at most 64 KB of body and 2,000 characters per message. Messages beginning with `/` are answered with `refused: true` and are not passed to the responder. The responder runs in a worker thread, so other routes stay responsive during a reply.
- The reading responder in `lumen.reading.chat` keeps state per caller. Anonymous callers carry nothing between turns and cannot use `/use` or `/collections`.
- `op.fetch.get` in `astra` follows redirects itself, up to 5 hops, and checks each hop. Reading stops at the 5 MB cap, and all hops share one 20-second deadline.
- The `aria` chat view escapes quotes in text it renders.

### Security

- `op.fetch.get` is GET-only over `http` and `https`. It resolves the host and refuses it unless every address is public unicast. Loopback, private, link-local, CGNAT, multicast, reserved and IPv6-embedded IPv4 addresses are refused. Hosts written as numbers, `localhost` and private name suffixes are refused before any lookup. The connection goes to the address that was checked, with TLS still verified against the host name.
- OAuth token exchanges are allowed only to endpoints listed in `OAUTH_TOKEN_ENDPOINTS`, currently `https://oauth2.googleapis.com/token`. Endpoints read from caller-editable config are refused.

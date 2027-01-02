# Shared components

[Style guide](https://github.com/humanitylabs-org/wizard-os/blob/main/style/APP-DESIGN-RULES.md).

One owner per capability: [gate](app-reuse-gate.md).

Back: `WizAppServices.back` keeps root apps; unowned frames yield. Group by day: Pins and compact are independent of it. Subgroups count unread with `WizChatsListModel.unreadCount`.

`WosSkinHost` boots AI apps (`wos.desktop-view.v1`, `html[data-layout]`, `data-chats-owner`, `chatsClaimed()`).

Chats list model (`WizChatsListModel`): stalled waits Ready; `sentThreads` `live(thread)`: a Sent row with no row of its own is Working while its open chat is (wizard-ux#2904).

App frame (wizard-ux#2544, on for everyone): `WizardApp.titlebar.set` tools land in two fixed places (Search, one action or More); `WizardApp.tabs.set([{ id, label, count?, on?, menu?, hold? }], onTab)` puts the app's tabs in Agents' bar (`.ch-pdock.wapp-tabs`); a `hold` tab also reports a long-press, right-click or Menu key as `onTab({ id, hold: true })` (`WizardApp.tabs.hold` says this Wizard supports it, wizard-messenger#818); the app is told by `html[data-wz-frame]`.

App chat actions (wizard-ux#2629, on for everyone): `WizardApp.chat.setActions([{ label, prompt }])` (up to 4; null or [] clears) hands Wizard an app's quick actions; a new chat over that app's window draws only them (`core/chats-status.js` `quickLinksHtml`, read via `WizAppServices.chatActions(appId)`), or no row, and a tap sends the prompt there.

| Text/media | `WosChat.viewer` zoom/keys/seek; Chats `mediaBlock`; reply action cards `WosActionCards` (`action-cards.js` + `action-cards.css`, wizard-os spec/APP_ACTIONS.md) | per-app approve UI in chat |

| Search | `WizCore.chatSearch` (`web/core/chat-search.js`); matches by coverage, lists newest first; flat paged hits | duplicate ranking |

| QA | `tools/qa-synthetic-fence.cjs` +startup/census | offline |

| Temporary chat | `WizCore.incognitoChats` / `incognitoOptIn`; strict capability + opt-in (off) | durable transcript/outbox |

## Apps (`WizardApp`: `/wizard-os-home/core/app-client.js`)

| Need | Use | Never hand-roll | Test the shared path by |
|---|---|---|---|
| Owner signatures | `WizardApp.identity.*` → `wizardDevicePort` | app keys | `wizard-id-bridge.test.mjs` |
| Agent chat | `WizardApp.nav.openThread(sessionId, {reply, message, replace})` (`message: {id}` or `{at: ms}` opens at that reply; `replace`: the item just tapped takes the place of a waiting one), `nav.hasThread(sessionId, {agent})` (true / false gone / null unknown), `nav.openContextDraft({id, title, message, draft: {text}})` (a new unsent chat per item; `draft` fills the composer) | own chat UI/retries | shell `[data-chats]`; 503: one outbox item/message |
| App identity/root | `WizardAppIdentity` (`web/core/app-identity.js`), loaded by SDK | per-app manifest injectors | manifest wins; frames untouched |
| Composer input | `WizardApp.composer.bind` (Chats' `web/core/composer-input.js`) | own paste/drop/Enter | `qa/scripts/qa-composer-input.cjs` |
| File chip before send | `WizardApp.attachChip.node` (Chats' tray, where photos open in the viewer; `core/attach-chip.js`) | own chip | `qa/scripts/qa-attach-chip.cjs` |
| Photo/video viewer | `WizardApp.media.view(items, i)` = Chats' `WosChat.viewer` | own lightbox | Messenger `photo_viewer_browser.cjs` |
| Same-app companion | `WizardApp.shell.openCompanion` → `WizCompanionPane` (`web/core/companion-pane.js`); [API](shared-app-services-host.md) | app-specific desks/relays | `qa/scripts/qa-companion-pane.cjs`: nested Back |
| Back in app; leave on dismiss | `WizardApp.back.register/push`, `nav.back()`; `WizOpenApp(id,path)` validates repair app URL + origin | guards, 2nd tap | Back stays; repair → source |
| Skin/tokens/mode | `WizardApp.theme.get / onChange`, `--wz-*` roles | own storage/mode, raw colors | two skins + live change keep state |
| Native Android skin | `WizardLook` (`android/app/src/main/java/ai/wizards/os/WizardLook.java`): saved roles, Nebula fallback | literal colours in native screens |
| Connect | `ReachScreen/ReachPolicy/TailscaleGuide`, `ConnectActivity/ServerSettings`; web `WizReach` (local help/checks) | duplicate UI |
| Transcribe audio | `WizardApp.voice.transcribe(blob, {language})` → `{text}` / `{unavailable:true}`; verified frame, 25 MB; `WizConfig.transcribe` (rechecks) | app transcriber | stale/foreign denied; unavailable explicit |
| Explain a selected word (AI Look up) | `WizardApp.lookup.explain({text, before, after})` → `{text, model}` / `{unavailable:true, reason}`; `WosLookup.explain` → Agent Service `/wizard/v1/lookup/stream` | app Look up (Wisdom) | stale/foreign denied; 2 per app; no agent or thread crosses |
| Share out (people → apps → Other) | `WizardApp.share.text / file` | own picker | cancel ≠ shared |
| Receive shares | `WizardApp.share.receive({accepts, targets, receive}) / targets / check` (`docs/SHARE-SHEET.md`) | own inbound route | pending until accepted, ack once |
| Mic, camera, screen capture | `WizardApp.capture.start / settle / pending / ack`, `WizardApp.voiceInput.register` | `getUserMedia`, `MediaRecorder`, mic AudioContext | pending survives Back; ack once |
| Duck Music; orb app button | `WizardApp.audio.duck(on)`; `.orb.claim/release` (resolves false: no view draws a host orb since ux#1338) | own volume/FAB | off on close |
| Title-bar tools | `WizardApp.titlebar.set(tools)` | repeated header | icons/dot in shell bar (`glyph`: a newer icon, `icon` for shells without it); `{own: true}`: the app's own header, the phone's steps aside |
| Fingerprint app secret | `WizardApp.vault` (`VaultBridge`, `VaultSlots`); `WizAppServices` focus/legacy | bound identity | late/closed denied |
| Offline replica, durable edits | `WizOffline.create` (`core/offline-kit.js`) | app outbox | recoverable failures |
| Protect unsaved work from updates | `WizardApp.update.hold` | app SW, forced reload | release after save+readback |
| Offline shell | `web/sw.js` | API cache | offline reload |
| App reading place | `WizAppReadingPosition` (`web/core/app-reading-position.js`), automatic | app-local scroll store | reopen lands at the saved place |
| Motion/haptics | `WizardMotion` (`/wizard-os-home/motion/wizard-motion.js`) | own springs/haptics | — |
| Canonical style admission | `check_style.py` (`wizard-os/style/`), mirrored in WAM | per-app lint forks | legacy warns; changed lines fail |
| App kit: rows/sections/empty/add | `WizardApp`: `web/kit/wizard-ui.css` + `--wz-*`, then core/package/My skin | kit forks; `.wz-field-row` chat; literals | two skins + My skin restyle `.wz-*` |

## Shell (`web/core/`): both shells/all agents.

| Need | Use | Never hand-roll |
|---|---|---|
| Pages: list, viewer, editor, history, bridge | `WosPages` (`pages.js`) | app powers |
| Action menu | `WosContextMenu.open`/`.back` (`core/context-menu.js`) | local menus |
| App setup | `WosAppSetup` (`app-setup.js`) | app-local setup |
| Chats | `WizCore` (`chats.js`, `.css`); `WizLive.messages`/`readyRank`; `setFocus`/`migrateChatsFocus`; alert cards deck uses shared notification routing/actions; seq resume; provider Errors; Esc → `CHATS.clearFilter(id::list)` | duplicate Chats/Focus |
| Chats disposal | `WizCore.chats`: fence reads, cancel timers | stale UI |
| Chats/Ready | `WizChatsHost` / `WizAppExtensions` (`chats-view.js`); `replyRecorder`; draft admission; single-app host | domain code in core |
| Bound-view handle (3 intro glows) | `WosSkinHost` built-in (`edge-peek.js`), host storage | skin-local duplicate |
| Repaint changed nodes without flicker | `WosMorph.morph` (`dom-morph.js`) | whole-view `innerHTML` on every live tick |
| Composer mic, receipts, retry; keep label clear of draft | `WosChatPower` (`chat-power.js`); `WosModels` (`chat-models.js`); `WosErrors` (`chat-errors.js`); `WosWork` (`chat-work.js`); composer `WizCore` (`chats.js` `fitLabel`, `chat-power.css` `lab-row`) | forks; model controls over editable text |
| Markdown, drafts, inline/bottom media | `WosChat` (`chat-kit.js`: `helm`, `md`, `copyRich`, `viewer`); Chats `mediaBlock` | own parser/viewer |
| Spaces / Focus | `WizCore` Chats (`chats.js`), `WizLive.prefOps` (`spaces`; add = move, one Space per chat); `WizLive.spaceSessions(ids)`; `winAgent`/`modelRoute`; `WosOutbox.onNew`; restored Focus awaits census; hidden routes; scoped tool; `WosAgents.colour`/`distinctHues` + `--ch-agent-hue` | duplicate Spaces/Focus/sections |
| Pins: menu / opt-in row buttons | `WosChatPins` (`chat-pins.js`) | device-local pin lists |
| Snooze thread/message: relative dates, Someday, Other date… last; success via threadBack | `WosBoomerang` (`scheduled-reminders.js`) on the one scheduler; Settings → Schedules `WosSchedules` (`schedules.js`) | own timers or reminder stores |
| Thread topic emoji | `WosTopicEmoji` (`chat-topic-emojis.js`, data `WosTopicEmojiData`) | — |
| Thread tracker answered rule | `WosThreadTracker` (`thread-tracker.js`): amber/red answered once the owner's latest message (session `lastUserAt`, or a newer shown user bubble or steer via `shown()` from Chats) is newer than the anchor reply (any device; local send tokens paint instantly) | own answered state |
| Durable send, saved Retry, failed Dismiss; >6h hold; a steer refused (409 `run_not_accepting_steer`) while the run works waits/re-steers (queued run) or sends the idempotent same-thread follow-up (started run); each attempt claims its item across every open page (Web Lock `wos-outbox:<id>`, localStorage lease fallback) and adopts the stored copy first, so pages never send one item in parallel; due items start in parallel, one admission per lane (agent + thread, oldest first), and a recording still uploading or transcribing never holds its lane or another thread (at most 2 recordings at once); `updateHold(item)` is the line of a send held while WizardOS updates ('' otherwise), asked by the pill, the thread, the list row (`pendUpdate`, `WizChatsListModel.updateHeld`) and Settings (wizard-ux#3393) | `WosOutbox`, `WosCarry` (`web/outbox.js`) | own queue |
| Cancelled-recording keep | `WosCancelled` (`cancelled.js`) | — |
| Send to agent | `WizShareWizard` (`share-wizard.js`); `WizSheetBack` (`sheetback.js`) | shared/native import; separate comment, agent + chat; durable |
| Uploads of any size | `WizUploads` (`uploads.js`) | single-fetch uploads |
| Files browse, preview, attach | `WosFiles` (`files.js`) | own picker |
| Settings in both shells | `WosSettings.register` (`settings.js`; separate Skin/Color; shared About version identities; fail-closed update status; package System: `hasSystem`), `focus(id)`, `WosFeatures`; `WizConfig.responseStyle` | shell-only pages |
| Agent identity, glyph, hue; which agents an app joins (`appAgents`: privacy, needs_private_agent) | `WosAgents` (`agents.js`) | hard-coded agent names or colours |
| Store | `storeKind,sourceLabel,parseInstallLink,removeInstalledApp` (`web/store/`) | type ≠ UX |
| App agent routing, private-app note + setup (incl. Store) | `WosAppRoute` (`app-route.js`) | — |
| App icons, logos | `WizSigil` (`sigils.js`, `sigils.css`); id aliases; named registry glyphs and HOUSE masks beat cached package pictures; unbranded apps keep package/catalog fallback; pin raster masks contain-fit. Tests: `app-icon-consumers.test.mjs`, `app-icon-harness.test.mjs` | PNG/emoji icons |
| Launcher | `WizLauncher`, `WizLauncherDefaults`; 1s boot; `renderLauncher`: unique ids; `WizCore`: native path gate | lists |
| App groups | `WosAppKinds` (`app-kinds.js`) | forks |
| Brand hat | `WizBrand` (`brand.js`) | redrawn logos |
| Links: sheet/window (`asWindow`), images, long-press browser/Download/Copy | `WizLinks` (`links.js`; Android: `WizardOSNative.openInBrowser` / `download`) | `window.open`, own iframe sheet, own link menu |
| Text-selection actions, AI Look up | `WosSelMenu` (`sel-menu.js`), `WosLookup` (`lookup-pop.js`, `lookup-pop.css`) | own context menu; fast-model explanation popover, Wisdom contract |
| Share sheet (text/url/image/file), generic cached People recency, Agents and pending handoffs | `WosShareSheet` (`share-sheet.js`), entered via `WosChat.sharePayload`/`shareFile`; hold → tray: `bindSharePress` | a second share picker, sending for an app |
| Agent screen context | `WizScreen` (`screen-text.js`) | own DOM scrape |
| Dictation into a focused field | `WizCore` focused field (`focused-field.js`); mono voice (`voice.js`); mic choice `WosMic` (`mic.js`) | own recorder/transcriber |
| Local commands | `WosCommands` (`commands.js`) | a second command parser |
| Screen capture | `WosScreenCapture` (`screen-capture.js`), `WosCaptureTools` (`capture-tools.js`) | — |
| Update banners/card/pop-up | `WizWebUpdate`, `WizAppUpdates` (`web-update.js`), `WizAppVersions` (`app-versions.js`), `WosUpdates` (`os-updates.js`: `card`/`popup`) | own reload timers, a second card |
| Provider login (Claude, ChatGPT) for agents and apps | the installed login apps (`wizard-claude`, `wizard-chatgpt`; skill `app-owned-codex-connections`) | setup-tokens or bespoke auth flows |
| Now playing | `WosMediaWatch` (`web/core/media-watch.js`), `WosSkinHost` `api.media`: same-origin media only, inert until watched |
| Native mic recording | `NoteRecorder` (`audio/NoteRecorder.java`) over `MicRoute` (`audio/MicRoute.java`: `MicRoute.start`: `MicRoute.NOTE_SOURCES` for notes, `MicRoute.SOURCES` for STT) | `new MediaRecorder`, `AudioRecord` or `setAudioSource` outside `audio/` | `MicRouteTest`, `NoteRecorderTest` |
| Android shell capabilities | `WosDevicePort` (`device-port.js`), `WosDeviceRecording` (`device-recording.js`), `WosDeviceOrb` (`device-orb.js`); `wizardDevicePort` v1 (`device/DeviceMessageProtocol.java`) | another envelope, recorder/store or feature `@JavascriptInterface`; ack before durable custody |
| Home-screen apps / safe top | `WizHomeScreenApps.attach / offer / canOffer`; host owns cutout, child inset 0 | app CSS insets |
| Home-screen declaration | `WizHomeScreenCapabilities` (`web/core/home-screen-capabilities.js`): sanitize/matcher/replicaPrefix | per-app offline/storage switches | refresh/revoke |
| Long screenshot, text selection | WebView document scroll, `SelectionWebView`, `ScrollCaptureCrashGuard` (`docs/android-document-scroll.md`) | second capture path | long Chats capture |

| Owner Look sync | `WosLookSync` (`web/core/look-sync.js`): one logical-clocked skin/tweak set per owner; seed legacy only once | device-local overwrites | `look-sync.test.mjs`: stale/simultaneous clients |

## Visual (drawn/animated: side-by-side screenshot under `Visual:`)

| Need | Use | Never hand-roll |
|---|---|---|
| The orb, any size | `Orb.create(canvas, fallback, {R})` (`web/orb.js`, icon/core); Android `android/app/src/main/assets/assist/everywhere.html` | PNG + CSS spin, Lottie, SVG |
| Skin, scenery and tweak switches (`--wos-reply-summary`) | `WosSkin` (`web/core/skins.js`: setGlass), `WosSkinHost` (`web/core/skin-host.js`); `api.orb.switcher()` awaits readiness/retry; `api.settings.section(id, 'look', node)` for inline tweak options; `core/slots.json`: `home-main`, `paintHome`, `windowRefresh`, beside, inbox/list/notify, `data.read`, `back.push`; built-in layouts (`api.apps` / `api.desk`); `WosExperience` (`web/core/experience.js`; error retry), `WosMySkin` (`web/core/my-skin.js`; read-only discovery + explicit recovery; bad `skin.js` → off), `WosScenery` (`web/core/scenery.js`), `WizAppearance` (`web/core/appearance-host.js`; desk geometry) | own gradients/canvases/colours |
| Pins-only orb radial | `WosOrbSwitcher` (`web/core/orb-switcher.js`) | desk wedges |

| Motion | `WizardMotion` (`web/motion/wizard-motion.js`) | own keyframe sets |
| Tour/help, responsive Done, skip/exit; desktop `WosTour.desk` | `WosTour` (`web/core/tour.js`) | — |
| Install prompt; `hold(on, owner?)` during tours/overlays | `WizardPwaInstall` (`web/pwa-install.js`) | own `beforeinstallprompt` listener |
| First run (Welcome: name, AI, colour, import, hello; Setup) and tour | `WosWelcome` (`web/core/welcome.js`); `WosSetupLaunch` (`web/core/setup-launch.js`); built-in checklist `web/setup/setup.js`; phone: `WizPhoneConnect` (`web/core/phone-connect.js`, Settings + onboarding) | shell-specific first-run checks, a second tour launcher |

## App voice/audio

| Module | Contract |
|---|---|
| `web/core/app-voice.js` (`WosAppVoice`) | Registry names/claims. |
| `web/core/voice-legacy.js` (`WosVoiceLegacy`) | Frozen Music/device schema to APK A; Food grammar; ids: `appIdAliases`. |
| `web/core/background-audio-legacy.js` (`WizBackgroundAudioLegacy`) | Pilot grant/token until APK A. |

## Plumbing (single owner; files in `web/core/` unless noted)

`WizCompanionPane` (`companion-pane.js`), `WizardApp` (`app-client.js`), `WizAppCapture` (`app-capture.js`), `WizComposerInput` (`composer-input.js`), `WizAttachChip` (`attach-chip.js`), `WosSkinFrame` (`skin-frame.js`; heading ink), `WosDevice` (`web/device.js`), `WizAppServices` (`app-services.js`), `WizCore` (`core.js`, `bridge.js`), `WizConfig` (`config.js`), `WizReach` (`reach.js`), `WizAndroidRelay` (`android-relay.js`), `WizBackgroundAudio` (`background-audio.js`), `WizHomeScreenPolicy` (`home-screen-policy.js`), `WosOwnViews` (`own-views.js`), `WosOrbHandoff` (`orb-handoff.js`), `WosShareSheet` (`share-sheet.js`), `WosBell` (`notif-bell.js`, items), `WosResources` (`resources.js`), `WosUsage` (`usage.js`), `WizPhotosRelay` (`photos-relay.js`), `WosMusic`, `WizDeviceLegacy` (`voice-legacy.js`), openers `WizAppOpen`, `WizCanOpen`, `WizOpenApp`, `WizOpenAgentChats` (`web/app.js`), `WosBoundView` (`bound-view.js`), `WosWorkspaceSync` (`workspace-sync.js`, rig).

AI usage: EXTEND `WosResources`/`WosUsage` for extra usage; an unknown cap or spend shows as text, never zero or unlimited (`tests/claude-extra-usage.test.mjs`).

AI usage (from COMPONENTS.md): Claude extra is the OAuth prepaid balance, never inferred (`tests/claude-extra-usage.test.mjs`).
AI usage (from COMPONENTS.md): EXTEND `WosResources`/`WosUsage`: extra, `signedIn`.

An app that can't open yet (ux#3467): `core/app-getting-ready.html` shows the words `WosAppReady` (`core/app-ready.js`, both shells) sends it, one reason at a time; it only reads Tailscale (`WizPhoneConnect.create()` unattached: `boxApi`, `HOST_OFF`), connecting is Settings › Devices.

Devices: `WizPhoneConnect`, #677 + #648, shared kit. Setup/Mac reuse; +16px tinted Setup action, step-2 green check/Show again, final Done.

ServerSwitchGuard (Android Wizard switch): names the unfinished work; finished kept meetings never block.

Plumbing file notes (moved from COMPONENTS.md): `WosShareSheet` (`share-sheet.js`), `WosBell` (`notif-bell.js`), `WosLazyFrames` (`lazy-frames.js`: lazy app frames, wizard-ux issue 2099, shared by app-windows.js and desktop/desktop.js). `WosMedia` lives in `media-watch.js`; `WizWorkspaces` (`workspaces.js`) is the saved Wizards switcher. `WizBrowserBoundary` (`browser-boundary.js`, shell) and `WizBoundaryClient` (`browser-boundary-client.js`, app side) are the browser owner boundary's sandboxed-frame channel (wizard-os#133, [doc](browser-boundary.md)).

Thread tracker (moved from COMPONENTS.md): stopped dots/rows via list model+repaint; green dwell/send-pinned versions; amber manual; Dismiss/Seen never archive.

Thread tracker order (moved from COMPONENTS.md): oldest first (running, then acked fold, last).
Thread tracker panel (moved from COMPONENTS.md): quote Reply; opaque panel; main agent only. Reply on a message: main agent's chats; every agent's, and messages sent while the agent works, with the switch `wizard/reply-any-message` (`WosChat.reply.any`, wizard-ux issue 3475).
Live voice call (`WizardApp.voice.call`, `core/voice-call.js`, switch wizard/voice-call): the shell owns mic, WebRTC, playback unlocked in the tap, barge-in and the mic bar; the app answers the offer (`offerUrl` POST `{sdp,session}` or `offer(sdp)`), gets every data-channel event (`onEvent`) and sends events back (`call.send`). `voice.callable()` says whether calls are on.

Settings in both shells (moved from COMPONENTS.md): Look/New skin shell filter (keeps hidden defaults); reply tweak `tweakCard`; narrow Back.

Skin, scenery and tweaks (moved from COMPONENTS.md): desktop keys (`desktop/desktop.js`, `layouts/ai-apps/desktop.js`): ⌥←/→ pass, E/Z Archive/Snooze, Z Back. `WosExperience` (`experience.js`): retry; stable lock; bundle own offs; filed_by; pick-one `choices`/`choose` (manifest `choice` = the spot a switch takes over, catalog `choices`; switch wizard/switch-choices, ux#2269; `WosLookSync` keeps one member on, newest wins; `tests/switch-choices.test.mjs` fails on an undeclared clash).

Long screenshot, text selection (moved from COMPONENTS.md): The pinned thread composer sits above the bottom strip: no orb column, re-measures on resume / dock animation end (`qa-orb-doc-scroll-composer.cjs`)

Phone bar (moved from COMPONENTS.md): short names (`WizCore.tightName`, wizard-ux issue 2363, on for everyone).

Plumbing (moved from COMPONENTS.md): `WizBrowserBoundary` (keys/layout/wz-keys/svc/skin/link/own-tab/same-origin/orb).

Downloads (moved from COMPONENTS.md): Android; one banner (`card`) for a running download (live %) and a finished one; inert without `wizardDownloadsPort`; Settings → Phone → Downloads; native `downloads/*.java` (docs/android-downloads-port.md).

Poll clock (moved from COMPONENTS.md): `WosPoll` (`poll-clock.js`: hidden gate, shared beat, change number; `changes.onQuiet` = once more after a part's last change, for a read the box may answer with its previous copy).

App menu on the bar tile (wizard-ux#2854, on for everyone since #2860): `WizardApp.menu.set([{ id, label, group?, icon?, img?, tint?, toggle?, on?, count? }], onPick)` hands the shell an app's choices (a run of `img` items in one group = icon rows that wrap, #2874; `tint` #rrggbb = the mark's own colour, drawn in the skin's text colour where it would vanish; `toggle` = multi-select, the card stays open); `WizAppServices.menu.of(appId)` gives them to the bar's app menu card (app-appspanel.js) for the slot app in front; html[data-wz-bar-menu] tells the app its bar tile carries the menu; a pick goes back as the tool `--menu` (same channel as tabs' `--tab`).

First run touches (moved from COMPONENTS.md): `WosFirstRun` (`first-run-touches.js`: tips, long-task note).

Anchored pointer (WizardOS brand affordance; wizard-ux#2272 phone slot menus, #2927 the desktop reply link card's preview): a menu or preview that opens FROM something on screen (a bar slot, a card) carries one small speech-bubble pointer at the edge facing it, aimed at the centre of that trigger. Its shape and colours are fixed: a 12x7 px triangle (`clip-path` polygon) in the panel's own opaque fill (`--wz-panel` over `--bg`), laid 1 px over the panel's border so panel and pointer read as one shape, with an 11.2x6.5 px `::before` behind it as its 1 px `--wz-border` edge; skin tokens only, so a live skin change repaints it. Rotate it (point down from a menu above the trigger, up from a preview below it), never resize or recolour it. Only anchored menus and previews get it; free-standing panels, sheets, dialogs and toasts never do. Reference CSS: `core/phone-sections.css` (`.ap-panel[data-ptr]`, pointing down) and `core/link-peek.css` (pointing up).

Owner Look sync (moved from COMPONENTS.md): `WosLookSync` (`look-sync.js`): skin/tweaks/defaults/backdrop/views/look; legacy seeds; ordered equality-group causal base + pending ACK overlay; refresh; paced writes; switches+own offs.

Spaces / Focus (moved from COMPONENTS.md): `WizCore` Chats (`chats.js`), `WizLive.prefOps` (`spaces`; add = move, one Space per chat); `WizLive.spaceSessions(ids)`; `winAgent`/`modelRoute`; `WosOutbox.onNew`; hidden routes; AI apps pills (`.aad-agents`): `focusRows`, `agents.focus`; `WosAgents.colour`/`distinctHues` + `--ch-agent-hue`.

Home screen policy (moved from COMPONENTS.md): `WizHomeScreenPolicy` and `WizPinDoc` live in `home-screen-policy.js`.

Bound view peek (moved from COMPONENTS.md): `WosBoundView` also draws the peek (#2946).

Chat onboarding (moved from COMPONENTS.md): `WosChatOnboarding` (`chat-onboarding.js`,`phone/`,`openPhonePane`,goto; Importer `walk-done`/`continue` messages → `walked`, `.cob-glow`; `listsChat` pins the Meet chat in Inbox while unfinished, `spokeIn` keeps it there after as an answered chat: `inboxWants` `replied`, wizard-ux#3165).

## A chat's linked tasks (wizard-ux#3378)

`core/chats-tasklinks.js`, called by `createChats`. The Tasks app keeps which AI chat and reply a task's work came from; `GET /tasks/api/tasks/links?chat=<id>&agent=<id>` answers `{tasks:[{id,title,completed,folder,status,replies:[{reply,at}],work:{now,earlier}}]}` for one chat, for every agent kind alike. A link is that record, never a title. There is one message box: `draftKey` is always the chat's own draft (`direct:<chat>`); a task's is `task:<task>:<chat>`, which only `boxKey` answers, for what paints, fills or saves the box. A reply to a task leaves with the item `task:<task>` and is a turn of its own (`web/outbox.js` never steers the running one with it). Tasks' own "Reply to task" (`WizardApp.nav.openThread` with the item `tasks:<task>`) lands on the same box. A task that is no longer in the answer shows nothing and takes no message: `web/outbox.js` (`taskStillThere`) asks the same read right before any message for a task leaves, whoever sent it, and keeps the message unsent if the task is not there. `WizCore.taskLinks.back(chat, reply)` points the box where an unsent message was written for, before Edit puts its words back.

## Try new features (Settings in both shells)

Try new features (search, always on).

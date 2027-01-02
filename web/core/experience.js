/* Skins and tweaks are separate choices (Miguel, 30 Oct 2026). A skin is only a look. A change ships on for everyone with
 * no tweak unless it needs one (wizard-os DECISIONS 119): a tweak (web/tweaks/<author>/<id>) is a switch kept only for
 * the `reason` its manifest states, experimental, preference or personal-data (tests/tweak-reasons.test.mjs); such a
 * kept switch is off by default and labelled with its author; a quick
 * button per author turns all of theirs on (or off). Catalog `defaults` are built-in features, not experiments: on for
 * everyone, with an owner off-switch. Cached on each device as { mix } in wos.skin-tweaks.v1. A device from before keeps
 * exactly what it ran: the set its color used to bring (with its offs) is written into mix once, then never again.
 * The mix here is this device's cached copy; core/look-sync.js keeps it the owner's one set on every device. */
(() => {
  'use strict';
  const KEY = 'wos.skin-tweaks.v1', ID = /^[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9-]*$/;
  const Store = {
    read() { try { const v = JSON.parse(localStorage.getItem(KEY)); return v?.version === 1 && v.off && typeof v.off === 'object' ? v : null; } catch (_) { return null; } },
    write(value) { try { localStorage.setItem(KEY, JSON.stringify(value)); } catch (_) {} },
  };
  const copy = value => JSON.parse(JSON.stringify(value));
  const desktop = document.documentElement?.dataset?.shell === 'desktop';
  const DESKTOP_VIEW = 'wos.desktop-view.v1', DESKTOP_SEED = 'wos.desktop-view-migration.v1';
  const desktopViews = ['classic', 'ai-apps'];
  // Views removed in wizard-ux issue 1338: a saved choice of one counts as no choice, so it falls back to the standard view.
  const RETIRED_VIEWS = new Set(['miguel/orb-shell', 'miguel/apps-home']);
  let desktopView = '', desktopMigration = null;
  try { const saved = localStorage.getItem(DESKTOP_VIEW); if (desktopViews.includes(saved)) desktopView = saved; } catch (_) {}
  let state = Store.read() || { version: 1, off: {} };
  /* Switches removed once they were on for everyone (wizard-ux issue 1236: wizard/desktop-chats, the phone Chats list is
   * now core/desktop-chats.*) or dropped with their code (wizard-os#639: wizard/app-panel-left), or on for everyone in core (wizard-agent-service
   * issue 469: wizard/needs-you-reason, now core/chat-power.*; issue 514: wizard/follow-main, the box follows main
   * wherever its timer runs; wizard-ux issue 1332: wizard/app-tap-home, the narrow desktop's tap takes the app home;
   * wizard-agent-service issue 518: wizard/plain-chat-titles, the Agent Service serves undated titles; wizard-ux issue
   * 1362: wizard/graceful-restart, the calm restart note is core/reach.js + core/graceful-restart.css;
   * wizard-ux issue 1437: wizard/interface-manual, every agent gets the interface manual;
   * wizard-ux issue 1439: wizard/write-guard, core/write-guard.js guards every shell write;
   * wizard-ux issue 1443: wizard/sidebar-chats-view, the AI apps sidebar follows Default Chats;
   * wizard-ux issue 1463: wizard/action-cards, an app's proposed action is always a card, core/action-cards.*;
   * wizard-ux issue 1526: wizard/swap-sides, the AI apps desktop's Swap sides button and ⌥⇧L;
   * wizard-ux issue 1567: wizard/phone-app-notifications, the Android app shows every app's notifications;
   * wizard-ux issue 1560: wizard/chat-app-switches, a reply's switch card always shows app switches;
   * wizard-ux issue 1818: wizard/clear-chat-notifications, dropped (issue 1276), no Android chat notification clearing;
   * wizard-ux issue 1929: wizard/phone-sections, the phone bar is Home, Chats, orb, Messenger, Apps;
   * wizard-ux issue 1779: wizard/inbox-rows, Chats › Inbox is Signal-style rows of only what needs you;
   * wizard-agent-service issue 608: wizard/chat-tags, a chat carries several tags wherever the box says tags: true;
   * wizard-ux issue 1836: wizard/chats-title-bar, Chats' title bar names the tab, sort in the filter sheet;
   * wizard-ux issue 1533: wizard/phone-nav, the phone bar's bigger orb is core/phone-nav.css;
   * wizard-agent-service issue 668: wizard/catch-me-up, "catch me up" always runs the built catch-up;
   * wizard-ux issue 1814: wizard/sent-rows, Chats › Sent uses the Inbox rows under Working and Processed;
   * wizard-ux issue 1810: wizard/inbox-until-archived, Chats › Inbox keeps every thread until it is archived);
   * wizard-ux issue 1880: wizard/sent-threads, Chats › Sent lists threads, the same rows as Inbox;
   * wizard-ux issue 1957: wizard/chats-switcher, phone Chats has one bar and the Chats tile's view switcher;
   * wizard-app-manager issue 799: wizard/phone-tester-builds, every For testers box offers its phones the tester build;
   * wizard-ux issue 1941: wizard/plain-alert-rows, Chats alerts are plain thread rows marked by a small bell;
   * wizard-agent-service issue 597: wizard/agent-approvals, container agents run code without an approval nobody
   * sees; wizard-ux issue 1580: wizard/channel-auto-emoji, a new channel gets a fitting emoji from its name;
   * wizard-agent-service issue 626: wizard/private-mode, Settings › Privacy and private mode for everyone;
   * wizard-ux issue 1599: wizard/ai-apps-running, the AI apps sidebar shows the Running view;
   * wizard-ux issue 1605: wizard/channel-model-emoji, a new channel with no emoji gets one from the fast model;
   * wizard-ux issue 1624: wizard/mac-app-updates, Wizard for Mac shows its own updates in About & updates;
   * wizard-ux issue 1627: wizard/share-people-box, Share's People row reads Messenger's people from the box;
   * wizard-ux issue 1639: wizard/attach-menu-icons, the Android attach menu shows a round icon on each choice;
   * wizard-agent-service issue 629: wizard/private-routing, the orb sends each take straight to the agent it is for;
   * wizard-app-manager issue 1074: wizard/shorter-app-updates, an app update stops the app once;
   * wizard-ux issue 1668: wizard/boundary-agent-access, Connected accounts' Agent access works under the browser boundary;
   * wizard-ux issue 1629: wizard/app-location, only apps that declare location (Maps) may ask for it;
   * wizard-ux issue 1669: wizard/phone-badge-look, the Android Messenger icon count is exact in a One UI badge;
   * wizard-ux issue 1802: wizard/private-ai-nudge, the install sheet recommends private AI for a personal-data app;
   * wizard-agent-service issue 630: wizard/result-reader, a private model files each finished background task;
   * wizard-os issue 721: wizard/app-picker-store-search, Add an app's search also finds App Store apps;
   * wizard-ux issue 1817: wizard/feature-counts-ask, Share feature counts turns on only after Share on a plain prompt;
   * wizard-ux issue 1830: wizard/pin-instant-open, home-screen apps open on their last screen without Connecting;
   * wizard-ux issue 1743: wizard/backup-health, Home › Resources › Health shows the box's own backup;
   * wizard-agent-service issue 650: wizard/first-chat-goals, the five-choice first chat and tap-to-pick replies;
   * wizard-ux issue 1889: wizard/reply-buttons, tap-to-answer buttons inside agent replies;
   * wizard-ux issue 1837: wizard/get-set-up, Setup's optional Get set up list and a Welcome without the import;
   * wizard-ux issue 1887: wizard/inbox-pin-top, Pin to top keeps a thread first in Inbox, above Daily;
   * wizard-ux issue 1955: wizard/apps-panel, the phone Apps tile's Favorites panel and hold-for-nine bubbles;
   * wizard-ux issue 1965: wizard/new-chat-chips, a new chat's Catch me up, What's waiting on me and Plan my day chips;
   * wizard-ux issue 1618: wizard/phone-push, app notifications reach a locked Android phone within seconds;
   * wizard-ux issue 1775: wizard/phone-recovery-mode, the Android app reopens in recovery mode after a frozen start;
   * wizard-ux issue 1619: wizard/phone-chat-replies, chat replies reach the Android phone under Chats;
   * wizard-ux issue 1661: wizard/lock-screen-player, Music and Podcasts in the phone's own media player;
   * wizard-ux issue 2072: miguel/archive-top, Archive first in Chats, dropped;
   * wizard-agent-service issue 710: wizard/catch-up-sent, catch me up clears finished Sent chats, any age;
   * wizard-ux issue 1528: wizard/assist-agent-note, side button opens Messenger's Agent chat, dropped;
   * wizard-ux issue 2083: wizard/header-model, model pill in the chat header, dropped;
   * wizard-app-manager issue 997: wizard/install-agent-builds, an app the agent built installs with one owner tap;
   * wizard-ux issue 2125: wizard/search-pull, Chats search bar hidden until you pull down, dropped;
   * wizard-ux issue 2225: wizard/slim-chat-rows, two-line Chats rows with no Archive button;
   * wizard-agent-service issue 702: wizard/auto-tags, chats tagged into channels from what they are about;
   * wizard-ux issue 1973: wizard/reply-actions, reply buttons that tick things off in an app with no agent reply;
   * wizard-ux issue 2166: wizard/mark-done-archives, Mark done archives the chat and tells the agent;
   * wizard-ux issue 2107: wizard/app-mic-loan, apps borrow a recording meeting's mic for a short take;
   * wizard-ux issue 2099: wizard/lazy-desk-frames, an app on a desk out of view loads when its desk is first shown;
   * wizard-ux issue 2272: wizard/menu-pointer, a phone bar slot's menu points at the slot that opened it;
   * wizard-ux issue 2232: wizard/slot-menus, one menu on the phone bar's Messenger, Apps and AI chats slots;
   * wizard-ux issue 2112: wizard/attention-votes, Didn't need me / Should've notified me under a chat's last reply;
   * wizard-ux issue 2172: wizard/desktop-link-back, desktop ‹ Back to the thread a link was clicked in;
   * wizard-ux issue 2186: wizard/reply-shortcuts, reply shortcuts and Save in the text selection menu;
   * wizard-ux issue 2197: wizard/link-apps, a link tapped in a phone chat opens in the Apps section;
   * wizard-ux issue 2234: wizard/store-panel, the App Store from the phone's apps menu opens as a slide-up panel;
   * wizard-ux issue 2233: wizard/phone-bar-lit, the phone bar names every slot, the selected one lit, no orb ring;
   * wizard-ux issue 2236: wizard/tag-lists, a tag opens the ordinary chats list for that tag;
   * wizard-ux issue 2235: wizard/ai-chats-pill-bar, AI chats' Inbox · Sent · Archived in one bar by the +;
   * wizard-ux issue 2237: wizard/app-rail, the desktop Apps column on the left, one app at a time, split view;
   * wizard-ux issue 2271: wizard/apps-menu-list, the phone apps menu's Pinned, View all apps and one All apps list;
   * wizard-ux issue 2273: wizard/app-chats, orb in every app, each app's own chats;
   * wizard-ux issue 2238: wizard/desktop-phone-bar, a narrow desktop window shows the phone's bar;
   * wizard-ux issue 2300: wizard/full-screen-restyle, phone full screen with a visible Exit capsule and a Swipe up hint;
   * wizard-os issue 1197: wizard/phone-notify-choice, Settings › Notifications › On your phone;
   * wizard-os issue 1205: wizard/app-header, one header in every app on the phone;
   * wizard-ux issue 2324: wizard/inbox-tinted-icons, a Chats row's tag as a line icon in the tag's colour;
   * wizard-ux issue 2325: wizard/messenger-recent, Messenger always the last row of the phone app menu's Recent;
   * wizard-ux issue 2330: wizard/thread-title-bar, the open chat's header like the Chats title bar;
   * wizard-ux issue 2484: wizard/phone-bar-filled, the phone bar's filled icons and Home, Agents, Messages, Apps;
   * wizard-ux issue 2483: wizard/inbox-sent-tabs, the phone's AI chats list as Inbox and Sent tabs;
   * wizard-ux issue 2502: wizard/new-chat-plus, the phone Agents list's New chat button keeps its plain plus;
   * wizard-ux issue 2501: wizard/tag-pictures-48, the phone Agents list's tag pictures are always 48 px;
   * wizard-ux issue 2515: wizard/tag-icon-fallback, a Chats row's circle never shows a raw emoji;
   * wizard-app-manager issue 1185: wizard/hermes-promotion-updates, updates follow the approved Hermes (#1224);
   * wizard-os issue 775: wizard/human-handoff, the box's host agent gets Human Handoff for Google setup;
   * wizard-ux issue 2052: wizard/link-token-repair, the agent's `wizard link`/`wizard doctor` gateway-token repair
   * (wizard-app-manager#1433 made the on path unconditional there too);
   * wizard-os issue 1274: wizard/app-short-names, short app names in the bottom bar, moved to bugs and shipped on
   * for everyone, https://github.com/humanitylabs-org/wizard-os/issues/1274#issuecomment-7506533876;
   * wizard-os issue 1381: wizard/one-stop, a running chat's one Stop is the red square;
   * wizard-ux issue 2073: wizard/feature-groups ("Tidier Try new features", with aliases wizard/try-features-index,
   * wizard/off-first, wizard/switch-choices, wizard/try-features-menu, wizard/feature-counts-privacy): Try new
   * features' groups, jump bar, off-switches-first order, pick-one rows and its Settings menu item, and Share
   * feature counts in Settings › Privacy, all on for everyone;
   * wizard-ux issue 2079: wizard/single-agent-names, no agent name on Chats rows for a one-agent owner): a saved
   * on/off for one is cleared from this device, once, so no stale choice is kept.
   * wizard-app-manager issue 1281: wizard/messenger-default, Messenger is a default app on every Wizard, new or
   * already running (James said yes, 9 Dec 2026; wam/fresh_apps.py's `every_box` row needs no switch now).
   * wizard-ux issue 2131: wizard/link-peek, desktop: a reply's link waits on a card at the right edge instead of
   * opening beside the thread by itself (James said yes, 9 Dec 2026).
   * wizard-ux issue 2192: wizard/update-hold-open, the update banner opens the app whose unsaved work holds it;
   * wizard-ux issue 2354: wizard/status-marks, Chats rows' one clear status mark and the Sent › Working open arc,
   * on for everyone (James said yes, 9 Dec 2026);
   * wizard-ux issue 2620: wizard/apps-strip-full, the collapsed Apps sidebar on the left keeps the whole app list,
   * its dividers, + Add an app and the Tidy mini clock, moved into the core shell (James, 9 Dec 2026, "make it core");
   * wizard-ux issue 2410: wizard/agent-build-previews, previews of apps your agent builds, on for everyone;
   * wizard-ux issue 2565: wizard/try-features-search, Try new features' own search field, on for everyone
   * (James said yes, 9 Dec 2026);
   * wizard-os issue 1485: wizard/hermes-behind-pin, the Hermes-behind-the-pin notice and Update, on for everyone
   * (James said yes, 9 Dec 2026);
   * wizard-ux issue 2621: wizard/app-list-short-names, app lists and navigation show an app's own declared short
   * name when it has one, on for everyone (James said yes, 9 Dec 2026);
   * wizard-ux issue 2544: wizard/app-frame, one shell-drawn app frame (title bar, two fixed action places, shared tab
   * bar) on for everyone (James said yes, 9 Dec 2026:
   * https://github.com/humanitylabs-org/wizard-ux/issues/2544#issuecomment-7546948495);
   * wizard-ux issue 2629: wizard/app-chat-actions, a new chat opened over an app draws only that app's own
   * declared quick actions, on for everyone (James said yes, 9 Dec 2026, umbrella #2665);
   * wizard-ux issue 2647: wizard/home-double-tap-settings, double-tap Home opens Settings, on for everyone
   * (James said yes, 9 Dec 2026, umbrella #2665);
   * wizard-ux issue 2642: wizard/orb-home-chats-icon, the phone orb at rest shows the lit Home or AI chats tile's
   * own icon instead of the mic, on for everyone (James said yes, 9 Dec 2026, umbrella #2665);
   * wizard-ux issue 2631: wizard/apps-menu-store, the Apps menu's fixed bottom row (View all apps, App Store) and the
   * App Store opening in a slot instead of the panel, on for everyone (James said yes, 9 Dec 2026:
   * https://github.com/humanitylabs-org/wizard-ux/issues/2631#issuecomment-7546951179);
   * wizard-ux issue 2630: wizard/hold-cards-thumb, the phone's hold cards put their most used rows right above the
   * icon you hold, and a held card stays open when you let go, on for everyone (James said yes, 9 Dec 2026:
   * https://github.com/humanitylabs-org/wizard-ux/issues/2630#issuecomment-7546954354);
   * wizard-ux issue 2641: wizard/phone-bar-order, moving Messages and AI chats to the right of the orb, dropped as not
   * needed (James said no, 9 Dec 2026:
   * https://github.com/humanitylabs-org/wizard-ux/issues/2641#issuecomment-7546961693);
   * wizard-os issue 1103: wizard/chats-home-icon, Chats as its own Android home-screen icon, dropped
   * (James said no, 9 Dec 2026; wizard-os#1491);
   * wizard-ux issue 2163: wizard/phone-chat-bar, AI / Humans in the phone's bottom bar with no title header, dropped
   * as not needed (James said no, session with Miguel, 9 Dec 2026:
   * https://github.com/humanitylabs-org/wizard-ux/issues/2163#issuecomment-7546958086);
   * wizard-ux issue 2219: wizard/home-widgets, app cards and app widgets on Home, dropped as not needed
   * (James said no, 9 Dec 2026, umbrella #2665);
   * wizard-ux issue 2174: wizard/settings-home, Settings pages and Home cards, dropped as not needed
   * (Miguel, 11 Nov 2026: switch-remove; cleanup humanitylabs-org/wizard-ux#2673);
   * wizard-ux issue 2380: wizard/inbox-cards, the alternate card Inbox, dropped as not needed (James said no,
   * session with Miguel, 9 Dec 2026: https://github.com/humanitylabs-org/wizard-ux/issues/2380#issuecomment-7546961031,
   * cleanup humanitylabs-org/wizard-ux#2669);
   * wizard-ux issue 2147: wizard/desktop-dials, dock position and pinned chats dials, dropped as not needed
   * (James said no, session with Miguel, 9 Dec 2026; cleanup humanitylabs-org/wizard-ux#2676);
   * wizard-ux issue 2122: wizard/message-menu, Copy/Share/Reply in a message's long-press/right-click menu, dropped
   * as not needed (James said no, session with Miguel, 9 Dec 2026; cleanup humanitylabs-org/wizard-ux#2678).
   * wizard-ux issue 2120: wizard/thread-no-bar, hiding the phone's bottom bar while a chat is open, dropped as not
   * needed (James said no, session with Miguel, 9 Dec 2026, umbrella #2665;
   * https://github.com/humanitylabs-org/wizard-ux/issues/2120#issuecomment-7546959150,
   * cleanup humanitylabs-org/wizard-ux#2679);
   * wizard-ux issue 2080: wizard/header-actions, Archive and Snooze at a fixed spot in the open chat's header,
   * dropped as not needed (Miguel, 9 Dec 2026, reversing James's earlier yes as a bulk-decision mix-up:
   * https://github.com/humanitylabs-org/wizard-ux/issues/2080#issuecomment-7568370394, cleanup
   * humanitylabs-org/wizard-ux#2693).
   * wizard-ux issue 2119: wizard/chats-messenger-view, the Chats + Messenger desktop view, dropped as not needed
   * (James said no, session with Miguel, 9 Dec 2026; cleanup humanitylabs-org/wizard-ux#2680).
   * miguel/machines-home (and its old id wizard/machines-home), Machines on Home, and wizard/phone-bottom-tabs, Chat
   * tabs at the bottom (wizard-ux issues 2220, 2247 and 2270), dropped (James and Miguel, 9 Dec 2026; cleanup
   * humanitylabs-org/wizard-ux#2665).
   * wizard/reply-card-swap, miguel/calm-offline, miguel/now-playing, miguel/snooze-someday: on for everyone, no switch
   * (James and Miguel, 9 Dec 2026, humanitylabs-org/wizard-ux#2665).
   * wizard-ux issue 2713: wizard/app-icons-open-wizard, an app's own icon opens the main Wizard with that app open,
   * on for everyone (James said yes, 10 Dec 2026:
   * https://github.com/humanitylabs-org/wizard-ux/issues/2713#issuecomment-7576210176).
   * wizard-ux issue 2084: wizard/tg-sizing, TG style sizing for the Chats list and threads, dropped as not needed
   * (Miguel withdrew it, 11 Dec 2026, "James and Robert now own Chats and Messages design"; cleanup
   * humanitylabs-org/wizard-ux#2827).
   * wizard-ux issue 2835: wizard/neon-chat-icons, muted-neon WizardOS outline icons in AI chats, on for everyone
   * (James's yes via Robert, 12 Dec 2026, humanitylabs-org/wizard-ux#2835).
   * wizard-ux issue 2866: wizard/long-task-done-note, the long-task done note names the finished chat and opens it
   * on tap, on for everyone (James's own yes, show-and-tell, 13 Dec 2026, humanitylabs-org/wizard-ux#2866).
   * wizard-ux issue 2863: wizard/resources-menu-look retired, on for everyone (Robert approved, James's
   * delegation, 13 Dec 2026, humanitylabs-org/wizard-ux#2863).
   * wizard-ux issue 2719: wizard/context-chat-actions retired, on for everyone (Robert approved, his own UX
   * change, 14 Dec 2026, humanitylabs-org/wizard-ux#2719).
   * wizard-ux issue 2895: wizard/unread-inbox-count retired, on for everyone (Robert approved, Oscar on his
   * behalf, 14 Dec 2026, humanitylabs-org/wizard-ux#2895).
   * wizard-ux issue 2715: wizard/build-install-action retired, on for everyone (Robert approved, his own UX
   * change, 14 Dec 2026, humanitylabs-org/wizard-ux#2715).
   * wizard-ux issue 2897: wizard/rail-settings-gear retired, on for everyone (Robert approved,
   * his own UX change, show-and-tell, 14 Dec 2026, humanitylabs-org/wizard-ux#2897).
   * wizard-ux issue 2901: wizard/phone-nav-approved retired, on for everyone (Robert approved, his own UX
   * change, 14 Dec 2026, humanitylabs-org/wizard-ux#2901). */
  /* wizard-ux issue 2897: wizard/rail-settings-gear retired, on for everyone (Robert approved,
   * his own UX change, show-and-tell, 14 Dec 2026, humanitylabs-org/wizard-ux#2897).
   * wizard-ux issue 2925: wizard/alert-card-row retired, on for everyone (Robert's own UX change, approved,
   * 14 Dec 2026, humanitylabs-org/wizard-ux#2925).
   * wizard-ux issue 2936: wizard/desktop-nav-icons retired, on for everyone (Robert approved his own show-and-tell,
   * 14 Dec 2026, humanitylabs-org/wizard-ux#2936).
   * wizard-ux issue 2938: wizard/desktop-fixed-orb retired, on for everyone (Robert's own UX change, approved via
   * show-and-tell, 14 Dec 2026, humanitylabs-org/wizard-ux#2938).
   * wizard-ux issue 2927: wizard/reply-card-top retired, on for everyone (Robert's own UX change, approved via
   * show-and-tell, 15 Dec 2026, humanitylabs-org/wizard-ux#2927).
   * wizard-os issue 1614: wizard/working-clock retired, on for everyone (James's yes at show-and-tell, posted by
   * Archimedes on his behalf, 15 Dec 2026, humanitylabs-org/wizard-os#1614).
   * wizard-ux issue 2690: wizard/always-wizard-switcher retired, on for everyone (James's yes at show-and-tell,
   * 15 Dec 2026, humanitylabs-org/wizard-ux#2690).
   * wizard-ux issue 2825: wizard/devices-page retired, on for everyone (James's own yes, show-and-tell,
   * 15 Dec 2026, humanitylabs-org/wizard-ux#2825).
   * wizard-app-manager issue 1618: wizard/quiet-app-updates retired, on for everyone (James's yes at show-and-tell,
   * 15 Dec 2026, humanitylabs-org/wizard-app-manager#1618).
   * wizard-ux issue 2923: wizard/tile-menu-hint dropped, never on for anyone (James's no at show-and-tell,
   * posted by Archimedes on his behalf, 15 Dec 2026, humanitylabs-org/wizard-ux#2923; cleanup
   * humanitylabs-org/wizard-ux#2971).
   * wizard-ux issue 2867: wizard/alert-labels retired, on for everyone (James's yes at show-and-tell,
   * 15 Dec 2026, humanitylabs-org/wizard-ux#2867).
   * wizard-ux issue 2824: wizard/sent-running-count retired, Sent's running count on for everyone (DECISIONS #119,
   * James, 15 Dec 2026, humanitylabs-org/wizard-os#1663).
   * wizard-ux issue 3036: wizard/reply-card-inline retired, the desktop reply's link card inside the reply on for
   * everyone (James's own yes at show-and-tell, 16 Dec 2026, humanitylabs-org/wizard-ux#3036).
   * wizard-ux issue 3040: wizard/desktop-chats-look retired, the lighter desktop Chats look on for everyone
   * (Robert's own UX change, approved via show-and-tell, 16 Dec 2026, humanitylabs-org/wizard-ux#3040).
   * wizard-ux issue 3055: wizard/paused-reply-capsule retired, the paused reply capsule on for everyone (Robert's
   * own UX change, approved via show-and-tell, 16 Dec 2026, humanitylabs-org/wizard-ux#3055).
   * wizard-ux issue 3074: wizard/share-send retired, the share sheet's send-in-place sheet on for everyone (James's
   * own yes at show-and-tell, pressed by Archimedes, 17 Dec 2026, humanitylabs-org/wizard-ux#3074).
   * wizard-ux issue 3112: wizard/archived-in-sent retired, the Archived row folding open inside Sent on for everyone
   * (Robert's own UX change, approved via show-and-tell, 17 Dec 2026, humanitylabs-org/wizard-ux#3112).
   * wizard-ux issue 3115: wizard/unread-at-latest retired, an unread desktop chat opening at its latest reply on
   * for everyone (Robert's own UX change, approved via show-and-tell, 17 Dec 2026, humanitylabs-org/wizard-ux#3115).
   * wizard-ux issue 3146: wizard/nebula-inbox-surfaces retired, the four Nebula Inbox surfaces (header, window,
   * read and unread rows) on for everyone (Robert's own UX change, approved via show-and-tell, 18 Dec 2026,
   * humanitylabs-org/wizard-ux#3146).
   * wizard-ux issue 3219: wizard/global-title-bar retired, one global desktop title bar across apps on for
   * everyone (Robert's own UX change, approved via show-and-tell, 23 Dec 2026, humanitylabs-org/wizard-ux#3219).
   * wizard-ux issue 3231: wizard/accent-reply-buttons retired, reply buttons and choices in the skin's accent (the
   * agent's recommended one filled) on for everyone (Robert's own UX change, approved via show-and-tell,
   * 23 Dec 2026, humanitylabs-org/wizard-ux#3231).
   * wizard-ux issue 3230: wizard/reminder-picker retired, Set a reminder in a reply opens a date and time picker
   * on for everyone (Robert's own UX change, approved via show-and-tell, 23 Dec 2026, humanitylabs-org/wizard-ux#3230).
   * wizard-os issue 1841: wizard/apprail-follows-split dropped (wizard-ux#2913's trial broke split view under the
   * global title bar); the Apps column stays at the far left in a split.
   * wizard-ux issue 3260: wizard/sent-archive-shortcut retired, long-press the Sent tab for an Archive button on for
   * everyone (Robert's own UX change, approved via show-and-tell, 25 Dec 2026, humanitylabs-org/wizard-ux#3260).
   * wizard-ux issue 3296: wizard/draft-dividers retired, the lines between Inbox drafts and the space before chats are on
   * for everyone (show-and-tell yes, 28 Dec 2026).
   * wizard-ux issue 3307: wizard/header-close retired, the × beside Hide in a desktop app header is on for everyone.
   * wizard-ux issue 3318: wizard/resources-left retired, Settings › Resources shows what is left for everyone
   * (show-and-tell yes, 28 Dec 2026).
   * wizard-ux issue 3326: wizard/rail-usage-meter retired, the AI usage meter above Settings in the desktop Apps column is
   * on for everyone (show-and-tell yes, 28 Dec 2026).
   * wizard-ux issue 3338: wizard/soft-unread-rows retired, the softer unread Inbox row fill in Nebula on for everyone
   * (show-and-tell yes, 29 Dec 2026).
   * wizard-ux issue 3341: wizard/apps-beside-chats retired, an app picked in the Apps column from AI Chats alone opens
   * beside it for everyone (show-and-tell yes, 29 Dec 2026).
   * wizard-ux issue 3383: wizard/background-in-lists retired, background chats stay in Inbox or Sent for everyone
   * (show-and-tell yes, 1 Jan 2027).
   * wizard-ux issue 3424: wizard/open-chat-bar retired, the open chat in a desktop list wears its bar and fill for
   * everyone (show-and-tell yes, 1 Jan 2027).
   * wizard-ux issue 3434: wizard/wizard-menu-drop retired, the phone's AI Chats opens the Wizard switcher under its
   * button for everyone (show-and-tell yes, 1 Jan 2027).
   * secret-drop issue 3: wizard/chat-secret-requests retired, an agent's request for a key is a secure card in the chat
   * for everyone (show-and-tell yes, 2 Jan 2027).
   * wizard-ux issue 3495: wizard/done-collapsed (Done chats in one line) dropped, withdrawn by the person who asked for it
   * (3394); finished chats stay in Inbox's list as before.
   * wizard-ux issue 3494: wizard/projects removed, Projects was withdrawn (3201, 3317, 3443). Folders and chats stay. */
  const GONE = ['wizard/projects', 'wizard/chat-secret-requests', 'wizard/wizard-menu-drop', 'wizard/open-chat-bar', 'wizard/apps-beside-chats', 'wizard/soft-unread-rows', 'wizard/rail-usage-meter', 'wizard/resources-left', 'wizard/sent-archive-shortcut', 'wizard/global-title-bar', 'wizard/accent-reply-buttons', 'wizard/reminder-picker', 'wizard/nebula-inbox-surfaces', 'wizard/unread-at-latest', 'wizard/archived-in-sent', 'wizard/share-send', 'wizard/reply-card-top', 'wizard/reply-card-inline', 'wizard/desktop-fixed-orb', 'wizard/build-install-action', 'wizard/resources-menu-look', 'wizard/app-icons-open-wizard', 'wizard/alert-cards', 'wizard/single-agent-names', 'wizard/reply-card-buttons', 'wizard/bring-old-ai-onboarding', 'wizard/failure-reason', 'wizard/desktop-chats', 'wizard/app-panel-left', 'wizard/needs-you-reason', 'wizard/follow-main', 'wizard/app-tap-home', 'wizard/plain-chat-titles', 'wizard/graceful-restart', 'wizard/interface-manual', 'wizard/write-guard', 'wizard/sidebar-chats-view', 'wizard/action-cards', 'wizard/swap-sides', 'wizard/phone-app-notifications', 'wizard/chat-app-switches', 'wizard/clear-chat-notifications', 'wizard/phone-sections', 'wizard/inbox-rows', 'wizard/chat-tags', 'wizard/chats-title-bar', 'wizard/phone-nav', 'wizard/catch-me-up', 'wizard/sent-rows', 'wizard/inbox-until-archived', 'wizard/sent-threads', 'wizard/chats-switcher', 'wizard/phone-tester-builds', 'wizard/plain-alert-rows', 'wizard/agent-approvals', 'wizard/channel-auto-emoji', 'wizard/private-mode', 'wizard/ai-apps-running', 'wizard/channel-model-emoji', 'wizard/mac-app-updates', 'wizard/share-people-box', 'wizard/attach-menu-icons', 'wizard/private-routing', 'wizard/shorter-app-updates', 'wizard/boundary-agent-access', 'wizard/app-location', 'wizard/phone-badge-look', 'wizard/private-ai-nudge', 'wizard/result-reader', 'wizard/app-picker-store-search', 'wizard/feature-counts-ask', 'wizard/pin-instant-open', 'wizard/backup-health', 'wizard/first-chat-goals', 'wizard/reply-buttons', 'wizard/get-set-up', 'wizard/inbox-pin-top', 'wizard/apps-panel', 'wizard/new-chat-chips', 'wizard/phone-push', 'wizard/phone-recovery-mode', 'wizard/phone-chat-replies', 'wizard/lock-screen-player', 'miguel/archive-top', 'wizard/catch-up-sent', 'wizard/assist-agent-note', 'wizard/header-model', 'wizard/install-agent-builds', 'wizard/search-pull', 'wizard/slim-chat-rows', 'wizard/auto-tags', 'wizard/reply-actions', 'wizard/mark-done-archives', 'wizard/app-mic-loan', 'wizard/lazy-desk-frames', 'wizard/menu-pointer', 'wizard/slot-menus', 'wizard/attention-votes', 'wizard/desktop-link-back', 'wizard/reply-shortcuts', 'wizard/link-apps', 'wizard/store-panel', 'wizard/phone-bar-lit', 'wizard/tag-lists', 'wizard/ai-chats-pill-bar', 'wizard/app-rail', 'wizard/apps-menu-list', 'wizard/app-chats', 'wizard/desktop-phone-bar', 'wizard/full-screen-restyle', 'wizard/phone-notify-choice', 'wizard/app-header', 'wizard/orb-screen-context', 'wizard/inbox-tinted-icons', 'wizard/messenger-recent', 'wizard/thread-title-bar', 'wizard/phone-bar-filled', 'wizard/inbox-sent-tabs', 'wizard/new-chat-plus', 'wizard/tag-pictures-48', 'wizard/hermes-promotion-updates', 'wizard/human-handoff', 'wizard/tag-icon-fallback', 'wizard/link-token-repair', 'wizard/app-short-names', 'wizard/one-stop', 'wizard/archive-hold', 'wizard/ai-chats-label', 'wizard/app-chats-list', 'wizard/chat-folders', 'wizard/scan-to-add-wizard', 'wizard/swipe-away', 'wizard/messenger-default', 'wizard/chat-avatars', 'wizard/feature-groups', 'wizard/try-features-index', 'wizard/off-first', 'wizard/switch-choices', 'wizard/try-features-menu', 'wizard/feature-counts-privacy', 'wizard/os-check-updates', 'wizard/working-in-sent', 'wizard/tags-when-added', 'wizard/link-peek', 'wizard/update-hold-open', 'wizard/image-zoom', 'wizard/status-marks', 'wizard/phone-quiet-push', 'wizard/desktop-keys-refresh', 'wizard/phone-bar-big', 'wizard/apps-strip-full', 'wizard/agent-build-previews', 'wizard/try-features-search', 'wizard/hermes-behind-pin', 'wizard/app-list-short-names', 'wizard/app-frame', 'wizard/app-chat-actions', 'wizard/home-double-tap-settings', 'wizard/orb-home-chats-icon', 'wizard/apps-menu-store', 'wizard/hold-cards-thumb', 'wizard/chats-home-icon', 'wizard/phone-bar-order', 'wizard/home-widgets', 'wizard/phone-bar-bubbles-small', 'wizard/centre-dock', 'wizard/inbox-cards', 'wizard/twin-chats', 'wizard/thread-no-bar', 'wizard/settings-home', 'wizard/phone-chat-bar', 'wizard/header-actions', 'wizard/message-menu', 'wizard/twin-panels', 'wizard/desktop-dials', 'wizard/standalone-app-bottom-navigation', 'wizard/ai-chats', 'wizard/chats-messenger-view', 'miguel/machines-home', 'wizard/machines-home', 'wizard/phone-bottom-tabs', 'wizard/reply-card-swap', 'wizard/matched-chats', 'miguel/calm-offline', 'miguel/now-playing', 'miguel/snooze-someday', 'wizard/text-size', 'wizard/tg-sizing', 'wizard/neon-chat-icons', 'wizard/phone-bar-compact', 'wizard/messages-filters', 'wizard/long-task-done-note', 'wizard/context-chat-actions', 'wizard/cool-chat-icons', 'wizard/rail-settings-gear', 'wizard/phone-nav-approved', 'wizard/alert-card-row', 'wizard/unread-inbox-count', 'wizard/desktop-nav-icons', 'wizard/working-clock', 'wizard/always-wizard-switcher', 'wizard/devices-page', 'wizard/tile-menu-hint', 'wizard/model-guidance', 'wizard/quiet-app-updates', 'wizard/restart-notice', 'wizard/alert-labels', 'wizard/sent-running-count', 'wizard/chats-triple-tap-new', 'wizard/desktop-chats-look', 'wizard/paused-reply-capsule', 'wizard/soft-secondary-replies', 'wizard/apprail-follows-split', 'wizard/swap-sides-button', 'wizard/about-updates-rows', 'wizard/stacked-question-lists', 'wizard/clear-chat-marks', 'wizard/draft-dividers', 'wizard/header-close', 'wizard/mac-style-notifications', 'wizard/task-replies', 'wizard/background-in-lists', 'wizard/done-collapsed'];  if (Store.read()) {    let dirty = false;    for (const k of ['defaultsOff', 'promotedMigrated']) if (Array.isArray(state[k]) && state[k].some(id => GONE.includes(id))) { state[k] = state[k].filter(id => !GONE.includes(id)); dirty = true; }    if (state.mix && typeof state.mix === 'object') for (const id of GONE) if (Object.hasOwn(state.mix, id)) { delete state.mix[id]; dirty = true; }    if (dirty) Store.write(state);  }  // (wizard/app-rail's first-paint hint, wizard-ux issue 2237: the rail is the desktop's own now, so it goes)
  try { localStorage.removeItem('wos.app-rail.v1'); } catch (_) {}
  // (wizard/projects's note of chats this device started in a project, wizard-ux issue 3494)
  try { localStorage.removeItem('wos.projects.new.v1'); } catch (_) {}
  // (wizard/desktop-dials's per-device choice, wizard-ux issue 2147: the switch is gone, so is its stored dock/pinned choice)
  try { localStorage.removeItem('wos.desktop-dials.v1'); } catch (_) {}
  // (wizard/chats-messenger-view, wizard-ux issue 2119: the switch is gone, so are its stored view choice, its column
  // widths and the desktop's saved column windows)
  for (const k of ['wos.desktop-view.cm.v1', 'wos.desktop.cm-widths.v1', 'wux.desk.twin']) try { localStorage.removeItem(k); } catch (_) {}
  // (wizard/settings-home's pinned Home cards, wizard-ux issue 2174: dropped, cleanup wizard-ux#2673)
  try { localStorage.removeItem('wos.home-cards.v1'); } catch (_) {}
  if (desktop && !desktopView) try { const seed = JSON.parse(localStorage.getItem(DESKTOP_SEED)); if (seed?.version === 1 && seed.off && typeof seed.off === 'object') desktopMigration = seed; } catch (_) {}
  let retried = false;  // one quiet retry when a slow network made the whole set fail to load
  let catalog = null, slots = null, set = null, owner = null, manifests = new Map(), generation = 0, error = '', busy = false;
  // Tweak files are static per release: read each once per page (a failure is forgotten so the next call retries).
  const files = new Map();
  const fetchOnce = async (url, ms = 6000) => {
    const early = window.WizBootPicture?.take?.(url); if (early) try { return await early; } catch (_) {} // (core/boot-picture.js)
    const r = await fetch(new URL(url, document.baseURI), { cache: /[?&]v=/.test(url) ? 'default' : 'no-cache', signal: AbortSignal.timeout(ms) });
    if (!r.ok) throw new Error(`Could not read ${url} (${r.status})`); return r.json();
  };
  // Release-stamped like every other shell file, so the browser keeps them until the next release.
  const rel = () => document.querySelector?.('meta[name="wos-release"]')?.content || '';
  const read = url => {
    if (/profile\.json$/.test(url)) return fetchOnce(url); // a published profile can change; manifests cannot
    if (/^[0-9a-f]{6,40}$/.test(rel())) url += (url.includes('?') ? '&' : '?') + 'v=' + (window.WizFileVersions?.of(url) || rel());
    if (!files.has(url)) files.set(url, fetchOnce(url).catch(() => fetchOnce(url, 30000)).catch(e => { files.delete(url); throw e; }));
    return files.get(url).then(v => JSON.parse(JSON.stringify(v)));
  };
  const changed = () => window.dispatchEvent(new Event('wos:experience'));
  /* For everyone keeps feature switches off (Miguel, 7 Nov 2026). The channel is the App Manager's (core/os-updates.js
   * sends wos:channel once it has read it); the last one is kept per device so the first frame already matches.
   * On "stable" (For everyone) every experimental tweak loads off and cannot be switched; built-in features
   * (catalog `defaults`) and shell views (manifest `view`) are unaffected. The owner's saved choices are kept, so For testers brings them back. */
  const CHANNEL = 'wos.channel.v1';
  let channel = ''; try { channel = localStorage.getItem(CHANNEL) || ''; } catch (_) {}
  const locked = () => channel === 'stable';
  /* Safe mode (wizard-ux issue 2312): the Android app opens the shell with ?safe=1 after a fresh load still didn't paint
   * (a hung page). It loads no Try new features switch and no shell view, only the release-wide defaults, so a switch that
   * breaks the shell can't lock the owner out. Saved choices are untouched: the next normal open wears them again.
   * core/shell.js reads the address, and takes safe=1 out of it, before this file runs. */
  const safe = window.WIZ_SAFE === true;
  const WHO = /^[a-z0-9][a-z0-9-]*$/, STANDARD = 'wizard';
  // The set a color used to bring before the split: only for a device that has no preset saved yet.
  function legacyOwner() {
    const S = window.WosSkin; if (!S) return STANDARD;
    let chosen = null; try { chosen = localStorage.getItem('wos.skin'); } catch (_) {}
    if (!chosen) return STANDARD;
    const fid = S.familyOf?.(chosen), fam = (S.families || []).find(f => f.id === fid);
    return fam?.tweaks && WHO.test(fam.tweaks) ? fam.tweaks : 'none';
  }
  // One preset per device, chosen once (or carried over); 'none' = no set, only what the owner switches on.
  function wornOwner() {
    if (typeof state.preset !== 'string' || !(state.preset === 'none' || WHO.test(state.preset))) {
      // The old per-skin offs were a full list (absence = published defaults); apply() turns them into choices.
      const who = legacyOwner();
      state.preset = who; state.mix = {}; if (Object.hasOwn(state.off, who)) state.carry = [...state.off[who]];
      Store.write(state);
    }
    return state.preset === 'none' ? null : state.preset;
  }
  // The owner's own on/off per tweak, over the preset's published defaults.
  const mixOf = id => state.mix && Object.hasOwn(state.mix, id) ? state.mix[id] : undefined;
  const presetOn = id => !!set?.tweaks.includes(id) && !(set.off || []).includes(id);
  // Ids switched off for this preset: the owner's explicit offs plus the published default-offs he has not touched.
  const offFor = () => [...Object.keys(state.mix || {}).filter(id => state.mix[id] === false), ...(set?.off || []).filter(id => mixOf(id) === undefined)];
  /* Skins are look only (wizard-ux#1190, on for everyone since James's yes): one system for trying changes. An own
   * skin's saved tweak choices never decide what runs; only the shared feature switches (Settings › Try new features
   * and the WizardOS Tracker, look.json `tweaks`) do. The old switch wizard/skins-look-only is gone: a device that had
   * it on already carried its recipe (the marker below), and its stored value is cleared. */
  const LOOK_ONLY = 'wizard/skins-look-only';
  if (state.mix && Object.hasOwn(state.mix, LOOK_ONLY)) {
    if (state.mix[LOOK_ONLY] === true) state.recipeCarried = true;
    const mix = { ...state.mix }; delete mix[LOOK_ONLY]; state.mix = mix; Store.write(state);
  }
  // Release-wide defaults are independent of skin. Saved offs and recipe choices keep their meaning across renames.
  /* Built into the shell, not tweak packages (wizard-ux issue 1352): Notifications in Chats (a release-wide default,
   * Settings › Chats) and the AI apps desktop view, described in core/core-features.json (core/skin-host.js loads their
   * code from core/). Their ids keep every saved choice. Read with the catalog, and like it an unreadable one fails this
   * load (which retries once). */
  let core = null;
  const CORE = () => core || {};
  const readCore = async () => { if (!core) try { const v = await read('core/core-features.json'); core = v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch (e) { core = null; throw e; } return core; };
  const coreIds = () => Object.keys(CORE()).filter(id => ID.test(id) && CORE()[id]?.id === id);
  const CORE_ALIASES = { 'miguel/unified-inbox': 'wizard/unified-inbox' };
  const aliases = () => ({ ...CORE_ALIASES, ...(catalog?.aliases || {}) });
  // Every id an owner can choose: the core features, then the catalog's switches (the order things load in: Notifications
  // in Chats stays ahead of the switches it came before when it was the catalog's, so the defaults load as they did).
  const switchIds = () => [...new Set([...coreIds(), ...(catalog?.tweaks || [])])];
  // The image build puts every manifest in the catalog (tools/stamp_assets.py, issue 3459): one file, not one each.
  const manifestOf = id => Object.hasOwn(CORE(), id) ? Promise.resolve(copy(CORE()[id])) : catalog?.manifests?.[id] ? Promise.resolve(copy(catalog.manifests[id])) : read(`tweaks/${id}/manifest.json`);
  const canonical = id => aliases()[id] || id;
  const globalIds = () => [...new Set([...(catalog?.defaults || []), ...coreIds().filter(id => CORE()[id].default === true)])];
  const globalOff = id => (state.defaultsOff || []).includes(id);
  function migrateDefaults() {
    if (state.defaultsMigrated) return;
    const off = new Set(state.defaultsOff || []);
    for (const ids of Object.values(state.off)) for (const id of ids) if (globalIds().includes(canonical(id))) off.add(canonical(id));
    state.defaultsOff = [...off]; state.defaultsMigrated = true; Store.write(state);
  }
  /* Switches promoted to defaults (catalog `promotedDefaults`, first used by wizard-ux issue 1236): an off this device chose but has
   * not shared yet (look sync's queue, wos.look-sync.v1 `pending.tweaks`: offline, or a box without Pages) stays off, and so
   * does one it already shared (`chosenOff`, issue 2322: the queue is empty then, and the device may start before look sync answers).
   * Once per id. A choice already shared comes back through look sync, which carries it into `defaults`. `mix` false is
   * never read: setOne() drops an off rather than storing it, and adopt() writes false for every switch not on in the
   * shared set, so there it means "never chosen", and treating it as an off would turn the new default off for everyone. */
  function migratePromoted() {
    const ids = (catalog?.promotedDefaults || []).filter(id => globalIds().includes(id)), done = new Set(state.promotedMigrated || []);
    if (ids.every(id => done.has(id))) return;
    let queued = null; try { queued = JSON.parse(localStorage.getItem('wos.look-sync.v1') || 'null')?.pending?.tweaks; } catch (_) {}
    const off = new Set(state.defaultsOff || []);
    // Issue 2322: an off already sent lives only in `chosenOff` (the queue is empty), so it counts too; a queued choice is newer and wins.
    for (const id of ids) { if (done.has(id)) continue; const q = queued?.[id]?.on; if (q === false || (q !== true && turnedOff(id))) off.add(id); done.add(id); }
    state.defaultsOff = [...off]; state.promotedMigrated = [...done]; Store.write(state);
  }
  const recipeChoice = (own, id) => {
    if (!own) return undefined;
    if (Object.hasOwn(own.tweaks, id)) return own.tweaks[id];
    for (const [old, current] of Object.entries(aliases())) if (current === id && Object.hasOwn(own.tweaks, old)) return own.tweaks[old];
    return undefined;
  };
  const enabled = id => globalIds().includes(id) ? !globalOff(id) : mixOf(id) ?? presetOn(id);
  // Packages that fill the same place (two Home maps): the first one listed in a catalog `oneOf` group wins.
  // An explicit off for any member (a saved off, a release-wide off) turns the whole group off.
  const oneOf = ids => { const out = [...ids]; for (const g of catalog?.oneOf || []) { const off = g.some(id => offFor(owner).includes(id) || globalOff(id)), on = g.filter(x => out.includes(x)); for (const id of off ? on : on.slice(1)) out.splice(out.indexOf(id), 1); } return out; };
  /* Bundles: a switch that wears other installed switches with it (catalog `bundles`: id -> member ids, empty today
   * since wizard-ux issue 2088's wizard/matched-chats, the only switch that used it, was dropped and removed, #2826).
   * Each member loads as if it were on, with its own package, so its own code and its own switch stay as they are;
   * only members this release still ships are added. A member the owner switched off himself (Settings, the Tracker,
   * look.json `on: false`; a release-wide off) stays off while the bundle is on (wizard-ux issue 2117). */
  const turnedOff = id => (state.chosenOff || []).includes(id);
  const noteChoice = (id, on) => { const off = new Set(state.chosenOff || []); on ? off.delete(id) : off.add(id); state.chosenOff = [...off]; };
  const withBundles = ids => { const out = [...ids]; for (const id of ids) for (const m of catalog?.bundles?.[id] || []) if (manifests.has(m) && !out.includes(m) && !turnedOff(m) && !globalOff(m) && !choiceTaken(m, out)) out.push(m); return out; };
  // Issue 2269: a bundle never wears a member whose choice group already has one on (the owner's pick wins).
  const choiceTaken = (m, out) => { const g = choiceOf(m); return !!g && out.some(x => x !== m && choiceOf(x) === g); };
  /* Pick-one rows for switches that clash (wizard-ux issue 2269, on for everyone since 9 Dec 2026). A manifest
   * `choice` names the spot its switch takes over (catalog `choices`: group id -> { name, hint, area }); at most
   * one member of each group is worn (the first one on, catalog order; look sync keeps the newest one on in the
   * shared set), a bundle never brings a member whose group already has one, and Settings draws the group as one radio
   * row (core/settings.js). */
  const choicesOn = () => !locked();
  const choiceIds = () => Object.keys(catalog?.choices || {}).filter(g => /^[a-z0-9][a-z0-9-]{0,40}$/.test(g));
  const choiceOf = id => { if (!choicesOn()) return ''; const g = manifests.get(id)?.choice; return typeof g === 'string' && choiceIds().includes(g) && !viewOf(id) && !globalIds().includes(id) ? g : ''; };
  const choiceMembers = g => [...manifests.keys()].filter(id => choiceOf(id) === g);
  const oneChoice = ids => { if (!choicesOn()) return ids; const seen = new Set(); return ids.filter(id => { const g = choiceOf(id); if (!g) return true; if (seen.has(g)) return false; seen.add(g); return true; }); };
  // What loads (apart from views): the oneOf groups, the bundles, then at most one member of each choice group.
  const wearing = ids => oneChoice(withBundles(oneOf(ids)));
  const groupOf = id => (catalog?.oneOf || []).find(g => g.includes(id)) || null;
  // One switch per group in Settings: the member this skin's profile lists, else the first one installed.
  const shownInGroup = id => { const g = groupOf(id); if (!g) return true; const present = g.filter(x => manifests.has(x)); return id === (present.find(x => set?.tweaks.includes(x)) || present[0]); };
  const groupOn = id => oneOf([...manifests.keys()].filter(x => enabled(x))).some(x => groupOf(id).includes(x));
  const explicitOff = id => offFor(owner).includes(id) || globalOff(id);
  async function setOne(id, on) {
    if (globalIds().includes(id)) {
      const off = new Set(state.defaultsOff || []); on ? off.delete(id) : off.add(id);
      state.defaultsOff = [...off]; Store.write(state);
      // Safe built-in preference only, never personal-script approval.
      try { window.dispatchEvent(new CustomEvent('wos:tweak-choice', { detail: { id, on, scope: 'default' } })); } catch (_) {}
      return;
    }
    if (!switchIds().includes(id)) return;
    noteChoice(id, on); // the owner's own off: a bundle never wears it (issue 2117)
    const mix = { ...(state.mix || {}) }; if (on === presetOn(id)) delete mix[id]; else mix[id] = on;
    state.mix = mix; Store.write(state);
    // An owner's own switch (not a migration): core/look-sync.js shares it with his other devices.
    try { window.dispatchEvent(new CustomEvent('wos:tweak-choice', { detail: { id, on } })); } catch (_) {}
  }
  /* The one-time quiet migration (wizard-ux#1190): what an own skin worn on this device used to choose becomes the
   * owner's shared feature switches (look sync carries them to look.json, so every device and the Tracker show them),
   * so the device keeps running what it ran instead of silently stopping. Once per device, at its first load after the
   * update, marked recipeCarried (also set where the old switch was already on, which carried it then). The recipe
   * itself is left as it was. Views are not carried. */
  async function carryRecipe() {
    // Only the skin worn here at the first load after the update (my-skin.js has its cached recipes by then): wearing
    // an old own skin later changes no feature, so the device is marked whether or not it wears one.
    const M = window.WosMySkin; if (state.recipeCarried || !M) return;
    state.recipeCarried = true; Store.write(state);
    const own = M.active; if (!own?.tweaks || typeof own.tweaks !== 'object') return;
    for (const id of [...manifests.keys()]) {
      if (id === LOOK_ONLY || viewOf(id)) continue;
      const choice = recipeChoice(own, id); if (typeof choice !== 'boolean') continue;
      if (choice !== enabled(id)) await setOne(id, choice);
    }
  }
  const profileReads = new Map();
  function profile(who) {
    if (!profileReads.has(who)) {
      const pending = read(`tweaks/${who}/profile.json`).catch(e => { profileReads.delete(who); throw e; });
      profileReads.set(who, pending);
    }
    return profileReads.get(who);
  }
  let installedP = null;
  function installed() {
    installedP ||= (async () => {
      catalog ||= await read('tweaks/catalog.json'); await readCore();
      for (const who of catalog.profiles || []) void profile(who).catch(() => {});
      return Promise.all(catalog.tweaks.map(async id => ({ id, ...await read(`tweaks/${id}/manifest.json`) })));
    })().then(v => { installedP.settled = true; return v; }, e => { installedP = null; throw e; });
    return installedP.then(list => list.map(m => ({ ...m })));
  }
  /* A switch that shipped after this page loaded (wizard-ux issue 2858): the catalog above is this page's own release's
   * (stamped, so the service worker answers it from its saved copy for good). A chat card naming an id this page doesn't
   * know, Try new features, or the page shown again reads the box's current catalog (unstamped, no-store); its new
   * switches are taken in and painted with no reload. Their code that lives in the new build comes with its update. */
  const sought = new Map(); // id -> 'looking' | 'missing' (the box's current catalog lacks it too) | 'unreadable'
  let freshP = null, freshAt = 0;
  const readFresh = async url => {
    const r = await fetch(new URL(url, document.baseURI), { cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error(`Could not read ${url} (${r.status})`); return r.json();
  };
  function reread() {
    freshP ||= (async () => {
      const [next, nextCore] = await Promise.all([readFresh('tweaks/catalog.json'), readFresh('core/core-features.json').catch(() => null)]);
      if (!next || !Array.isArray(next.tweaks) || next.tweaks.some(id => !ID.test(id))) throw new Error('This Wizard’s switches could not be read');
      const fresh = nextCore && typeof nextCore === 'object' && !Array.isArray(nextCore) ? nextCore : null, known = new Set(switchIds());
      if (![...next.tweaks, ...Object.keys(fresh || {})].some(id => !known.has(id))) return false;
      await applying.catch(() => {});
      catalog = next; if (fresh) core = fresh; installedP = null;
      try { window.WizWebUpdate?.check?.(true); } catch (_) {} // the build that added it is here: offer its update
      await apply(); return true;
    })().finally(() => { freshAt = Date.now(); freshP = null; });
    return freshP;
  }
  // At most once a minute unless an unknown id asks (then once per id until the page is shown again).
  const freshen = () => freshP || (Date.now() - freshAt < 60e3 ? Promise.resolve(false) : reread().catch(() => false));
  function seek(id) {
    if (sought.has(id)) return sought.get(id);
    if (!ID.test(id) || !catalog || manifests.has(id)) return '';
    sought.set(id, 'looking');
    // Listed but its manifest not read (a failed read is forgotten): read the switches again; else the box's catalog.
    (switchIds().includes(id) ? apply() : freshP || reread()).then(() => true, () => false).then(ok => {
      if (manifests.has(id)) sought.delete(id); else sought.set(id, ok && !switchIds().includes(id) ? 'missing' : 'unreadable'); changed();
    });
    return 'looking';
  }
  // A new skin starts from what this device runs now (the color no longer decides tweaks).
  async function defaults() {
    const list = await installed();
    return Object.fromEntries(list.map(m => [m.id, enabled(m.id)]));
  }
  // Who filed the switch's issue (manifest `filed_by`, wizard-ux issue 2141): a builder-shipped switch lives under
  // tweaks/wizard/ whoever asked for it, so the "by" on its row names them, not the wizard/ profile.
  const filedBy = m => typeof m?.filed_by === 'string' ? m.filed_by.trim().slice(0, 60) : '';
  // Authors with tweaks here, for the quick buttons: display name from their profile, else the id.
  async function authors() {
    catalog ||= await read('tweaks/catalog.json'); await readCore();
    const names = new Map(await Promise.all((catalog.profiles || []).map(async who => { try { const p = await profile(who); return [who, typeof p.name === 'string' ? p.name : who]; } catch (_) { return [who, who]; } })));
    const out = new Map();
    for (const id of switchIds()) { if (globalIds().includes(id)) continue; const who = id.split('/')[0]; if (!out.has(who)) out.set(who, { id: who, name: names.get(who) || who, ids: [] }); out.get(who).ids.push(id); }
    return [...out.values()];
  }
  let applying = Promise.resolve();
  function apply(warm = false) { return applying = applyNow(warm); }
  async function applyNow(warm = false) {
    const seq = ++generation; busy = true; error = ''; changed();
    try {
      // Retain explicit legacy offs across overlapping refreshes / interrupted migration.
      // This local fallback is never a shared per-shell choice or a Look-sync seed.
      if (desktop && !desktopView && !desktopMigration) {
        desktopMigration = copy(state);
        try { desktopMigration.materializedLayout = localStorage.getItem('wos.layout'); localStorage.setItem(DESKTOP_SEED, JSON.stringify(desktopMigration)); } catch (_) {}
      }
      const who = wornOwner();
      catalog ||= await read('tweaks/catalog.json'); await readCore(); slots ||= await read('core/slots.json'); migrateDefaults(); migratePromoted();
      // A preset pick uses the profile the installed list already warmed; other refreshes re-read it for news.
      const next = who ? await (warm === true && profileReads.has(who) ? profileReads.get(who) : read(`tweaks/${who}/profile.json`)) : null;
      if (seq !== generation) return;
      if (next && (next.id !== who || !Array.isArray(next.tweaks) || next.tweaks.some(id => !ID.test(id) || !switchIds().includes(id)) || (next.off !== undefined && (!Array.isArray(next.off) || next.off.some(id => !next.tweaks.includes(id)))))) throw new Error('This skin’s tweaks could not be read');
      owner = who; set = next;
      if (Array.isArray(state.carry)) {
        const mix = {}; for (const id of next?.tweaks || []) { const on = !state.carry.includes(id); if (on !== presetOn(id)) mix[id] = on; }
        state.mix = mix; delete state.carry; Store.write(state);
      }
      // Flatten once: what the old set turned on becomes the owner's own switches; from now on everything starts off.
      if (who) {
        const mix = {};
        for (const id of switchIds()) if (!globalIds().includes(id) && (mixOf(id) ?? presetOn(id))) mix[id] = true;
        state.mix = mix; state.preset = 'none'; Store.write(state); owner = null; set = null;
      }
      if (who) profileReads.set(who, Promise.resolve(next));
      // A renamed or merged tweak keeps the device's own switch: an old id's saved on/off moves to its new id once.
      for (const [old, current] of Object.entries(aliases())) if (state.mix && Object.hasOwn(state.mix, old)) {
        const mix = { ...state.mix }; if (!Object.hasOwn(mix, current)) mix[current] = mix[old]; delete mix[old]; state.mix = mix; Store.write(state);
      }
      // Every installed tweak is offered, whoever wrote it; the preset only sets which start on.
      const all = [...new Set([...switchIds(), ...globalIds()])];
      manifests = new Map(await Promise.all(all.map(async id => [id, await manifestOf(id)])));
      if (seq !== generation) return;
      await carryRecipe();
      if (seq !== generation) return;
      if (desktop && !desktopView) migrateDesktopView(desktopMigration);
      const worn = wornView();
      // Keep the last canonical desktop choice if an older sync writer later omits views.
      if (desktop && chosenView('desktop') !== undefined && desktopView !== sharedDesktopView()) rememberDesktopView(sharedDesktopView());
      if (desktop) window.WosSkinHost.setStandardLayout?.(sharedDesktopView());
      const allowed = id => safe ? globalIds().includes(id) && !viewOf(id) : !(locked() && !globalIds().includes(id) && !viewOf(id) && !settingOf(id));   // views and owner settings are not feature switches
      await window.WosSkinHost.loadTweaks(wearing(all.filter(id => desktop && layoutForView(id) ? false : viewOf(id) ? id === worn : enabled(id))).filter(allowed), slots, { teamAuthors: catalog.teamAuthors });
      if (desktop) window.WosSkinHost.setStandardLayout?.(sharedDesktopView());
    } catch (e) { if (seq === generation) { error = e.message; if (!retried) { retried = true; setTimeout(() => { if (seq === generation) apply(); }, 5000); } } } finally { if (seq === generation) { busy = false; changed(); } }
  }
  /* Shell views: a tweak whose manifest names a `view` wears a whole shell (e.g. AI apps). One view per shell
   * type (Miguel, 4 Nov 2026): the desktop and the phone each wear their own, or none (the stock shell, Desks). A manifest
   * may name the shells it supports (`shells: ["desktop"]`); none named = both. The choice per shell type is kept in
   * state.views { desktop, phone } (a view id, '' = Desks); a shell type with no choice yet keeps the old meaning: the
   * first view switched on in the mix (catalog order) that supports this shell. */
  const SHELLS = ['desktop', 'phone'];
  const shellHere = () => { try { return document.documentElement?.dataset?.shell === 'desktop' ? 'desktop' : 'phone'; } catch (_) { return 'phone'; } };
  const viewOf = id => { const v = manifests.get(id)?.view; return typeof v === 'string' && v.trim() ? v.trim().slice(0, 24) : ''; };
  const shellsOf = id => { const s = manifests.get(id)?.shells; const ok = Array.isArray(s) ? SHELLS.filter(x => s.includes(x)) : []; return ok.length ? ok : [...SHELLS]; };
  const viewIds = (shell = shellHere()) => [...manifests.keys()].filter(id => viewOf(id) && shellsOf(id).includes(shell));
  const chosenView = shell => typeof state.views?.[shell] === 'string' && !RETIRED_VIEWS.has(state.views[shell]) ? state.views[shell] : undefined;
  const layoutForView = id => { const layout = manifests.get(id)?.layout; return viewOf(id) && desktopViews.includes(layout) ? layout : ''; };
  function rememberDesktopView(id) { desktopView = id; try { localStorage.setItem(DESKTOP_VIEW, id); localStorage.removeItem?.(DESKTOP_SEED); } catch (_) {} }
  function migrateDesktopView(legacy) {
    const ids = viewIds('desktop').filter(layoutForView);
    const offs = legacy.carry || legacy.off?.[legacy.preset || legacyOwner()] || [];
    // An old own skin's view choice still counts here, once, like the rest of that device's old state (wizard-ux#1190).
    const worn = window.WosMySkin?.active;
    const explicit = ids.some(id => typeof legacy.mix?.[id] === 'boolean' || offs.includes(id) || typeof recipeChoice(worn, id) === 'boolean');
    const chosen = ids.find(id => recipeChoice(worn, id) ?? enabled(id));
    const oldLayout = legacy.materializedLayout;
    rememberDesktopView(chosen ? layoutForView(chosen) : explicit ? 'classic' : desktopViews.includes(oldLayout) ? oldLayout : 'ai-apps');
  }
  // Canonical shared per-shell intent wins, including explicit Desks ('').
  // A supported old shared single-view choice still wins over the local default.
  function sharedDesktopView() {
    const chosen = chosenView('desktop');
    if (chosen !== undefined) return viewIds('desktop').includes(chosen) ? layoutForView(chosen) || 'classic' : 'classic';
    const legacy = viewIds('desktop').find(id => enabled(id));
    return legacy ? layoutForView(legacy) || 'classic' : desktopView || 'ai-apps';
  }
  const wornView = (shell = shellHere()) => {
    const chosen = chosenView(shell);
    if (chosen !== undefined) return viewIds(shell).includes(chosen) ? chosen : '';
    if (desktop && shell === 'desktop') return viewIds(shell).find(id => layoutForView(id) === sharedDesktopView()) || '';
    return viewIds(shell).find(id => enabled(id)) || '';
  };
  /* Owner settings (wizard-agent-service issue 771, James 9 Dec 2026): a switch whose manifest names `setting: "<page>"`
   * is a lasting owner choice, not an experiment. It keeps its id and its look.json choice (what the box reads), but
   * Try new features leaves it out, For everyone never locks it, and Settings › <page> shows it (core/settings.js). */
  const settingOf = id => { const p = manifests.get(id)?.setting; return typeof p === 'string' && /^[a-z][a-z0-9-]{0,31}$/.test(p) ? p : ''; };
  // Its heading on that page (manifest `settingGroup`, plain words), when it is not the page's own (core/settings.js ownerPages).
  const settingGroupOf = id => { const g = settingOf(id) && manifests.get(id)?.settingGroup; return typeof g === 'string' && g.length <= 40 ? g : ''; };
  const cleanViews = v => Object.fromEntries(SHELLS.filter(s => typeof v?.[s] === 'string' && (v[s] === '' || ID.test(v[s]))).map(s => [s, v[s]]));
  const experience = {
    // The shell files this page read through here (tweak catalog, manifests, core features), as full addresses: the
    // offline keeper (live.js, wizard/keep-chats-offline) hands them to the shell worker so switches still read offline.
    readFiles() { return [...files.keys()].map(u => new URL(u, document.baseURI).href); },
    // Whether the switches are still being read and applied (a start, a choice): cheap, unlike state.
    get loading() { return busy; },
    get state() {
      // Issue 2269 (switch on): a choice group's member reads on only while it is the one worn.
      const picked = choicesOn() ? wearing([...manifests.keys()].filter(x => !viewOf(x) && enabled(x))) : null;
      return copy({ owner, busy, error, safe, active: window.WosSkinHost?.tweakState || [],
        shell: shellHere(),
        tweaks: [...manifests].filter(([id]) => shownInGroup(id)).map(([id, m]) => ({ id, name: m.name, description: m.description || '', area: typeof m.area === 'string' ? m.area : '', author: id.split('/')[0], filedBy: filedBy(m), builtin: globalIds().includes(id), layout: layoutForView(id), view: viewOf(id), setting: settingOf(id), settingGroup: settingGroupOf(id), on: groupOf(id) ? groupOn(id) : enabled(id) })).map(t => picked && choiceOf(t.id) ? { ...t, choice: choiceOf(t.id), on: picked.includes(t.id) } : t).map(t => t.view ? { ...t, shells: shellsOf(t.id), on: t.id === wornView() } : Array.isArray(manifests.get(t.id)?.shells) ? { ...t, shells: shellsOf(t.id) } : t).map(t => locked() && !t.builtin && !t.view && !t.setting ? { ...t, on: false, locked: true } : t), locked: locked(), channel });
    },
    installed, defaults, authors,
    // A switch id this page doesn't know (issue 2858): '' known (or not a switch id), 'looking' while the box's current
    // catalog is read, 'missing' when that catalog lacks it too, 'unreadable' when it could not be read. wos:experience
    // fires when it settles. freshen(): the same read for Try new features, at most once a minute.
    seek, freshen,
    // Initial shell routes must see the selected view, including overlapping refreshes.
    async whenReady() { let p; do { p = applying; await p; } while (p !== applying); },
    get desktopView() { return desktop ? sharedDesktopView() : null; },
    get desktopViews() { return desktop ? desktopViews.map(id => { const l = window.WosSkinHost.layouts?.find(l => l.id === id); return { id, name: id === 'classic' ? 'Desks' : l?.name || id }; }) : []; },
    chooseDesktopView(id) {
      if (!desktop || !desktopViews.includes(id)) return Promise.resolve();
      const pick = id === 'classic' ? '' : viewIds('desktop').find(v => layoutForView(v) === id);
      if (pick === undefined) return Promise.resolve();
      state.views = { ...cleanViews(state.views), desktop: pick }; Store.write(state);
      rememberDesktopView(id);
      window.WosSkinHost.setStandardLayout?.(id); changed(); // paint before I/O
      try { window.dispatchEvent(new CustomEvent('wos:view-choice', { detail: { shell: 'desktop', id: pick } })); } catch (_) {}
      return apply();
    },
    /* Pick-one rows (wizard-ux issue 2269): [] while the box is on For
     * everyone. Each: { id, name, hint, area, picked: member id or '' (Neither), members: [{ id, name, description, author,
     * filedBy }] } (catalog order). */
    get choices() {
      if (!choicesOn()) return [];
      const worn = wearing([...manifests.keys()].filter(x => !viewOf(x) && enabled(x)));
      return copy(choiceIds().map(g => { const c = catalog.choices[g] || {}, members = choiceMembers(g);
        return { id: g, name: String(c.name || g), hint: String(c.hint || ''), area: typeof c.area === 'string' ? c.area : '', picked: members.find(id => worn.includes(id)) || '',
          members: members.map(id => { const m = manifests.get(id); return { id, name: m.name || id, description: m.description || '', author: id.split('/')[0], filedBy: filedBy(m) }; }) };
      }).filter(c => c.members.length > 1));
    },
    // One tap on a pick-one row: `id` on and every other member off ('' = Neither, the standard look). Each change raises
    // wos:tweak-choice, and look sync saves them together (one look.json write), so the owner's other devices follow.
    async choose(group, id = '') {
      if (!choicesOn() || locked()) return;
      const members = choiceMembers(group); if (members.length < 2 || (id && !members.includes(id))) return;
      for (const m of members) if (m !== id) await setOne(m, false);
      if (id) await setOne(id, true);
      return apply();
    },
    // Replacement groups (catalog `oneOf`): each loads only its first enabled member. Read after installed() settles.
    groups: () => (catalog?.oneOf || []).map(g => [...g]),
    get installedReady() { return !!installedP?.settled; },
    // Look sync (core/look-sync.js): the tweaks switched on here, and wearing the owner's shared set instead.
    get mix() { return copy(state.mix || {}); },
    // Switches the owner turned off himself (issue 2117), so look sync can tell when the shared set has new ones.
    get chosenOff() { return [...(state.chosenOff || [])].sort(); },
    get defaultChoices() { return Object.fromEntries(globalIds().map(id => [id, !globalOff(id)])); },
    // Switches that became release-wide defaults after owners could already choose them (catalog `promotedDefaults`,
    // first used by wizard-ux issue 1236): look sync carries an owner's earlier explicit on/off for them into `defaults` once.
    get promotedDefaults() { return (catalog?.promotedDefaults || []).filter(id => globalIds().includes(id)); },
    // The view chosen per shell type ({ desktop, phone }: a view id, '' = Desks; a missing type = no choice yet).
    get views() { return cleanViews(state.views); },
    // Tweaks this release offers as switches (retired ids in an old device mix are not counted as choices).
    async tweakIds() { catalog ||= await read('tweaks/catalog.json'); await readCore(); return switchIds().filter(id => !globalIds().includes(id)); },
    // The shared set is complete: every tweak here is on or off, so this device's one-time migrations never add to it.
    // `views` (look sync): the owner's view per shell type; a type left out has no choice yet. Left out = untouched.
    async adopt(mix, views, defaults = {}) {
      catalog ||= await read('tweaks/catalog.json'); await readCore();
      const grouped = new Set((catalog.oneOf || []).flat()), next = {};
      for (const id of switchIds()) if (!globalIds().includes(id) && !grouped.has(id)) next[id] = false;
      for (const [id, on] of Object.entries(mix || {})) if (on === true && ID.test(id) && id !== LOOK_ONLY) next[canonical(id)] = true;
      // The owner's own offs in the shared set (look sync passes them as false): a bundle never wears them (issue 2117).
      for (const [id, on] of Object.entries(mix || {})) if (typeof on === 'boolean' && ID.test(id) && id !== LOOK_ONLY) noteChoice(canonical(id), on);
      // Old files omit defaults: retain local offs until the upgrade seeds them.
      const off = new Set(state.defaultsOff || []);
      const shared = globalIds().filter(id => typeof defaults[id] === 'boolean');
      for (const id of shared) defaults[id] ? off.delete(id) : off.add(id);
      state.defaultsOff = [...off]; if (shared.length) state.defaultsMigrated = true;
      state.mix = next; state.preset = 'none'; delete state.carry;
      if (views && typeof views === 'object') state.views = cleanViews(views);
      Store.write(state);
      return apply();
    },
    refresh: apply,
    // A color pick never changes tweaks; kept so older callers stay harmless.
    chooseSkin() { if (error || wornOwner() !== owner) return apply(); return Promise.resolve(); },
    async toggle(id) {
      const item = experience.state.tweaks.find(t => t.id === id); if (!item) return;
      if (item.locked) throw new Error('Feature switches are for testers. Choose For testers in Settings › About & updates.');
      if (desktop && layoutForView(id)) return experience.chooseDesktopView(item.on ? 'classic' : layoutForView(id));
      if (item.view) {  // one view per shell type: on = this one on this type of shell, off = Desks here; the other type keeps its own
        const shell = shellHere(); if (!item.shells.includes(shell)) return;
        const pick = item.on ? '' : id;
        state.views = { ...cleanViews(state.views), [shell]: pick }; Store.write(state);
        try { window.dispatchEvent(new CustomEvent('wos:view-choice', { detail: { shell, id: pick } })); } catch (_) {}
        return apply();
      }
      // A choice member switched on elsewhere (a chat card) is a pick: the others go off (issue 2269).
      if (item.choice && !item.on) return experience.choose(item.choice, id);
      // A oneOf group is one switch: off = this member off (that turns the group off); on = clear every member's off.
      if (item.on) await setOne(id, false);
      else for (const m of groupOf(id) || [id]) if (m === id || explicitOff(m)) await setOne(m, true);
      return apply();
    },
  };
  window.WosExperience = experience;
  window.addEventListener('wos:channel', ev => {
    const next = ev?.detail?.channel; if (!['stable', 'latest'].includes(next) || next === channel) return;
    channel = next; try { localStorage.setItem(CHANNEL, next); } catch (_) {}
    void apply();
  });
  window.addEventListener('wos:skin-host-ready', apply);
  window.addEventListener('wos:own-skin', apply);
  window.addEventListener('wos:skin', () => { void experience.chooseSkin(); });
  if (window.WosSkinHost?.personalState.ready) void apply();
  // Pick up the author's newly published tweaks on reopen, keeping the owner's offs by id.
  document.addEventListener('visibilitychange', () => { if (!document.hidden && owner && !busy) void apply(); });
  // And the switches a newer build added (issue 2858): ids a card could not find are looked for again.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !catalog) return;
    let again = false; for (const [id, v] of sought) if (v !== 'looking') { sought.delete(id); again = true; }
    if (again) { freshAt = 0; changed(); } else void freshen();
  });
})();

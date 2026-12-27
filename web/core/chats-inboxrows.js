/* Wizard UX core: Chats › Inbox rows (wizard-ux issue 1779; on for everyone since James's yes, 27 Nov 2026). The
 * Inbox tab holds only what needs the owner, drawn as Signal / Telegram chat rows: a round avatar (the first tag's
 * line icon in its colour, issue 2324, else the agent's icon), the sender line (the first tag, else the agent's name) with the time, the title with
 * the unread / needs-you mark (no working mark: a run he started is in Sent, issue 1829), and one line of the latest agent message. Each row keeps an Archive button;
 * rows stay until archived (nothing drops into Recent). Today's Daily and anything tagged #priority or said urgent are
 * pinned on top. The box's background tasks that wait on him or failed (agent inbox records, kind needs_you) are rows
 * too: their hidden worker thread opens by id, Archive archives the record. Who belongs here is one pure rule in the
 * list model (WizChatsListModel.inboxWants), so the header count, the badges and the AI apps sidebar agree.
 * createChats (core/chats.js) calls this once with the closure names it reads. Loaded before chats.js by both shells. */
/* Tinted tag icons (wizard-ux issue 2324, on for everyone since James's yes, 3 Dec 2026; variant C of Jan's design
 * board): a Chats row's circle shows a line icon for its tag's emoji, drawn in the tag's own colour on a faint wash of
 * it, and the sender line takes that colour. The icons are Lucide outlines (ISC licence, lucide.dev): 24x24, stroke
 * currentColor, no fill. Every emoji of WizCore.CHANNEL_EMOJI and CHANNEL_AUTO_EMOJI (core/chats.js) has one, General's
 * #️⃣ is a hash, the alert bell a bell. An emoji with no icon here stays itself on the wash: an emoji the owner picked
 * is never swapped for a generic icon. The colour is one of the same seven tints the subject avatars below use (in
 * core/slim-chat-rows.css), picked by a hash of the tag's bare name, so a tag has the same colour in every row and on every device;
 * ⚠️ and 🚨 take the skin's danger colour instead. tagIcons.icon(emoji) → the svg outline (the wand when emoji is
 * blank or unmapped, wizard-ux issue 2835, on for everyone), .name(emoji) → the icon's name or '', .tint(name) → 0..6,
 * .danger(emoji). Pure: the rows (below) read it.
 * Outline icons for every tag (wizard-ux issue 2515, on for everyone since James's yes, 8 Dec 2026): .name(emoji) and
 * .icon(emoji) also know the globe, envelope and skull variants owners use (TI_MORE) and give every other emoji
 * the neutral tag outline, so a row's circle never shows a raw emoji. */
window.WizCore = window.WizCore || {};
window.WizCore.tagIcons = (() => {
  const TI_SVG = {
    'message-circle': '<path d="M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719"/>',
    'rocket': '<path d="M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5"/><path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09"/><path d="M9 12a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.4 22.4 0 0 1-4 2z"/><path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 .05 5 .05"/>',
    'pin': '<path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>',
    'lightbulb': '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/>',
    'wrench': '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.106-3.105c.32-.322.863-.22.983.218a6 6 0 0 1-8.259 7.057l-7.91 7.91a1 1 0 0 1-2.999-3l7.91-7.91a6 6 0 0 1 7.057-8.259c.438.12.54.662.219.984z"/>',
    'calendar': '<path d="M8 2v3"/><path d="M16 2v3"/><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18"/>',
    'target': '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
    'book-open': '<path d="M12 5v16"/><path d="M20.001 19A2 2 0 0 0 22 17V5a2 2 0 0 0-1.999-2L16 3.002A5 5 0 0 0 12 5a5 5 0 0 0-4-2H4a2 2 0 0 0-2 2v12a2 2 0 0 0 1.999 2H8a5 5 0 0 1 4 2 5 5 0 0 1 4-2z"/>',
    'palette': '<path d="M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z"/><circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/>',
    'music': '<path d="M21 16V3a1 1 0 0 0-1.28-.96l-10 2.917a1 1 0 0 0-.72.96V19"/><circle cx="18" cy="16" r="3"/><circle cx="6" cy="19" r="3"/>',
    'wallet': '<path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/>',
    'house': '<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    'plane': '<path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2"/>',
    'heart': '<path d="M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5"/>',
    'sprout': '<path d="M14 9.536V7a4 4 0 0 1 4-4h1.5a.5.5 0 0 1 .5.5V5a4 4 0 0 1-4 4 4 4 0 0 0-4 4c0 2 1 3 1 5a5 5 0 0 1-1 3"/><path d="M4 9a5 5 0 0 1 8 4 5 5 0 0 1-8-4"/><path d="M5 21h14"/>',
    'star': '<path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.12 2.12 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.12 2.12 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.12 2.12 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.12 2.12 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.12 2.12 0 0 0 1.597-1.16z"/>',
    'flame': '<path d="M12 3q1 4 4 6.5t3 5.5a1 1 0 0 1-14 0 5 5 0 0 1 1-3 1 1 0 0 0 5 0c0-2-1.5-3-1.5-5q0-2 2.5-4"/>',
    'flask-conical': '<path d="M14 2v6a2 2 0 0 0 .245.96l5.51 10.08A2 2 0 0 1 18 22H6a2 2 0 0 1-1.755-2.96l5.51-10.08A2 2 0 0 0 10 8V2"/><path d="M6.453 15h11.094"/><path d="M8.5 2h7"/>',
    'notebook-pen': '<path d="M13.4 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7.4"/><path d="M2 6h4"/><path d="M2 10h4"/><path d="M2 14h4"/><path d="M2 18h4"/><path d="M21.378 5.626a1 1 0 1 0-3.004-3.004l-5.01 5.012a2 2 0 0 0-.506.854l-.837 2.87a.5.5 0 0 0 .62.62l2.87-.837a2 2 0 0 0 .854-.506z"/>',
    'bot': '<path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2"/><path d="M20 14h2"/><path d="M15 13v2"/><path d="M9 13v2"/>',
    'users': '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><path d="M16 3.128a4 4 0 0 1 0 7.744"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><circle cx="9" cy="7" r="4"/>',
    'party-popper': '<path d="M10 2.015a3 3 0 0 1 .836 3.216"/><path d="M14.53 8.849c0-.798.37-1.596 1.755-1.596 1.126 0 1.855-.515 1.855-1.684C18.153 2.948 20.6 2 22 2"/><path d="M15 2h.01"/><path d="M21 16h.01"/><path d="M22 11.764a3 3 0 0 0-4.246.247"/><path d="M22 7h.01"/><path d="M3.828 15.828 8.13 20.13"/><path d="m5.46 11.462 7.001 7"/><path d="M6 3h.01"/><path d="M6.591 8.465a1 1 0 0 1 1.585-.249l7.595 7.454a1 1 0 0 1-.341 1.646l-12.134 4.68A1 1 0 0 1 2 20.713L6.54 8.579z"/>',
    'settings': '<path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915"/><circle cx="12" cy="12" r="3"/>',
    'globe': '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
    'receipt': '<path d="M12 17V7"/><path d="M16 8h-6a2 2 0 0 0 0 4h4a2 2 0 0 1 0 4H8"/><path d="M4 3a1 1 0 0 1 1-1 1.3 1.3 0 0 1 .7.2l.933.6a1.3 1.3 0 0 0 1.4 0l.934-.6a1.3 1.3 0 0 1 1.4 0l.933.6a1.3 1.3 0 0 0 1.4 0l.933-.6a1.3 1.3 0 0 1 1.4 0l.934.6a1.3 1.3 0 0 0 1.4 0l.933-.6A1.3 1.3 0 0 1 19 2a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1 1.3 1.3 0 0 1-.7-.2l-.933-.6a1.3 1.3 0 0 0-1.4 0l-.934.6a1.3 1.3 0 0 1-1.4 0l-.933-.6a1.3 1.3 0 0 0-1.4 0l-.933.6a1.3 1.3 0 0 1-1.4 0l-.934-.6a1.3 1.3 0 0 0-1.4 0l-.933.6a1.3 1.3 0 0 1-.7.2 1 1 0 0 1-1-1z"/>',
    'mic': '<path d="M12 19v3"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><rect x="9" y="2" width="6" height="13" rx="3"/>',
    'stethoscope': '<path d="M11 2v2"/><path d="M5 2v2"/><path d="M5 3H4a2 2 0 0 0-2 2v4a6 6 0 0 0 12 0V5a2 2 0 0 0-2-2h-1"/><path d="M8 15a6 6 0 0 0 12 0v-3"/><circle cx="20" cy="10" r="2"/>',
    'flower-2': '<path d="M12 5a3 3 0 1 1 3 3m-3-3a3 3 0 1 0-3 3m3-3v1M9 8a3 3 0 1 0 3 3M9 8h1m5 0a3 3 0 1 1-3 3m3-3h-1m-2 3v-1"/><circle cx="12" cy="8" r="2"/><path d="M12 10v12"/><path d="M12 22c4.2 0 7-1.667 7-5-4.2 0-7 1.667-7 5"/><path d="M12 22c-4.2 0-7-1.667-7-5 4.2 0 7 1.667 7 5"/>',
    'dumbbell': '<path d="M17.596 12.768a2 2 0 1 0 2.829-2.829l-1.768-1.767a2 2 0 0 0 2.828-2.829l-2.828-2.828a2 2 0 0 0-2.829 2.828l-1.767-1.768a2 2 0 1 0-2.829 2.829z"/><path d="m2.5 21.5 1.4-1.4"/><path d="m20.1 3.9 1.4-1.4"/><path d="M5.343 21.485a2 2 0 1 0 2.829-2.828l1.767 1.768a2 2 0 1 0 2.829-2.829l-6.364-6.364a2 2 0 1 0-2.829 2.829l1.768 1.767a2 2 0 0 0-2.828 2.829z"/><path d="m9.6 14.4 4.8-4.8"/>',
    'trophy': '<path d="M10 14.66V17a1 1 0 0 1-1 1 2 2 0 0 0-2 2v2"/><path d="M14 14.66V17a1 1 0 0 0 1 1 2 2 0 0 1 2 2v2"/><path d="M17.916 10H19.5A2.5 2.5 0 0 0 22 7.5V5a1 1 0 0 0-1-1h-3"/><path d="M4 22h16"/><path d="M6 9a6 6 0 0 0 12 0V3a1 1 0 0 0-1-1H7a1 1 0 0 0-1 1z"/><path d="M6.084 10H4.5A2.5 2.5 0 0 1 2 7.5V5a1 1 0 0 1 1-1h3"/>',
    'cooking-pot': '<path d="M2 12h20"/><path d="M20 12v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8"/><path d="m4 8 16-4"/><path d="m8.86 6.78-.45-1.81a2 2 0 0 1 1.45-2.43l1.94-.48a2 2 0 0 1 2.43 1.46l.45 1.8"/>',
    'coffee': '<path d="M10 2v2"/><path d="M14 2v2"/><path d="M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1"/><path d="M6 2v2"/>',
    'cart': '<path d="m2.05 2.05 1.099-.028a1 1 0 0 1 1.008.815l2.69 14.347A1 1 0 0 0 7.83 18H18"/><path d="M4.563 5h16.435a1 1 0 0 1 .981 1.204l-1.026 6.226A2 2 0 0 1 18.962 14H6.25"/><circle cx="18" cy="20" r="2"/><circle cx="8" cy="20" r="2"/>',
    'package': '<path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z"/><path d="M12 22V12"/><polyline points="3.29 7 12 12 20.71 7"/><path d="m7.5 4.27 9 5.15"/>',
    'users-round': '<path d="M18 21a8 8 0 0 0-16 0"/><circle cx="10" cy="8" r="5"/><path d="M22 20c0-3.37-2-6.5-4-8a5 5 0 0 0-.45-8.3"/>',
    'briefcase': '<path d="M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/><rect width="20" height="14" x="2" y="6" rx="2"/>',
    'bug': '<path d="M12 20v-9"/><path d="M14 7a4 4 0 0 1 4 4v3a6 6 0 0 1-12 0v-3a4 4 0 0 1 4-4z"/><path d="M14.12 3.88 16 2"/><path d="M21 21a4 4 0 0 0-3.81-4"/><path d="M21 5a4 4 0 0 1-3.55 3.97"/><path d="M22 13h-4"/><path d="M3 21a4 4 0 0 1 3.81-4"/><path d="M3 5a4 4 0 0 0 3.55 3.97"/><path d="M6 13H2"/><path d="m8 2 1.88 1.88"/><path d="M9 7.13V6a3 3 0 1 1 6 0v1.13"/>',
    'microscope': '<path d="M6 18h8"/><path d="M3 22h18"/><path d="M14 22a7 7 0 1 0 0-14h-1"/><path d="M9 14h2"/><path d="M9 12a2 2 0 0 1-2-2V6h6v4a2 2 0 0 1-2 2Z"/><path d="M12 6V3a1 1 0 0 0-1-1H9a1 1 0 0 0-1 1v3"/>',
    'camera': '<path d="M13.997 4a2 2 0 0 1 1.76 1.05l.486.9A2 2 0 0 0 18.003 7H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1.997a2 2 0 0 0 1.759-1.048l.489-.904A2 2 0 0 1 10.004 4z"/><circle cx="12" cy="13" r="3"/>',
    'clapperboard': '<path d="m12.296 3.464 3.02 3.956"/><path d="M20.2 6 3 11l-.9-2.4c-.3-1.1.3-2.2 1.3-2.5l13.5-4c1.1-.3 2.2.3 2.5 1.3z"/><path d="M3 11h18v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="m6.18 5.276 3.1 3.899"/>',
    'gamepad-2': '<line x1="6" x2="10" y1="11" y2="11"/><line x1="8" x2="8" y1="9" y2="13"/><line x1="15" x2="15.01" y1="12" y2="12"/><line x1="18" x2="18.01" y1="10" y2="10"/><path d="M17.32 5H6.68a4 4 0 0 0-3.978 3.59l-.017.152C2.604 9.416 2 14.456 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.414-1.414A2 2 0 0 1 9.828 16h4.344a2 2 0 0 1 1.414.586L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.545-.604-6.584-.685-7.258q-.01-.075-.017-.151A4 4 0 0 0 17.32 5"/>',
    'dog': '<path d="M11.25 16.25h1.5L12 17z"/><path d="M16 14v.5"/><path d="M4.42 11.247A13.2 13.2 0 0 0 4 14.556C4 18.728 7.582 21 12 21s8-2.272 8-6.444a11.7 11.7 0 0 0-.493-3.309"/><path d="M8 14v.5"/><path d="M8.5 8.5c-.384 1.05-1.083 2.028-2.344 2.5-1.931.722-3.576-.297-3.656-1-.113-.994 1.177-6.53 4-7 1.923-.321 3.651.845 3.651 2.235A7.5 7.5 0 0 1 14 5.277c0-1.39 1.844-2.598 3.767-2.277 2.823.47 4.113 6.006 4 7-.08.703-1.725 1.722-3.656 1-1.261-.472-1.855-1.45-2.239-2.5"/>',
    'cat': '<path d="M12 5c.67 0 1.35.09 2 .26 1.78-2 5.03-2.84 6.42-2.26 1.4.58-.42 7-.42 7 .57 1.07 1 2.24 1 3.44C21 17.9 16.97 21 12 21s-9-3-9-7.56c0-1.25.5-2.4 1-3.44 0 0-1.89-6.42-.5-7s4.72.23 6.5 2.23A9 9 0 0 1 12 5"/><path d="M8 14v.5"/><path d="M16 14v.5"/><path d="M11.25 16.25h1.5L12 17z"/>',
    'car': '<path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/>',
    'gift': '<path d="M12 7v14"/><path d="M20 11v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8"/><path d="M7.5 7a1 1 0 0 1 0-5A4.8 8 0 0 1 12 7a4.8 8 0 0 1 4.5-5 1 1 0 0 1 0 5"/><rect x="3" y="7" width="18" height="4" rx="1"/>',
    'newspaper': '<path d="M15 18h-5"/><path d="M18 14h-8"/><path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-4 0v-9a2 2 0 0 1 2-2h2"/><rect width="8" height="4" x="10" y="6" rx="1"/>',
    'scale': '<path d="M12 3v18"/><path d="m19 8 3 8a5 5 0 0 1-6 0zV7"/><path d="M3 7h1a17 17 0 0 0 8-2 17 17 0 0 0 8 2h1"/><path d="m5 8 3 8a5 5 0 0 1-6 0zV7"/><path d="M7 21h10"/>',
    'trending-up': '<path d="M16 7h6v6"/><path d="m22 7-8.5 8.5-5-5L2 17"/>',
    'chart-column': '<path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>',
    'lock': '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    'mail': '<path d="m22 7-8.991 5.727a2 2 0 0 1-2.009 0L2 7"/><rect x="2" y="4" width="20" height="16" rx="2"/>',
    'phone': '<path d="M13.832 16.568a1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 6.392 6.384"/>',
    'sun': '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
    'hand-heart': '<path d="M11 14h2a2 2 0 0 0 0-4h-3c-.6 0-1.1.2-1.4.6L3 16"/><path d="m14.45 13.39 5.05-4.694C20.196 8 21 6.85 21 5.75a2.75 2.75 0 0 0-4.797-1.837.276.276 0 0 1-.406 0A2.75 2.75 0 0 0 11 5.75c0 1.2.802 2.248 1.5 2.946L16 11.95"/><path d="m2 15 6 6"/><path d="m7 20 1.6-1.4c.3-.4.8-.6 1.4-.6h4c1.1 0 2.1-.4 2.8-1.2l4.6-4.4a1 1 0 0 0-2.75-2.91"/>',
    'hash': '<line x1="4" x2="20" y1="9" y2="9"/><line x1="4" x2="20" y1="15" y2="15"/><line x1="10" x2="8" y1="3" y2="21"/><line x1="16" x2="14" y1="3" y2="21"/>',
    'triangle-alert': '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
    'siren': '<path d="M7 18v-6a5 5 0 1 1 10 0v6"/><path d="M5 21a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-1a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2z"/><path d="M21 12h1"/><path d="M18.5 4.5 18 5"/><path d="M2 12h1"/><path d="M12 2v1"/><path d="m4.929 4.929.707.707"/><path d="M12 12v6"/>',
    'bell': '<path d="M10.268 21a2 2 0 0 0 3.464 0"/><path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326"/>',
    'send': '<path d="M10.03 15.76a3 3 0 0 0-1.8-1.8l-5.71-2.08a1 1 0 0 1 .1-1.8l17-7a1 1 0 0 1 1.3 1.3l-7 17a1 1 0 0 1-1.86-.04z"/><path d="M20.7 3.3 9.34 14.66"/>',
    'bike': '<path d="M12 17.5v-2.672a2 2 0 0 0-.586-1.414l-2.006-2.006a.5.5 0 0 1 .053-.754l3.116-2.337a.5.5 0 0 1 .716.123l1.113 1.67a2 2 0 0 0 1.664.89H17"/><circle cx="16" cy="5" r="1" fill="currentColor"/><circle cx="18.5" cy="17.5" r="3.5"/><circle cx="5.5" cy="17.5" r="3.5"/>',
    'building-2': '<path d="M10 12h4"/><path d="M10 8h4"/><path d="M14 21v-3a2 2 0 0 0-4 0v3"/><path d="M6 10H4a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-2"/><path d="M6 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16"/>',
    'id-card': '<path d="M13 19a4 4 0 0 0-8 0"/><path d="M16 10h2"/><path d="M16 14h2"/><circle cx="9" cy="12" r="3"/><rect x="2" y="5" width="20" height="14" rx="2"/>',
    'hard-drive': '<path d="M10 16h.01"/><path d="M2.212 11.577a2 2 0 0 0-.212.896V18a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-5.527a2 2 0 0 0-.212-.896L18.55 5.11A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/><path d="M21.946 12.013H2.054"/><path d="M6 16h.01"/>',
    'graduation-cap': '<path d="M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z"/><path d="M22 10v6"/><path d="M6 12.5V16a6 3 0 0 0 12 0v-3.5"/>',
    'bag': '<path d="M16 10a4 4 0 0 1-8 0"/><path d="M3.103 6.034h17.794"/><path d="M3.4 5.467a2 2 0 0 0-.4 1.2V20a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6.667a2 2 0 0 0-.4-1.2l-2-2.667A2 2 0 0 0 17 2H7a2 2 0 0 0-1.6.8z"/>',
    'soup': '<path d="M11.248 3c.273.1.808.53.747 1.36-.05.83-.938 1.2-.989 2.02-.06.78.333 1.24.727 1.62"/><path d="M16.252 3c.268.1.794.53.745 1.36-.06.83-.923 1.2-.993 2.02-.05.78.338 1.24.725 1.62"/><path d="M19.5 12 22 6"/><path d="M4 12a1 1 0 0 0-.99 1.133A9 9 0 0 0 12 21a9 9 0 0 0 8.99-7.867A1 1 0 0 0 20 12z"/><path d="M6.252 3c.268.1.794.53.745 1.36-.06.83-.923 1.2-.993 2.02-.05.78.338 1.24.735 1.62"/><path d="M7 21h10"/>',
    'clipboard-list': '<rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M12 11h4"/><path d="M12 16h4"/><path d="M8 11h.01"/><path d="M8 16h.01"/>',
    'smartphone': '<rect x="6" y="2" width="12" height="20" rx="2" ry="2"/><path d="M12 18h.01"/>',
    'mic-vocal': '<path d="m11 7.601-5.994 8.19a1 1 0 0 0 .1 1.298l.817.818a1 1 0 0 0 1.314.087L15.09 12"/><path d="M16.5 21.174C15.5 20.5 14.372 20 13 20c-2.058 0-3.928 2.356-6 2s-2.775-3.369-1.5-4.5"/><circle cx="16" cy="7" r="5"/>',
    'search': '<path d="m21 21-4.34-4.34"/><circle cx="11" cy="11" r="8"/>',
    'lock-keyhole': '<circle cx="12" cy="16" r="1"/><rect x="3" y="10" width="18" height="12" rx="2"/><path d="M7 10V7a5 5 0 0 1 10 0v3"/>',
    'skull': '<path d="m12.5 17-.5-1-.5 1h1z"/><path d="M15 22a1 1 0 0 0 1-1v-1a2 2 0 0 0 1.56-3.25 8 8 0 1 0-11.12 0A2 2 0 0 0 8 20v1a1 1 0 0 0 1 1z"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="12" r="1"/>',
    // Folders (wizard-ux issue 2585, on for everyone): the folder outline stands in for the tag outline.
    'folder': '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
    'wand-sparkles': '<path d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72"/><path d="m14 7 3 3"/><path d="M5 6v4"/><path d="M19 14v4"/><path d="M10 2v2"/><path d="M7 8H3"/><path d="M21 16h-4"/><path d="M11 3H9"/>',
  };
  const TI_EMOJI = { '💬': 'message-circle', '🚀': 'rocket', '📌': 'pin', '💡': 'lightbulb', '🛠': 'wrench', '📅': 'calendar', '🎯': 'target', '📚': 'book-open', '🎨': 'palette', '🎵': 'music', '💰': 'wallet', '🏠': 'house', '✈': 'plane', '❤': 'heart', '🌱': 'sprout', '⭐': 'star', '🔥': 'flame', '🧪': 'flask-conical', '📝': 'notebook-pen', '🤖': 'bot', '👥': 'users', '🎉': 'party-popper', '⚙': 'settings', '🌍': 'globe', '🧾': 'receipt', '🎙': 'mic', '🩺': 'stethoscope', '🧘': 'flower-2', '🏋': 'dumbbell', '⚽': 'trophy', '🍳': 'cooking-pot', '☕': 'coffee', '🛒': 'cart', '📦': 'package', '👪': 'users-round', '💼': 'briefcase', '🐛': 'bug', '🔬': 'microscope', '📷': 'camera', '🎬': 'clapperboard', '🎮': 'gamepad-2', '🐶': 'dog', '🐱': 'cat', '🚗': 'car', '🎁': 'gift', '📰': 'newspaper', '⚖': 'scale', '📈': 'trending-up', '📊': 'chart-column', '🔒': 'lock', '✉': 'mail', '📞': 'phone', '☀': 'sun', '🙏': 'hand-heart', '#⃣': 'hash', '⚠': 'triangle-alert', '🚨': 'siren', '🔔': 'bell', '📨': 'send', '🛵': 'bike', '🏢': 'building-2', '🛂': 'id-card', '💾': 'hard-drive', '🎓': 'graduation-cap', '🛍': 'bag', '🍜': 'soup', '📋': 'clipboard-list', '📱': 'smartphone', '🎤': 'mic-vocal', '🔎': 'search', '🌐': 'globe', '🔐': 'lock-keyhole', '🧙': 'wand-sparkles' };
  // Issue 2515: the other globes, envelopes and skulls owners pick; anything else is the tag outline.
  const TI_MORE = { '🌎': 'globe', '🌏': 'globe', '📧': 'mail', '📩': 'mail', '💌': 'mail', '📪': 'mail', '📫': 'mail', '📬': 'mail', '📭': 'mail', '📮': 'mail', '💀': 'skull', '☠': 'skull' };
  const key = e => String(e || '').replace(/[\uFE0E\uFE0F]/gu, '');
  const name = e => { const k = key(e); return (Object.hasOwn(TI_EMOJI, k) && TI_EMOJI[k]) || (k.trim() ? (Object.hasOwn(TI_MORE, k) && TI_MORE[k]) || 'folder' : ''); };
  /* WizardOS outline set (wizard-ux issue 2835, on for everyone since James's yes, 11 Dec 2026; Robert, 11 Dec 2026:
   * "outline icons, not filled in. No emojis please."): the same drawings at one even stroke (1.6 on the 24 grid),
   * nothing filled (palette and bike lose their solid dots), the phone bar's Wizard hat with its doorway for 🧙, and a
   * plain wand for no emoji at all (a chat nothing matched, an agent's own row), so a row's circle is always an
   * outline from this set. `icon(e)` draws it. */
  const WOS_SVG = {
    'wizard-hat': '<path transform="translate(2.4 2.4) scale(.8)" stroke-width="2" d="M3.35 23.95L9.18 8.54C10.05 6.4 10.18 3.55 8.93 2.36C8.69 2.08 8.86 1.65 9.43 1.65C11.54 1.77 13.28 4.5 15.02 8.31L20.65 23.95H14.15V20.19C14.15 19.36 13.03 19 12.09 18.46C11.14 19 10.05 19.36 10.05 20.19V23.95z"/>',
    'wand': '<path d="m3 21 9.5-9.5"/><path d="m14.5 9.5 1.5-1.5"/><path d="M15 2.5v2.5"/><path d="M15 13v2.5"/><path d="M8.5 9h2.5"/><path d="M19 9h2.5"/><path d="m18.2 5.8 1.8-1.8"/><path d="m18.2 12.2 1.8 1.8"/><path d="M11.8 5.8 10 4"/>',
    'palette': TI_SVG.palette.replace(/<circle cx="([\d.]+)" cy="([\d.]+)" r="\.5" fill="currentColor"\/>/g, '<path d="M$1 $2h.01"/>'),
    'bike': TI_SVG.bike.replace(' fill="currentColor"', ''),
  };
  const WOS_EMOJI = { '🧙': 'wizard-hat' };
  const wosName = e => { const k = key(e); return k.trim() ? (Object.hasOwn(WOS_EMOJI, k) && WOS_EMOJI[k]) || name(e) : 'wand'; };
  /* Cool glowing tag icons (humanitylabs-org/wizard-ux#2852, on for everyone since Oscar's yes on Robert's approved
   * reference, 14 Dec 2026): a tag shows the symbol that stands for it, not the generic folder, whenever one
   * fits. More outlines in the same 1.6 stroke (Lucide, ISC; nothing filled) for the emoji owners pick that had none
   * (every moon is a crescent, every house a house), then the tag's own words through the shell's keyword list
   * (WizCore.channelAutoEmoji, core/chats.js: "Home" -> house) plus a few of its own (night, sleep -> moon); the folder
   * only when nothing fits. Nothing is stored or renamed. `cool(emoji, words)` -> the icon name ('' for no emoji and no
   * word match), `draw(name)` its svg. The cool tints and the glow are in core/chats-cool-icons.css. */
  const COOL_SVG = {
    'moon': '<path d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"/>',
    'sofa': '<path d="M20 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v3"/><path d="M2 16a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-5a2 2 0 0 0-4 0v1.5a.5.5 0 0 1-.5.5h-11a.5.5 0 0 1-.5-.5V11a2 2 0 0 0-4 0z"/><path d="M4 18v2"/><path d="M20 18v2"/><path d="M12 4v9"/>',
    'sparkles': '<path d="M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z"/><path d="M20 2v4"/><path d="M22 4h-4"/><circle cx="4" cy="20" r="2"/>',
    'cloud': '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9"/>',
    'snowflake': '<path d="m10 20-1.25-2.5L6 18"/><path d="M10 4 8.75 6.5 6 6"/><path d="m14 20 1.25-2.5L18 18"/><path d="m14 4 1.25 2.5L18 6"/><path d="m17 21-3-6h-4"/><path d="m17 3-3 6 1.5 3"/><path d="M2 12h6.5L10 9"/><path d="m20 10-1.5 2 1.5 2"/><path d="M22 12h-6.5L14 15"/><path d="m4 10 1.5 2L4 14"/><path d="m7 21 3-6-1.5-3"/><path d="m7 3 3 6h4"/>',
    'rainbow': '<path d="M22 17a10 10 0 0 0-20 0"/><path d="M6 17a6 6 0 0 1 12 0"/><path d="M10 17a2 2 0 0 1 4 0"/>',
    'zap': '<path d="M15.914 4a1.5 1.5 0 0 0-2.474-1.561l-9 9A1.5 1.5 0 0 0 5.5 14h4.002a.5.5 0 0 1 .471.666L8.086 20a1.5 1.5 0 0 0 2.475 1.56l9-9A1.5 1.5 0 0 0 18.5 10h-3.997a.5.5 0 0 1-.472-.667z"/>',
    'droplet': '<path d="M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5S5 13 5 15a7 7 0 0 0 7 7"/>',
    'waves': '<path d="M2 12q2.5 2 5 0t5 0 5 0 5 0"/><path d="M2 19q2.5 2 5 0t5 0 5 0 5 0"/><path d="M2 5q2.5 2 5 0t5 0 5 0 5 0"/>',
    'umbrella': '<path d="M12 13v7a2 2 0 0 0 4 0"/><path d="M12 2v2"/><path d="M20.992 13a1 1 0 0 0 .97-1.274 10.284 10.284 0 0 0-19.923 0A1 1 0 0 0 3 13z"/>',
    'sunrise': '<path d="M12 3v6"/><path d="M16 17a4 4 0 0 0-8 0"/><path d="m19.07 9.93-1.41 1.41"/><path d="M2 17h2"/><path d="M20 17h2"/><path d="M22 21H2"/><path d="m4.93 9.93 1.41 1.41"/><path d="m9 6 3-3 3 3"/>',
    'tree-pine': '<path d="m17 14 3 3.3a1 1 0 0 1-.7 1.7H4.7a1 1 0 0 1-.7-1.7L7 14h-.3a1 1 0 0 1-.7-1.7L9 9h-.2A1 1 0 0 1 8 7.3L12 3l4 4.3a1 1 0 0 1-.8 1.7H15l3 3.3a1 1 0 0 1-.7 1.7z"/><path d="M12 22v-3"/>',
    'leaf': '<path d="M11 20a10 10 0 0 0 10-10 25.9 25.9 0 0 0-1.04-7.281 1 1 0 0 0-1.755-.325C15.833 5.5 13 5.5 9.8 6.1A7 7 0 0 0 11 20"/><path d="M2 21a5 5 0 0 1 2.911-4.544C7.613 15.212 8.351 15.24 11 13"/>',
    'flower': '<circle cx="12" cy="12" r="3"/><path d="M12 16.5A4.5 4.5 0 1 1 7.5 12 4.5 4.5 0 1 1 12 7.5a4.5 4.5 0 1 1 4.5 4.5 4.5 4.5 0 1 1-4.5 4.5"/><path d="M12 7.5V9"/><path d="M7.5 12H9"/><path d="M16.5 12H15"/><path d="M12 16.5V15"/><path d="m8 8 1.88 1.88"/><path d="M14.12 9.88 16 8"/><path d="m8 16 1.88-1.88"/><path d="M14.12 14.12 16 16"/>',
    'mountain': '<path d="M9.895 2.553a1 1 0 0 0-1.777-.021l-.061.135-6 17A1 1 0 0 0 3 21h18a1 1 0 0 0 .942-1.336l-5-14a1 1 0 0 0-1.717-.296l-1.208 1.993a1 1 0 0 1-1.752-.067z"/>',
    'tree-palm': '<path d="M13 8c0-2.76-2.46-5-5.5-5S2 5.24 2 8h2l1-1 1 1h4"/><path d="M13 7.14A5.82 5.82 0 0 1 16.5 6c3.04 0 5.5 2.24 5.5 5h-3l-1-1-1 1h-3"/><path d="M5.89 9.71c-2.15 2.15-2.3 5.47-.35 7.43l4.24-4.25.7-.7.71-.71 2.12-2.12c-1.95-1.96-5.27-1.8-7.42.35"/><path d="M11 15.5c.5 2.5-.17 4.5-1 6.5h4c2-5.5-.5-12-1-14"/>',
    'paw-print': '<circle cx="11" cy="4" r="2"/><circle cx="18" cy="8" r="2"/><circle cx="20" cy="16" r="2"/><path d="M9 10a5 5 0 0 1 5 5v3.5a3.5 3.5 0 0 1-6.84 1.045q-.64-2.065-2.7-2.705A3.5 3.5 0 0 1 5.5 10Z"/>',
    'fish': '<path d="M6.5 12c.94-3.46 4.94-6 8.5-6s6.06 2.54 7 6c-.94 3.47-3.44 6-7 6s-7.56-2.53-8.5-6"/><path d="M18 12v.5"/><path d="M16 17.93a9.77 9.77 0 0 1 0-11.86"/><path d="M7 10.67C7 8 5.58 5.97 2.73 5.5c-1 1.5-1 5 .23 6.5-1.24 1.5-1.24 5-.23 6.5C5.58 18.03 7 16 7 13.33"/><path d="M10.46 7.26C10.2 5.88 9.17 4.24 8 3h5.8a2 2 0 0 1 1.98 1.67l.23 1.4"/><path d="m16.01 17.93-.23 1.4A2 2 0 0 1 13.8 21H9.5a5.96 5.96 0 0 0 1.49-3.98"/>',
    'bird': '<path d="M16 7h.01"/><path d="M3.4 18H12a8 8 0 0 0 8-8V7a4 4 0 0 0-7.28-2.3L2 20"/><path d="m20 7 2 .5-2 .5"/><path d="M10 18v3"/><path d="M14 17.75V21"/><path d="M7 18a6 6 0 0 0 3.84-10.61"/>',
    'pizza': '<path d="m12 14-1 1"/><path d="m13.75 18.25-1.25 1.42"/><path d="M17.775 5.654a15.68 15.68 0 0 0-12.121 12.12"/><path d="M18.8 9.3a1 1 0 0 0 2.1 7.7"/><path d="M21.964 20.732a1 1 0 0 1-1.232 1.232l-18-5a1 1 0 0 1-.695-1.232A19.68 19.68 0 0 1 15.732 2.037a1 1 0 0 1 1.232.695z"/>',
    'wine': '<path d="M8 22h8"/><path d="M7 10h10"/><path d="M12 15v7"/><path d="M12 15a5 5 0 0 0 5-5c0-2-.5-4-2-8H9c-1.5 4-2 6-2 8a5 5 0 0 0 5 5"/>',
    'beer': '<path d="M17 11h1a3 3 0 0 1 0 6h-1"/><path d="M9 12v6"/><path d="M13 12v6"/><path d="M14 7.5c-1 0-1.44.5-3 .5s-2-.5-3-.5-1.72.5-2.5.5a2.5 2.5 0 0 1 0-5c.78 0 1.57.5 2.5.5S9.44 2 11 2s2 1.5 3 1.5 1.72-.5 2.5-.5a2.5 2.5 0 0 1 0 5c-.78 0-1.5-.5-2.5-.5"/><path d="M5 8v12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V8"/>',
    'apple': '<path d="M12 6.528V3a1 1 0 0 1 1-1"/><path d="M18.237 21A15 15 0 0 0 22 11a6 6 0 0 0-10-4.472A6 6 0 0 0 2 11a15.1 15.1 0 0 0 3.763 10 3 3 0 0 0 3.648.648 5.5 5.5 0 0 1 5.178 0A3 3 0 0 0 18.237 21"/>',
    'cake': '<path d="M20 21v-8a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8"/><path d="M4 16s.5-1 2-1 2.5 2 4 2 2.5-2 4-2 2.5 2 4 2 2-1 2-1"/><path d="M2 21h20"/><path d="M7 8v3"/><path d="M12 8v3"/><path d="M17 8v3"/><path d="M7 4h.01"/><path d="M12 4h.01"/><path d="M17 4h.01"/>',
    'utensils': '<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2zm0 0v7"/>',
    'salad': '<path d="M19.496 12a2.5 2.5 0 0 0 .399-2.214A2 2 0 0 0 20.32 6.5 2 2 0 0 0 19 3a2 2 0 0 0-1.5.68 2 2 0 0 0-3.287.424 2.5 2.5 0 0 0-3.189 2.06A3 3 0 0 0 12 12l4-4"/><path d="M4 12a1 1 0 0 0-.99 1.133A9 9 0 0 0 12 21a9 9 0 0 0 8.99-7.867A1 1 0 0 0 20 12z"/><path d="M7 21h10"/><path d="M9.85 6.907A3.5 3.5 0 0 0 5.05 12"/>',
    'baby': '<path d="M10 16c.5.3 1.2.5 2 .5s1.5-.2 2-.5"/><path d="M15 12h.01"/><path d="M19.38 6.813A9 9 0 0 1 20.8 10.2a2 2 0 0 1 0 3.6 9 9 0 0 1-17.6 0 2 2 0 0 1 0-3.6A9 9 0 0 1 12 3c2 0 3.5 1.1 3.5 2.5s-.9 2.5-2 2.5c-.8 0-1.5-.4-1.5-1"/><path d="M9 12h.01"/>',
    'user': '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    'brain': '<path d="M12 18V5"/><path d="M15 13a4.17 4.17 0 0 1-3-4 4.17 4.17 0 0 1-3 4"/><path d="M17.707 6.294A3 3 0 1 0 12 5a3 3 0 1 0-5.707 1.294"/><path d="M17.996 5.125a4 4 0 0 1 2.526 5.77"/><path d="M18 18a4 4 0 0 0 2-7.465"/><path d="M19.967 17.482a4 4 0 1 1-7.967.517 4 4 0 1 1-7.967-.517"/><path d="M6 18a4 4 0 0 1-2-7.465"/><path d="M6.004 5.125a4 4 0 0 0-2.526 5.77"/>',
    'eye': '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
    'file-text': '<path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
    'tag': '<path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z"/><path d="M7.5 7.5h.01"/>',
    'clock': '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    'hourglass': '<path d="M5 22h14"/><path d="M5 2h14"/><path d="M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22"/><path d="M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2"/>',
    'ticket': '<path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/><path d="M13 5v2"/><path d="M13 17v2"/><path d="M13 11v2"/>',
    'key': '<path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z"/><path d="M16.5 7.5h.01"/>',
    'gem': '<path d="M10.5 3 8 9l4 13 4-13-2.5-6"/><path d="M17 3a2 2 0 0 1 1.6.8l3 4a2 2 0 0 1 .013 2.382l-7.99 10.986a2 2 0 0 1-3.247 0l-7.99-10.986A2 2 0 0 1 2.4 7.8l2.998-3.997A2 2 0 0 1 7 3z"/><path d="M2 9h20"/>',
    'crown': '<path d="M11.562 3.266a.5.5 0 0 1 .876 0L15.39 8.87a1 1 0 0 0 1.516.294L21.183 5.5a.5.5 0 0 1 .798.519l-2.834 10.246a1 1 0 0 1-.956.734H5.81a1 1 0 0 1-.957-.734L2.02 6.02a.5.5 0 0 1 .798-.519l4.276 3.664a1 1 0 0 0 1.516-.294z"/><path d="M5 21h14"/>',
    'hammer': '<path d="m15 12-9.373 9.373a1 1 0 0 1-3.001-3L12 9"/><path d="m18 15 4-4"/><path d="m21.5 11.5-1.914-1.914A2 2 0 0 1 19 8.172v-.344a2 2 0 0 0-.586-1.414l-1.657-1.657A6 6 0 0 0 12.516 3H9l1.243 1.243A6 6 0 0 1 12 8.485V10l2 2h1.172a2 2 0 0 1 1.414.586L18.5 14.5"/>',
    'laptop': '<path d="M18 5a2 2 0 0 1 2 2v8.526a2 2 0 0 0 .212.897l1.068 2.127a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45l1.068-2.127A2 2 0 0 0 4 15.526V7a2 2 0 0 1 2-2z"/><path d="M20.054 15.987H3.946"/>',
    'headphones': '<path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3"/>',
    'tv': '<path d="m17 2-5 5-5-5"/><rect width="20" height="15" x="2" y="7" rx="2"/>',
    'map': '<path d="M14.106 5.553a2 2 0 0 0 1.788 0l3.659-1.83A1 1 0 0 1 21 4.619v12.764a1 1 0 0 1-.553.894l-4.553 2.277a2 2 0 0 1-1.788 0l-4.212-2.106a2 2 0 0 0-1.788 0l-3.659 1.83A1 1 0 0 1 3 19.381V6.618a1 1 0 0 1 .553-.894l4.553-2.277a2 2 0 0 1 1.788 0z"/><path d="M15 5.764v15"/><path d="M9 3.236v15"/>',
    'map-pin': '<path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>',
    'luggage': '<path d="M6 20a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2"/><path d="M8 18V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v14"/><path d="M10 20h4"/><circle cx="16" cy="20" r="2"/><circle cx="8" cy="20" r="2"/>',
    'train': '<path d="M8 3.1V7a4 4 0 0 0 8 0V3.1"/><path d="m9 15-1-1"/><path d="m15 15 1-1"/><path d="M9 19c-2.8 0-5-2.2-5-5v-4a8 8 0 0 1 16 0v4c0 2.8-2.2 5-5 5Z"/><path d="m8 19-2 3"/><path d="m16 19 2 3"/>',
    'bus': '<path d="M8 6v6"/><path d="M15 6v6"/><path d="M2 12h19.6"/><path d="M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2s-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3"/><circle cx="7" cy="18" r="2"/><path d="M9 18h5"/><circle cx="16" cy="18" r="2"/>',
    'sailboat': '<path d="M10 2v15"/><path d="M7 22a4 4 0 0 1-4-4 1 1 0 0 1 1-1h16a1 1 0 0 1 1 1 4 4 0 0 1-4 4z"/><path d="M9.159 2.46a1 1 0 0 1 1.521-.193l9.977 8.98A1 1 0 0 1 20 13H4a1 1 0 0 1-.824-1.567z"/>',
    'hospital': '<path d="M12 7v4"/><path d="M14 21v-3a2 2 0 0 0-4 0v3"/><path d="M14 9h-4"/><path d="M18 11h2a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2h2"/><path d="M18 21V5a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16"/>',
    'pill': '<path d="m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7"/><path d="m8.5 8.5 7 7"/>',
    'school': '<path d="M14 21v-3a2 2 0 0 0-4 0v3"/><path d="M18 4.933V21"/><path d="m4 6 7.106-3.79a2 2 0 0 1 1.788 0L20 6"/><path d="m6 11-3.52 2.147a1 1 0 0 0-.48.854V19a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-5a1 1 0 0 0-.48-.853L18 11"/><path d="M6 4.933V21"/><circle cx="12" cy="9" r="2"/>',
    'landmark': '<path d="M10 18v-7"/><path d="M11.119 2.205a2 2 0 0 1 1.762 0l7.84 3.846A.5.5 0 0 1 20.5 7h-17a.5.5 0 0 1-.22-.949z"/><path d="M14 18v-7"/><path d="M18 18v-7"/><path d="M3 22h18"/><path d="M6 18v-7"/>',
    'credit-card': '<rect width="20" height="14" x="2" y="5" rx="2"/><line x1="2" x2="22" y1="10" y2="10"/><path d="M6 14h2"/>',
    'bed': '<path d="M2 20v-8a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v8"/><path d="M4 10V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v4"/><path d="M12 4v6"/><path d="M2 18h20"/>',
    'shirt': '<path d="M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23"/>',
    'guitar': '<path d="m11.9 12.1 4.514-4.514"/><path d="M20.1 2.3a1 1 0 0 0-1.4 0l-1.114 1.114A2 2 0 0 0 17 4.828v1.344a2 2 0 0 1-.586 1.414A2 2 0 0 1 17.828 7h1.344a2 2 0 0 0 1.414-.586L21.7 5.3a1 1 0 0 0 0-1.4z"/><path d="m6 16 2 2"/><path d="M8.23 9.85A3 3 0 0 1 11 8a5 5 0 0 1 5 5 3 3 0 0 1-1.85 2.77l-.92.38A2 2 0 0 0 12 18a4 4 0 0 1-4 4 6 6 0 0 1-6-6 4 4 0 0 1 4-4 2 2 0 0 0 1.85-1.23z"/>',
    'footprints': '<path d="M4 16v-2.38C4 11.5 2.97 10.5 3 8c.03-2.72 1.49-6 4.5-6C9.37 2 10 3.8 10 5.5c0 3.11-2 5.66-2 8.68V16a2 2 0 1 1-4 0"/><path d="M20 20v-2.38c0-2.12 1.03-3.12 1-5.62-.03-2.72-1.49-6-4.5-6C14.63 6 14 7.8 14 9.5c0 3.11 2 5.66 2 8.68V20a2 2 0 1 0 4 0"/><path d="M16 17h4"/><path d="M4 13h4"/>',
    'puzzle': '<path d="M15.39 4.39a1 1 0 0 0 1.68-.474 2.5 2.5 0 1 1 3.014 3.015 1 1 0 0 0-.474 1.68l1.683 1.682a2.414 2.414 0 0 1 0 3.414L19.61 15.39a1 1 0 0 1-1.68-.474 2.5 2.5 0 1 0-3.014 3.015 1 1 0 0 1 .474 1.68l-1.683 1.682a2.414 2.414 0 0 1-3.414 0L8.61 19.61a1 1 0 0 0-1.68.474 2.5 2.5 0 1 1-3.014-3.015 1 1 0 0 0 .474-1.68l-1.683-1.682a2.414 2.414 0 0 1 0-3.414L4.39 8.61a1 1 0 0 1 1.68.474 2.5 2.5 0 1 0 3.014-3.015 1 1 0 0 1-.474-1.68l1.683-1.682a2.414 2.414 0 0 1 3.414 0z"/>',
    'circle-check': '<circle cx="12" cy="12" r="10"/><path d="m16 9-5.5 5.5L8 12"/>',
    'circle-help': '<circle cx="12" cy="12" r="10"/><path d="M9 9.5a3 2.5 0 0 1 6 0c0 2-2 2-3 3.5"/><path d="M12 17h.01"/>',
    'compass': '<circle cx="12" cy="12" r="10"/><path d="m16.24 7.76-1.804 5.411a2 2 0 0 1-1.265 1.265L7.76 16.24l1.804-5.411a2 2 0 0 1 1.265-1.265z"/>',
    'shield': '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>',
    'dices': '<rect width="12" height="12" x="2" y="10" rx="2" ry="2"/><path d="m17.92 14 3.5-3.5a2.24 2.24 0 0 0 0-3l-5-4.92a2.24 2.24 0 0 0-3 0L10 6"/><path d="M6 18h.01"/><path d="M10 14h.01"/><path d="M15 6h.01"/><path d="M18 9h.01"/>',
    'anchor': '<path d="M12 6v16"/><path d="m19 13 2-1a9 9 0 0 1-18 0l2 1"/><path d="M9 11h6"/><circle cx="12" cy="4" r="2"/>',
    'flag': '<path d="M4 22V4a1 1 0 0 1 .4-.8A6 6 0 0 1 8 2c3 0 5 2 7.333 2q2 0 3.067-.8A1 1 0 0 1 20 4v10a1 1 0 0 1-.4.8A6 6 0 0 1 16 16c-3 0-5-2-8-2a6 6 0 0 0-4 1.528"/>',
  };
  const COOL_EMOJI = { '🌙': 'moon', '🌛': 'moon', '🌜': 'moon', '🌝': 'moon', '🌚': 'moon', '🌑': 'moon', '🌒': 'moon', '🌓': 'moon', '🌔': 'moon', '🌕': 'moon', '🌖': 'moon', '🌗': 'moon', '🌘': 'moon', '🌃': 'moon', '😴': 'moon', '💤': 'moon',
    '🏡': 'house', '🏘': 'house', '🏚': 'house', '🛋': 'sofa', '🛏': 'bed', '🛌': 'bed', '🌟': 'sparkles', '✨': 'sparkles', '💫': 'sparkles', '🌠': 'star',
    '☁': 'cloud', '⛅': 'cloud', '🌤': 'cloud', '🌥': 'cloud', '🌦': 'cloud', '🌧': 'cloud', '⛈': 'cloud', '🌩': 'zap', '⚡': 'zap', '❄': 'snowflake', '☃': 'snowflake', '⛄': 'snowflake', '🌈': 'rainbow',
    '💧': 'droplet', '💦': 'droplet', '🌊': 'waves', '☂': 'umbrella', '☔': 'umbrella', '🌞': 'sun', '🌅': 'sunrise', '🌄': 'sunrise',
    '🌲': 'tree-pine', '🌳': 'tree-pine', '🎄': 'tree-pine', '🍃': 'leaf', '🍂': 'leaf', '🍁': 'leaf', '🌿': 'leaf', '☘': 'leaf', '🍀': 'leaf',
    '🌸': 'flower', '🌺': 'flower', '🌻': 'flower', '🌼': 'flower', '🌷': 'flower', '🌹': 'flower', '💐': 'flower', '🏔': 'mountain', '⛰': 'mountain', '🗻': 'mountain', '🏖': 'tree-palm', '🏝': 'tree-palm',
    '🐾': 'paw-print', '🐟': 'fish', '🐠': 'fish', '🐦': 'bird', '🕊': 'bird', '🍕': 'pizza', '🍷': 'wine', '🍸': 'wine', '🍹': 'wine', '🥂': 'wine', '🍺': 'beer', '🍻': 'beer', '🍎': 'apple', '🍏': 'apple',
    '🎂': 'cake', '🍰': 'cake', '🧁': 'cake', '🍽': 'utensils', '🥗': 'salad', '🥦': 'salad', '🍵': 'coffee', '👶': 'baby', '🍼': 'baby', '👤': 'user', '🧑': 'user', '🧠': 'brain', '👀': 'eye', '👁': 'eye', '💪': 'dumbbell',
    '📄': 'file-text', '📃': 'file-text', '📑': 'file-text', '🗒': 'file-text', '🏷': 'tag', '⏰': 'clock', '⏱': 'clock', '⌚': 'clock', '🕐': 'clock', '⏳': 'hourglass', '⌛': 'hourglass', '🎫': 'ticket', '🎟': 'ticket',
    '🔑': 'key', '🗝': 'key', '💎': 'gem', '💍': 'gem', '👑': 'crown', '🔧': 'wrench', '🔨': 'hammer', '⚒': 'hammer', '💻': 'laptop', '🖥': 'laptop', '🎧': 'headphones', '📺': 'tv', '📸': 'camera',
    '🗺': 'map', '📍': 'map-pin', '🧳': 'luggage', '🚆': 'train', '🚂': 'train', '🚄': 'train', '🚌': 'bus', '🚲': 'bike', '⛵': 'sailboat', '🚢': 'sailboat', '🏥': 'hospital', '💊': 'pill', '🏫': 'school', '🏦': 'landmark',
    '💵': 'wallet', '💶': 'wallet', '💷': 'wallet', '💳': 'credit-card', '👕': 'shirt', '👗': 'shirt', '🎸': 'guitar', '🎹': 'music', '🏃': 'footprints', '🧩': 'puzzle', '📖': 'book-open', '🗓': 'calendar', '📆': 'calendar',
    '✅': 'circle-check', '☑': 'circle-check', '✔': 'circle-check', '❓': 'circle-help', '❔': 'circle-help', '💭': 'message-circle', '🗨': 'message-circle', '🧭': 'compass', '🛡': 'shield', '🎲': 'dices', '⚓': 'anchor', '🚩': 'flag', '🏁': 'flag' };
  const COOL_WORDS = [['moon', 'night nights evening evenings sleep sleeping dream dreams bedtime moon'], ['cloud', 'weather'], ['baby', 'baby babies']];
  const coolOf = k => (Object.hasOwn(WOS_EMOJI, k) && WOS_EMOJI[k]) || (Object.hasOwn(TI_EMOJI, k) && TI_EMOJI[k]) || (Object.hasOwn(TI_MORE, k) && TI_MORE[k]) || (Object.hasOwn(COOL_EMOJI, k) && COOL_EMOJI[k]) || '';
  const coolWords = w => {
    const words = String(w || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean); if (!words.length) return '';
    for (const [n, list] of COOL_WORDS) { const l = list.split(' '); if (words.some(x => l.includes(x))) return n; }
    try { const e = window.WizCore?.channelAutoEmoji?.(String(w)); return e ? coolOf(key(e)) : ''; } catch (_) { return ''; }
  };
  const cool = (e, w = '') => { const k = key(e).replace(/\p{EMod}/gu, ''); return coolOf(k) || coolWords(w) || (k.trim() ? 'folder' : ''); };
  const draw = n => `<svg class="ch-ti-ic ch-wos-ic" data-icon="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${Object.hasOwn(WOS_SVG, n) ? WOS_SVG[n] : Object.hasOwn(TI_SVG, n) ? TI_SVG[n] : COOL_SVG[n]}</svg>`;
  const icon = e => draw(wosName(e));
  const TINTS = 7;
  const tint = n => { let h = 0; for (const c of String(n || '').trim().toLowerCase()) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h) % TINTS; };
  const danger = e => ['⚠', '🚨'].includes(key(e));
  return Object.freeze({ icon, name, wosName, cool, draw, tint, danger, TINTS, emoji: Object.freeze(Object.keys(TI_EMOJI)), coolEmoji: Object.freeze(Object.keys(COOL_EMOJI)) });
})();
window.WizCore.chatsParts = window.WizCore.chatsParts || {};
/* The still clock of a chat that only waits (switch wizard/clear-chat-marks, humanitylabs-org/wizard-ux#3278): its Sent row
 * (smMarkHtml below) and the open chat's header (core/chats-threadacts.js headMarkHtml) draw this one. */
window.WizCore.waitMarkHtml = '<i class="ch-sm-w" role="img" aria-label="Waiting"><svg class="ch-sm-clock" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true" focusable="false"><circle cx="6" cy="6" r="5"/><path d="M6 3.2V6l1.9 1.2"/></svg></i>';
window.WizCore.chatsParts.inboxrows = function ({ actNeeds, actUnread, AGS, agentName, ago, attOf, chanAt, chanFace, chanStore, chatVars, ch, clip, closeRowSheet, draftTag, elOf, esc, inChannel, isWorking, LIVE, noteAlert, noteAt, notePlain, noteSrcName, PIN, renderChatList, rowAgent, sentTabsOn, sentWorkRows, spacesOf, toast, W, winAgent }) {
  // Sent's thread rows (wizard-ux issues 1880, 1883) are the same rows (archive by swipe or hold, issue 2225).
  const ibModel = () => window.WizChatsListModel;
  const ibQuiet = s => !!LIVE.quietReply?.(s);
  const ibBare = t => String(t || '').replace(/^[^\p{L}\p{N}]+/u, '').trim().toLowerCase();
  // The thread's tags (its channels), first one first; General is no tag.
  const ibTags = s => { try { return (spacesOf(s.id) || []).filter(sp => sp && sp.name); } catch (_) { return []; } };
  // Today's Daily thread (the sweep card lives in it): the box's `today` of the Daily channel, null before its first post.
  function ibDailyToday() {
    const st = typeof chanStore === 'function' ? chanStore() : null, c = st?.channels?.find(x => x.kind === 'daily' && !x.archived);
    return c ? LIVE.chanDaily?.state?.(c.id)?.today || null : null;
  }
  // Said urgent: the Sent log's row for the thread says so (the box reads the owner's words).
  function ibUrgent() {
    const st = LIVE.sentLog?.state?.(); const out = new Set();
    for (const r of st?.ok ? st.rows : []) if (r.urgent && r.thread) out.add(r.thread);
    return out;
  }
  /* Pin to top (wizard-ux issue 1887, on for everyone): the threads in
   * the owner's pin list (core/chat-pins.js: the box's ui-preferences pinnedChats, the same on every device; the row
   * menu's Pin to top writes it, and an agent adds to it with PATCH /wizard/v1/ui-preferences
   * {"ops":[{"op":"add","key":"pinnedChats","item":"<thread id>"}]}) rank above today's Daily, in the order pinned.
   * Null while Pins are hidden in the Filter sheet. */
  function ibTops() {
    try {
      if (typeof PIN !== 'undefined' && PIN?.on?.() === false) return null;
      return new Map((window.WosChatPins?.ids?.() || []).map((id, i) => [id, (i + 1) / 1000]));
    } catch (_) { return null; }
  }
  // Pin rank: 1 today's Daily, 2 #priority / urgent / a critical ask, 0 not pinned; a pinned-to-top thread is a fraction
  // below 1 (its place in the pin list). Read once per paint (ibPins).
  // wizard-ux issue 2326: a chat said urgent is pinned only while it waits on him (unread, or it asks something), so a
  // stale urgent pin ends by itself; and any pin the Inbox makes stays off once he unpinned it (core/chat-pins.js
  // unpinned, the box's unpinnedChats), so the 📌 and the row menu's Unpin agree (WosChatPins.shown).
  const ibUnpinned = () => { try { return window.WosChatPins?.unpinned?.() || new Set(); } catch (_) { return new Set(); } };
  function ibAutoRank(today, urgent) {
    // The chat onboarding's Meet chat (core/chat-onboarding.js listsChat): listed from its welcome on, while unfinished,
    // even before it holds a message (Miguel, 11 Dec 2026: "No chats yet" while the flow was open in it).
    return s => !s ? 0 : s.id === today ? 1 : window.WosChatOnboarding?.listsChat?.(s.id) ? 2 : (s.critical || (urgent.has(s.id) && (actNeeds(s) || actUnread(s))) || ibTags(s).some(sp => ibBare(chanFace(sp.name).label || sp.name) === 'priority')) ? 2 : 0;
  }
  // (the row itself when the caller has it: a routed agent's thread may share its id with a main one)
  try { window.WosChatPins?.auto?.((id, row) => { const s = row && row.id === id ? row : LIVE.session?.(id); return !!s && ibAutoRank(ibDailyToday(), ibUrgent())(s) > 0; }); } catch (_) {}
  function ibPinFacts() {
    const today = ibDailyToday(), urgent = ibUrgent(), tops = ibTops(), off = ibUnpinned(), auto = ibAutoRank(today, urgent);
    const base = s => !s || off.has(s.id) ? 0 : auto(s);
    if (!tops) return { pin: base };
    return { pin: s => s && tops.has(s.id) ? tops.get(s.id) : base(s), top: s => !!s && tops.has(s.id), base };
  }
  function ibPins() { return ibPinFacts().pin; }
  // The onboarding Meet chat holds the Wizard's scripted lines but no Hermes message until the owner types to it, so its
  // row looks unanswered: once setup is done it still waits in Inbox like any answered chat (wizard-ux#3165).
  const ibReplied = s => { try { return !!window.WosChatOnboarding?.spokeIn?.(s?.id); } catch (_) { return false; } };
  const ibFacts = () => ({ quiet: ibQuiet, replied: ibReplied, ...ibPinFacts() });
  /* A waiting record's own thread (wizard-ux issue 1928). A background task's worker thread is hidden, so the list never
   * carries it: the shell's row once it was opened here (LIVE.session, archived on the tap frame), else the thread read
   * by id (LIVE.peekSession), again at most once a minute so an archive on another device or by the agent shows up.
   * `undefined` while the first read is out, `null` when it failed (the record shows, as before). */
  const IB_PEEK_MS = 60e3, ibPeeked = new Map();
  function ibThreadOf(id) {
    const own = LIVE.session?.(id); if (own) return own;
    if (typeof LIVE.peekSession !== 'function') return null;
    let e = ibPeeked.get(id);
    if (!e || (!e.busy && Date.now() - e.at >= IB_PEEK_MS)) {
      e = { s: e ? e.s : undefined, at: Date.now(), busy: true }; ibPeeked.set(id, e);
      const mine = e;
      Promise.resolve().then(() => LIVE.peekSession(id)).then(s => { mine.s = s || null; }, () => { if (mine.s === undefined) mine.s = null; })
        .finally(() => { mine.busy = false; mine.at = Date.now(); try { LIVE.emit?.(); } catch (_) {} });
    }
    return e.s;
  }
  // Does this record still wait on him: its thread is not archived or snoozed (a check waits on him too, issue 1977).
  // Hidden while its thread's first read is out. 'sent': the owner's Didn't need me on the thread's last agent reply
  // (wizard-ux issue 2200, attention votes with Smart inbox: placeVote, the rule the thread rows use) takes
  // it out of Inbox into Sent, until he takes the vote back or the agent replies again. The record itself is untouched.
  function ibRecPlace(r) {
    const s = ibThreadOf(r.thread);
    if (s === undefined) return '';
    if (s) {
      // Snoozed: the box's snooze record (this device or another) is newer than what this copy of the thread knows.
      const d = LIVE.dispositionOf?.(s), v = d ? { ...s, deferred: !!d.deferred, deferredAt: d.deferred ? d.updatedAt : s.deferredAt } : s;
      if (s.archived || window.WizChatsListModel?.deferred?.(v)) return '';
    }
    // Only the main agent's list has a Sent tab (sentTabsOn): a routed agent's task stays in its Inbox, never lost.
    if ((r.agent || 'hermes') !== 'hermes') return 'inbox';
    let voted = ''; try { voted = window.WizCore?.attentionVotes?.placeVote?.(s || { id: r.thread }) || ''; } catch (_) {}
    return voted === 'sent' ? 'sent' : 'inbox';
  }
  const ibRecWaits = r => ibRecPlace(r) === 'inbox';
  // The box's waiting background tasks for this list's agent whose thread is not a row already (`place` 'sent': the
  // ones a vote moved to Sent instead).
  // The Chat view (humanitylabs-org/wizard-ux#3113, core/chats-sent.js): while its switch is on, null when off.
  const ibChat = () => { try { const c = window.WizCore?.chatTab; return c?.on?.() ? c : null; } catch (_) { return null; } };
  function ibRecs(w, rows, place = 'inbox') {
    const listed = new Set((rows || []).filter(s => !s.hidden).map(s => s.id)), chat = ibChat();
    return (LIVE.agentInbox?.needs?.(winAgent(w) || 'hermes') || []).filter(r => !listed.has(r.thread) && !(chat && chat.hidesThread(r.thread, (r.agent || 'hermes') === 'hermes' ? '' : r.agent)) && ibRecPlace(r) === place);
  }
  /* A task row whose thread was just archived or snoozed (from inside it, another device, the agent) leaves every drawn
   * Inbox at once, as the row's own Archive does. The row tapped to open the thread may still hold focus in a list that
   * holds its paint while focused (the desktop's list pane): it is a dead row now, so it lets go, then the lists repaint.
   * Only a row leaving does this, once per record; nothing new jumps in under a finger. */
  let ibDrawn = new Set(), ibGonePaint = 0;
  const ibKicked = new Set();
  function ibRepaintAll() { for (const x of Object.keys(W)) { const ww = W[x], el = ww && !ww.thread && elOf(x); if (el && el.querySelector?.('.ch-ib')) renderChatList(ww, el); } }
  try {
    LIVE.onChange?.(() => {
      if (!ibDrawn.size || ibGonePaint) return;
      const gone = (LIVE.agentInbox?.needs?.('hermes') || []).filter(r => ibDrawn.has(r.id) && !ibKicked.has(r.id) && !ibRecWaits(r));
      if (!gone.length) return;
      for (const r of gone) ibKicked.add(r.id);
      ibGonePaint = setTimeout(() => {
        ibGonePaint = 0;
        try { const a = document.activeElement; if (a && gone.some(r => a.closest?.(`[data-morph-key="ibrec:${r.id}"]`))) a.blur(); } catch (_) {}
        ibRepaintAll(); try { LIVE.emit?.(); } catch (_) {}
      }, 0);
    });
  } catch (_) {}
  // The shell's count and badges (core/chats-ready.js) read the same rule.
  // (Guarded: tests run slices of createChats in a bare vm without window.)
  try { window.WizCore.inboxRowsFacts = () => ({ ...ibFacts(), extra: rows => ibRecs({}, rows).length, recs: rows => ibRecs({}, rows), sentRecs: rows => ibRecs({}, rows, 'sent') }); } catch (_) {}
  /* One agent, no name on every row (wizard-ux issue 2079, on for everyone): when the owner has only one agent, a
   * row's sender line would say that agent's name on every row, so it is left out and the title is the top line with
   * the time beside it, like TG style. A tag name stays (it says something); with two or more agents every row names
   * its agent as before. Until the agent list has loaded the names stay. */
  let soloWatch = false;
  function ibSoloNames() {
    try {
      if (!soloWatch) {
        soloWatch = true;
        // Repaint the rows when the agent list changes (a second agent added or removed).
        try { AGS()?.onChange?.(() => ibRepaintAll()); } catch (_) {}
      }
      const A = AGS();
      return !!A?.ready && !(A.others?.() || []).length;
    } catch (_) { return false; }
  }
  // The sender line for an agent: its name, or '' (no line) for a one-agent owner.
  const ibAgentFrom = ag => ibSoloNames() ? '' : agentName(ag === (AGS()?.defaultId?.() || 'hermes') ? '' : ag);
  /* Subject avatars (wizard-ux issue 2078, on for everyone since James's yes, 9 Dec 2026): like TG style, a chat with
   * no tag emoji of its own shows a tinted disc with an emoji for what it is about instead of the agent's icon, so the
   * list is no longer a wall of identical circles. Same mapping as the TG style app (telegram web/tg-view.js avatar and
   * web/app.js topicEmoji), except that an emoji the owner picked for the chat comes first: the title's own leading
   * emoji, else the first topic that matches the title (then the subject), else the shell's WosTopicEmoji guess, else
   * a chat bubble. The disc's colour (one of TG style's seven, in core/slim-chat-rows.css) comes from a hash of the
   * chat's id, so a chat keeps its colour. Every agent kind gets the same avatar. */
  const IB_AV_TINTS = 7;
  const IB_TOPICS = [
    [/telegram/, '📨'], [/messenger|whatsapp|\bline\b|chat/, '💬'], [/mail|inbox|email/, '✉️'],
    [/notes?\b|obsidian|wisdom/, '📝'], [/calendar|schedul|meeting/, '📅'], [/vespa|scooter|motorbike|mechanic/, '🛵'],
    [/car\b|car-rental|rental|drive/, '🚗'], [/apartment|condo|house|rent\b|viewing|home\b/, '🏢'],
    [/visa|passport|immigration|embassy/, '🛂'], [/trip|travel|flight|tokyo|japan/, '✈️'],
    [/money|bank|budget|finance|card|tax|invoice|pay|amex/, '💰'], [/health|whoop|oura|sleep|garmin|fitbit|workout|gym/, '❤️'],
    [/music|spotify|playlist/, '🎵'], [/podcast/, '🎙️'], [/video|defleur|movie|film|youtube/, '🎬'],
    [/news/, '📰'], [/backup|storage|disk/, '💾'], [/wingman|student|course|academy|teach/, '🎓'],
    [/sniper|kakao|scan/, '🎯'], [/marketplace|second.?hand|sell|buy|shop|lazada|grab/, '🛍️'],
    [/food|usuals|restaurant|meal/, '🍜'], [/smart home|home assistant|lights?\b/, '💡'],
    [/contact|crm|carlos|client|customer/, '👥'], [/tracker|board|builder|pipeline|release/, '📋'],
    [/phone|android|iphone|pixel/, '📱'], [/voice|transcri|dictation/, '🎤'], [/search|research/, '🔎'],
    [/browser|web\b|website|cloudflare|domain/, '🌐'], [/security|secret|password|key\b/, '🔐'],
    [/wizard|desktop|app\b|apps\b|skin|look/, '🧙'],
  ];
  const ibHash = v => { let h = 0; for (const c of String(v)) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); };
  // `x`: { id, title, subject, preview } of a chat, a send or a background task.
  // An emoji the owner picked for this chat (WosTopicEmoji's store): two different fallbacks agree only on a pick.
  function ibPicked(id) {
    try { const T = window.WosTopicEmoji, k = `thread:${id}`, a = T?.get?.(k, '', '💬'), b = T?.get?.(k, '', '😀'); return a && a === b ? a : ''; } catch (_) { return ''; }
  }
  // The first topic of IB_TOPICS that matches one of `texts`, else ''.
  function ibTopic(...texts) {
    for (const src of texts) {
      const t = String(src || '').toLowerCase(); if (!t) continue;
      for (const [re, e] of IB_TOPICS) if (re.test(t)) return e;
    }
    return '';
  }
  // Nothing matched gives '' (the wand), not the chat bubble (wizard-ux issue 2835, on for everyone).
  function ibSubjectEmoji(x) {
    const own = ibPicked(x.id); if (own) return own;
    const lead = String(x.title || '').match(/^\s*(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)/u);
    if (lead) return lead[1];
    const topic = ibTopic(x.title, x.subject); if (topic) return topic;
    try {
      const T = window.WosTopicEmoji, k = `thread:${x.id}`, text = [x.subject, x.title, x.preview].filter(Boolean).join(' ');
      const a = T?.get?.(k, text, '💬'), b = T?.get?.(k, text, '😀'); return a && a === b ? a : '';
    } catch (_) { return ''; }
  }
  /* WizardOS outline icons in muted neon (wizard-ux issue 2835, on for everyone since James's yes, 11 Dec 2026): every
   * row circle draws from tagIcons' WizardOS set (icon(e)): subject and tag pictures, an agent's own row (the
   * wand, not its sigil) and alerts (an outline for the app's name, else a bell, not the app's sigil). The muted tints,
   * fainter wash, two-thirds icon size and tinted sender line are in core/slim-chat-rows.css.
   * Cool glowing tag icons (humanitylabs-org/wizard-ux#2852, on for everyone since Oscar's yes on Robert's behalf,
   * 14 Dec 2026): a subject disc gets the wider emoji set too (tagIcons.cool), still the wand for no match. Its cool
   * tints, dark discs, soft glow and the title bar's shared baseline are in core/chats-cool-icons.css. */
  // A disc from the WizardOS set: `key` picks the tint (the same hash as a subject avatar), `e` the icon ('' → the wand).
  const ibWosDisc = (key, e) => `<span class="ch-ib-av ch-ib-subj" data-tint="${ibHash(key || '') % IB_AV_TINTS}" aria-hidden="true" data-chat-avatar>${ibCoolSubj(e)}</span>`;
  function ibSubjectAv(x) {
    return ibWosDisc(x.id || x.title, ibSubjectEmoji(x));
  }
  const ibCoolSubj = e => { const T = window.WizCore.tagIcons, n = String(e || '').trim() ? T.cool(e) : ''; return T.draw(n && n !== 'folder' ? n : 'wand'); };
  const ibSubjOf = s => s ? { id: s.id, title: s.title, subject: s.attention?.subject, preview: s.preview } : null;
  /* Outline icons for every tag (wizard-ux issue 2515, on for everyone since James's yes, 8 Dec 2026): a row's circle
   * never shows a raw emoji; tagIcons (above) gives the missing globe, envelope and skull outlines and the tag
   * outline for the rest. */
  /* Tinted tag icons (wizard-ux issue 2324, on for everyone since James's yes, 3 Dec 2026): a tag's circle is its
   * line icon (WizCore.tagIcons above) in the tag's colour on a faint wash of it, and the sender line is that colour.
   * The colour rides on the row as `ch-ti ch-ti-<0..6>` (or `ch-ti-danger`), the tints are in core/slim-chat-rows.css. */
  // The row's colour class for a colour key (a tag's bare name, an alert's source), danger for a warning emoji.
  const ibTiCls = (k, e = '') => { const T = window.WizCore.tagIcons; return !T ? '' : T.danger(e) ? ' ch-ti ch-ti-danger' : ` ch-ti ch-ti-${T.tint(k)}`; };
  // The tinted circle: a tag's symbol (wizard-ux#2852: its emoji, else `words`, the tag's name), the wand for no match.
  const ibTiAv = (e, words = '') => {
    const T = window.WizCore.tagIcons, n = T.cool(e, words) || T.wosName(e);
    return `<span class="ch-ib-av ch-ib-ti" aria-hidden="true" data-tag-icon="${esc(n)}">${T.draw(n)}</span>`;
  };
  // The avatar and sender line for a tag name, else the agent (Sent rows name their first tag the same way: issue 1814).
  // `subj`: the chat's subject avatar replaces the agent's icon.
  // `ti`: the row's colour class for a tag ('' for the agent).
  /* The WizardOS folder's own ink (humanitylabs-org/wizard-ux#3075, Robert's approved mockup, on for everyone): a tag
   * whose own name is WizardOS (case and spaces ignored, any emoji) adds `ch-ti-wos` to its colour classes, so its name
   * and outline take one stronger violet, a 700 name and a 1.85 stroke (core/chats-cool-icons.css) instead of its hash
   * slot's tint. Only the name decides: a folder sharing its slot or a bolt keeps its look; nothing is stored. */
  const ibWosCls = (label, ti) => ti && !/danger/.test(ti) && /^wizard\s*os$/i.test(String(label || '').trim()) ? `${ti} ch-ti-wos` : ti;
  function ibTagFace(name, ag = AGS()?.defaultId?.() || 'hermes', subj = null) {
    const f = name ? chanFace(name) : null;
    if (f && f.own) return { av: ibTiAv(f.emoji, f.label), from: f.label || name, ti: ibWosCls(f.label, ibTiCls(f.label || name, f.emoji)) };
    // (wizard-ux#2852: a tag with no emoji whose words name a symbol, "Home", gets that tinted symbol too)
    if (f && window.WizCore.tagIcons.cool('', f.label || name)) return { av: ibTiAv('', f.label || name), from: f.label || name, ti: ibWosCls(f.label || name, ibTiCls(f.label || name)) };
    return { av: subj ? ibSubjectAv(subj) : ibWosDisc(ag, ''), from: f ? (f.label || name) : ibAgentFrom(ag), ti: '' };
  }
  function ibFace(s) { return ibTagFace(ibTags(s)[0]?.name, rowAgent(s), ibSubjOf(s)); }
  /* Status marks (wizard-ux issue 2354, on for everyone since James's yes, 9 Dec 2026; the switch wizard/status-marks
   * is gone): one mark per row, right of the time. Inbox: an amber dot when it needs him, a green dot for a finished
   * unread result, else none, never a spinner. Sent › Working: a lavender open arc that turns (12 px, 1.67 px stroke,
   * round caps, about 288 degrees), with an amber dot centred inside when it also needs him, or a green one when a
   * result is ready to read; Sent › Done: amber, green or none. Amber wins over green. Bold title = unread, never a
   * second dot. Which list a row is in is untouched. Look: web/core/status-marks.css. */
  // The row's one mark: `working` only for a row Sent draws under Working; amber (needs) wins over green (unread).
  const smMark = ({ working = false, needs = false, unread = false }) => working ? (needs ? 'working-needs' : unread ? 'working-new' : 'working') : needs ? 'needs' : unread ? 'new' : '';
  // A running chat's own facts (the list's needs / unread rules leave a running chat out): it asks him something he has
  // not answered since (an ask older than his newest message is being worked on), or the agent wrote since he last read it.
  const smAnswered = s => Date.parse(s.lastUserAt || '') > Date.parse(s.lastAssistantAt || s.previewAt || '');
  const smRunNeeds = s => !!s && !s.archived && !smAnswered(s) && (['waiting_for_approval', 'unknown'].includes(s.status) || attOf(s)?.state === 'needs_you');
  const smRunUnread = s => { try { return !!s && !s.archived && !!LIVE.isNew?.(s); } catch (_) { return false; } };
  const SM_LABEL = { working: 'Working', 'working-needs': 'Working · needs you', 'working-new': 'Working · a result is ready', needs: 'Needs you', new: 'Unread', waiting: 'Waiting' };
  // The open arc (pathLength 100: 80 drawn, 20 open = 288 degrees), the inner dot centred in it.
  const smArc = inner => `<svg class="ch-sm-arc" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true" focusable="false"><circle class="ch-sm-track" cx="6" cy="6" r="5.165" pathLength="100"/>${inner ? `<circle class="ch-sm-in ch-sm-${inner}" cx="6" cy="6" r="2.25"/>` : ''}</svg>`;
  /* Clearer unread rows and a waiting mark (humanitylabs-org/wizard-ux#3278, switch wizard/clear-chat-marks, off by
   * default). Inbox: the amber dot (needs him) is the only mark; unread is the row itself, by the count's own rule
   * (actUnread, ibUnreadN): `ch-ib-cu` an unread row, `ch-ib-cr` a read one, drawn by the switch's tweak.css. Sent: the
   * plain arc while something runs, a still grey clock while the chat only waits on a follow-up (followUpWaiting),
   * nothing once finished; an ask still waiting on him in a chat that is not running keeps its amber dot. A folder's list
   * holds both kinds of chat: amber first, then the arc or the clock. */
  const clearOn = () => { try { return !!window.WizChatsListModel?.clearMarksOn?.(document.documentElement.dataset.tweaks); } catch (_) { return false; } };
  // The switch flipped: the open lists and chat headers repaint at once.
  let clearWas = clearOn();
  try { window.addEventListener('wos:experience', () => { const on = clearOn(); if (on === clearWas) return; clearWas = on; ibRepaintAll(); LIVE.emit?.(); }); } catch (_) {}
  function clearMark(s, sent, tag) {
    const M = window.WizChatsListModel, needs = isWorking(s) ? smRunNeeds(s) : actNeeds(s), wait = !!M?.followUpWaiting?.(s);
    if (sent) return wait ? 'waiting' : sent.working ? 'working' : needs ? 'needs' : '';
    if (needs) return 'needs';
    return !tag ? '' : wait ? 'waiting' : isWorking(s) || M?.isRunWorking?.(s) ? 'working' : '';
  }
  function smMarkHtml(m) {
    if (!SM_LABEL[m]) return '';
    if (m === 'waiting') return `<span class="ch-ib-mk ch-sm" data-mark="waiting">${window.WizCore.waitMarkHtml}</span>`;
    const inner = m === 'working-needs' ? 'needs' : m === 'working-new' ? 'new' : '';
    const body = m.startsWith('working') ? `<i class="ch-sm-w" role="img" aria-label="${SM_LABEL[m]}">${smArc(inner)}</i>` : `<i class="ch-chan-dot ch-sm-dot${m === 'new' ? ' new' : ''}" role="img" aria-label="${SM_LABEL[m]}"></i>`;
    return `<span class="ch-ib-mk ch-sm" data-mark="${m}">${body}</span>`;
  }
  function ibMark(m) { return smMarkHtml(m); }
  // One line of the latest agent message: the ask while it waits on him, the failure, else the newest agent words.
  function ibLine(s) {
    const a = attOf(s);
    if (a && ['needs_you', 'check'].includes(a.state) && a.ask) return a.ask;
    // Smart inbox (wizard-ux issue 1883): a failure in Inbox says why when the box knows (the named reason).
    if (['failed', 'interrupted'].includes(s.status)) return window.WosModels?.smartFail?.(s)?.line || window.WosModels?.runError?.(s)?.line || 'Didn’t finish · open it to retry';
    return s.previewRole === 'user' ? 'You: ' + (s.preview || '') : s.preview || '';
  }
  const IB_PIN_MARK = '<span class="ch-ib-pin" aria-label="Pinned">📌</span>';
  /* The one Signal-style row: Inbox's threads and waiting tasks, and Sent's sends (wizard-ux issue 1814, on
   * for everyone: James, 25 Nov 2026, "let's give the same design to sent"), so the two can't drift apart. Every
   * part comes in as HTML the caller escaped: `key` the morph key, `wrap` / `cls` extra classes, `open` the row button's
   * attributes, `tip` its title, `av` the avatar, `from` the sender, `time`, `title`, `mark`, `line` what it said
   * (the row's tooltip and screen-reader description, issue 2225). */
  // `cur`: the thread open beside this list (the AI apps sidebar pane, wizard-ux issue 1966).
  // An empty `from` (one agent, issue 2079) draws no sender line: the pin mark goes before the title, the time after it.
  /* Slim Chats rows (wizard-ux issue 2225, on for everyone since James's yes, 1 Dec 2026: a smaller circle, no Archive
   * button, the dot right of the time, the title to the edge, no preview line). Two lines: the sender, then the time and
   * the dot at the right; the title alone under it (a row with no sender line: the title, then the time and the dot).
   * No Archive / Restore button (swipe and the hold menu do both) and no preview line: what it said (the ask, the
   * failure, the last words) is the row's tooltip and screen-reader description. Sizes: core/slim-chat-rows.css. */
  // The preview line's words as plain attribute text (it comes in as escaped HTML: drop the tags, keep the escapes).
  // (a walk, not a regex: no < or > ever reaches the attribute, so it can never carry markup)
  const ibPlain = h => { let o = '', tag = false; for (const c of String(h || '')) { if (c === '<') tag = true; else if (c === '>') tag = false; else if (!tag) o += c === '"' ? '&quot;' : c; } return o.replace(/\s+/g, ' ').trim(); };
  // `lead`: what the title starts with on its line (a saved, unsent draft's "✎ Draft", issues 1445, 1604).
  // `ti`: the tag's colour classes (tinted tag icons, issue 2324; '' for an untagged row).
  function ibRow({ key, wrap = '', cls = '', open, tip, av, from, pin = 0, time, title, mark, line, cur = false, lead = '', ti = '' }) {
    const solo = from === '', desc = ibPlain(line), meta = `<span class="ch-ib-meta"><time>${time}</time>${mark}</span>`;
    return `<div class="ch-row-wrap ch-ib-wrap ch-ib-slim${wrap}${ti}${solo ? ' ch-ib-solo' : ''}${cur ? ' cur' : ''}" data-morph-key="${key}"><button type="button" data-part="thread-row" class="ch-row ch-ib-row${cls}" ${open}${cur ? ' aria-current="page"' : ''} title="${desc ? `${desc} · ` : ''}${tip}"${desc ? ` aria-description="${desc}"` : ''}>${av}`
      + `<span class="ch-ib-bd">${solo ? '' : `<span class="ch-ib-l1"><span class="ch-ib-from">${pin ? IB_PIN_MARK : ''}${from}</span>${meta}</span>`}`
      + `<span class="ch-ib-l2">${solo && pin ? IB_PIN_MARK : ''}${lead ? `<span class="ch-ib-lead">${lead}</span>` : ''}<b class="ch-ib-t">${title}</b>${solo ? meta : ''}</span></span></button></div>`;
  }
  // `sent`: the row as Sent draws it (wizard-ux issue 1880): the same row, with its Sent key
  // for the actions sheet's sends and the spinner while it runs.
  // `run`: the row in Inbox › Working (wizard-ux issue 1810), with its spinner.
  // `att` (Attention triage, wizard-ux issue 2195): { rank, why } of a row in the ranked Inbox: its place before the
  // title and the box's one-line why as its line.
  // `tag` (Tags open as chat lists, wizard-ux issue 2236): { from, word } of a row in a tag's list: the tag's name as its
  // sender line, then its place (Inbox, Sent or Archived).
  function ibThreadRow(s, pin, sent = null, att = null, tag = null) {
    // An Inbox row has no working mark (wizard-ux issue 1829): a run he started is in Sent › Working, one the agent
    // started is in Inbox › Working (isWorking(s)).
    // Status marks (issue 2354, on for everyone): the arc only in Sent › Working, with amber or green inside it;
    // anywhere else a running chat (Inbox › Working, an Inbox ask whose helper runs) draws amber, green or none. A running
    // chat with a result to read has the bold title.
    // The open chat staying in Inbox while it runs (core/chats-ready.js chatStay) shows the same spinner.
    // A running chat in a tag's (folder's) list shows it too (humanitylabs-org/wizard-ux#3163): a folder has no Working
    // part, so without it a running chat reads as done.
    let spins = false; try { spins = !sent && !att && isWorking(s) && (!!tag || !!window.WizCore?.chatStay?.(s)); } catch (_) {}
    const clear = clearOn();
    const m = clear ? clearMark(s, sent, !!tag) : sent?.working || spins ? smMark({ working: true, needs: smRunNeeds(s), unread: smRunUnread(s) }) : isWorking(s) ? smMark({ needs: smRunNeeds(s), unread: smRunUnread(s) }) : smMark({ needs: actNeeds(s), unread: actUnread(s) }), f0 = ibFace(s);
    const needsCls = m === 'needs' || m === 'working-needs';
    // Unread chats count (humanitylabs-org/wizard-ux#2895, on for everyone): `ch-ib-u` says the chat is unread
    // whatever its mark, so the CSS bolds the title on unread alone (a read Needs you chat keeps its dot).
    // (the switch wizard/clear-chat-marks, issue 3278: an Inbox row is unread exactly when the count counts it)
    const isU = !(clear && !sent && !tag) && (sent?.working || spins || isWorking(s)) ? smRunUnread(s) : actUnread(s);
    const unread = clear ? isU : m === 'new' || m === 'working-new';
    // Tinted tag icons (issue 2324): a tag's own list names that tag, so its circle and colour are that tag's too.
    const ft = tag?.name ? ibTagFace(tag.name, rowAgent(s)) : null;
    const f = tag ? (ft?.ti ? { av: ft.av, from: tag.from || ft.from, ti: ft.ti } : { av: f0.av, from: tag.from || f0.from, ti: f0.ti }) : f0;
    return ibRow({ key: `row:${esc(s.id)}`, wrap: `${pin ? ' pinned' : ''}${sent ? ' ch-st-wrap' : ''}${att ? ' ch-at-wrap' : ''}${clear && !sent && !s.archived ? (isU ? ' ch-ib-cu' : ' ch-ib-cr') : ''}`, cls: `${unread ? ' unread' : ''}${needsCls ? ' needs' : ''}${isU ? ' ch-ib-u' : ''}${sent ? ' ch-st-row' : ''}`, open: `data-chopen="${esc(s.id)}"${sent ? ` data-chsentthread="${esc(sent.key)}"` : ''} aria-haspopup="dialog" aria-keyshortcuts="Shift+F10"`, tip: 'Open thread · hold or open the context menu for actions',
      av: f.av, from: esc(f.from) + (tag?.word ? `<span class="ch-ib-st" data-tag-place="${esc(tag.word)}">${esc(tag.word)}</span>` : ''), pin, time: esc(ago(LIVE.cardAt(s))), title: (att ? `<span class="ch-at-rk" aria-label="Number ${att.rank}:">${att.rank}</span>` : '') + esc(s.title || 'New chat'), mark: ibMark(m),
      // A saved, unsent draft says "✎ Draft" ahead of the title (wizard-ux issues 1445, 1604), as every Chats row does.
      lead: typeof draftTag === 'function' ? draftTag(s) : '',
      line: esc(clip((att?.why) || ibLine(s), 160)),
      cur: !!chatVars.rowCur && chatVars.rowCur === s.id, ti: f.ti || '' });
  }
  // `sent`: the row as Sent draws it (wizard-ux issue 2200: a vote moved its thread there), not marked as waiting.
  function ibRecRow(r, sent = false) {
    return ibRow({ key: sent ? `sent:${esc(r.thread)}` : `ibrec:${esc(r.id)}`, wrap: sent ? ' ch-st-wrap' : clearOn() ? ' ch-ib-cr' : '', cls: sent ? ' ch-st-row' : ' needs', open: `data-chrunopen="${esc(r.thread)}"${!sent ? ` data-chibrecrow="${esc(r.id)}" aria-haspopup="dialog" aria-keyshortcuts="Shift+F10"` : ''}`, tip: !sent ? 'Open thread · hold or open the context menu to archive' : 'Open thread', av: ibSubjectAv({ id: r.thread, title: r.title, preview: r.ask }),
      from: esc(ibAgentFrom(r.agent)), time: esc(r.updatedAt ? ago(new Date(r.updatedAt).toISOString()) : ''),
      title: esc(r.title || 'Background task'), mark: sent ? '' : ibMark('needs'), line: `${r.failed ? '<em class="att failed">Failed:</em> ' : ''}${esc(clip(r.ask || '', 160))}` });
  }
  /* Plain alert rows (wizard-ux issue 1941, on for everyone since James's yes, 27 Nov 2026: "they
   * should be normal threads in the inbox that are marked alerts"): a Chats alert (a Notifications item routed to Chats)
   * is the same ibRow as the threads around it: the app's mark or the agent's as the avatar, a small bell before the
   * source name on the label line (the one alert marker), the title, the message as the preview line, the time, the
   * dot and an Archive button. The row button keeps the alert's own attributes, so open, the Alert actions sheet and
   * the folded count work as before. A snoozed (read) alert is a read row, still with the bell. */
  const IB_BELL = '<span class="ch-al-mk" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0"/></svg></span>';
  // (the alert's title as Chats' own alert rows read it: core/chats-notes.js noteTitle)
  const ibNoteTitle = it => notePlain(it.title) || notePlain(String(it.message || '').split('\n').find(l => notePlain(l))) || 'Notification';
  function ibNoteRow(it) {
    // Alerts look like alerts (humanitylabs-org/wizard-ux#2867, on for everyone): an "Alert"
    // chip and the real source (core/chats-notes.js noteAlert) where the bell and the agent's name were.
    const al = typeof noteAlert === 'function' ? noteAlert(it) : null;
    const later = !!it.read, n = it.group ? it.items.length : 0, from = al ? al.source || 'Reminders' : noteSrcName(it);
    // Alerts as equal cards (wizard-ux issue 2214): a group reads "5 alerts from Oscar".
    // It looks like every other row and says each thing once (issue 2221): the title holds the count and the source,
    // so no count badge and no source name before the line; the line is the newest title (bell first), then, for 3+
    // alerts, the other titles as small chips on that same line (each once, ×N; never the newest one again).
    const pile = n > 0;
    const title = pile ? `${n} alerts from ${from}` : ibNoteTitle(it);
    const line = pile ? ibNoteTitle(it) : (it.source === 'cron' ? 'Scheduled job · ' : '') + clip(notePlain(it.message), 160);
    const chips = pile && n > 2 ? (globalThis.WizCore.alertCards.chips?.(it.items.slice(1).map(ibNoteTitle)) || []).filter(c => c.t !== line).slice(0, 3) : [];
    const extra = chips.length ? `<span class="ch-acard-chips">${chips.map(c => `<span class="ch-acard-chip">${esc(clip(c.t, 40))}${c.n > 1 ? `<i> ×${c.n}</i>` : ''}</span>`).join('')}</span>` : '';
    const lbl = `${al?.word || 'Alert'} from ${n ? `${from}: ${n} waiting · newest ${ibNoteTitle(it)}` : `${from}: ${ibNoteTitle(it)}`}`;
    const needs = !later && window.WizChatsListModel?.notificationRow?.(it)?.rank === 1, m = later ? '' : needs ? 'needs' : 'new', clear = clearOn();
    // Tinted tag icons (issue 2324): an alert from the agent or a person (no app mark) shows a bell in a tinted
    // circle, so the small bell before the name goes; an app's alert keeps its sigil and the bell. A pile is unchanged.
    const tiBell = !pile && !(it.app || it.from);
    // An app's or a pile's circle is an outline too, for the app's name (wizard-ux issue 2835, on for everyone).
    const av = tiBell ? ibTiAv('🔔') : ibWosDisc(from, ibTopic(it.app, from) || '🔔');
    // Unread chats count (humanitylabs-org/wizard-ux#2895, on for everyone): a top-priority alert (m === 'needs')
    // is still unread until it is read or snoozed (later), so it carries `unread` too, bolding it like any other
    // unread row; its `needs` mark stays for the amber dot.
    return ibRow({ key: n ? `notifg:${esc(it.group)}:${later ? 'l' : 'a'}` : `notif:${esc(it.id)}`, wrap: ` ch-al-wrap${later ? ' later' : ''}${pile ? ` ch-acard-pile${n > 2 ? ' is-deep' : ''}` : ''}${clear ? (later ? ' ch-ib-cr' : ' ch-ib-cu') : ''}`, cls: ` ch-notif-row${m !== '' ? ' unread' : ''}${m === 'needs' ? ' needs' : ''}`,
      open: `data-chnotif="${esc(it.id)}"${it.app ? ` data-chnotif-app="${esc(it.app)}"` : ''}${n ? ` data-chnotif-group="${esc(it.group)}"` : ''} aria-label="${esc(clip(lbl, 200))}" aria-haspopup="dialog" aria-keyshortcuts="Shift+F10"`,
      tip: `${n ? 'Open the newest · the rest are listed under it' : 'Open'} · hold or open the context menu for actions`, av, from: al ? (pile ? al.chip : al.html) : pile ? '' : `${tiBell ? '' : IB_BELL}${esc(clip(from, 40))}`, ti: tiBell ? ibTiCls(from) : '', time: esc(ago(new Date(noteAt(it)).toISOString())),
      title: esc(clip(title, 160)), mark: ibMark(clear && m === 'new' ? '' : m), line: pile ? `${IB_BELL}${esc(clip(line, 160))}${extra}` : esc(line) });
  }
  /* Working chats wait in Sent (wizard-ux issue 2123, on for everyone since James's yes, 9 Dec 2026; Miguel: "while the
   * agent is working, the chat lives in Sent (with its spinner), and it comes back to Inbox when the reply is done. No
   * Working section in Inbox."). Only where Sent can hold them: the main agent's tabbed list (sentTabsOn) once the box's
   * Sent log has answered. A routed agent's list or a box with no Sent log keeps its Working section, so a running chat
   * is always somewhere. Sent › Working lists them (core/chats-sent.js stGroups). */
  function workInSent(w) {
    if (typeof sentTabsOn !== 'function') return false;
    try { const st = LIVE.sentLog?.state?.(); return !!(st?.ok && !st.gone && sentTabsOn(w)); } catch (_) { return false; }
  }
  /* Working at the bottom of Inbox (humanitylabs-org/wizard-ux#2799, switch wizard/working-in-inbox, off by default): where
   * Working left Inbox for Sent (workInSent), Inbox ends with a "Working N" section of Sent's own working rows
   * (core/chats-sent.js sentWorkRows), after its items and before the Snoozed and Archived folds: only chats this Inbox
   * lists (`list`: its rows after Focus, Space, agent, app, search and filter, by agent and id). A chat that finishes
   * leaves it on the next paint and comes up into Inbox by today's rules. Inbox's count leaves it out. Off: ''. */
  function workTail(w, list) {
    if (!workInSent(w) || typeof sentWorkRows !== 'function') return '';
    const key = s => `${rowAgent(s) || ''}\n${s.id}`, mine = new Set((list || []).filter(Boolean).map(key));
    const rows = (sentWorkRows(w, g => !!g.session && mine.has(key(g.session))) || []).filter(Boolean);
    if (!rows.length) return '';
    const open = chatVars.secOpen?.inboxWorking !== false;
    return `<section class="ch-sec ch-act ch-ib ch-sr ch-st ch-ib-work${open ? ' open' : ''}" data-sec="inboxWorking"><button class="ch-sec-h" data-sectoggle="inboxWorking" aria-expanded="${open}"><span>Working</span><small>${rows.length}</small><i aria-hidden="true"></i></button>${open ? `<div class="ch-sec-b">${rows.join('')}</div>` : ''}</section>`;
  }
  /* Attention triage (wizard-ux issue 2195, switch wizard/attention-triage, off by default, independent of Smart inbox;
   * James, 30 Nov 2026: "Just opening my phone and having the 3 most important things that need me, continuously
   * triaged"). The box ranks what waits on him (core/chats-attention.js reads it); Inbox shows the top 3 of that one
   * ranked list, with its place and the box's why, then one "N more waiting" row that opens the rest in rank order,
   * then the quiet feed (finished results that need nothing: one line each, newest first, tap opens the chat, no dot or
   * badge). Nothing drops: a row the box doesn't rank (a routed agent's chat, a waiting task, an alert) follows the
   * ranked ones in today's order. An archive or snooze leaves the drawn list at once, so #4 moves up before the box's
   * next read. Only the main agent's list: the box ranks the main agent's threads. Off, or no list from the box: null. */
  function ibAlive(id) {
    const s = LIVE.session?.(id);
    if (!s || s.hidden || s.archived || isWorking(s) || (rowAgent(s) && rowAgent(s) !== 'hermes')) return null;
    const d = LIVE.dispositionOf?.(s), v = d ? { ...s, deferred: !!d.deferred, deferredAt: d.deferred ? d.updatedAt : s.deferredAt } : s;
    if (d?.archived || window.WizChatsListModel?.deferred?.(v)) return null;
    return s;
  }
  function ibAttPlan(w, inbox) {
    try {
      const T = window.WizCore?.attentionTriage;
      if (!T?.on?.()) return null;
      return T.plan(inbox, { agent: winAgent(w) || '', alive: ibAlive }) || null;
    } catch (_) { return null; }
  }
  function attBody(c, att, row) {
    const T = window.WizCore.attentionTriage, top = T.TOP || 3, list = att.list, rest = list.slice(top);
    const drawn = (x, i) => x.s && !x.r && !x.n ? ibThreadRow(x.s, x.pin, null, { rank: i + 1, why: x.att?.why || '' }) : row(x);
    const more = !!c.attMore, fopen = !!c.attFeed;
    return `<div class="ch-at-top" data-att-top>${list.slice(0, top).map(drawn).join('')}</div>`
      + (rest.length ? `<button type="button" class="ch-at-more" data-chattmore aria-expanded="${more}"><span>${rest.length} more waiting</span><i aria-hidden="true"></i></button>`
        + (more ? `<div class="ch-at-rest" data-att-rest>${rest.map((x, i) => drawn(x, i + top)).join('')}</div>` : '') : '')
      + (att.feed.length ? `<button type="button" class="ch-at-feed-h" data-chattfeed aria-expanded="${fopen}"><span>Quiet feed</span><small>${att.feed.length}</small><i aria-hidden="true"></i></button>`
        + (fopen ? `<div class="ch-at-feed" data-att-feed>${att.feed.map(f => `<button type="button" class="ch-at-fl" data-chopen="${esc(f.thread)}" data-morph-key="attfeed:${esc(f.thread)}" title="Open the chat"><span class="ch-at-fl-t">${esc(clip(f.line || f.title || 'Result', 160))}</span><time>${esc(f.at ? ago(f.at) : '')}</time></button>`).join('')}</div>` : '') : '');
  }
  /* The Inbox tab's list body: Working on top (wizard-ux issue 1810: a running thread no Sent row names, one the agent
   * started), then Inbox (pinned first, then threads, waiting tasks and Chats alerts in the one sort), then Snoozed and
   * Archived folded at the bottom as before. A run he started is in Sent › Working (issue 1829). */
  // `noArchive`: the Chats switcher is on (wizard-ux issue 1998): Archived is its own view there, so Inbox draws no fold.
  // Distinct unread chats (Chats' unread rule) plus unread alerts among the Inbox's drawn items (wizard-ux#2895).
  function ibUnreadN(items) {
    const ids = new Set();
    for (const x of items || []) { if (x.s && actUnread(x.s)) ids.add(x.s.id); else if (x.n && !x.n.read) ids.add(x.id); }
    return ids.size;
  }
  function inboxRowsBody(w, rows, nt, drafts = 0, { noArchive = false } = {}) {
    const chat = ibChat(); if (chat) rows = (rows || []).filter(s => !chat.hides(s)); // (the Chat view holds its chat threads)
    const L = ibModel(), c = ch(w.id), order = L.activitySortOf(chatVars.readyOrder), fx = ibFacts();
    ibDrawn = new Set();
    // The open chat stays put (core/chats-ready.js chatStay): in Inbox, at the place it had when he opened it.
    const stay = window.WizCore.chatStay || null, ibAt = L.stayAt ? L.stayAt(chanAt, stay) : chanAt;
    const g = L.activityGroups(LIVE.workGroups(rows), { needs: actNeeds, unread: actUnread, at: chanAt }, { order, now: Date.now(), inbox: fx, place: window.WizCore.inboxPlace?.() || null, stay });
    // One-tap Snooze (humanitylabs-org/wizard-ux#2665): snoozed chats (g.asleep) stay at the bottom of Inbox, after every sort.
    const asleep = new Set((g.asleep || []).map(s => s.id));
    const items = g.ready.filter(s => !asleep.has(s.id)).map(s => ({ id: s.id, s, at: ibAt(s), needs: actNeeds(s), pin: fx.pin(s) }))
      .concat(ibRecs(w, rows).map(r => (ibDrawn.add(r.id), ibKicked.delete(r.id), { id: 'ibrec:' + r.id, r, at: r.updatedAt, needs: true, pin: 0 })))
      .concat((nt?.awake || []).map(v => ({ id: 'notif:' + v.id, n: v, at: noteAt(v), needs: L.notificationRow(v).rank === 1, pin: 0 })));
    const sorted = L.activitySort(items.filter(x => !x.pin), order, { at: x => x.at, needs: x => x.needs });
    const inbox = items.filter(x => x.pin).sort((a, b) => a.pin - b.pin).concat(sorted, (g.asleep || []).map(s => ({ id: s.id, s, at: chanAt(s), needs: false, pin: 0 })));
    // Attention triage (wizard-ux issue 2195, switch wizard/attention-triage, off): the same rows as one list in the
    // box's rank order, drawn as the top 3, "N more waiting" and the quiet feed (attBody). Null: drawn as today.
    const att = ibAttPlan(w, inbox);
    const snoozed = L.activitySort(g.snoozed.map(v => ({ id: v.id, v, at: chanAt(v) })).concat((nt?.later || []).map(v => ({ id: 'notif:' + v.id, n: v, at: noteAt(v) }))), 'newest', { at: x => x.at });
    // Sends a graceful restart holds are not live work (wizard-ux issue 1362): not under Working.
    // Working chats wait in Sent (wizard-ux issue 2123, on for everyone): no Working section here.
    const work = workInSent(w) ? [] : g.working.filter(s => !globalThis.WizReach?.restartHeld?.(s));
    const row = x => x.r ? ibRecRow(x.r) : x.n ? ibNoteRow(x.n) : ibThreadRow(x.s || x.v, x.pin);
    const SEC_PAGE = 50, page = (k, list) => { const shown = c.more?.[k] ? list : list.slice(0, SEC_PAGE); return shown.map(row).join('') + (list.length > shown.length ? `<button class="ch-more" data-secmore="${k}">Show all ${list.length}</button>` : ''); };
    // The title bar (wizard-ux issue 1836) names Inbox and carries its count, sort and search: no section row, no fold.
    const ibTitled = c.tbar === 'inbox';
    // Unread chats count (humanitylabs-org/wizard-ux#2895, on for everyone): the distinct unread chats the Inbox
    // shows plus its unread alerts (Attention triage: its ranked list, as drawn), the same number as the AI Chats
    // badge (core/chats-ready.js activityReady).
    const inboxN = ibUnreadN(att ? att.list : inbox);
    if (ibTitled) c.inboxN = inboxN;
    // Inbox once (wizard-ux issue 2121): the top tab names Inbox and its count, so no section row even under Working.
    const ibOnce = ibTitled && !!c.tbOnce;
    const sec = (k, label, n, inner, open, main = k === 'ready') => ibTitled && main && (!work.length || ibOnce) ? `<section class="ch-sec ch-act ch-ib ch-tb-main open" data-sec="${k}"><div class="ch-sec-b">${inner()}</div></section>` : `<section class="ch-sec ch-act${main ? ' ch-ib' : ''}${open ? ' open' : ''}" data-sec="${k}">${main ? `<div class="ch-sec-hl"><button class="ch-sec-h" data-sectoggle="${k}" aria-expanded="${open}"><span>${label}</span>${n ? `<small>${n}</small>` : ''}<i aria-hidden="true"></i></button>${sortSel}</div>` : `<button class="ch-sec-h" data-sectoggle="${k}" aria-expanded="${open}"><span>${label}</span>${n ? `<small>${n}</small>` : ''}<i aria-hidden="true"></i></button>`}${open ? `<div class="ch-sec-b">${inner()}</div>` : ''}</section>`;
    // Sort and Archived in the filter menu (wizard-ux issue 2124, switch wizard/filter-menu): under the title bar the sort is
    // only in the filter menu (its Sort), never on Inbox's own row (which still shows under Working).
    let fmOn = false; try { fmOn = ibTitled && (document.documentElement.dataset.tweaks || '').split(' ').includes('wizard/filter-menu'); } catch (_) {}
    const sortSel = fmOn ? '' : `<label class="ch-act-sort"><select data-chactorder aria-label="Sort Inbox">${L.ACTIVITY_SORTS.map(([v, l]) => `<option value="${v}"${order === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>`;
    // A box with no chats at all (wizard-ux issue 1731): one deliberate empty state with a way to start a chat.
    const fresh = !(rows || []).length && !(nt?.awake || []).length && !(nt?.later || []).length;
    const empty = fresh ? '<div class="ch-empty ch-act-empty"><b>No chats yet</b><span>Tap + to start one, or tap the orb and talk.</span><button type="button" class="ch-fclear" data-chnew data-chemptynew>New chat</button></div>'
      : '<div class="ch-empty ch-ib-empty"><b>Nothing needs you</b><span>Replies and asks land here. What you sent is in Sent.</span></div>';
    const archived = noArchive ? [] : g.archive;
    const readyInner = () => page('ready', inbox);
    // (Working at the bottom of Inbox, humanitylabs-org/wizard-ux#2799: '' while its switch is off)
    const tail = workTail(w, rows);
    if (att) return (work.length ? sec('working', 'Working', work.length, () => work.map(s => ibThreadRow(s, 0)).join(''), chatVars.secOpen.working !== false, false) : '')
      + (att.list.length || att.feed.length ? sec('ready', 'Inbox', inboxN, () => (att.list.length ? '' : empty) + attBody(c, att, row), chatVars.secOpen.ready !== false) : drafts ? '' : empty) + tail
      + (snoozed.length ? sec('snoozed', 'Snoozed', snoozed.length, () => page('snoozed', snoozed), !!chatVars.secOpen.snoozed) : '')
      + (archived.length ? sec('archived', 'Archived', archived.length, () => archived.slice(0, 200).map(s => ibThreadRow(s, 0)).join(''), !!chatVars.secOpen.archived) : '');
    if (!work.length && !inbox.length && !snoozed.length && !archived.length) return (drafts ? '' : empty) + tail;
    return (work.length ? sec('working', 'Working', work.length, () => work.map(s => ibThreadRow(s, 0)).join(''), chatVars.secOpen.working !== false, false) : '')
      + (inbox.length ? sec('ready', 'Inbox', inboxN, readyInner, chatVars.secOpen.ready !== false) : drafts ? '' : empty) + tail
      + (snoozed.length ? sec('snoozed', 'Snoozed', snoozed.length, () => page('snoozed', snoozed), !!chatVars.secOpen.snoozed) : '')
      + (archived.length ? sec('archived', 'Archived', archived.length, () => archived.slice(0, 200).map(s => ibThreadRow(s, 0)).join(''), !!chatVars.secOpen.archived) : '');
  }
  /* The Chats switcher's Archived view (wizard-ux issue 1998): every archived chat of the list (`rows`, already the
   * list's agent) as the same thread rows as Inbox and Sent, newest first, all of them (the list scrolls). Tapping a row
   * opens its chat; hold, swipe or the context menu offers Restore (issue 2225: no row button). */
  function archivedRowsBody(w, rows) {
    const list = ibModel().activitySort((rows || []).filter(s => s && s.archived && !s.hidden), 'newest', { at: chanAt });
    if (!list.length) return '<div class="ch-empty ch-ib-empty"><b>Nothing archived</b><span>Chats you archive land here.</span></div>';
    return `<section class="ch-sec ch-act ch-ib ch-tb-main ch-ib-archived open" data-sec="archived-view"><div class="ch-sec-b">${list.map(s => ibThreadRow(s, 0)).join('')}</div></section>`;
  }
  /* Tags open as chat lists (wizard-ux issue 2236, on for everyone since James's yes, 2 Dec 2026; James and Robert,
   * 1 Dec 2026: "a chats list still looks like a chats list"). An open tag (the AI chats menu's tag, the Tags page's,
   * the desktop popover's) is the ordinary list of that tag's chats, never a message feed: every chat in it, live and
   * archived, newest first, as the same rows as Inbox, the sender line the tag's name followed by where the chat is:
   * Inbox, Sent or Archived (ibPlaceWord). */
  // Where a chat is: Archived, Inbox (the Inbox's own rule, WizCore.inboxIds, and a snoozed chat, which waits in Inbox's
  // Snoozed fold), else Sent. `ids` the Inbox's ids, read once per paint.
  function ibPlaceWord(s, ids) {
    if (!s) return '';
    if (s.archived) return 'Archived';
    // A routed agent's chat (host-profile, container, restricted): only the main agent's list splits Inbox and Sent (the
    // Sent log is the main agent's sends), so a chat a routed agent holds, Working or done, is in its list: Inbox.
    try { const a = typeof rowAgent === 'function' ? rowAgent(s) : ''; if (a && a !== (AGS?.()?.defaultId?.() || 'hermes')) return 'Inbox'; } catch (_) {}
    if (ids?.has?.(s.id)) return 'Inbox';
    try { if (window.WizChatsListModel?.deferred?.(s)) return 'Inbox'; } catch (_) {}
    return 'Sent';
  }
  const ibInboxIds = () => { try { return window.WizCore?.inboxIds?.() || new Set(); } catch (_) { return new Set(); } };
  // `rows`: candidates (the list's rows and the title index); the tag's own ones are kept.
  function tagRowsBody(w, feed, rows) {
    const mine = (rows || []).filter(s => s && !s.hidden && typeof s.id === 'string' && (typeof inChannel !== 'function' || inChannel(feed, s)));
    const list = ibModel().activitySort(mine, 'newest', { at: chanAt });
    let proj = false; try { proj = !!window.WizCore?.projectsOn?.(); } catch (_) {}
    const label = (feed?.general ? (proj ? 'Other' : 'General') : (chanFace(feed?.name || '').label || feed?.name || '')), ids = ibInboxIds();
    if (proj && !feed?.general) { const b = projectBody(feed, list, label, ids); if (b) return b; }
    if (!list.length) return `<div class="ch-empty ch-ib-empty"><b>No chats in ${esc(label)}</b><span>Chats you move to ${esc(label)} land here.</span></div>`;
    if (proj) return projectBody(feed, list, label, ids);
    return `<section class="ch-sec ch-act ch-ib ch-tb-main ch-ib-tag open" data-sec="tag-view"><div class="ch-sec-b">${list.map(s => ibThreadRow(s, 0, null, null, { from: label, word: ibPlaceWord(s, ids), name: feed?.general ? '' : feed?.name || '' })).join('')}</div></section>`;
  }
  /* Projects (wizard-ux issue 3201, switch wizard/projects): a project's page is its overview, its chats under Needs you
   * (in Inbox or waiting on an answer), Running (the agent is still working) and Done (the rest), each the same thread row
   * and each folding like Inbox's Working section. Off, the page is the plain list above. */
  function projectState(s, ids) {
    if (s.archived) return 'done';
    // Running as the chat list counts it: a run, an active same-thread follow-up or a background helper (chats-list-model.js).
    try { if ((typeof isWorking === 'function' && isWorking(s)) || window.WizChatsListModel?.isListWorking?.(s)) return 'running'; } catch (_) {}
    try { if (ids?.has?.(s.id) || (typeof actNeeds === 'function' && actNeeds(s))) return 'needs'; } catch (_) {}
    return 'done';
  }
  // A real project's page starts with its coordinator chat (opening the project lands there; core/chats-sent.js
  // projectLand) and its note, the owner's instructions and memory for it (tap: the note sheet). Other has neither.
  // The coordinator's own line: its background helpers (Hermes runs them inside the coordinator chat, so they show on its
  // row, never as chats of their own), else what it is doing now.
  function projectTalkLine(s, ids) {
    const h = s?.helperStatus, n = Number(h?.pending) || 0;
    if (h?.phase === 'running' && n > 0) return `${n} helper${n === 1 ? '' : 's'} running`;
    if (s && projectState(s, ids) === 'running') return 'Working on it';
    if (s && projectState(s, ids) === 'needs') return 'Waiting on you';
    return 'Talk to this project: it starts and tracks the work';
  }
  function projectHead(feed, list = [], ids = null) {
    let c = null; try { c = typeof chanStore === 'function' ? chanStore()?.channels?.find?.(x => x.id === feed?.id) || null : null; } catch (_) {}
    if (!c || c.kind || feed?.general) return { html: '', coord: '' };
    const coord = c.coordinator || '';
    // (the coordinator is a row of its own, never a plain chat row: it often has no title or message yet)
    const talk = `<button type="button" class="ch-pj-talk" ${coord ? `data-chopen="${esc(coord)}"` : `data-pjcoord="${esc(c.id)}"`}><b>Coordinator</b><span>${esc(projectTalkLine(coord && list.find(x => x.id === coord), ids))}</span></button>`;
    const note = String(c.note || '').replace(/\s+/g, ' ').trim();
    const noteBtn = `<button type="button" class="ch-pj-note" data-pjnote="${esc(c.id)}"><b>Instructions &amp; memory</b><span>${note ? esc(clip(note, 90)) : 'Add what this project&#39;s chats should know'}</span></button>`;
    return { coord, html: `<section class="ch-sec ch-act ch-ib ch-ib-tag ch-pj ch-pj-head open" data-sec="projHead" data-pjhead><div class="ch-sec-b">${talk}${noteBtn}</div></section>` };
  }
  function projectBody(feed, list, label, ids) {
    const by = { needs: [], running: [], done: [] };
    const row = s => ibThreadRow(s, 0, null, null, { from: label, word: ibPlaceWord(s, ids), name: feed?.general ? '' : feed?.name || '' });
    const head = projectHead(feed, list, ids);
    for (const s of list) if (s.id !== head.coord) by[projectState(s, ids)].push(s);
    return head.html + [['needs', 'projNeedsShut', 'Needs you'], ['running', 'projRunningShut', 'Running'], ['done', 'projDoneShut', 'Done']].filter(([k]) => by[k].length).map(([k, sk, head]) => {
      const open = !chatVars.secOpen?.[sk]; // (the key says folded: toggleSection's first tap sets it)
      return `<section class="ch-sec ch-act ch-ib ch-ib-tag ch-pj${open ? ' open' : ''}" data-sec="${sk}" data-pjstate="${k}"><button class="ch-sec-h" data-sectoggle="${sk}" aria-expanded="${open}"><span>${head}</span><small>${by[k].length}</small><i aria-hidden="true"></i></button>${open ? `<div class="ch-sec-b">${by[k].map(row).join('')}</div>` : ''}</section>`;
    }).join('');
  }
  function inboxRowsClick(e, w) {
    if (!w || w.thread) return false;
    // Attention triage (issue 2195): "N more waiting" opens / closes the rest of the ranked list, the feed row the feed.
    const am = e.target.closest('[data-chattmore], [data-chattfeed]');
    if (am) { const c = ch(w.id), k = am.hasAttribute('data-chattmore') ? 'attMore' : 'attFeed'; c[k] = !c[k]; renderChatList(w, elOf(w.id)); return true; }
    // A waiting task's hold / swipe sheet (core/chats.js openRecSheet) archives its record.
    const rs2 = e.target.closest('[data-rsrec]');
    if (rs2 && chatVars.rowSheet?.rec) { const id = chatVars.rowSheet.rec; if (typeof closeRowSheet === 'function') closeRowSheet(); ibRecArchive(id); return true; }
    return false;
  }
  // A waiting task's Archive: its agent inbox record (from its hold / swipe sheet; slim rows, issue 2225).
  function ibRecArchive(id) {
    Promise.resolve(LIVE.agentInbox?.archive?.(id)).then(() => toast('✓', 'Archived', 1600), () => toast('!', 'Couldn’t archive · it stays in Inbox', 3200))
      .finally(ibRepaintAll);
  }
  try { window.WizCore.chatPlaceWord = ibPlaceWord; } catch (_) {} // (a Look's chats.list rows, core/looks.js: the same word, never a second rule)
  // The list model's inbox facts for a layout that draws its own list (CHATS.inboxRows).
  function inboxRowsFacts() { return ibFacts(); }
  // The row menu's word for a thread's pin (core/chats.js openRowSheet): Pin to top while the switch is on.
  function ibPinWord(pinned) { return pinned ? 'Unpin' : 'Pin to top'; }
  return { archivedRowsBody, ibMark, ibPinWord, ibPlaceWord, ibRecArchive, ibRecRow, ibRow, ibTagFace, ibThreadRow, inboxRowsBody, inboxRowsClick, inboxRowsFacts, tagRowsBody };
};

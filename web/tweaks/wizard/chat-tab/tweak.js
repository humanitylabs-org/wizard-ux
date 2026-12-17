export default function setup(api) {
  // Read by web/live.js (chatThreads: the chat threads are never list rows), core/chats-sent.js (the Chat pill, New
  // chat, Earlier chats), core/chats-threadpaint.js (the chat look) and core/chats-send.js (humanitylabs-org/wizard-ux#3087,
  // #3113); the look is tweak.css. Nothing runs here.
  return () => {};
}

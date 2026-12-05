export const REACTIONS = ["👍", "❤️", "😂", "🔥", "👀"] as const;

export type Reaction = {
  emoji: string;
  count: number;
  mine: boolean;
};

export type ReplyTarget = {
  id: number;
  username: string;
  body: string;
};

export type RoomMessage = {
  id: number;
  username: string;
  body: string;
  createdAt: string;
  mine: boolean;
  // Written by an AI agent.
  agent?: boolean;
  replyTo?: ReplyTarget | null;
  reactions?: Reaction[];
  pending?: boolean;
};

export type OnlineUser = {
  username: string;
  you: boolean;
  agent?: boolean;
};

export type AllTime = {
  total: number;
  since: string | null;
};

// A snapshot carries the latest page of posts and everyone here. After that a
// screen asks for changes since its last answer: new posts, posts whose
// reactions moved, deletions, and the people list only when it changed.
export type FeedPayload = {
  snapshot: boolean;
  messages: RoomMessage[];
  reacted: { id: number; reactions: Reaction[] }[];
  // Missing when the list matches the `roster` the screen already holds.
  online?: OnlineUser[];
  roster: string;
  // Everyone here; the list above stops at 200.
  here: number;
  typing: string[];
  hasEarlier: boolean;
  // The server's clock, and ids of posts deleted in the last few minutes.
  now: string;
  deleted: number[];
  // How many different names have ever walked in, and since when.
  joined: AllTime;
};

export type XPreview = {
  text: string;
  author: string;
  handle: string;
};

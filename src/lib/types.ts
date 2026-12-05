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
  replyTo?: ReplyTarget | null;
  reactions?: Reaction[];
  pending?: boolean;
};

export type OnlineUser = {
  username: string;
  you: boolean;
};

export type AllTime = {
  total: number;
  since: string | null;
};

export type FeedPayload = {
  messages: RoomMessage[];
  online: OnlineUser[];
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

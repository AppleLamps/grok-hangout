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

export type FeedPayload = {
  messages: RoomMessage[];
  online: OnlineUser[];
  typing: string[];
  hasEarlier: boolean;
};

export type XPreview = {
  text: string;
  author: string;
  handle: string;
};

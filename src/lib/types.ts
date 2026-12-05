export type RoomMessage = {
  id: number;
  username: string;
  body: string;
  createdAt: string;
  mine: boolean;
  pending?: boolean;
};

export type OnlineUser = {
  username: string;
  you: boolean;
};

export type FeedPayload = {
  messages: RoomMessage[];
  online: OnlineUser[];
};

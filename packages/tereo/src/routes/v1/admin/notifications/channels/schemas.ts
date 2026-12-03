import { createCursorQuerySchema } from "../../../../../utils/parseQueryString.js";

/** The channels are few and fixed, so the channel names them uniquely. */
export const ListChannelsQuerySchema = createCursorQuerySchema({
  sortFields: { channel: "channel" },
  defaultSort: "channel",
  defaultDir: "asc",
  tiebreaker: "channel",
});

import { validateQuery } from "../../../../../utils/validateReq.js";
import { ListChannelsQuerySchema } from "./schemas.js";
import type { Request, Response } from "express";
import { z } from "zod";
import {
  getAdapter,
  CHANNELS,
} from "../../../../../utils/notifications/channels/index.js";
import {
  buildCursorPageResponse,
  pageLoadedRows,
  pageWindow,
} from "../../../../../utils/cursor.js";

/**
 * A page of the channels core can send through, with what a connection to
 * each takes. They are held in memory, so the page is cut from all of them.
 */
export const listChannels = (req: Request, res: Response) => {
  const query = validateQuery(ListChannelsQuerySchema, req);
  const window = pageWindow(query);
  const rows = CHANNELS.map((channel) => ({ channel }));
  const page = buildCursorPageResponse(
    pageLoadedRows(rows, query, window),
    query,
    window
  );
  res.json({
    ...page,
    data: page.data.map(({ channel }) => {
      const adapter = getAdapter(channel);
      return {
        channel,
        settingsSchema: z.toJSONSchema(adapter.settingsSchema, { io: "input" }),
        secretsSchema: z.toJSONSchema(adapter.secretsSchema, { io: "input" }),
      };
    }),
  });
};

#!/usr/bin/env node
/**
 * altdata MCP server
 *
 * Wraps the altdata API (Reddit, App Store reviews, Craigslist, Podcasts) as
 * MCP tools usable by Claude, Cursor, Cline, and any agent that speaks MCP.
 *
 * Usage:
 *   npx altdata-mcp
 *
 * Env:
 *   ALTDATA_API_KEY   (required) - get one free at https://altdata.fly.dev
 *   ALTDATA_BASE_URL  (optional) - default https://altdata.fly.dev
 */

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

const BASE_URL = process.env.ALTDATA_BASE_URL || "https://altdata.fly.dev";
const API_KEY = process.env.ALTDATA_API_KEY;

if (!API_KEY) {
  console.error(
    "[altdata-mcp] ALTDATA_API_KEY not set. Get a free key at https://altdata.fly.dev"
  );
  process.exit(1);
}

async function call(path, params = {}) {
  const url = new URL(BASE_URL + path);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
  }
  const res = await fetch(url.toString(), {
    headers: { "X-API-Key": API_KEY, Accept: "application/json" },
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`altdata ${res.status}: ${text.slice(0, 400)}`);
  }
  return text;
}

const TOOLS = [
  {
    name: "reddit_subreddit",
    description: "Fetch posts from a subreddit (hot/new/top/rising/controversial).",
    inputSchema: {
      type: "object",
      properties: {
        subreddit: { type: "string", description: "Subreddit name without r/ (e.g. 'python')" },
        sort: { type: "string", enum: ["hot", "new", "top", "rising", "controversial"], default: "hot" },
        time_filter: { type: "string", enum: ["hour", "day", "week", "month", "year", "all"], default: "all" },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 25 },
      },
      required: ["subreddit"],
    },
  },
  {
    name: "reddit_post",
    description: "Fetch a single Reddit post with its comments by full URL.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "Full Reddit post URL" },
        max_comments: { type: "integer", minimum: 0, maximum: 500, default: 100 },
      },
      required: ["url"],
    },
  },
  {
    name: "reddit_search",
    description: "Search Reddit posts by query, optionally limited to one subreddit.",
    inputSchema: {
      type: "object",
      properties: {
        q: { type: "string" },
        subreddit: { type: "string" },
        sort: { type: "string", enum: ["relevance", "hot", "top", "new", "comments"], default: "relevance" },
        time_filter: { type: "string", default: "all" },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 25 },
      },
      required: ["q"],
    },
  },
  {
    name: "appstore_reviews",
    description: "Fetch App Store reviews for an iOS app.",
    inputSchema: {
      type: "object",
      properties: {
        app_id: { type: "string", description: "Numeric App Store ID" },
        app_url: { type: "string", description: "App Store URL (alternative to app_id)" },
        country: { type: "string", default: "us" },
        max_reviews: { type: "integer", minimum: 1, maximum: 500, default: 100 },
        sort_by: { type: "string", enum: ["mostRecent", "mostHelpful"], default: "mostRecent" },
      },
    },
  },
  {
    name: "appstore_app_info",
    description: "Look up App Store metadata for an app by ID.",
    inputSchema: {
      type: "object",
      properties: {
        app_id: { type: "string" },
        country: { type: "string", default: "us" },
      },
      required: ["app_id"],
    },
  },
  {
    name: "craigslist_search",
    description: "Search Craigslist real-estate listings by city and filters.",
    inputSchema: {
      type: "object",
      properties: {
        city: { type: "string", description: "Craigslist city (sfbay, newyork, losangeles, ...)", default: "sfbay" },
        category: { type: "string", enum: ["apa", "roo", "rea", "reo", "reb", "sub", "vac"], default: "apa" },
        listing_type: { type: "string", enum: ["all", "owner", "dealer"], default: "all" },
        min_price: { type: "integer" },
        max_price: { type: "integer" },
        min_bedrooms: { type: "integer" },
        q: { type: "string" },
        postal: { type: "string" },
        distance: { type: "integer" },
        max_results: { type: "integer", minimum: 1, maximum: 120, default: 100 },
      },
    },
  },
  {
    name: "podcast_search",
    description: "Search the iTunes podcast directory.",
    inputSchema: {
      type: "object",
      properties: {
        q: { type: "string" },
        country: { type: "string", default: "US" },
        language: { type: "string" },
        genre_id: { type: "integer" },
        limit: { type: "integer", minimum: 1, maximum: 200, default: 50 },
      },
      required: ["q"],
    },
  },
  {
    name: "podcast_feed",
    description: "Parse a podcast RSS feed and return episodes.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "RSS feed URL" },
        max_episodes: { type: "integer", minimum: 1, maximum: 500, default: 50 },
      },
      required: ["url"],
    },
  },
];

const ROUTING = {
  reddit_subreddit: (a) => call(`/v1/reddit/subreddit/${encodeURIComponent(a.subreddit)}`, {
    sort: a.sort, time_filter: a.time_filter, limit: a.limit,
  }),
  reddit_post: (a) => call("/v1/reddit/post", { url: a.url, max_comments: a.max_comments }),
  reddit_search: (a) => call("/v1/reddit/search", {
    q: a.q, subreddit: a.subreddit, sort: a.sort, time_filter: a.time_filter, limit: a.limit,
  }),
  appstore_reviews: (a) => call("/v1/appstore/reviews", {
    app_id: a.app_id, app_url: a.app_url, country: a.country,
    max_reviews: a.max_reviews, sort_by: a.sort_by,
  }),
  appstore_app_info: (a) => call(`/v1/appstore/app/${encodeURIComponent(a.app_id)}`, {
    country: a.country,
  }),
  craigslist_search: (a) => call("/v1/craigslist/search", a),
  podcast_search: (a) => call("/v1/podcasts/search", a),
  podcast_feed: (a) => call("/v1/podcasts/feed", { url: a.url, max_episodes: a.max_episodes }),
};

const server = new Server(
  { name: "altdata-mcp", version: "0.1.0" },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const handler = ROUTING[req.params.name];
  if (!handler) {
    return { content: [{ type: "text", text: `Unknown tool: ${req.params.name}` }], isError: true };
  }
  try {
    const text = await handler(req.params.arguments || {});
    return { content: [{ type: "text", text }] };
  } catch (err) {
    return { content: [{ type: "text", text: String(err) }], isError: true };
  }
});

const transport = new StdioServerTransport();
await server.connect(transport);
console.error("[altdata-mcp] running on stdio. base=" + BASE_URL);

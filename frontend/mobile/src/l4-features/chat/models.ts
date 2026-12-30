import type { components } from "@gatherx/api-client";

type Schemas = components["schemas"];
export type ChatSummary = Schemas["ChatSummary"];
export type ChatMessage = Schemas["Message"];
export type MessagePage = Schemas["MessagePage"];
export type ChatPoll = Schemas["Poll"];
export type PollRequest = Schemas["CreatePoll"];

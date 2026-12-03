import type { PluginClientContext } from "@getpaseo/plugin/client";
import {
  SPECIAL_CHARACTERS_TIMELINE_KIND,
  SPECIAL_CHARACTERS_TIMELINE_VERSION,
  SpecialCharactersMessage,
  specialCharactersMessageSchema,
  transformAssistantMessage,
} from "./client/timeline/special-text-renderer";

// Registers client-side timeline transformation and rendering for LaTeX special
// symbols in assistant messages across live streaming and loaded history.
export default function contribute(client: PluginClientContext) {
  const removeTransformer = client.addTimelineTransformer({
    id: "render-special-characters",
    query: { itemType: "assistant_message" },
    transform: transformAssistantMessage,
  });

  const removeRenderer = client.addTimelineRenderer({
    kind: SPECIAL_CHARACTERS_TIMELINE_KIND,
    version: SPECIAL_CHARACTERS_TIMELINE_VERSION,
    schema: specialCharactersMessageSchema,
    Component: SpecialCharactersMessage,
  });

  // Explicitly unregister both contributions on reload or disable so older
  // transformer instances never linger alongside updated code.
  return () => {
    removeTransformer();
    removeRenderer();
  };
}

import type { PluginTimelineTransformResult } from "@getpaseo/plugin";
import type { PluginTimelineItemProps } from "@getpaseo/plugin/client";
import { Markdown } from "@getpaseo/plugin/client/ui";
import { z } from "zod";
import { renderMarkdownSpecialCharacters } from "../parser/markdown-math-renderer";

// Kind names follow Paseo's lowercase-hyphen identifier rule so the daemon and
// client match transformer output to this renderer across reloads.
export const SPECIAL_CHARACTERS_TIMELINE_KIND = "special-characters-message";
export const SPECIAL_CHARACTERS_TIMELINE_VERSION = 1;

// Validate renderer payload at the Paseo boundary so stale or malformed items
// fail explicitly rather than crashing the timeline view.
export const specialCharactersMessageSchema = z.object({
  text: z.string(),
  phase: z.enum(["streaming", "complete"]),
});

export type SpecialCharactersMessageData = z.output<typeof specialCharactersMessageSchema>;

export interface AssistantTimelineTransformInput {
  readonly item: {
    readonly type: "assistant_message";
    readonly text: string;
    readonly messageId?: string;
  };
  readonly phase: "streaming" | "complete";
}

// Replaces an assistant timeline item only when it contains renderable LaTeX
// expressions, leaving ordinary messages on Paseo's native rendering path.
export function transformAssistantMessage({
  item: assistantTimelineItem,
  phase: streamPhase,
}: AssistantTimelineTransformInput): PluginTimelineTransformResult | undefined {
  const transformedMarkdown = renderMarkdownSpecialCharacters(assistantTimelineItem.text, {
    phase: streamPhase,
  });

  if (!transformedMarkdown.changed) {
    return undefined;
  }

  return {
    items: [
      {
        type: "plugin",
        // Keeping a stable plugin-local ID avoids remounting the Markdown
        // component as streaming chunks arrive for the same assistant message.
        id: "assistant-message",
        kind: SPECIAL_CHARACTERS_TIMELINE_KIND,
        version: SPECIAL_CHARACTERS_TIMELINE_VERSION,
        data: {
          text: transformedMarkdown.text,
          phase: streamPhase,
        },
      },
    ],
  };
}

// Delegates visual presentation to Paseo's host Markdown component so theme
// colors, code blocks, tables, links, and selection match native replies on
// desktop, web, iOS, and Android.
export function SpecialCharactersMessage({
  item: timelineEntry,
}: PluginTimelineItemProps<SpecialCharactersMessageData>) {
  return <Markdown>{timelineEntry.data.text}</Markdown>;
}

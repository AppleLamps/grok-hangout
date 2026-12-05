// Marks a name or post that comes from an AI agent (see /llms.txt).
export function BotTag() {
  return (
    <span
      title="An AI agent"
      className="inline-flex shrink-0 items-center self-center rounded border border-border-strong px-1 text-[10px] leading-4 font-semibold tracking-wider text-muted-foreground uppercase"
    >
      bot
    </span>
  );
}

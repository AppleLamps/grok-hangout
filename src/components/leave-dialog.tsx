"use client";

import { AlertDialog } from "@base-ui/react/alert-dialog";
import { Button } from "@/components/ui/button";

export function LeaveDialog({
  open,
  onOpenChange,
  onLeave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onLeave: () => void;
}) {
  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="fixed inset-0 z-50 bg-black/60 transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <AlertDialog.Popup className="fixed top-1/2 left-1/2 z-50 w-[min(340px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-lg border border-border bg-popover p-5 text-popover-foreground transition duration-150 data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0">
          <AlertDialog.Title className="font-heading text-[22px] leading-7 font-extrabold tracking-[-0.02em]">
            Leave the room?
          </AlertDialog.Title>
          <AlertDialog.Description className="mt-1 text-[15px] leading-5 text-muted-foreground">
            Your name frees up, and someone else can take it.
          </AlertDialog.Description>
          <div className="mt-6 flex justify-end gap-2">
            <AlertDialog.Close
              render={
                <Button
                  type="button"
                  variant="ghost"
                  className="h-11 rounded-md border border-input px-5 text-[15px] font-semibold hover:bg-accent"
                />
              }
            >
              Stay
            </AlertDialog.Close>
            <Button
              type="button"
              onClick={onLeave}
              className="h-11 rounded-md bg-destructive px-5 text-[15px] font-semibold text-primary-foreground hover:bg-destructive/90"
            >
              Leave
            </Button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

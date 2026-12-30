import { useState } from "react";
import type { PickedPlaces, TeamsWork } from "../../../lib/schemas";
import type { Activity } from "../../activities/api";
import { useTeamsActions } from "../api";

/**
 * What the host is making on the Teams tab, and the requests about it. The page holds this and not
 * the tab: another tab may be open when an answer arrives, and the answer still counts.
 */
export function useTeamsWork(account: string, activity: Activity) {
  const { suggest, confirm, result } = useTeamsActions(account, activity);
  /** What is not confirmed yet. */
  const [work, onWork] = useState<TeamsWork>({});
  /** The number of teams the host picked, or undefined for the usual one. */
  const [choice, setChoice] = useState<number>();
  /** Read out: what a press has done, where the page only shows it. */
  const [said, setSaid] = useState("");
  /** The result the host has picked and not saved. */
  const [picked, setPicked] = useState<PickedPlaces>();
  const busy = suggest.isPending || confirm.isPending || result.isPending;
  return {
    suggest,
    confirm,
    result,
    busy,
    work,
    onWork,
    choice,
    setChoice,
    said,
    setSaid,
    picked,
    setPicked,
  };
}

export type TeamsWorkbench = ReturnType<typeof useTeamsWork>;

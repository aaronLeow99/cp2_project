import { AppText, Button } from "../l1-controls";
import { Sheet } from "./Sheet";

type Props = {
  visible: boolean;
  title: string;
  /** What will happen, in plain words. */
  body: string;
  /** Names the action ("Leave activity"), never "OK". */
  action: string;
  stay: string;
  onStay: () => void;
  onConfirm: () => void;
};

/** Asks before something that cannot be undone (ui-spec 6.1): the way back is always there too. */
export function ConfirmSheet({ visible, title, body, action, stay, onStay, onConfirm }: Props) {
  return (
    <Sheet visible={visible} title={title} onClose={onStay} closeLabel={stay} footer={<Button variant="danger" label={action} onPress={onConfirm} />}>
      <AppText style={{ marginBottom: 4 }}>{body}</AppText>
    </Sheet>
  );
}

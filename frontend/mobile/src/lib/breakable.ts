/**
 * An address inside a sentence. Android breaks a long address before any of its full stops and also
 * right after it, so the sentence's own full stop could end up alone on the next line. U+200B marks
 * the breaks inside the address, and Android then keeps its last part and the full stop together.
 */
export function breakable(address: string): string {
  return address.replaceAll(".", "\u200B.");
}

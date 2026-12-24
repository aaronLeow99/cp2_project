/**
 * The `lang` of text a person wrote, when it is set in Chinese characters: large text then keeps
 * its normal letter spacing (ui-spec 3.3), and a screen reader can pick the voice.
 */
export function hanLang(text: string): "zh" | undefined {
  return /\p{Script=Han}/u.test(text) && !/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)
    ? "zh"
    : undefined;
}

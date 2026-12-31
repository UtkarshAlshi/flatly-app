type Input = { isFocused(): boolean; blur(): void };

/**
 * Keeps the text of a native field for a submit button. A field can show text
 * whose last change was never reported to the app. It always reports its real
 * text when editing ends, so reading ends the editing first.
 */
export function typedText(waitMs = 500) {
  let text = "";
  let settle: (() => void) | undefined;
  return {
    changed(next: string) {
      text = next;
    },
    ended(next: string) {
      text = next;
      settle?.();
    },
    async read(input: Input | null) {
      if (input?.isFocused()) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, waitMs);
          settle = () => {
            clearTimeout(timer);
            resolve();
          };
          input.blur();
        });
        settle = undefined;
      }
      return text;
    },
  };
}

/** The six-digit code in typed or pasted text, or null. */
export function emailCode(text: string) {
  const digits = text.replace(/\D/g, "");
  return digits.length === 6 ? digits : null;
}

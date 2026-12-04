// Message box at the bottom of the screen (stage F). Every edit goes to the judge client;
// the box itself holds at most JUDGE.maxChars characters.
import { JUDGE } from '../config';

export interface MessageInputHandlers {
  onInput(text: string): void;
  onBlur(): void;
}

export function createMessageInput(h: MessageInputHandlers): HTMLInputElement {
  const bar = document.createElement('form');
  bar.className = 'msg-bar';
  bar.addEventListener('submit', (ev) => ev.preventDefault()); // Enter does nothing special

  const input = document.createElement('input');
  input.className = 'msg-input';
  input.type = 'text';
  input.maxLength = JUDGE.maxChars;
  input.placeholder = '훈장님께 한 말씀 올려 보세요';
  input.autocomplete = 'off';
  input.setAttribute('aria-label', '훈장님께 보낼 메시지');

  const count = document.createElement('span');
  count.className = 'msg-count';
  const update = () => (count.textContent = `${input.value.length}/${JUDGE.maxChars}`);
  update();

  input.addEventListener('input', () => {
    // maxLength covers typing; a programmatic or IME edit could still overshoot.
    if (input.value.length > JUDGE.maxChars) input.value = input.value.slice(0, JUDGE.maxChars);
    update();
    h.onInput(input.value);
  });
  input.addEventListener('blur', () => h.onBlur());

  bar.append(input, count);
  document.body.appendChild(bar);
  return input;
}

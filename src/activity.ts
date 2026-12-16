import type { State } from './shared';

const pill = document.querySelector<HTMLElement>('.activity')!;
const label = document.querySelector<HTMLElement>('.activity-text')!;
const bars = [...document.querySelectorAll<HTMLElement>('.wave i')];
const offsets = [0.4, 0.6, 0.9, 1, 0.7, 0.5, 0.32];

function setState(state: State) {
  pill.dataset.phase = state.phase;
  label.textContent = state.message;
  if (state.phase !== 'recording') {
    for (const bar of bars) bar.style.transform = '';
  }
}

window.voice.onState(setState);
void window.voice.getState().then(setState);
window.voice.onMeter(level => {
  if (pill.dataset.phase !== 'recording') return;
  bars.forEach((bar, i) => { bar.style.transform = `scaleY(${0.26 + level * offsets[i]})`; });
});

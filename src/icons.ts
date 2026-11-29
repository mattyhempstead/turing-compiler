const paths: Record<string, string> = {
  book: '<path d="M3 4.5c3-1.2 6.5-.8 9 1.3 2.5-2.1 6-2.5 9-1.3v14c-3-1.1-6.5-.7-9 1.4-2.5-2.1-6-2.5-9-1.4zM12 6v13"/>',
  code: '<path d="m8 7-5 5 5 5m8-10 5 5-5 5m-3-13-2 16"/>',
  tape: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M8.5 6v12m7-12v12"/>',
  file: '<path d="M6 3h8l4 4v14H6zM14 3v5h4"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  compile: '<path d="m11 4-7 8 7 8m2-8h8m-3-3 3 3-3 3"/>',
  wave: '<path d="M2 12h5l2-6 4 12 3-9 2 3h4"/>',
  play: '<path d="m7 4 13 8-13 8z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M7 5h3v14H7zm7 0h3v14h-3z" fill="currentColor" stroke="none"/>',
  step: '<path d="m5 5 11 7-11 7zM19 5v14"/>',
  reset: '<path d="M4 10a8 8 0 1 1 .6 6m-.8-12v6H10"/>',
  network: '<circle cx="5" cy="12" r="2.4"/><circle cx="18" cy="5" r="2.4"/><circle cx="18" cy="19" r="2.4"/><path d="m7.2 10.8 8.5-4.6m-8.5 7 8.5 4.6"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M10 10v10"/>',
  activity: '<path d="M3 6h13M3 12h9M3 18h6m8-8 4 3-4 3"/>',
  target: '<circle cx="12" cy="12" r="6.5"/><circle cx="12" cy="12" r="1.5"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>'
};
export const icon = (name: string) => `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24">${paths[name] ?? ''}</svg>`;
